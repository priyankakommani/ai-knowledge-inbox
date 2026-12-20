import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { AppError } from '../src/errors.js';
import { NO_MATCH_ANSWER } from '../src/services/queryService.js';
import { FakeChat, FakeUrlFetcher, createTestApp } from './helpers.js';

let close: (() => void) | undefined;
afterEach(() => close?.());

function setup(...args: Parameters<typeof createTestApp>) {
  const ctx = createTestApp(...args);
  close = ctx.container.close;
  return ctx;
}

const NOTE = {
  type: 'note',
  title: 'Sourdough starter',
  content: 'Feed the sourdough starter twice a day with equal parts flour and water. Keep it at room temperature.',
};

describe('POST /ingest', () => {
  it('accepts a note with 202 and processes it in the background', async () => {
    const { app, container } = setup();

    const res = await request(app).post('/ingest').send(NOTE).expect(202);
    expect(res.body.data).toMatchObject({ sourceType: 'note', title: 'Sourdough starter', status: 'pending' });
    expect(res.headers.location).toBe(`/items/${res.body.data.id}`);

    await container.queue.onIdle();
    const detail = await request(app).get(`/items/${res.body.data.id}`).expect(200);
    expect(detail.body.data).toMatchObject({ status: 'ready', chunkCount: 1, error: null });
    expect(detail.body.data.content).toContain('equal parts flour and water');
  });

  it('derives a title from the first line when none is given', async () => {
    const { app } = setup();
    const res = await request(app).post('/ingest').send({ type: 'note', content: 'Meeting notes\nDiscussed roadmap' }).expect(202);
    expect(res.body.data.title).toBe('Meeting notes');
  });

  it('fetches URL content server-side and uses the page title', async () => {
    const urlFetcher = new FakeUrlFetcher({
      'https://example.com/tea': { title: 'Brewing Green Tea', text: 'Brew green tea at 80 degrees for two minutes.', finalUrl: 'https://example.com/tea' },
    });
    const { app, container } = setup({ urlFetcher });

    const res = await request(app).post('/ingest').send({ type: 'url', url: 'https://example.com/tea' }).expect(202);
    expect(res.body.data).toMatchObject({ sourceType: 'url', title: 'example.com', sourceUrl: 'https://example.com/tea' });

    await container.queue.onIdle();
    const detail = await request(app).get(`/items/${res.body.data.id}`).expect(200);
    expect(detail.body.data).toMatchObject({ status: 'ready', title: 'Brewing Green Tea' });
  });

  it('marks the item failed with a readable reason when the fetch fails', async () => {
    const urlFetcher = new FakeUrlFetcher({
      'https://down.example.com/': new AppError(502, 'URL_FETCH_FAILED', 'down.example.com responded with HTTP 503'),
    });
    const { app, container } = setup({ urlFetcher });

    const res = await request(app).post('/ingest').send({ type: 'url', url: 'https://down.example.com/' }).expect(202);
    await container.queue.onIdle();

    const detail = await request(app).get(`/items/${res.body.data.id}`).expect(200);
    expect(detail.body.data).toMatchObject({ status: 'failed', error: 'down.example.com responded with HTTP 503' });
  });

  it.each([
    ['missing type', { content: 'hi' }],
    ['unknown type', { type: 'pdf', content: 'hi' }],
    ['empty note', { type: 'note', content: '   ' }],
    ['non-http url', { type: 'url', url: 'ftp://example.com/file' }],
    ['malformed url', { type: 'url', url: 'not a url' }],
    ['unknown field', { type: 'note', content: 'hi', tags: ['x'] }],
  ])('rejects %s with 400 VALIDATION_ERROR', async (_label, body) => {
    const { app } = setup();
    const res = await request(app).post('/ingest').send(body).expect(400);
    expect(res.body.error).toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(res.body.error.details.length).toBeGreaterThan(0);
    expect(res.body.error.requestId).toBeTruthy();
  });

  it('rejects malformed JSON with 400 INVALID_JSON', async () => {
    const { app } = setup();
    const res = await request(app).post('/ingest').set('Content-Type', 'application/json').send('{"type":').expect(400);
    expect(res.body.error.code).toBe('INVALID_JSON');
  });

  it('rejects non-JSON bodies with 415', async () => {
    const { app } = setup();
    const res = await request(app).post('/ingest').set('Content-Type', 'text/plain').send('hello').expect(415);
    expect(res.body.error.code).toBe('UNSUPPORTED_MEDIA_TYPE');
  });
});

