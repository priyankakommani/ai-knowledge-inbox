import { Router } from 'express';
import type { JobQueue } from '../../jobs/jobQueue.js';
import type { InMemoryVectorIndex } from '../../vector/vectorIndex.js';

export function healthRouter(vectorIndex: InMemoryVectorIndex, queue: JobQueue): Router {
  const router = Router();

  router.get('/health', (_req, res) => {
    res.json({ status: 'ok', indexedChunks: vectorIndex.size, ingestionQueue: queue.stats });
  });

  return router;
}
