export interface PgErrorDetails {
  code?: string;
  constraint?: string;
  detail?: string;
}

export function extractPgError(error: unknown): PgErrorDetails {
  if (!error || typeof error !== 'object') {
    return {};
  }

  const candidate =
    'cause' in error && error.cause && typeof error.cause === 'object'
      ? (error.cause as Record<string, unknown>)
      : (error as Record<string, unknown>);

  return {
    code: typeof candidate.code === 'string' ? candidate.code : undefined,
    constraint: typeof candidate.constraint === 'string' ? candidate.constraint : undefined,
    detail: typeof candidate.detail === 'string' ? candidate.detail : undefined,
  };
}
