import { ApiError } from '@/api/errors'

const DEFAULT_BASE_URL = 'http://localhost:3000/api/v1'
const DEFAULT_TIMEOUT_MS = 15_000

const AUTH_NO_REFRESH_PATHS = new Set(['/auth/login', '/auth/refresh', '/auth/logout'])

export function resolveDefaultBaseUrl() {
  const configured =
    typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_BASE_URL
      ? String(import.meta.env.VITE_API_BASE_URL).trim()
      : ''
  const raw = configured || DEFAULT_BASE_URL
  return raw.replace(/\/+$/, '')
}

function buildUrl(baseUrl, path, query) {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`
  const full = `${baseUrl}${normalizedPath}`

  if (!query || typeof query !== 'object') return full

  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue
    params.append(key, String(value))
  }
  const qs = params.toString()
  return qs ? `${full}?${qs}` : full
}

async function parseJsonSafe(response) {
  const contentType = response.headers?.get?.('content-type') || ''
  if (!contentType.includes('application/json') && !contentType.includes('+json')) {
    const text = await response.text().catch(() => '')
    if (!text) return null
    try {
      return JSON.parse(text)
    } catch {
      return null
    }
  }
  try {
    return await response.json()
  } catch {
    return null
  }
}

/**
 * Creates a centralized Fetch HTTP client with:
 * - Base URL from environment variable
 * - `credentials: 'include'` for HttpOnly refresh token cookie (`cm_refresh_token`)
 * - In-memory Bearer access token (never stored in LocalStorage)
 * - Automatic single-flight refresh on 401 (prevents refresh storms)
 * - Single retry after successful refresh, zero infinite loops
 * - Request timeout via AbortController & normalized ApiError
 */
export function createHttpClient({
  baseUrl = resolveDefaultBaseUrl(),
  timeoutMs = DEFAULT_TIMEOUT_MS,
  fetchImpl = (...args) => globalThis.fetch(...args),
} = {}) {
  const normalizedBaseUrl = String(baseUrl || resolveDefaultBaseUrl()).replace(/\/+$/, '')
  let accessToken = null
  let refreshPromise = null
  let onTokenRefreshed = null
  let onSessionExpired = null

  function setAccessToken(token) {
    accessToken = typeof token === 'string' && token.trim() ? token.trim() : null
  }

  function getAccessToken() {
    return accessToken
  }

  function clearAccessToken() {
    accessToken = null
  }

  function setAuthHandlers({ onRefreshed, onExpired } = {}) {
    onTokenRefreshed = typeof onRefreshed === 'function' ? onRefreshed : null
    onSessionExpired = typeof onExpired === 'function' ? onExpired : null
  }

  async function executeRawFetch(url, options, timeout) {
    const controller = new AbortController()
    const timer =
      timeout > 0
        ? setTimeout(() => {
            controller.abort()
          }, timeout)
        : null

    try {
      const response = await fetchImpl(url, {
        ...options,
        signal: controller.signal,
      })
      return response
    } catch (err) {
      if (err?.name === 'AbortError') {
        throw new ApiError({
          status: 0,
          code: 'TIMEOUT',
          message: 'Permintaan ke server melebihi batas waktu.',
          isTimeout: true,
          cause: err,
        })
      }
      throw new ApiError({
        status: 0,
        code: 'NETWORK_ERROR',
        message: 'Tidak dapat terhubung ke server.',
        isNetworkError: true,
        cause: err,
      })
    } finally {
      if (timer !== null) clearTimeout(timer)
    }
  }

  function buildErrorFromResponse(response, payload) {
    const errObj = payload?.error ?? {}
    return new ApiError({
      status: response.status,
      code:
        errObj.code ||
        (response.status === 401
          ? 'UNAUTHORIZED'
          : response.status === 403
            ? 'FORBIDDEN_ROLE'
            : response.status === 404
              ? 'RESOURCE_NOT_FOUND'
              : 'HTTP_ERROR'),
      message: errObj.message || response.statusText || 'Permintaan gagal diproses.',
      details: errObj.details ?? null,
      requestId: errObj.requestId ?? response.headers?.get?.('x-request-id') ?? null,
      timestamp: errObj.timestamp ?? null,
    })
  }

  async function refreshSessionSingleFlight() {
    if (refreshPromise) return refreshPromise

    refreshPromise = (async () => {
      const url = buildUrl(normalizedBaseUrl, '/auth/refresh')
      const response = await executeRawFetch(
        url,
        {
          method: 'POST',
          credentials: 'include',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({}),
        },
        timeoutMs,
      )

      const payload = await parseJsonSafe(response)
      if (!response.ok || !payload?.data?.accessToken) {
        clearAccessToken()
        if (onSessionExpired) onSessionExpired()
        throw buildErrorFromResponse(response, payload)
      }

      setAccessToken(payload.data.accessToken)
      if (onTokenRefreshed) onTokenRefreshed(payload.data)
      return payload.data
    })()

    try {
      return await refreshPromise
    } finally {
      refreshPromise = null
    }
  }

  async function request(path, options = {}) {
    const {
      method = 'GET',
      query,
      body,
      headers: customHeaders = {},
      idempotencyKey,
      skipAuth = false,
      skipRefresh = false,
      timeout = timeoutMs,
      _retried = false,
    } = options

    const normalizedPath = path.startsWith('/') ? path : `/${path}`
    const url = buildUrl(normalizedBaseUrl, normalizedPath, query)

    const headers = {
      Accept: 'application/json',
      ...customHeaders,
    }

    if (idempotencyKey) {
      headers['Idempotency-Key'] = idempotencyKey
    }

    if (!skipAuth && accessToken && !headers.Authorization) {
      headers.Authorization = `Bearer ${accessToken}`
    }

    let requestBody
    const isFormData = typeof FormData !== 'undefined' && body instanceof FormData
    if (body !== undefined && body !== null) {
      if (isFormData) {
        // Let the browser set multipart/form-data boundary automatically
        delete headers['Content-Type']
        requestBody = body
      } else {
        if (!headers['Content-Type']) {
          headers['Content-Type'] = 'application/json'
        }
        requestBody = typeof body === 'string' ? body : JSON.stringify(body)
      }
    }

    const response = await executeRawFetch(
      url,
      {
        method: method.toUpperCase(),
        credentials: 'include',
        headers,
        body: requestBody,
      },
      timeout,
    )

    const payload = await parseJsonSafe(response)

    if (
      response.status === 401 &&
      !skipAuth &&
      !skipRefresh &&
      !_retried &&
      !AUTH_NO_REFRESH_PATHS.has(normalizedPath)
    ) {
      await refreshSessionSingleFlight()
      return request(normalizedPath, {
        ...options,
        _retried: true,
      })
    }

    if (!response.ok) {
      throw buildErrorFromResponse(response, payload)
    }

    const meta = payload?.meta ?? null
    const pagination = meta?.pagination ?? null
    const replayedHeader = response.headers?.get?.('x-idempotent-replayed')

    return {
      data: payload && Object.prototype.hasOwnProperty.call(payload, 'data') ? payload.data : payload,
      meta,
      pagination,
      status: response.status,
      headers: response.headers,
      idempotentReplayed: replayedHeader === 'true',
    }
  }

  return {
    baseUrl: normalizedBaseUrl,
    setAccessToken,
    getAccessToken,
    clearAccessToken,
    setAuthHandlers,
    refreshSession: refreshSessionSingleFlight,
    request,
    get: (path, options = {}) => request(path, { ...options, method: 'GET' }),
    post: (path, body, options = {}) => request(path, { ...options, method: 'POST', body }),
    patch: (path, body, options = {}) => request(path, { ...options, method: 'PATCH', body }),
    put: (path, body, options = {}) => request(path, { ...options, method: 'PUT', body }),
    delete: (path, options = {}) => request(path, { ...options, method: 'DELETE' }),
  }
}

export const apiClient = createHttpClient()
