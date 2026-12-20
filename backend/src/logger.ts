import { pino, type Logger } from 'pino';

export type { Logger };

/** JSON logs in production (machine-parseable); pretty, colourised logs during local development. */
export function createLogger(level: string, pretty: boolean): Logger {
  return pino({
    level,
    base: { service: 'knowledge-inbox-api' },
    redact: ['req.headers.authorization', 'req.headers.cookie'],
    transport: pretty
      ? { target: 'pino-pretty', options: { colorize: true, translateTime: 'SYS:HH:MM:ss', ignore: 'pid,hostname,service' } }
      : undefined,
  });
}
