# AI Knowledge Inbox

Save short notes or URLs, then ask questions answered by a RAG pipeline over your own content. Every answer cites its sources.

**Stack:** Node 22 + Express 5 + TypeScript · SQLite (`node:sqlite`, no native build) · OpenAI or any OpenAI-compatible API · React 19 + Vite + Tailwind.

## Quick start

```bash
# Requires Node >= 22.13
npm run setup                               # installs root, backend, frontend
cp backend/.env.example backend/.env        # then set OPENAI_API_KEY
npm run dev                                 # API on :4000, UI on http://localhost:5173
```

Other commands: `npm test` (backend tests, no API key needed) · `npm run typecheck`.
To use **Google Gemini** instead, put the Gemini key in `OPENAI_API_KEY` and uncomment the Gemini block in `.env.example` (it uses Gemini's OpenAI-compatible endpoint). Any other OpenAI-compatible server also works (e.g. Ollama `http://localhost:11434/v1` with `EMBEDDING_MODEL=nomic-embed-text`, `CHAT_MODEL=llama3.1`).

## Architecture

```
React (hooks)  ──/api proxy──▶  Express routes ─▶ zod validation ─▶ services ─▶ repositories ─▶ SQLite
                                                                       │
POST /ingest ──▶ IngestionService.submit ──▶ item saved "pending" ──▶ 202 Accepted
                         │ (in-process JobQueue, bounded concurrency)
                         ▼
              fetch URL (SSRF-guarded) ─▶ Readability text ─▶ chunk ─▶ embed ─▶ [tx] chunks + "ready"
                                                                                └─▶ in-memory vector index
POST /query  ──▶ embed question ─▶ top-k cosine search ─▶ hydrate chunks ─▶ LLM (numbered context) ─▶ answer + cited sources
```

| Layer | Location | Responsibility |
|---|---|---|
| HTTP | `backend/src/http/` | Routes, zod schemas, serializers, request logging, error envelope |
| Services | `backend/src/services/` | Ingestion workflow, query/RAG workflow, chunker, URL fetcher |
| AI | `backend/src/ai/` | `EmbeddingProvider` / `ChatProvider` interfaces, OpenAI adapters, prompts |
| Data | `backend/src/repositories/`, `db/`, `vector/` | SQLite access, transactions, vector index |
| Wiring | `backend/src/container.ts` | The only place that builds concrete classes (tests swap in fakes here) |
| UI | `frontend/src/` | `useItems` (list + polling), `useAsk` (query + cancellation), small focused components |

## API

All responses are JSON. Success: `{ "data": ... }`. Errors: `{ "error": { "code", "message", "details"?, "requestId" } }`. Every response carries an `X-Request-Id` header that matches the server log line.

| Method | Path | Body / query | Success |
|---|---|---|---|
| `POST` | `/ingest` | `{ "type": "note", "content": "...", "title"?: "..." }` or `{ "type": "url", "url": "https://..." }` | `202` + item (`status: "pending"`), `Location: /items/:id` |
| `GET` | `/items` | `?limit=1..100&offset=0` | `200` `{ data: Item[], meta: { total, limit, offset } }` |
| `GET` | `/items/:id` | — | `200` item with full `content`, or `404` |
| `DELETE` | `/items/:id` | — | `204`, or `404` |
| `POST` | `/query` | `{ "question": "...", "topK"?: 1..20 }` | `200` `{ answer, sources[], meta }` |
| `GET` | `/health` | — | `200` index size + queue stats |

Item `status` goes `pending → processing → ready | failed`. A failed item stores a readable `error`, e.g. "example.com responded with HTTP 404".

Each source in a query result has `{ ref, itemId, chunkId, title, sourceType, sourceUrl, snippet, score, cited }`. `ref` is the `[n]` number used in the answer. `cited` says whether the model actually used it.

Status codes: `400` validation / bad JSON · `404` unknown item or route · `413` body too large · `415` non-JSON body · `502/503` AI provider failure (bad key, rate limit, outage) · `500` unexpected (generic message; details only in logs).

## Design decisions and tradeoffs

**Async ingestion.** URL fetches and embedding calls take seconds and can fail, so `POST /ingest` only stores the item and returns `202`. A bounded in-process queue does the work, and the UI polls while anything is still pending. The database is the durable record: on boot, items left `pending`/`processing` are put back in the queue. Chunks and the `ready` status are written in one transaction, so an item can never be "ready" with missing vectors.

**Chunking** (`services/chunker.ts`): sentence-aware greedy packing, about 800 characters (~200 tokens) per chunk, with ~120 characters of sentence overlap.
- Sentences are the smallest unit, so a chunk never cuts a thought in half.
- About 200 tokens is roughly one idea per chunk: precise enough to retrieve, but still carrying its own context.
- When a chunk is at least 60% full and a new paragraph starts, the chunk closes early, because paragraphs are the author's own topic breaks.
- Overlap keeps a fact that spans a boundary findable from either side.
- Sizes are counted in characters, not tokens. This avoids a tokenizer dependency and is accurate enough for English.

**Vector store**: SQLite stores the truth, and an in-memory index serves search.
- Embeddings are stored as `Float32` BLOBs next to their text, tagged with the embedding model, because vectors from different models can't be compared.
- At startup they load into an in-memory index of normalized vectors. Search is an exact dot-product scan.
- For a personal inbox (thousands to tens of thousands of chunks) that takes milliseconds, needs nothing extra to run, and gives exact results.

**Retrieval guardrails.**
- A `MIN_SCORE` cutoff drops weak matches. If nothing passes, the API says so and skips the LLM call, which saves cost and avoids an invented answer.
- The prompt makes the model cite `[n]`, stick to the sources, and treat source text as untrusted. That last point matters because pages are attacker-controlled (prompt injection).

**URL fetching is SSRF-guarded.** Only http(s) URLs are fetched. Every redirect hop is checked against loopback, private, link-local and cloud-metadata ranges. Each fetch has a timeout and a byte limit, and only HTML and plain text are accepted. Mozilla Readability pulls out the article text and drops navigation and boilerplate.

**Provider seam.** Services depend on `EmbeddingProvider` / `ChatProvider` interfaces, not on the OpenAI SDK. This is why the whole API test suite runs offline with a deterministic hashing embedder.

## What breaks at scale

- **Brute-force search** is O(n·d) per query, and every vector sits in memory (1M chunks × 1536 dims ≈ 6 GB). Fine up to about 100k chunks; past that it is too slow and too large.
- **In-process queue:** jobs stop if the process dies (they resume on boot, but nothing retries a failed job), and it can't spread across servers.
- **SQLite** has a single writer, and its in-memory index lives in one process, so there is no running more than one API instance.
- **Embedding throughput and rate limits:** a bulk import of large pages hits provider 429s. Embedding calls are batched, but there is no rate limiting or backoff across jobs.
- **Character-based chunking** gets token counts wrong for code and for non-Latin scripts. Pure vector search misses exact-keyword queries (names, IDs).
- **URL ingestion** gets nothing from JS-rendered pages (no headless browser), and DNS rebinding can get past the pre-fetch IP check (TOCTOU).

## What I'd change for production

1. **Vector search:** Postgres + `pgvector` (HNSW index), or a managed vector DB. Add hybrid search (BM25 + vectors) and a reranker for better relevance.
2. **Jobs:** a durable queue (BullMQ/Redis, SQS, or Postgres `SKIP LOCKED`) with retries, exponential backoff, dead-lettering and idempotency keys. Store a content hash so duplicate URLs/notes aren't re-embedded.
3. **Multi-tenancy:** auth, a `user_id` on every row, and per-user retrieval filters. Add rate limits per user and per IP.
4. **Ingestion quality:** token-based chunking, a headless browser for JS pages, PDF support, and an egress proxy that pins resolved IPs (closes the rebinding gap).
5. **Answer UX:** stream answers over SSE, track query cost and latency, and run an evaluation set (questions + expected sources) to tune chunk size, `TOP_K` and `MIN_SCORE`.
6. **Ops:** OpenTelemetry traces across fetch → embed → LLM, metrics on queue depth and failure rate, versioned DB migrations, CORS/helmet, and Docker images.

## Debuggability

- **Structured JSON logs** (pino): one line per request with method, URL, status, duration and request id, plus per-item ingestion logs (`itemId`, `chunkCount`, `durationMs`, failure cause) and per-query logs (`retrievedChunks`, `topScore`, `latencyMs`). Pretty-printed in development.
- **Request ids:** the `requestId` in any error response finds the matching server log line.
- **Config:** bad configuration fails at startup with every problem listed.

## Tests

`npm test` runs 42 tests: chunker behaviour, vector ranking, URL fetching against a local HTTP server (extraction, redirects, size and type limits, SSRF blocking), and full API flows (ingest → process → query, citations, deletion, validation, error envelopes). They use fake AI providers, so no API key or network is needed.
