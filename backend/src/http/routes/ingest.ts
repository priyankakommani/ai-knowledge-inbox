import { Router } from 'express';
import type { IngestionService } from '../../services/ingestionService.js';
import { ingestRequestSchema } from '../schemas.js';
import { toItemSummary } from '../serializers.js';
import { jsonBody, parseInput } from '../validation.js';

export function ingestRouter(ingestion: IngestionService): Router {
  const router = Router();

  // 202 Accepted: the item is stored now and processed in the background; poll GET /items/:id for status.
  router.post('/ingest', (req, res) => {
    const input = parseInput(ingestRequestSchema, jsonBody(req));
    const item = ingestion.submit(input);
    res.status(202).location(`/items/${item.id}`).json({ data: toItemSummary(item) });
  });

  return router;
}
