import { ConsoleLogger, Injectable } from '@nestjs/common';

const SENSITIVE_KEY_PATTERN =
  /(password|passphrase|authorization|token|secret|pin|cookie|credential|api[-_]?key|database[-_]?url|connection[-_]?string|access[-_]?key|secret[-_]?key)/i;

export function redactSensitive(value: unknown, depth = 0): unknown {
  if (depth > 6 || value === null || value === undefined) {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((item) => redactSensitive(item, depth + 1));
  }

  if (value instanceof Error) {
    return {
      name: value.name,
      message: value.message,
    };
  }

  if (typeof value === 'object') {
    const output: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      output[key] = SENSITIVE_KEY_PATTERN.test(key)
        ? '[REDACTED]'
        : redactSensitive(entry, depth + 1);
    }
    return output;
  }

  return value;
}

@Injectable()
export class AppLogger extends ConsoleLogger {
  constructor(context = 'CahayaMaspulAPI') {
    super(context, {
      json: true,
      timestamp: true,
    });
  }

  override log(message: unknown, ...optionalParams: unknown[]): void {
    super.log(redactSensitive(message), ...optionalParams);
  }

  override error(message: unknown, ...optionalParams: unknown[]): void {
    super.error(redactSensitive(message), ...optionalParams);
  }

  override warn(message: unknown, ...optionalParams: unknown[]): void {
    super.warn(redactSensitive(message), ...optionalParams);
  }

  override debug(message: unknown, ...optionalParams: unknown[]): void {
    super.debug(redactSensitive(message), ...optionalParams);
  }

  override verbose(message: unknown, ...optionalParams: unknown[]): void {
    super.verbose(redactSensitive(message), ...optionalParams);
  }
}
