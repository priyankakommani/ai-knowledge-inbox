import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HttpUrlFetcher } from '../src/services/urlFetcher.js';

const ARTICLE_HTML = `<!doctype html><html><head><title>Fallback Title</title><script>var tracking = 1;</script></head>
<body><nav>Home | About</nav><article><h1>How Rivers Form</h1>
<p>Rivers form when precipitation collects into channels and flows downhill toward the sea over long periods of time.</p>
<p>Over thousands of years, flowing water erodes rock and carves deep valleys through the surrounding landscape.</p>
<p>Tributaries join larger rivers, and the combined flow shapes floodplains, deltas and estuaries along the way.</p>
</article></body></html>`;

let server: Server;
let baseUrl: string;

beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url === '/article') return res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(ARTICLE_HTML);
    if (req.url === '/redirect') return res.writeHead(302, { Location: '/article' }).end();
    if (req.url === '/image') return res.writeHead(200, { 'Content-Type': 'image/png' }).end('png');
    if (req.url === '/huge') return res.writeHead(200, { 'Content-Type': 'text/plain' }).end('x'.repeat(5_000));
    res.writeHead(404).end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

const localFetcher = () => new HttpUrlFetcher({ timeoutMs: 2_000, maxBytes: 1_000_000, allowPrivateHosts: true });

describe('HttpUrlFetcher', () => {
  it('extracts readable article text and title, dropping scripts', async () => {
    const page = await localFetcher().fetchPage(`${baseUrl}/article`);
    expect(page.title).toBeTruthy();
    expect(page.text).toContain('Rivers form when precipitation collects');
    expect(page.text).not.toContain('tracking');
  });

  it('follows redirects', async () => {
    const page = await localFetcher().fetchPage(`${baseUrl}/redirect`);
    expect(page.finalUrl).toBe(`${baseUrl}/article`);
  });

  it('rejects unsupported content types', async () => {
    await expect(localFetcher().fetchPage(`${baseUrl}/image`)).rejects.toMatchObject({ code: 'UNSUPPORTED_CONTENT_TYPE' });
  });

  it('rejects HTTP errors', async () => {
    await expect(localFetcher().fetchPage(`${baseUrl}/missing`)).rejects.toMatchObject({ code: 'URL_FETCH_FAILED' });
  });

  it('enforces the size limit', async () => {
    const fetcher = new HttpUrlFetcher({ timeoutMs: 2_000, maxBytes: 1_000, allowPrivateHosts: true });
    await expect(fetcher.fetchPage(`${baseUrl}/huge`)).rejects.toMatchObject({ code: 'URL_CONTENT_TOO_LARGE' });
  });

  it.each(['http://127.0.0.1:1/', 'http://localhost:1/', 'http://[::1]:1/', 'http://169.254.169.254/latest/meta-data', 'http://10.0.0.5/'])(
    'blocks private / metadata address %s (SSRF guard)',
    async (url) => {
      const fetcher = new HttpUrlFetcher({ timeoutMs: 2_000, maxBytes: 1_000, allowPrivateHosts: false });
      await expect(fetcher.fetchPage(url)).rejects.toMatchObject({ code: 'URL_HOST_NOT_ALLOWED' });
    },
  );
});
