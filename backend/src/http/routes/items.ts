import { Router } from 'express';
import { notFound } from '../../errors.js';
import type { ItemRepository } from '../../repositories/itemRepository.js';
import type { IngestionService } from '../../services/ingestionService.js';
import { listItemsQuerySchema } from '../schemas.js';
import { toItemDetail, toItemSummary } from '../serializers.js';
import { parseInput } from '../validation.js';

export function itemsRouter(items: ItemRepository, ingestion: IngestionService): Router {
  const router = Router();

  router.get('/items', (req, res) => {
    const { limit, offset } = parseInput(listItemsQuerySchema, req.query);
    res.json({
      data: items.list(limit, offset).map(toItemSummary),
      meta: { total: items.count(), limit, offset },
    });
  });

  router.get('/items/:id', (req, res) => {
    const item = items.findById(req.params.id);
    if (!item) throw notFound('Item');
    res.json({ data: toItemDetail(item) });
  });

  router.delete('/items/:id', (req, res) => {
    ingestion.delete(req.params.id);
    res.status(204).end();
  });

  return router;
}
