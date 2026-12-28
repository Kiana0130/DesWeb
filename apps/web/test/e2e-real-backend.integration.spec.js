import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

import {
  adminApi,
  apiClient,
  authApi,
  catalogApi,
  createHttpClient,
  generateIdempotencyKey,
  inventoryApi,
  posApi,
} from '@/api'
import { useAuthStore } from '@/stores/auth'
import { useCartStore } from '@/stores/cart'
import { useOrderStore } from '@/stores/orders'
import { useProductStore } from '@/stores/products'
import { useStoreProfileStore } from '@/stores/storeProfile'

const API_DIR = resolve(import.meta.dirname, '../../api')

function parseEnvFile(filePath) {
  const result = {}
  if (!existsSync(filePath)) return result
  const lines = readFileSync(filePath, 'utf8').split(/\r?\n/)
  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eqIdx = trimmed.indexOf('=')
    if (eqIdx === -1) continue
    const key = trimmed.slice(0, eqIdx).trim()
    const val = trimmed.slice(eqIdx + 1).trim()
    result[key] = val
  }
  return result
}

function withDatabaseName(baseUrl, dbName) {
  const parsed = new URL(baseUrl)
  parsed.pathname = `/${dbName}`
  return parsed.toString()
}

function getFreePort() {
  return new Promise((resolvePort, reject) => {
    const srv = createServer()
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address()
      const port = typeof addr === 'object' && addr ? addr.port : 3099
      srv.close(() => resolvePort(port))
    })
    srv.on('error', reject)
  })
}

async function waitForHealth(baseUrl, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const res = await globalThis.fetch(`${baseUrl}/health/ready`)
      if (res.ok) return
    } catch {
      // Wait for boot
    }
    await new Promise((r) => setTimeout(r, 250))
  }
  throw new Error(`API did not become ready at ${baseUrl}/health/ready within ${timeoutMs}ms`)
}

// 1x1 valid PNG binary for real MinIO upload test
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=',
  'base64',
)

