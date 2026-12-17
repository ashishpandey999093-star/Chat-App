export const endpoint = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

export async function api(path, { token, method = 'GET', body, binary = false, signal } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;

  const isJson = body && !(body instanceof FormData);
  if (isJson) headers['Content-Type'] = 'application/json';

  const response = await fetch(`${endpoint}/api${path}`, {
    method,
    signal,
    headers,
    body: isJson ? JSON.stringify(body) : body || undefined,
  });
  if (response.ok && binary) return response.blob();

  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = result?.message || result?.error || 'The request failed. Please try again.';
    const error = new Error(message);
    error.status = response.status;
    throw error;
  }

  return result?.success === true ? result.data : result;
}
