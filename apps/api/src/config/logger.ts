import { ConsoleLogger } from '@nestjs/common';

const LEVELS = ['fatal', 'error', 'warn', 'log', 'debug', 'verbose'] as const;

/**
 * The process logger (API and worker). Read from the environment directly:
 * it exists before the validated configuration does.
 */
export function createAppLogger(): ConsoleLogger {
  const json =
    (process.env.LOG_FORMAT ?? (process.env.NODE_ENV === 'production' ? 'json' : 'pretty')) ===
    'json';
  const level = (process.env.LOG_LEVEL ?? 'log') as (typeof LEVELS)[number];
  return new ConsoleLogger({
    json,
    colors: !json,
    logLevels: LEVELS.slice(0, Math.max(LEVELS.indexOf(level), 0) + 1),
  });
}
