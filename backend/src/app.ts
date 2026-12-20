import express, { type Express } from 'express';
import type { Container } from './container.js';
import type { Logger } from './logger.js';
import { errorHandler, notFoundHandler } from './http/middleware/errorHandler.js';
import { requestLogger } from './http/middleware/requestLogger.js';
import { healthRouter } from './http/routes/health.js';
import { ingestRouter } from './http/routes/ingest.js';
import { itemsRouter } from './http/routes/items.js';
import { queryRouter } from './http/routes/query.js';

type AppDeps = Pick<Container, 'items' | 'ingestion' | 'query' | 'vectorIndex' | 'queue'>;

/** Builds the HTTP app from already-constructed services; holds no state of its own. */
export function createApp(deps: AppDeps, logger: Logger): Express {
  const app = express();
  app.disable('x-powered-by');

  app.use(requestLogger(logger));
  app.use(express.json({ limit: '256kb' }));

  app.use(healthRouter(deps.vectorIndex, deps.queue));
  app.use(ingestRouter(deps.ingestion));
  app.use(itemsRouter(deps.items, deps.ingestion));
  app.use(queryRouter(deps.query));

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
