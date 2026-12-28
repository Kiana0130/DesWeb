import { describe, expect, it, vi } from 'vitest'

import {
  ApiError,
  createHttpClient,
  createOperationKeyManager,
  generateIdempotencyKey,
  mapApiErrorMessage,
} from '@/api'
import { STORE_TIMEZONE, formatDateTimeWita } from '@/utils/date'
import { computeLineSubtotalIdr, computeMaxUnitQty, toDecimal3String } from '@/utils/decimal'
import { generateQrSvg } from '@/utils/qr'

function makeJsonResponse(body, { status = 200, headers = {} } = {}) {
  const headerMap = new Headers({
    'content-type': 'application/json',
    ...headers,
  })
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? 'OK' : 'Error',
    headers: headerMap,
    json: async () => body,
    text: async () => JSON.stringify(body),
  }
}

describe('Tahap A & L — Centralized API Client, Idempotency, WITA & QR Utilities', () => {
  it('sends baseUrl, query params, credentials: include, Authorization header, and Idempotency-Key', async () => {
    const fetchMock = vi.fn(async () =>
      makeJsonResponse(
        {
          data: [{ id: 'p-1' }],
          meta: {
            requestId: 'req-1',
            timestamp: '2026-06-01T00:00:00Z',
            pagination: { page: 2, limit: 10, totalItems: 25, totalPages: 3 },
          },
        },
        { headers: { 'x-idempotent-replayed': 'true' } },
      ),
    )

    const client = createHttpClient({
      baseUrl: 'http://localhost:3000/api/v1/',
      fetchImpl: fetchMock,
    })
    client.setAccessToken('jwt-access-token-123')

    const key = generateIdempotencyKey()
    const res = await client.get('/products', {
      query: { q: 'beras', category: undefined, page: 2, limit: 10 },
      idempotencyKey: key,
    })

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('http://localhost:3000/api/v1/products?q=beras&page=2&limit=10')
    expect(init.credentials).toBe('include')
    expect(init.headers.Authorization).toBe('Bearer jwt-access-token-123')
    expect(init.headers['Idempotency-Key']).toBe(key)
    expect(res.data).toEqual([{ id: 'p-1' }])
    expect(res.pagination).toEqual({ page: 2, limit: 10, totalItems: 25, totalPages: 3 })
    expect(res.idempotentReplayed).toBe(true)
  })

  it('deduplicates concurrent 401 responses into a single refresh call and retries all requests', async () => {
    let refreshCalls = 0
    const fetchMock = vi.fn(async (url, init) => {
      if (url.endsWith('/auth/refresh')) {
        refreshCalls += 1
        await new Promise((r) => setTimeout(r, 15))
        return makeJsonResponse({
          data: {
            accessToken: 'fresh-jwt-token',
            tokenScope: 'WEB_ADMIN',
            user: { id: 'u-1', username: 'owner', fullName: 'Owner', role: 'OWNER' },
          },
        })
      }

      if (init.headers.Authorization === 'Bearer expired-jwt') {
        return makeJsonResponse(
          { error: { code: 'TOKEN_EXPIRED', message: 'Access token expired' } },
          { status: 401 },
        )
      }

      expect(init.headers.Authorization).toBe('Bearer fresh-jwt-token')
      return makeJsonResponse({ data: { url } })
    })

    const onRefreshed = vi.fn()
    const client = createHttpClient({ baseUrl: 'http://localhost:3000/api/v1', fetchImpl: fetchMock })
    client.setAuthHandlers({ onRefreshed })
    client.setAccessToken('expired-jwt')

    const [r1, r2, r3] = await Promise.all([
      client.get('/products'),
      client.get('/web-orders'),
      client.get('/devices'),
    ])

    expect(refreshCalls).toBe(1)
    expect(onRefreshed).toHaveBeenCalledTimes(1)
    expect(r1.data.url).toContain('/products')
    expect(r2.data.url).toContain('/web-orders')
    expect(r3.data.url).toContain('/devices')
    expect(client.getAccessToken()).toBe('fresh-jwt-token')
  })

  it('clears access token and triggers onExpired without infinite loop when refresh fails', async () => {
    let refreshCalls = 0
    const fetchMock = vi.fn(async (url) => {
      if (url.endsWith('/auth/refresh')) {
        refreshCalls += 1
        return makeJsonResponse({ error: { code: 'UNAUTHORIZED', message: 'Invalid cookie' } }, { status: 401 })
      }
      return makeJsonResponse({ error: { code: 'TOKEN_EXPIRED', message: 'Expired' } }, { status: 401 })
    })

    const onExpired = vi.fn()
    const client = createHttpClient({ baseUrl: 'http://localhost:3000/api/v1', fetchImpl: fetchMock })
    client.setAuthHandlers({ onExpired })
    client.setAccessToken('dead-token')

    await expect(client.get('/settings')).rejects.toBeInstanceOf(ApiError)
    expect(refreshCalls).toBe(1)
    expect(onExpired).toHaveBeenCalledTimes(1)
    expect(client.getAccessToken()).toBeNull()
  })

  it('maps network errors, timeouts, and backend domain error codes cleanly', async () => {
    const netClient = createHttpClient({
      baseUrl: 'http://localhost:3000/api/v1',
      fetchImpl: async () => {
        throw new TypeError('Failed to fetch')
      },
    })

    await expect(netClient.get('/public/store-profile')).rejects.toMatchObject({
      code: 'NETWORK_ERROR',
      isNetworkError: true,
    })

    const abortErr = new Error('Aborted')
    abortErr.name = 'AbortError'
    const timeoutClient = createHttpClient({
      baseUrl: 'http://localhost:3000/api/v1',
      fetchImpl: async () => {
        throw abortErr
      },
    })
    await expect(timeoutClient.get('/public/store-profile')).rejects.toMatchObject({
      code: 'TIMEOUT',
      isTimeout: true,
    })

    const limitErr = new ApiError({ status: 409, code: 'DEVICE_LIMIT_REACHED', message: 'Kuota 5 penuh' })
    expect(mapApiErrorMessage(limitErr)).toContain('Kuota 5 penuh')

    const valErr = new ApiError({
      status: 400,
      code: 'VALIDATION_ERROR',
      details: [{ field: 'pin', constraints: ['PIN harus 6 digit'] }],
    })
    expect(mapApiErrorMessage(valErr)).toContain('pin: PIN harus 6 digit')
  })

  it('reuses UUID v4 idempotency key for identical payload retries and rotates on new payload/reset', () => {
    const mgr = createOperationKeyManager()
    const key1 = mgr.getKey({ a: 1, items: ['x'] })
    const keyRetry = mgr.getKey({ a: 1, items: ['x'] })
    const keyChanged = mgr.getKey({ a: 2, items: ['x'] })

    expect(key1).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i)
    expect(keyRetry).toBe(key1)
    expect(keyChanged).not.toBe(key1)

    mgr.reset()
    expect(mgr.getKey({ a: 2, items: ['x'] })).not.toBe(keyChanged)
  })

  it('formats dates in Asia/Makassar (WITA), computes decimal quantities accurately, and renders QR SVG', async () => {
    expect(STORE_TIMEZONE).toBe('Asia/Makassar')
    // 2026-06-01T16:30:00Z = 2026-06-02 00:30 WITA (+08:00)
    const formatted = formatDateTimeWita('2026-06-01T16:30:00.000Z')
    expect(formatted).toContain('02')
    expect(formatted).toContain('00.30')
    expect(formatted).toContain('WITA')

    expect(toDecimal3String(1.5)).toBe('1.500')
    expect(computeMaxUnitQty('25.000', '12.000', false)).toBe(2)
    expect(computeMaxUnitQty('5.500', '1.000', true)).toBe(5.5)
    expect(computeLineSubtotalIdr(16000, 1.5)).toBe(24000)

    const svg = await generateQrSvg('CMQR-TEST-001')
    expect(svg).toContain('<svg')
    expect(svg).toContain('</svg>')
  })
})
