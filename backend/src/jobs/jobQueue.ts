import type { Logger } from '../logger.js';

interface Job {
  name: string;
  run: () => Promise<void>;
}

/**
 * Minimal in-process job queue with bounded concurrency. Keeps slow work (URL fetches, embedding calls)
 * off the request path. Durability comes from the database: unfinished items are re-enqueued on boot.
 */
export class JobQueue {
  private readonly waiting: Job[] = [];
  private active = 0;
  private idleWaiters: Array<() => void> = [];

  constructor(
    private readonly concurrency: number,
    private readonly logger: Logger,
  ) {}

  get stats() {
    return { active: this.active, waiting: this.waiting.length };
  }

  enqueue(name: string, run: () => Promise<void>): void {
    this.waiting.push({ name, run });
    this.drain();
  }

  /** Resolves once nothing is running or waiting. Used for graceful shutdown and in tests. */
  onIdle(): Promise<void> {
    if (this.isIdle()) return Promise.resolve();
    return new Promise((resolve) => this.idleWaiters.push(resolve));
  }

  private isIdle(): boolean {
    return this.active === 0 && this.waiting.length === 0;
  }

  private drain(): void {
    while (this.active < this.concurrency && this.waiting.length > 0) {
      const job = this.waiting.shift()!;
      this.active++;
      void this.execute(job);
    }
  }

  private async execute(job: Job): Promise<void> {
    const startedAt = performance.now();
    try {
      await job.run();
      this.logger.debug({ job: job.name, durationMs: Math.round(performance.now() - startedAt) }, 'job finished');
    } catch (error) {
      // Jobs are expected to handle their own failures; this is a last-resort safety net.
      this.logger.error({ err: error, job: job.name }, 'job crashed');
    } finally {
      this.active--;
      this.drain();
      if (this.isIdle()) {
        const waiters = this.idleWaiters;
        this.idleWaiters = [];
        waiters.forEach((resolve) => resolve());
      }
    }
  }
}