describe('GET /items', () => {
  it('lists items newest first with pagination metadata', async () => {
    const { app } = setup();
    await request(app).post('/ingest').send({ type: 'note', content: 'first' });
    await request(app).post('/ingest').send({ type: 'note', content: 'second' });

    const res = await request(app).get('/items?limit=1').expect(200);
    expect(res.body.meta).toEqual({ total: 2, limit: 1, offset: 0 });
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0].title).toBe('second');
    expect(res.headers['x-request-id']).toBeTruthy();
  });

  it('rejects an invalid limit', async () => {
    const { app } = setup();
    await request(app).get('/items?limit=0').expect(400);
  });

  it('returns 404 for an unknown item', async () => {
    const { app } = setup();
    const res = await request(app).get('/items/does-not-exist').expect(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });
});

describe('POST /query', () => {
  it('answers from the most relevant chunks and reports which sources were cited', async () => {
    const { app, container, chat } = setup();
    await request(app).post('/ingest').send(NOTE);
    await request(app).post('/ingest').send({ type: 'note', content: 'The quarterly marketing budget review is on Friday.' });
    await container.queue.onIdle();

    const res = await request(app).post('/query').send({ question: 'How often should I feed the sourdough starter?' }).expect(200);

    const { answer, sources, meta } = res.body.data;
    expect(answer).toContain('[1]');
    expect(sources[0]).toMatchObject({ ref: 1, title: 'Sourdough starter', sourceType: 'note', cited: true });
    expect(sources[0].snippet).toContain('twice a day');
    expect(sources.every((s: { title: string }) => s.title !== 'The quarterly marketing budget review is on Friday.')).toBe(true);
    expect(meta).toMatchObject({ retrievedChunks: sources.length, chatModel: 'test-chat' });

    // The prompt sent to the LLM carries the numbered context and the question.
    const userPrompt = chat.calls[0]!.at(-1)!.content;
    expect(userPrompt).toContain('[1] Sourdough starter');
    expect(userPrompt).toContain('Question: How often should I feed the sourdough starter?');
  });

  it('does not call the LLM when nothing relevant is saved', async () => {
    const chat = new FakeChat();
    const { app, container } = setup({ chat });
    await request(app).post('/ingest').send(NOTE);
    await container.queue.onIdle();

    const res = await request(app).post('/query').send({ question: 'Who won the football match?' }).expect(200);
    expect(res.body.data).toMatchObject({ answer: NO_MATCH_ANSWER, sources: [] });
    expect(chat.calls).toHaveLength(0);
  });

  it('stops returning an item once it is deleted', async () => {
    const { app, container } = setup();
    const created = await request(app).post('/ingest').send(NOTE);
    await container.queue.onIdle();

    await request(app).delete(`/items/${created.body.data.id}`).expect(204);
    await request(app).delete(`/items/${created.body.data.id}`).expect(404);

    const res = await request(app).post('/query').send({ question: 'How often should I feed the sourdough starter?' }).expect(200);
    expect(res.body.data.sources).toEqual([]);
  });

  it('validates the question', async () => {
    const { app } = setup();
    const res = await request(app).post('/query').send({ question: 'a' }).expect(400);
    expect(res.body.error.details[0]).toMatchObject({ path: 'question' });
  });
});

describe('unknown routes', () => {
  it('return a JSON 404', async () => {
    const { app } = setup();
    const res = await request(app).get('/nope').expect(404);
    expect(res.body.error.code).toBe('ROUTE_NOT_FOUND');
  });
});
