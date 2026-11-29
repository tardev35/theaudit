// Large-file upload with progress (fetch has no upload progress). Same error shape as api().
// Files above CHUNK bytes are sent in consecutive pieces (X-Upload-Offset / X-Upload-Last) so they pass proxies
// with a per-request body limit (Cloudflare: 100 MB); the server appends them and finalises on the last piece.
import { ApiError } from './api'

const STATUS_TEXT = { 401: 'กรุณาเข้าสู่ระบบ', 403: 'สิทธิ์ของคุณไม่สามารถทำรายการนี้ได้', 409: 'ลำดับการอัปโหลดไม่ตรง ลองใหม่', 413: 'ไฟล์ใหญ่เกินกำหนด', 502: 'ไม่สามารถติดต่อเซิร์ฟเวอร์ได้ (502)', 504: 'เซิร์ฟเวอร์ตอบสนองช้าเกินไป' }
const CHUNK = 48 * 1024 * 1024

function put(url, body, headers, onProgress, holder) {
  const xhr = new XMLHttpRequest()
  holder.xhr = xhr
  return new Promise((resolve, reject) => {
    xhr.open('PUT', url)
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v)
    xhr.setRequestHeader('Accept', 'application/json')
    xhr.upload.onprogress = (e) => {
      if (onProgress && e.lengthComputable) onProgress(e.loaded, e.total)
    }
    xhr.onload = () => {
      let data = null
      try {
        data = JSON.parse(xhr.responseText)
      } catch {
        /* non-JSON error body */
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve(data)
      else reject(new ApiError(xhr.status, data?.error || STATUS_TEXT[xhr.status] || `อัปโหลดไม่สำเร็จ (${xhr.status})`, data))
    }
    xhr.onerror = () => reject(new ApiError(0, 'อัปโหลดไม่สำเร็จ — การเชื่อมต่อถูกตัด'))
    xhr.onabort = () => reject(new ApiError(0, 'ยกเลิกการอัปโหลด'))
    xhr.send(body)
  })
}

/**
 * PUT `file` to `/api${path}`. onProgress(0..1). Resolves with the server's final JSON response.
 * The returned promise has `.abort()`.
 */
export function uploadFile(path, file, { onProgress, contentType } = {}) {
  const holder = { xhr: null, aborted: false }
  const url = `/api${path}${path.includes('?') ? '&' : '?'}filename=${encodeURIComponent(file.name || 'upload')}`
  const type = contentType || file.type || 'application/octet-stream'
  const p = (async () => {
    if (file.size <= CHUNK) return put(url, file, { 'Content-Type': type }, (l, t) => onProgress?.(l / t), holder)
    let offset = 0
    let last = null
    while (offset < file.size) {
      if (holder.aborted) throw new ApiError(0, 'ยกเลิกการอัปโหลด')
      const end = Math.min(file.size, offset + CHUNK)
      const isLast = end >= file.size
      last = await put(url, file.slice(offset, end), { 'Content-Type': type, 'X-Upload-Offset': String(offset), 'X-Upload-Last': isLast ? '1' : '0' }, (l) => onProgress?.((offset + l) / file.size), holder)
      offset = end
    }
    return last
  })()
  p.abort = () => {
    holder.aborted = true
    holder.xhr?.abort()
  }
  return p
}
