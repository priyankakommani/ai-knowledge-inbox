import { createApp } from './app.js';
import { ConfigError, loadConfig } from './config.js';
import { buildContainer } from './container.js';
import { createLogger } from './logger.js';

const SHUTDOWN_GRACE_MS = 10_000;

try {
  process.loadEnvFile(); // .env is optional; real environments inject variables directly
} catch {
  /* no .env file */
}

let config;
try {
  config = loadConfig();
} catch (error) {
  if (!(error instanceof ConfigError)) throw error;
  console.error(`${error.message}\n\nCopy backend/.env.example to backend/.env and fill it in.`);
  process.exit(1);
}

const logger = createLogger(config.LOG_LEVEL, config.NODE_ENV !== 'production');
const container = buildContainer(config, logger);
const app = createApp(container, logger);

const server = app.listen(config.PORT, () => {
  logger.info({ port: config.PORT, chatModel: config.CHAT_MODEL, embeddingModel: config.EMBEDDING_MODEL }, 'API listening');
  const resumed = container.ingestion.resumeUnfinished();
  if (resumed > 0) logger.info({ resumed }, 'resumed unfinished ingestion jobs');
});

async function shutdown(signal: string) {
  logger.info({ signal }, 'shutting down');
  server.close();
  // Let in-flight ingestion finish; anything cut off stays pending and is resumed on next boot.
  await Promise.race([container.queue.onIdle(), new Promise((resolve) => setTimeout(resolve, SHUTDOWN_GRACE_MS))]);
  container.close();
  process.exit(0);
}

process.once('SIGINT', () => void shutdown('SIGINT'));
process.once('SIGTERM', () => void shutdown('SIGTERM'));
