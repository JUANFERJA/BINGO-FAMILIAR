import type { ResponseDto } from './types'

export const API_BASE_URL =
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ??
  'https://apibingofamiliar.runasp.net'

   /* (import.meta.env.VITE_API_BASE_URL as string | undefined) ??
  'https://localhost:7289' */

async function request<T>(
  path: string,
  options?: RequestInit,
): Promise<ResponseDto<T>> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(localStorage.getItem('bingo-token')
        ? { Authorization: `Bearer ${localStorage.getItem('bingo-token')}` }
        : {}),
      ...options?.headers,
    },
  })

  const body = (await response.json()) as ResponseDto<T>
  return body
}

export const api = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, body: unknown) =>
    request<T>(path, { method: 'POST', body: JSON.stringify(body) }),
  put: <T>(path: string, body: unknown) =>
    request<T>(path, { method: 'PUT', body: JSON.stringify(body) }),
  delete: <T>(path: string, body: unknown) =>
    request<T>(path, { method: 'DELETE', body: JSON.stringify(body) }),
}
