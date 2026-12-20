import { z } from 'zod';

const booleanFlag = z
  .enum(['true', 'false'])
  .default('false')
  .transform((value) => value === 'true');

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
    DATABASE_PATH: z.string().min(1).default('./data/inbox.db'),

    OPENAI_API_KEY: z.string({ error: 'OPENAI_API_KEY is required' }).min(1, 'OPENAI_API_KEY is required'),
    OPENAI_BASE_URL: z.string().url().optional(),
    EMBEDDING_MODEL: z.string().min(1).default('text-embedding-3-small'),
    CHAT_MODEL: z.string().min(1).default('gpt-4o-mini'),
    AI_TIMEOUT_MS: z.coerce.number().int().positive().default(30_000),

    CHUNK_SIZE: z.coerce.number().int().min(200).max(4000).default(800),
    CHUNK_OVERLAP: z.coerce.number().int().min(0).default(120),
    TOP_K: z.coerce.number().int().min(1).max(20).default(5),
    MIN_SCORE: z.coerce.number().min(-1).max(1).default(0.2),

    INGEST_CONCURRENCY: z.coerce.number().int().min(1).max(16).default(2),
    URL_FETCH_TIMEOUT_MS: z.coerce.number().int().positive().default(10_000),
    URL_MAX_BYTES: z.coerce.number().int().positive().default(2_000_000),
    ALLOW_PRIVATE_URLS: booleanFlag,
  })
  .refine((env) => env.CHUNK_OVERLAP < env.CHUNK_SIZE, {
    message: 'CHUNK_OVERLAP must be smaller than CHUNK_SIZE',
    path: ['CHUNK_OVERLAP'],
  });

export type Config = z.infer<typeof envSchema>;

export class ConfigError extends Error {
  override name = 'ConfigError';
}

/** Parses and validates environment variables once, at startup. Fails fast with every problem listed. */
export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const result = envSchema.safeParse(env);
  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `  - ${issue.path.map(String).join('.') || 'env'}: ${issue.message}`)
      .join('\n');
    throw new ConfigError(`Invalid configuration:\n${problems}`);
  }
  return result.data;
}
