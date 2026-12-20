import type { ErrorRequestHandler, RequestHandler } from 'express';
import { AppError } from '../../errors.js';

export const notFoundHandler: RequestHandler = (req) => {
  throw new AppError(404, 'ROUTE_NOT_FOUND', `No route for ${req.method} ${req.path}`);
};

/**
 * Single place that turns any thrown error into the uniform error envelope:
 *   { "error": { "code", "message", "details"?, "requestId" } }
 * Unknown errors become a generic 500 — internals are logged, never leaked to the client.
 */
export const errorHandler: ErrorRequestHandler = (error, req, res, _next) => {
  const appError = toAppError(error);
  if (appError.status >= 500) req.log.error({ err: error, code: appError.code }, appError.message);
  else req.log.warn({ code: appError.code, details: appError.details }, appError.message);

  res.status(appError.status).json({
    error: {
      code: appError.code,
      message: appError.message,
      ...(appError.details && { details: appError.details }),
      requestId: req.id,
    },
  });
};

function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  // Errors raised by express.json() carry a `type` field.
  const type = (error as { type?: string } | null)?.type;
  if (type === 'entity.parse.failed') return new AppError(400, 'INVALID_JSON', 'Request body is not valid JSON');
  if (type === 'entity.too.large') return new AppError(413, 'PAYLOAD_TOO_LARGE', 'Request body is too large');
  return new AppError(500, 'INTERNAL_ERROR', 'Something went wrong on our side. Quote the request id when reporting this.');
}
