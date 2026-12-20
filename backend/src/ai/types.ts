/** Provider seams: services depend on these, never on a vendor SDK, so models are swappable and testable. */

export interface EmbeddingProvider {
  readonly model: string;
  /** Returns one vector per input, in input order. */
  embed(texts: string[]): Promise<Float32Array[]>;
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ChatProvider {
  readonly model: string;
  complete(messages: ChatMessage[]): Promise<string>;
}
