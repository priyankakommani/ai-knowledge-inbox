import { z } from 'zod';

export const MAX_NOTE_CHARS = 50_000;
export const MAX_URL_CHARS = 2_048;

const isHttpUrl = (value: string) => {
  try {
    const { protocol } = new URL(value);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
};

export const ingestRequestSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('note'),
    content: z
      .string()
      .trim()
      .min(1, 'Note content cannot be empty')
      .max(MAX_NOTE_CHARS, `Note content must be at most ${MAX_NOTE_CHARS} characters`),
    title: z.string().trim().min(1, 'Title cannot be empty').max(200, 'Title must be at most 200 characters').optional(),
  }),
  z.strictObject({
    type: z.literal('url'),
    url: z
      .string()
      .trim()
      .max(MAX_URL_CHARS, `URL must be at most ${MAX_URL_CHARS} characters`)
      .refine(isHttpUrl, 'Must be a valid http:// or https:// URL'),
  }),
]);

export const queryRequestSchema = z.strictObject({
  question: z
    .string()
    .trim()
    .min(3, 'Question must be at least 3 characters')
    .max(1_000, 'Question must be at most 1000 characters'),
  topK: z.number().int().min(1).max(20).optional(),
});

export const listItemsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});
