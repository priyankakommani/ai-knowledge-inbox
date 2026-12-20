import { Router } from 'express';
import type { QueryService } from '../../services/queryService.js';
import { queryRequestSchema } from '../schemas.js';
import { jsonBody, parseInput } from '../validation.js';

export function queryRouter(query: QueryService): Router {
  const router = Router();

  router.post('/query', async (req, res) => {
    const { question, topK } = parseInput(queryRequestSchema, jsonBody(req));
    res.json({ data: await query.answer(question, topK) });
  });

  return router;
}
