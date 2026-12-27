/**
 * Helper validasi dan normalisasi untuk data yang disimpan/dimuat dari
 * LocalStorage maupun input form. Dipisahkan dari Pinia store agar aturan
 * skema data mudah diuji dan dipakai bersama.
 */
import { CATEGORY_IDS } from '@/data/categories'
import { ORDER_STATUSES } from '@/data/orderStatus'

export const ORDER_STATUS_VALUES = Object.freeze(ORDER_STATUSES.map((status) => status.value))

export function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0
}

export function sanitizeSlug(value) {
  return String(value ?? '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

/** Angka dari number atau string angka (string kosong / boolean ditolak). */
export function parseNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value.trim())
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

/** Bilangan bulat positif (>= 1), menerima string angka. */
export function toPositiveInteger(value) {
  const parsed = parseNumber(value)
  return parsed !== null && Number.isInteger(parsed) && parsed > 0 ? parsed : null
}

const fail = (reason) => ({ ok: false, reason })

/* -------------------------------------------------------------------------- */
/* Produk                                                                     */
/* -------------------------------------------------------------------------- */

/**
 * Validasi & normalisasi payload produk (tambah/edit).
 * Mengembalikan `{ ok: true, value }` atau `{ ok: false, reason }`.
 */
export function validateProductPayload(input, { mode = 'create', currentId = null } = {}) {
  if (!isPlainObject(input)) return fail('INVALID_PRODUCT')

  if (
    mode === 'edit' &&
    input.id !== undefined &&
    input.id !== null &&
    input.id !== '' &&
    input.id !== currentId
  ) {
    return fail('ID_CHANGE_NOT_ALLOWED')
  }

  const name = typeof input.name === 'string' ? input.name.trim() : ''
  if (!name) return fail('INVALID_NAME')

  if (typeof input.categoryId !== 'string' || !CATEGORY_IDS.includes(input.categoryId)) {
    return fail('INVALID_CATEGORY')
  }

  const price = parseNumber(input.price)
  if (price === null || !Number.isInteger(price) || price <= 0) return fail('INVALID_PRICE')

  const stock = parseNumber(input.stock)
  if (stock === null || !Number.isInteger(stock) || stock < 0) return fail('INVALID_STOCK')

  let originalPrice = null
  if (
    input.originalPrice !== undefined &&
    input.originalPrice !== null &&
    input.originalPrice !== ''
  ) {
    originalPrice = parseNumber(input.originalPrice)
    if (
      originalPrice === null ||
      !Number.isInteger(originalPrice) ||
      originalPrice <= 0 ||
      originalPrice <= price
    ) {
      return fail('INVALID_ORIGINAL_PRICE')
    }
  }

  const unit = typeof input.unit === 'string' ? input.unit.trim() : ''
  if (!unit) return fail('INVALID_UNIT')

  let description = ''
  if (input.description !== undefined && input.description !== null) {
    if (typeof input.description !== 'string') return fail('INVALID_DESCRIPTION')
    description = input.description.trim()
  }

  let image = null
  if (input.image !== undefined && input.image !== null && input.image !== '') {
    if (typeof input.image !== 'string') return fail('INVALID_IMAGE')
    image = input.image.trim() || null
  }

  let slug = ''
  if (input.slug !== undefined && input.slug !== null && input.slug !== '') {
    if (typeof input.slug !== 'string') return fail('INVALID_SLUG')
    slug = sanitizeSlug(input.slug)
    if (!slug) return fail('INVALID_SLUG')
  }

  for (const flag of ['isFeatured', 'isActive']) {
    if (input[flag] !== undefined && typeof input[flag] !== 'boolean') return fail('INVALID_FLAG')
  }

  return {
    ok: true,
    value: {
      name,
      slug,
      categoryId: input.categoryId,
      description,
      price,
      originalPrice,
      stock,
      unit,
      image,
      isFeatured: input.isFeatured ?? false,
      isActive: input.isActive ?? true,
    },
  }
}

/**
 * Normalisasi satu produk dari LocalStorage/seed.
 * Mengembalikan objek bersih atau `null` bila data tidak sesuai skema.
 */
export function normalizeStoredProduct(raw) {
  if (!isPlainObject(raw)) return null
  if (!isNonEmptyString(raw.id)) return null

  const result = validateProductPayload(raw, { mode: 'create' })
  if (!result.ok) return null

  const slug = result.value.slug || sanitizeSlug(result.value.name)
  if (!slug) return null

  return {
    id: raw.id.trim(),
    ...result.value,
    slug,
  }
}

/** Produk baru hasil clone dari seed (mencegah mutasi langsung pada konstanta seed). */
export function cloneProduct(product) {
  return { ...product }
}

/* -------------------------------------------------------------------------- */
/* Keranjang                                                                  */
/* -------------------------------------------------------------------------- */

/** Normalisasi daftar item keranjang tersimpan menjadi `[{ productId, qty }]`. */
export function sanitizeCartItems(raw) {
  if (!Array.isArray(raw)) return []

  const merged = new Map()
  for (const entry of raw) {
    if (!isPlainObject(entry)) continue
    const productId = typeof entry.productId === 'string' ? entry.productId.trim() : ''
    const qty = toPositiveInteger(entry.qty)
    if (!productId || qty === null) continue
    merged.set(productId, (merged.get(productId) ?? 0) + qty)
  }

  return [...merged.entries()].map(([productId, qty]) => ({ productId, qty }))
}

/* -------------------------------------------------------------------------- */
/* Pesanan                                                                    */
/* -------------------------------------------------------------------------- */

/** Normalisasi satu pesanan dari LocalStorage/seed; `null` bila tidak valid. */
export function normalizeStoredOrder(raw) {
  if (!isPlainObject(raw)) return null
  if (!isNonEmptyString(raw.id)) return null
  if (!isNonEmptyString(raw.customerName)) return null
  if (typeof raw.customerPhone !== 'string') return null
  if (!ORDER_STATUS_VALUES.includes(raw.status)) return null
  if (!Array.isArray(raw.items) || raw.items.length === 0) return null

  const items = []
  let itemsSubtotal = 0
  for (const item of raw.items) {
    if (!isPlainObject(item)) return null
    if (!isNonEmptyString(item.productId)) return null
    if (!isNonEmptyString(item.name)) return null
    const price = parseNumber(item.price)
    const qty = toPositiveInteger(item.qty)
    const subtotal = parseNumber(item.subtotal)
    if (price === null || price < 0) return null
    if (qty === null) return null
    if (subtotal === null || subtotal !== price * qty) return null
    items.push({
      productId: item.productId.trim(),
      name: item.name.trim(),
      price,
      qty,
      subtotal,
    })
    itemsSubtotal += subtotal
  }

  const subtotal = parseNumber(raw.subtotal)
  const total = parseNumber(raw.total)
  if (subtotal === null || total === null) return null
  if (subtotal !== itemsSubtotal || total !== subtotal) return null

  return {
    id: raw.id.trim(),
    customerName: raw.customerName.trim(),
    customerPhone: raw.customerPhone.trim(),
    items,
    subtotal,
    total,
    pickupTime: typeof raw.pickupTime === 'string' ? raw.pickupTime : '',
    note: typeof raw.note === 'string' ? raw.note : '',
    status: raw.status,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date(0).toISOString(),
  }
}

/** Normalisasi daftar pesanan tersimpan dan buang ID duplikat. */
export function sanitizeOrders(raw) {
  if (!Array.isArray(raw)) return []
  const seen = new Set()
  const orders = []
  for (const entry of raw) {
    const order = normalizeStoredOrder(entry)
    if (!order || seen.has(order.id)) continue
    seen.add(order.id)
    orders.push(order)
  }
  return orders
}
