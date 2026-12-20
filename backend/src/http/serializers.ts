import type { Item } from '../repositories/itemRepository.js';

const PREVIEW_CHARS = 240;

/** List view: everything except the (potentially large) full text. */
export function toItemSummary(item: Item) {
  const text = item.content ?? item.rawInput;
  return {
    id: item.id,
    sourceType: item.sourceType,
    title: item.title,
    sourceUrl: item.sourceUrl,
    status: item.status,
    error: item.error,
    chunkCount: item.chunkCount,
    preview: text.length > PREVIEW_CHARS ? `${text.slice(0, PREVIEW_CHARS).trimEnd()}…` : text,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
}

export function toItemDetail(item: Item) {
  return { ...toItemSummary(item), rawInput: item.rawInput, content: item.content };
}
