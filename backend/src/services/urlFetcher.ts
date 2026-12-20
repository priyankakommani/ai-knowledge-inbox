import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import { Readability } from '@mozilla/readability';
import { JSDOM, VirtualConsole } from 'jsdom';
import { AppError } from '../errors.js';

export interface FetchedPage {
  title: string;
  text: string;
  finalUrl: string;
}

export interface UrlFetcher {
  fetchPage(url: string): Promise<FetchedPage>;
}

export interface HttpUrlFetcherOptions {
  timeoutMs: number;
  maxBytes: number;
  /** SSRF guard: when false, hosts resolving to loopback / private / link-local ranges are refused. */
  allowPrivateHosts: boolean;
  maxRedirects?: number;
}

const HTML_TYPES = /^(text\/html|application\/xhtml\+xml)/i;
const TEXT_TYPES = /^text\/(plain|markdown)/i;
const REQUEST_HEADERS = {
  'User-Agent': 'AIKnowledgeInbox/1.0 (+content ingestion)',
  Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.1',
};

const BLOCKED_RANGES = (() => {
  const list = new BlockList();
  for (const [network, prefix] of [
    ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
    ['172.16.0.0', 12], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4],
  ] as const) list.addSubnet(network, prefix, 'ipv4');
  for (const [network, prefix] of [['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]] as const) {
    list.addSubnet(network, prefix, 'ipv6');
  }
  return list;
})();

/** Fetches a public web page server-side and extracts its readable article text. */
export class HttpUrlFetcher implements UrlFetcher {
  constructor(private readonly options: HttpUrlFetcherOptions) {}

  async fetchPage(url: string): Promise<FetchedPage> {
    const { response, finalUrl } = await this.fetchFollowingRedirects(new URL(url));
    const contentType = response.headers.get('content-type') ?? '';
    const isHtml = HTML_TYPES.test(contentType);
    if (!isHtml && !TEXT_TYPES.test(contentType)) {
      await response.body?.cancel();
      throw new AppError(
        415,
        'UNSUPPORTED_CONTENT_TYPE',
        `The URL returned "${contentType || 'an unknown type'}". Only HTML and plain-text pages are supported.`,
      );
    }
    const body = await readBodyWithLimit(response, this.options.maxBytes, contentType);
    return isHtml ? extractFromHtml(body, finalUrl) : { title: finalUrl.hostname, text: body, finalUrl: finalUrl.href };
  }

  // Redirects are followed manually so every hop goes through the SSRF check, not just the first URL.
  private async fetchFollowingRedirects(start: URL): Promise<{ response: Response; finalUrl: URL }> {
    const maxRedirects = this.options.maxRedirects ?? 5;
    let current = start;
    for (let hop = 0; hop <= maxRedirects; hop++) {
      if (current.protocol !== 'http:' && current.protocol !== 'https:') {
        throw new AppError(422, 'URL_PROTOCOL_NOT_ALLOWED', `Only http(s) URLs can be fetched, got "${current.protocol}"`);
      }
      if (!this.options.allowPrivateHosts) await assertPublicHost(current.hostname);

      let response: Response;
      try {
        response = await fetch(current, {
          redirect: 'manual',
          headers: REQUEST_HEADERS,
          signal: AbortSignal.timeout(this.options.timeoutMs),
        });
      } catch (error) {
        if (error instanceof Error && error.name === 'TimeoutError') {
          throw new AppError(504, 'URL_FETCH_TIMEOUT', `Timed out after ${this.options.timeoutMs}ms fetching ${current.host}`);
        }
        throw new AppError(502, 'URL_FETCH_FAILED', `Could not reach ${current.host}`);
      }

      const location = response.headers.get('location');
      if (response.status >= 300 && response.status < 400 && location) {
        await response.body?.cancel();
        current = new URL(location, current);
        continue;
      }
      if (!response.ok) {
        await response.body?.cancel();
        throw new AppError(502, 'URL_FETCH_FAILED', `${current.host} responded with HTTP ${response.status}`);
      }
      return { response, finalUrl: current };
    }
    throw new AppError(502, 'URL_TOO_MANY_REDIRECTS', `Gave up after ${maxRedirects} redirects`);
  }
}

async function assertPublicHost(hostname: string): Promise<void> {
  const host = hostname.replace(/^\[|\]$/g, '');
  const family = isIP(host);
  const addresses = family
    ? [{ address: host, family }]
    : await lookup(host, { all: true }).catch(() => {
        throw new AppError(422, 'URL_HOST_NOT_FOUND', `Could not resolve host "${host}"`);
      });
  for (const { address, family: addressFamily } of addresses) {
    if (isBlockedAddress(address, addressFamily)) {
      throw new AppError(422, 'URL_HOST_NOT_ALLOWED', `Refusing to fetch "${host}": it points to a private or reserved network address`);
    }
  }
}

function isBlockedAddress(address: string, family: number): boolean {
  const ipv4Mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  if (ipv4Mapped) return BLOCKED_RANGES.check(ipv4Mapped[1]!, 'ipv4');
  return BLOCKED_RANGES.check(address, family === 6 ? 'ipv6' : 'ipv4');
}

async function readBodyWithLimit(response: Response, maxBytes: number, contentType: string): Promise<string> {
  const tooLarge = () => new AppError(413, 'URL_CONTENT_TOO_LARGE', `The page is larger than the ${maxBytes}-byte limit`);
  if (Number(response.headers.get('content-length') ?? 0) > maxBytes) {
    await response.body?.cancel();
    throw tooLarge();
  }
  if (!response.body) return '';

  const reader = response.body.getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw tooLarge();
    }
    parts.push(value);
  }
  return decode(Buffer.concat(parts), /charset=([^;]+)/i.exec(contentType)?.[1]?.trim());
}

function decode(bytes: Uint8Array, charset: string | undefined): string {
  try {
    return new TextDecoder(charset ?? 'utf-8').decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes); // unknown charset label
  }
}

function extractFromHtml(html: string, url: URL): FetchedPage {
  const dom = new JSDOM(html, { url: url.href, virtualConsole: new VirtualConsole() }); // silence CSS/JS parse noise
  try {
    const document = dom.window.document;
    // Readability mutates the DOM it is given, so parse a clone and keep the original for the fallback.
    const article = new Readability(document.cloneNode(true) as Document).parse();
    let text = article?.textContent?.trim() ?? '';
    if (!text) {
      document.querySelectorAll('script, style, noscript, template').forEach((node) => node.remove());
      text = document.body?.textContent?.trim() ?? '';
    }
    const title = (article?.title || document.title || url.hostname).trim().slice(0, 200);
    return { title, text, finalUrl: url.href };
  } finally {
    dom.window.close();
  }
}
