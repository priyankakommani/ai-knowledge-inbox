import OpenAI from 'openai';
import { AppError } from '../errors.js';
import type { ChatMessage, ChatProvider, EmbeddingProvider } from './types.js';

export interface OpenAIClientOptions {
  apiKey: string;
  baseURL?: string;
  timeoutMs: number;
}

/** Works with OpenAI and any OpenAI-compatible server (Ollama, vLLM, LM Studio, Azure-compatible proxies). */
export function createOpenAIClient({ apiKey, baseURL, timeoutMs }: OpenAIClientOptions): OpenAI {
  return new OpenAI({ apiKey, baseURL, timeout: timeoutMs, maxRetries: 2 });
}

// The embeddings endpoint accepts up to 2048 inputs; smaller batches keep each request well under token limits.
const EMBEDDING_BATCH_SIZE = 96;

export class OpenAIEmbeddingProvider implements EmbeddingProvider {
  constructor(
    private readonly client: OpenAI,
    readonly model: string,
  ) {}

  async embed(texts: string[]): Promise<Float32Array[]> {
    const vectors: Float32Array[] = [];
    for (let start = 0; start < texts.length; start += EMBEDDING_BATCH_SIZE) {
      const batch = texts.slice(start, start + EMBEDDING_BATCH_SIZE);
      try {
        const response = await this.client.embeddings.create({ model: this.model, input: batch });
        const ordered = [...response.data].sort((a, b) => a.index - b.index);
        for (const item of ordered) vectors.push(Float32Array.from(item.embedding));
      } catch (error) {
        throw toProviderError(error, 'embedding');
      }
    }
    return vectors;
  }
}

export class OpenAIChatProvider implements ChatProvider {
  constructor(
    private readonly client: OpenAI,
    readonly model: string,
  ) {}

  async complete(messages: ChatMessage[]): Promise<string> {
    try {
      const response = await this.client.chat.completions.create({
        model: this.model,
        messages,
        temperature: 0.2, // grounded Q&A: favour faithfulness over creativity
      });
      const content = response.choices[0]?.message?.content?.trim();
      if (!content) throw new AppError(502, 'AI_EMPTY_RESPONSE', 'The language model returned an empty answer');
      return content;
    } catch (error) {
      throw toProviderError(error, 'chat completion');
    }
  }
}

function toProviderError(error: unknown, operation: string): AppError {
  if (error instanceof AppError) return error;
  if (error instanceof OpenAI.APIError) {
    if (error.status === 401 || error.status === 403) {
      return new AppError(502, 'AI_PROVIDER_AUTH_FAILED', 'The AI provider rejected the API key. Check OPENAI_API_KEY.');
    }
    if (error.status === 429) {
      return new AppError(503, 'AI_PROVIDER_RATE_LIMITED', 'The AI provider is rate limiting requests. Try again shortly.');
    }
    if (error.status === 404 || error.status === 400) {
      return new AppError(502, 'AI_PROVIDER_REQUEST_REJECTED', `The AI provider rejected the ${operation} request: ${error.message}`);
    }
    if (error.status === undefined) {
      return new AppError(503, 'AI_PROVIDER_UNAVAILABLE', `Could not reach the AI provider for ${operation}.`);
    }
  }
  return new AppError(502, 'AI_PROVIDER_ERROR', `The AI provider failed during ${operation}.`);
}
