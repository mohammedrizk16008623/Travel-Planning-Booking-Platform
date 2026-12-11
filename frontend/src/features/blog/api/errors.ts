/**
 * An error response from the backend. NestJS sends
 * { statusCode, message, error } where message is a string, or an array of
 * strings for validation errors.
 */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly messages: string[],
  ) {
    super(messages[0] ?? `Request failed (${status})`);
    this.name = "ApiError";
  }

  get isUnauthorized() {
    return this.status === 401;
  }

  get isForbidden() {
    return this.status === 403;
  }

  get isNotFound() {
    return this.status === 404;
  }
}

export async function toApiError(response: Response): Promise<ApiError> {
  let messages: string[] = [];
  try {
    const body = (await response.json()) as { message?: unknown };
    if (Array.isArray(body.message)) {
      messages = body.message.filter((m): m is string => typeof m === "string");
    } else if (typeof body.message === "string") {
      messages = [body.message];
    }
  } catch {
    // Not JSON (e.g. a proxy error page): fall back to a generic message.
  }
  if (messages.length === 0) {
    messages = [defaultMessage(response.status)];
  }
  return new ApiError(response.status, messages);
}

function defaultMessage(status: number): string {
  if (status === 401) return "Please log in to continue.";
  if (status === 403) return "You are not allowed to do this.";
  if (status === 404) return "This could not be found.";
  if (status === 413) return "The file is too large.";
  if (status >= 500) return "Something went wrong on our side. Please try again.";
  return "The request could not be completed.";
}

/** Runs a request and returns its data or its error, without throwing. */
export async function settle<T>(
  request: Promise<T>,
): Promise<{ ok: true; data: T } | { ok: false; error: unknown }> {
  try {
    return { ok: true, data: await request };
  } catch (error) {
    return { ok: false, error };
  }
}

/** A message that is safe to show to the user for any thrown value. */
export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return "Could not reach the server. Check your connection and try again.";
}
