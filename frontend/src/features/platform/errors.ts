export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string) {
    super(message);
    this.name = "ApiError";
  }
}

export async function responseError(response: Response): Promise<ApiError> {
  const body = await response.json().catch(() => ({}));
  const message = Array.isArray(body.message) ? body.message.join(". ") : body.message;
  return new ApiError(response.status, typeof message === "string" ? message : `Request failed (${response.status}). Please try again.`, body.code);
}

export function errorMessage(error: unknown): string {
  return error instanceof ApiError ? error.message : "We could not reach the service. Please try again.";
}
