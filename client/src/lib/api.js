// Thin fetch wrapper for the Central Audit API (see docs/API.md).
// - Always sends the session cookie.
// - Throws ApiError with the server's Thai `{ error }` message.
// - Calls the registered 401 handler so the app can show the login page.

export class ApiError extends Error {
  constructor(status, message, data) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.data = data
  }
}

let unauthorizedHandler = null
export function onUnauthorized(fn) {
  unauthorizedHandler = fn
}

const STATUS_TEXT = {
  400: 'ข้อมูลที่ส่งไม่ถูกต้อง',
  401: 'กรุณาเข้าสู่ระบบ',
  403: 'สิทธิ์ของคุณไม่สามารถทำรายการนี้ได้',
  404: 'ไม่พบข้อมูลที่ต้องการ',
  413: 'ไฟล์มีขนาดใหญ่เกินกำหนด',
  500: 'เกิดข้อผิดพลาดที่เซิร์ฟเวอร์',
  502: 'ไม่สามารถติดต่อเซิร์ฟเวอร์ได้ (502)',
  503: 'เซิร์ฟเวอร์ไม่พร้อมให้บริการชั่วคราว',
  504: 'เซิร์ฟเวอร์ตอบสนองช้าเกินไป',
}

export async function api(path, { method = 'GET', body, headers = {}, signal, raw = false } = {}) {
  const init = { method, credentials: 'same-origin', headers: { Accept: 'application/json', ...headers }, signal }
  if (body !== undefined) {
    if (raw) {
      init.body = body
      if (!init.headers['Content-Type']) init.headers['Content-Type'] = 'application/octet-stream'
    } else {
      init.body = JSON.stringify(body)
      init.headers['Content-Type'] = 'application/json'
    }
  }

  let res
  try {
    res = await fetch('/api' + path, init)
  } catch (err) {
    if (err?.name === 'AbortError') throw err
    throw new ApiError(0, 'ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้ กรุณาตรวจสอบการเชื่อมต่อ')
  }

  const type = res.headers.get('content-type') || ''
  let data = null
  if (type.includes('application/json')) data = await res.json().catch(() => null)
  else if (res.status !== 204) data = await res.text().catch(() => null)

  if (!res.ok) {
    if (res.status === 401 && unauthorizedHandler && !path.startsWith('/auth/')) unauthorizedHandler()
    const message =
      (data && typeof data === 'object' && data.error) ||
      STATUS_TEXT[res.status] ||
      `เกิดข้อผิดพลาด (${res.status})`
    throw new ApiError(res.status, message, data)
  }
  return data
}

/** Build a query string, skipping empty values. Returns '' or '?a=b'. */
export function qs(params) {
  const sp = new URLSearchParams()
  for (const [k, v] of Object.entries(params || {})) {
    if (v === undefined || v === null || v === '' || v === false) continue
    if (Array.isArray(v)) {
      if (v.length) sp.set(k, v.join(','))
    } else sp.set(k, v === true ? '1' : String(v))
  }
  const s = sp.toString()
  return s ? '?' + s : ''
}

export const apiUrl = (path) => '/api' + path