describe('Tahap L.E — End-to-End Integration: apps/web <-> Real NestJS Fase 2 API + PostgreSQL 16 + MinIO', () => {
  const apiEnv = parseEnvFile(resolve(API_DIR, '.env'))
  const baseDbUrl = process.env.DATABASE_URL || apiEnv.DATABASE_URL
  if (!baseDbUrl) {
    throw new Error('DATABASE_URL in apps/api/.env is required for real-backend integration test')
  }

  const disposableDbName = `cahaya_maspul_web_e2e_${randomBytes(4).toString('hex')}`
  const disposableDbUrl = withDatabaseName(baseDbUrl, disposableDbName)
  const adminDbUrl = withDatabaseName(baseDbUrl, 'postgres')

  let pgPool = null
  let apiProc = null
  let apiPort = 0
  let apiBaseUrl = ''
  const originalFetch = globalThis.fetch

  // Browser-equivalent cookie jar for HttpOnly `cm_refresh_token`
  const cookieJar = new Map()

  const ownerUsername = 'owner_web_e2e'
  const ownerPassword = 'OwnerWebE2ePass#2026'
  const cashierPassword = 'CashierWebE2ePass#2026'

  beforeAll(async () => {
    // Load pg + compiled migrator + bootstrapper from apps/api
    const { Pool } = await import('../../api/node_modules/pg/esm/index.mjs')
    const { runMigrations } = await import('../../api/dist/database/migrator.js')
    const { bootstrapInitialOwner } = await import('../../api/dist/bootstrap/bootstrap-owner.service.js')

    pgPool = new Pool({ connectionString: adminDbUrl, max: 2, connectionTimeoutMillis: 5_000 })
    await pgPool.query(`CREATE DATABASE "${disposableDbName}"`)
    await runMigrations(disposableDbUrl)
    await bootstrapInitialOwner(disposableDbUrl, {
      username: ownerUsername,
      fullName: 'Pemilik E2E',
      password: ownerPassword,
    })

    apiPort = await getFreePort()
    apiBaseUrl = `http://127.0.0.1:${apiPort}/api/v1`

    // Spawn real compiled NestJS API server bound to ephemeral port & disposable DB
    apiProc = spawn(process.execPath, [resolve(API_DIR, 'dist/main.js')], {
      cwd: API_DIR,
      env: {
        ...process.env,
        ...apiEnv,
        NODE_ENV: 'test',
        HOST: '127.0.0.1',
        PORT: String(apiPort),
        CORS_ORIGINS: 'http://localhost:5173,http://127.0.0.1:5173',
        DATABASE_URL: disposableDbUrl,
        JWT_SECRET: 'web_e2e_integration_jwt_secret_minimum_32_characters_long',
        LOGIN_RATE_LIMIT_MAX: '200',
      },
      stdio: 'pipe',
    })

    await waitForHealth(apiBaseUrl)

    // Wire cookie-aware fetch shim so apiClient (which targets localhost:3000 by default) hits our live ephemeral server with HttpOnly cookie persistence
    globalThis.fetch = async (input, init = {}) => {
      const rawUrl = typeof input === 'string' ? input : input.url
      const rewrittenUrl = rawUrl.replace(/^http:\/\/localhost:3000\/api\/v1/, apiBaseUrl)
      const headers = new Headers(init.headers || {})

      if (cookieJar.size > 0) {
        const cookieHeader = [...cookieJar.entries()].map(([k, v]) => `${k}=${v}`).join('; ')
        headers.set('cookie', cookieHeader)
      }

      let bodyToSend = init.body
      // jsdom FormData is not recognized by Node native undici fetch; serialize cleanly to multipart bytes for the test harness
      if (bodyToSend && typeof FormData !== 'undefined' && bodyToSend instanceof FormData) {
        const boundary = `----CahayaMaspulTest${randomBytes(8).toString('hex')}`
        const chunks = []
        for (const [field, value] of bodyToSend.entries()) {
          if (value && typeof value.arrayBuffer === 'function') {
            const bytes = Buffer.from(await value.arrayBuffer())
            const filename = value.name || 'upload.png'
            const mime = value.type || 'application/octet-stream'
            chunks.push(
              Buffer.from(
                `--${boundary}\r\nContent-Disposition: form-data; name="${field}"; filename="${filename}"\r\nContent-Type: ${mime}\r\n\r\n`,
              ),
            )
            chunks.push(bytes)
            chunks.push(Buffer.from('\r\n'))
          } else {
            chunks.push(
              Buffer.from(
                `--${boundary}\r\nContent-Disposition: form-data; name="${field}"\r\n\r\n${String(value)}\r\n`,
              ),
            )
          }
        }
        chunks.push(Buffer.from(`--${boundary}--\r\n`))
        bodyToSend = Buffer.concat(chunks)
        headers.set('content-type', `multipart/form-data; boundary=${boundary}`)
      }

      const response = await originalFetch(rewrittenUrl, {
        ...init,
        headers,
        body: bodyToSend,
      })

      const setCookies =
        typeof response.headers.getSetCookie === 'function'
          ? response.headers.getSetCookie()
          : response.headers.get('set-cookie')
            ? [response.headers.get('set-cookie')]
            : []

      for (const sc of setCookies) {
        const pair = sc.split(';')[0]
        const eq = pair.indexOf('=')
        if (eq > 0) {
          const name = pair.slice(0, eq).trim()
          const value = pair.slice(eq + 1).trim()
          if (!value || /Max-Age=0|Expires=Thu, 01 Jan 1970/i.test(sc)) {
            cookieJar.delete(name)
          } else {
            cookieJar.set(name, value)
          }
        }
      }

      return response
    }

    setActivePinia(createPinia())
    localStorage.clear()
    apiClient.clearAccessToken()
  })

  afterAll(async () => {
    globalThis.fetch = originalFetch
    if (apiProc && !apiProc.killed) {
      apiProc.kill('SIGTERM')
      await new Promise((r) => setTimeout(r, 300))
    }
    if (pgPool) {
      await pgPool.query(
        `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
        [disposableDbName],
      )
      await pgPool.query(`DROP DATABASE IF EXISTS "${disposableDbName}"`)
      await pgPool.end()
    }
  })

  it('executes full Owner + Customer end-to-end flow across Auth, Settings/PIN, Catalog/MinIO, Inventory/Purchases, Public Web Order, Reservation, Payments, Fulfillment, and Reconciliation', async () => {
    const authStore = useAuthStore()
    const storeProfileStore = useStoreProfileStore()
    const productStore = useProductStore()
    const cartStore = useCartStore()
    const orderStore = useOrderStore()

    // 1. Owner login via WEB_ADMIN + HttpOnly cookie check
    const loginRes = await authStore.login(ownerUsername, ownerPassword)
    expect(loginRes.success).toBe(true)
    expect(authStore.isAuthenticated).toBe(true)
    expect(cookieJar.has('cm_refresh_token')).toBe(true)
    expect(localStorage.length).toBe(0)

    // Test refresh token rotation via HttpOnly cookie
    const oldToken = apiClient.getAccessToken()
    const refreshed = await authApi.refresh()
    expect(refreshed.accessToken).toBeTruthy()
    expect(refreshed.accessToken).not.toBe(oldToken)

    // 2. Owner creates Cashier & verifies Cashier is blocked from WEB_ADMIN (403 FORBIDDEN_ROLE)
    await adminApi.createCashier({
      username: 'kasir_web_test',
      fullName: 'Kasir E2E',
      password: cashierPassword,
    })
    const guestClient = createHttpClient({ baseUrl: apiBaseUrl })
    await expect(
      guestClient.post(
        '/auth/login',
        { username: 'kasir_web_test', password: cashierPassword, clientType: 'WEB_ADMIN' },
        { skipAuth: true, skipRefresh: true },
      ),
    ).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN_ROLE' })

    // 3. Owner configures 6-digit PIN + updates official store profile
    const pinRes = await authStore.setOwnerPin({
      currentPassword: ownerPassword,
      pin: '654321',
      confirmPin: '654321',
    })
    expect(pinRes.pinConfigured).toBe(true)

    await adminApi.updateSettings({
      storeName: 'Cahaya Maspul',
      address: 'Jl. Poros Kaliorang No. 1',
      openingHours: '07.00 - 21.00 WITA',
      maxCashierDiscountPct: '5.00',
    })
    const pubProfile = await storeProfileStore.fetchProfile({ force: true })
    expect(pubProfile.address).toBe('Jl. Poros Kaliorang No. 1')
    expect(pubProfile.timezone).toBe('Asia/Makassar')

    // 4. Owner creates Category, Multi-Unit Product, Uploads Photo to MinIO, Adds QR Code, Updates Price w/ History
    const catRes = await catalogApi.createCategory({
      name: 'Minyak & Bahan Pokok',
      slug: 'minyak-bahan-pokok',
      icon: 'oil',
      sortOrder: 1,
    })
    const categoryId = catRes.data.id

    const prodRes = await catalogApi.createProduct({
      sku: 'MNYK-E2E-1L',
      name: 'Minyak Goreng Kemasan 1L',
      slug: 'minyak-goreng-kemasan-1l',
      categoryId,
      description: 'Minyak goreng jernih untuk kebutuhan harian.',
      stockMode: 'SHARED',
      isFeatured: true,
      isActive: true,
      stockPools: [
        { name: 'Stok Utama', baseUnit: 'btl', minStockQty: '5.000', targetStockQty: '30.000' },
      ],
      units: [
        {
          stockPoolIndex: 0,
          name: 'Botol 1L',
          unitSymbol: 'btl',
          deductionQty: '1.000',
          sellPrice: 20000,
          isDefaultWebUnit: true,
          isWebVisible: true,
        },
        {
          stockPoolIndex: 0,
          name: 'Karton 12 Botol',
          unitSymbol: 'krt',
          deductionQty: '12.000',
          sellPrice: 230000,
          isDefaultWebUnit: false,
          isWebVisible: true,
        },
      ],
    })
    const product = prodRes.data
    const poolId = product.stockPools[0].id
    const unitBtl = product.units.find((u) => u.unitSymbol === 'btl')
    const unitKrt = product.units.find((u) => u.unitSymbol === 'krt')

    // Upload real PNG to MinIO through backend
    const pngFile = new Blob([TINY_PNG], { type: 'image/png' })
    const uploadRes = await catalogApi.uploadProductImage(product.id, pngFile)
    expect(uploadRes.data.imageUrl).toContain('http')

    // Generate internal QR code
    const qrRes = await catalogApi.createProductCode(unitBtl.id, { codeType: 'INTERNAL_QR' })
    expect(qrRes.data.code).toMatch(/^CMQR-/)

    // Update default sell price with mandatory reason & verify price history
    await catalogApi.updateProductUnit(unitBtl.id, {
      sellPrice: 21000,
      reason: 'Penyesuaian harga pasar',
    })
    const histRes = await catalogApi.listPriceHistories(unitBtl.id)
    expect(histRes.data).toHaveLength(1)
    expect(histRes.data[0].oldSellPrice).toBe(20000)
    expect(histRes.data[0].newSellPrice).toBe(21000)

    // 5. Inventory: Opening balance (20 btl @ Rp15.000) + Purchase receive (12 btl @ Rp186.000 => 32 btl)
    await inventoryApi.recordOpeningBalance(
      { stockPoolId: poolId, qty: '20.000', unitCost: '15000.0000', reason: 'Stok awal E2E' },
      generateIdempotencyKey(),
    )
    const draftPur = await inventoryApi.createPurchase({
      supplierName: 'Distributor Sembako Kaltim',
      items: [
        {
          productId: product.id,
          stockPoolId: poolId,
          productUnitId: unitKrt.id,
          purchaseUnitLabel: 'Karton 12 Botol',
          qtyReceived: '1.000',
          baseQtyAdded: '12.000',
          lineTotalCost: 186000,
        },
      ],
    })
    const recvRes = await inventoryApi.receivePurchase(draftPur.data.id, generateIdempotencyKey())
    expect(recvRes.data.status).toBe('RECEIVED')

    // 6. Customer browses public categories, catalog, and multi-unit detail
    const pubCats = await productStore.fetchCategories({ force: true })
    expect(pubCats.some((c) => c.slug === 'minyak-bahan-pokok')).toBe(true)

    await productStore.fetchCatalog({ page: 1, limit: 12 })
    expect(productStore.products).toHaveLength(1)

    const detail = await productStore.fetchProductDetail(product.slug)
    expect(detail.units).toHaveLength(2)
    const detailBtl = detail.units.find((u) => u.id === unitBtl.id)
    const detailKrt = detail.units.find((u) => u.id === unitKrt.id)
    expect(detailBtl.sellPrice).toBe(21000)
    expect(detailBtl.maxOrderQty).toBe(32)
    expect(detailKrt.maxOrderQty).toBe(2) // floor(32 / 12) = 2

    // 7. Customer adds 2 Botol + 1 Karton (= 14 btl) -> validates -> submits Web Order
    expect(cartStore.addToCart(detail, detailBtl, 2).success).toBe(true)
    expect(cartStore.addToCart(detail, detailKrt, 1).success).toBe(true)
    const valRes = await cartStore.syncAndValidateCart()
    expect(valRes.valid).toBe(true)

    const createdOrderRes = await cartStore.submitWebOrder({
      customerName: 'Ibu Sari',
      customerPhone: '081255551234',
      pickupTimeNote: 'Hari ini pukul 17.00 WITA',
      customerNote: 'Tolong pisahkan karton',
    })
    expect(createdOrderRes.order.orderStatus).toBe('baru')
    expect(createdOrderRes.order.paymentStatus).toBe('unpaid')
    expect(createdOrderRes.order.stockReserved).toBe(false)
    expect(createdOrderRes.order.totalAmount).toBe(2 * 21000 + 230000) // Rp 272.000
    expect(cartStore.isEmpty).toBe(true)

    // 8. Owner sees order, moves `baru -> diproses` (reserves 14 btl)
    await orderStore.fetchOrders({ page: 1, limit: 20 })
    expect(orderStore.orders.some((o) => o.id === createdOrderRes.order.id)).toBe(true)

    await orderStore.updateOrderStatus(createdOrderRes.order.id, { orderStatus: 'diproses' })
    expect(orderStore.selectedDetail.order.orderStatus).toBe('diproses')
    expect(orderStore.selectedDetail.order.stockReserved).toBe(true)

    // Verify stock pool reservedQty === 14.000, availableQty === 18.000
    const poolsAfterReserve = (await inventoryApi.listStockPools()).data
    const myPoolReserved = poolsAfterReserve.find((p) => p.id === poolId)
    expect(myPoolReserved.reservedQty).toBe('14.000')
    expect(myPoolReserved.availableQty).toBe('18.000')

    // 9. Owner records PENDING DP (Rp 100.000 BANK_TRANSFER) -> confirms -> records CASH balance (Rp 172.000) -> PAID
    const dpRes = await orderStore.recordPayment(createdOrderRes.order.id, {
      direction: 'IN',
      method: 'BANK_TRANSFER',
      status: 'PENDING',
      amount: 100000,
      externalReference: 'TRF-E2E-001',
    })
    expect(orderStore.selectedDetail.order.paymentStatus).toBe('unpaid')

    await orderStore.confirmPayment(createdOrderRes.order.id, dpRes.payment.id)
    expect(orderStore.selectedDetail.order.paymentStatus).toBe('partially_paid')

    await orderStore.recordPayment(createdOrderRes.order.id, {
      direction: 'IN',
      method: 'CASH',
      status: 'COMPLETED',
      amount: 172000,
      tenderedAmount: 200000,
    })
    expect(orderStore.selectedDetail.order.paymentStatus).toBe('paid')

    // 10. Owner transitions `diproses -> siap_diambil -> selesai` (fulfills stock atomically)
    await orderStore.updateOrderStatus(createdOrderRes.order.id, { orderStatus: 'siap_diambil' })
    await orderStore.updateOrderStatus(createdOrderRes.order.id, { orderStatus: 'selesai' })
    expect(orderStore.selectedDetail.order.orderStatus).toBe('selesai')
    expect(orderStore.selectedDetail.order.stockReserved).toBe(false)
    expect(orderStore.selectedDetail.order.totalCostAmount).toBeGreaterThan(0)

    // Verify physical stock reduced from 32.000 to 18.000 and reconciliation PASSED!
    const poolsAfterFulfill = (await inventoryApi.listStockPools()).data
    const myPoolFinal = poolsAfterFulfill.find((p) => p.id === poolId)
    expect(myPoolFinal.onHandQty).toBe('18.000')
    expect(myPoolFinal.reservedQty).toBe('0.000')

    const reconcileRes = await inventoryApi.reconcileInventory({})
    expect(reconcileRes.data.overallStatus).toBe('PASSED')

    // 11. POS sales history & Devices list reachable + Logout clears session
    const posRes = await posApi.listPosSales({ page: 1, limit: 10 })
    expect(Array.isArray(posRes.data)).toBe(true)

    const devRes = await adminApi.listDevices()
    expect(devRes.data.quota.maxActivePosDevices).toBe(5)

    await authStore.logout()
    expect(authStore.isAuthenticated).toBe(false)
    expect(apiClient.getAccessToken()).toBeNull()
  })
})
