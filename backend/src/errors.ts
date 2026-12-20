export interface ErrorDetail {
  path: string;
  message: string;
}

/**
 * An error that is safe to show to the client. `status` is the HTTP status, `code` is a stable
 * machine-readable identifier the frontend can branch on, `message` is human readable.
 */
export class AppError extends Error {
  override name = 'AppError';

  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: ErrorDetail[],
  ) {
    super(message);
  }
}

export const notFound = (resource: string) => new AppError(404, 'NOT_FOUND', `${resource} not found`);
