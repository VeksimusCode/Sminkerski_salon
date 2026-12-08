export class RequestError extends Error {
  status: number;
  details: Record<string, unknown>;
  fields: Record<string, string>;
  constructor(message: string, status: number, details: Record<string, unknown> = {}, fields: Record<string, string> = {}) {
    super(message);
    this.status = status;
    this.details = details;
    this.fields = fields;
  }
}
export async function request<T>(path: string, options?: RequestInit): Promise<T> {
  try {
    const response = await fetch(path, { cache: 'no-store', ...options });
    const result = await response.json();
    if (!response.ok) throw new RequestError(result.message, response.status, result.details, result.fields);
    return result as T;
  } catch (error) {
    if (error instanceof RequestError || (error instanceof Error && error.name === 'AbortError')) throw error;
    throw new RequestError('Veza nije dostupna. Pokušajte ponovo.', 0);
  }
}
export const post = <T>(path: string, body: unknown) => request<T>(path, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});
export function startDemo(renew = false) {
  const start = () => post<{ today: string }>('/api/demo', { renew });
  return typeof navigator !== 'undefined' && navigator.locks
    ? navigator.locks.request('avelune-demo', start) : start();
}
