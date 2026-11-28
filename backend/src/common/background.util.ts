import type { Logger } from '@nestjs/common';

/**
 * Runs a task without awaiting it, so the HTTP request responds right away
 * (e.g. sending an email on registration). A slow or blocked SMTP left
 * registration hanging for minutes. A failure only goes to the log, never
 * reaches the client.
 */
export function runInBackground(
  task: Promise<unknown>,
  logger: Logger,
  label: string,
): void {
  void task.catch((err: unknown) => {
    logger.error(
      `${label} failed: ${err instanceof Error ? err.message : String(err)}`,
    );
  });
}
