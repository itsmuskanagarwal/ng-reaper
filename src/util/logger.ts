import pc from 'picocolors';

export type LogLevel = 'silent' | 'info' | 'debug';

let level: LogLevel = 'info';

export function setLogLevel(newLevel: LogLevel): void {
  level = newLevel;
}

export const log = {
  info(message: string): void {
    if (level !== 'silent') console.error(message);
  },
  warn(message: string): void {
    if (level !== 'silent') console.error(pc.yellow(`warn: ${message}`));
  },
  error(message: string): void {
    console.error(pc.red(`error: ${message}`));
  },
  debug(message: string): void {
    if (level === 'debug') console.error(pc.dim(`debug: ${message}`));
  },
};

/** Error type for expected, user-facing failures (bad input, missing files…). */
export class ReaperError extends Error {
  constructor(
    message: string,
    /** Actionable hint printed under the error, e.g. "run with --project". */
    public readonly hint?: string,
  ) {
    super(message);
    this.name = 'ReaperError';
  }
}
