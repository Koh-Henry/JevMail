export type LogLevel = 'error' | 'warn' | 'info' | 'silent';
export type SafeLabel = string & { readonly __safeLabel: true };

/** Keeps only [A-Za-z0-9_.-], at most 40 characters, so mail text cannot reach the log. */
export function safeLabel(value: string): SafeLabel {
  return value.replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 40) as SafeLabel;
}

export interface Logger {
  event(
    level: Exclude<LogLevel, 'silent'>,
    name: string,
    fields?: Record<string, number | boolean | null | SafeLabel>,
  ): void;
}

const RANK: Record<LogLevel, number> = { silent: 0, error: 1, warn: 2, info: 3 };

export function createLogger(
  level: LogLevel,
  write: (line: string) => void = (line) => {
    process.stderr.write(line);
  },
): Logger {
  return {
    event(eventLevel, name, fields) {
      if (RANK[eventLevel] > RANK[level]) return;
      write(
        `${JSON.stringify({ level: eventLevel, event: name, time: new Date().toISOString(), ...fields })}\n`,
      );
    },
  };
}
