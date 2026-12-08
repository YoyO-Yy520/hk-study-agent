const BASE = import.meta.env.VITE_API_URL || 'http://127.0.0.1:8000'

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`${BASE}${path}`, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  })
  if (!response.ok) {
    let detail = `HTTP ${response.status}`
    try {
      const data = await response.json()
      detail = data.detail || detail
    } catch {
      // ignore parse error
    }
    throw new Error(detail)
  }
  if (response.status === 204) return undefined as T
  return response.json() as Promise<T>
}

export const api = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: 'POST', body: JSON.stringify(body || {}) }),
  patch: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: 'PATCH', body: JSON.stringify(body || {}) }),
  put: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: 'PUT', body: JSON.stringify(body || {}) }),
  delete: <T>(path: string) => request<T>(path, { method: 'DELETE' }),
}

export async function uploadAssets(lectureId: number, files: File[], onProgress?: (percent: number) => void, role: 'normal' | 'reference' = 'normal') {
  const form = new FormData()
  files.forEach((file) => form.append('files', file))
  return new Promise<import('../types').Asset[]>((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', `${BASE}/api/lectures/${lectureId}/assets?role=${role}`)
    if (onProgress) {
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) {
          onProgress(Math.round((event.loaded / event.total) * 100))
        }
      }
    }
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(JSON.parse(xhr.responseText))
      } else {
        let message = `HTTP ${xhr.status}`
        try {
          message = JSON.parse(xhr.responseText).detail || message
        } catch {
          // ignore parse error
        }
        reject(new Error(message))
      }
    }
    xhr.onerror = () => reject(new Error('Network error'))
    xhr.send(form)
  })
}

export function assetFileUrl(assetId: number) {
  return `${BASE}/api/assets/${assetId}/file`
}

export function exportUrl(lectureId: number, format: 'pdf' | 'docx') {
  return `${BASE}/api/lectures/${lectureId}/export?format=${format}`
}

export function backupUrl() {
  return `${BASE}/api/backup`
}
