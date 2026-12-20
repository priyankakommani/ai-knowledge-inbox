import type { ChatMessage, ChatProvider, EmbeddingProvider } from '../src/ai/types.js';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { buildContainer, type ContainerOverrides } from '../src/container.js';
import { createLogger } from '../src/logger.js';
import type { FetchedPage, UrlFetcher } from '../src/services/urlFetcher.js';

/**
 * Deterministic bag-of-words embedder: hashes each word into a fixed-size vector. Texts sharing words
 * get high cosine similarity and unrelated texts score ~0, so retrieval behaves meaningfully offline.
 */
export class HashingEmbedder implements EmbeddingProvider {
  readonly model = 'test-hashing-embedder';
  private readonly dimensions = 512;

  async embed(texts: string[]): Promise<Float32Array[]> {
    return texts.map((text) => {
      const vector = new Float32Array(this.dimensions);
      for (const word of text.toLowerCase().match(/[a-z0-9]{3,}/g) ?? []) {
        let hash = 2166136261;
        for (const char of word) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
        vector[Math.abs(hash) % this.dimensions]! += 1;
      }
      return vector;
    });
  }
}

export class FakeChat implements ChatProvider {
  readonly model = 'test-chat';
  readonly calls: ChatMessage[][] = [];

  constructor(private readonly reply = 'Based on your notes, the answer is here [1].') {}

  async complete(messages: ChatMessage[]): Promise<string> {
    this.calls.push(messages);
    return this.reply;
  }
}

export class FakeUrlFetcher implements UrlFetcher {
  constructor(private readonly pages: Record<string, FetchedPage | Error>) {}

  async fetchPage(url: string): Promise<FetchedPage> {
    const page = this.pages[url];
    if (!page) throw new Error(`unexpected url ${url}`);
    if (page instanceof Error) throw page;
    return page;
  }
}

export function createTestApp(overrides: ContainerOverrides = {}) {
  const config = loadConfig({ OPENAI_API_KEY: 'test-key', DATABASE_PATH: ':memory:', LOG_LEVEL: 'silent', NODE_ENV: 'test' });
  const logger = createLogger('silent', false);
  const chat = (overrides.chat as FakeChat | undefined) ?? new FakeChat();
  const container = buildContainer(config, logger, {
    embedder: new HashingEmbedder(),
    urlFetcher: new FakeUrlFetcher({}),
    ...overrides,
    chat,
  });
  return { app: createApp(container, logger), container, chat };
}
