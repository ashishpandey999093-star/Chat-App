export const endpoint = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

export async function api(path, { token, method = 'GET', body, binary = false, signal } = {}) {
  const multipart = body instanceof FormData;
  const response = await fetch(`${endpoint}/api${path}`, {
    method, signal,
    headers: { ...(token && { Authorization: `Bearer ${token}` }), ...(body && !multipart && { 'Content-Type': 'application/json' }) },
    body: body ? (multipart ? body : JSON.stringify(body)) : undefined,
  });
  if (response.ok && binary) return response.blob();
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(result.error || 'The request failed. Please try again.'), { status: response.status });
  return result;
}
