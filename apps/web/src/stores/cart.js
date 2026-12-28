import { computed, ref, watch } from 'vue'
import { defineStore } from 'pinia'

import { createOperationKeyManager, isApiError, mapApiErrorMessage, publicApi } from '@/api'
import { normalizePublicProduct } from '@/stores/products'
import {
  computeLineSubtotalIdr,
  computeMaxUnitQty,
  parseQtyNumber,
  toDecimal3String,
} from '@/utils/decimal'
import { STORAGE_KEYS, readStorage, writeStorage } from '@/utils/storage'

/**
 * Draft keranjang pelanggan berbasis backend API.
 *
 * CATATAN PENTING:
 * - LocalStorage (`cahayamaspul:cart-draft`) HANYA menyimpan draft pilihan
 *   pelanggan agar tidak hilang saat refresh halaman.
 * - Draft BUKAN sumber kebenaran stok, harga, atau transaksi.
 * - Setiap kunjungan keranjang / checkout WAJIB menjalankan `syncAndValidateCart()`
 *   ke `GET /api/v1/public/products/:idOrSlug` dan submit resmi ke `POST /api/v1/public/web-orders`.
 */
function sanitizeDraftEntries(raw) {
  if (!Array.isArray(raw)) return []
  const merged = new Map()
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue
    const productId = typeof entry.productId === 'string' ? entry.productId.trim() : ''
    const productUnitId = typeof entry.productUnitId === 'string' ? entry.productUnitId.trim() : ''
    const qty = parseQtyNumber(entry.qty)
    if (!productId || !productUnitId || qty <= 0) continue

    const existing = merged.get(productUnitId)
    if (existing) {
      existing.qty = Math.round((existing.qty + qty) * 1000) / 1000
    } else {
      merged.set(productUnitId, {
        productId,
        productSlug: typeof entry.productSlug === 'string' ? entry.productSlug.trim() : productId,
        productUnitId,
        qty: Math.round(qty * 1000) / 1000,
        expectedSellPrice: Number.isFinite(Number(entry.expectedSellPrice))
          ? Math.round(Number(entry.expectedSellPrice))
          : null,
        // Snapshot tampilan ringan sebelum sync pertama selesai
        fallbackName: typeof entry.fallbackName === 'string' ? entry.fallbackName : 'Memuat produk...',
        fallbackUnitName: typeof entry.fallbackUnitName === 'string' ? entry.fallbackUnitName : '',
        fallbackUnitSymbol: typeof entry.fallbackUnitSymbol === 'string' ? entry.fallbackUnitSymbol : '',
        fallbackCategoryName: typeof entry.fallbackCategoryName === 'string' ? entry.fallbackCategoryName : '',
        fallbackImageUrl: typeof entry.fallbackImageUrl === 'string' ? entry.fallbackImageUrl : null,
      })
    }
  }
  return [...merged.values()]
}

export const useCartStore = defineStore('cart', () => {
  const items = ref(sanitizeDraftEntries(readStorage(STORAGE_KEYS.cartDraft, [])))
  const liveProductsById = ref({})
  const syncing = ref(false)
  const syncError = ref('')
  const lastSyncedAt = ref(null)
  const orderKeyManager = createOperationKeyManager()

  watch(
    items,
    (value) => {
      writeStorage(STORAGE_KEYS.cartDraft, value)
    },
    { deep: true, flush: 'sync' },
  )

  const lineItems = computed(() =>
    items.value.map((entry) => {
      const liveProduct = liveProductsById.value[entry.productId] ?? null
      const liveUnit = liveProduct?.units?.find((u) => u.id === entry.productUnitId) ?? null
      const synced = Object.prototype.hasOwnProperty.call(liveProductsById.value, entry.productId)

      const name = liveProduct?.name ?? entry.fallbackName
      const unitName = liveUnit?.name ?? entry.fallbackUnitName
      const unitSymbol = liveUnit?.unitSymbol ?? entry.fallbackUnitSymbol
      const categoryName = liveProduct?.categoryName ?? entry.fallbackCategoryName
      const imageUrl = liveProduct?.imageUrl ?? entry.fallbackImageUrl
      const allowFractionalQty = liveUnit?.allowFractionalQty ?? false
      const deductionQty = liveUnit?.deductionQty ?? '1.000'
      const availableBaseQty = liveUnit?.availableBaseQty ?? '0.000'
      const sellPrice = liveUnit ? liveUnit.sellPrice : (entry.expectedSellPrice ?? 0)
      const maxOrderQty = liveUnit
        ? computeMaxUnitQty(availableBaseQty, deductionQty, allowFractionalQty)
        : 0

      let reason = null
      let available = false
      let priceChanged = false

      if (!synced) {
        // Belum tersinkronisasi dari server pada sesi ini
        available = false
        reason = 'PENDING_SYNC'
      } else if (!liveProduct) {
        reason = 'PRODUCT_NOT_FOUND'
      } else if (!liveUnit) {
        reason = 'UNIT_NOT_FOUND'
      } else if (!allowFractionalQty && !Number.isInteger(entry.qty)) {
        reason = 'FRACTIONAL_NOT_ALLOWED'
      } else if (!liveUnit.inStock || maxOrderQty <= 0) {
        reason = 'OUT_OF_STOCK'
      } else if (entry.qty > maxOrderQty + 1e-9) {
        reason = 'INSUFFICIENT_STOCK'
      } else {
        available = true
      }

      if (
        liveUnit &&
        entry.expectedSellPrice !== null &&
        entry.expectedSellPrice !== liveUnit.sellPrice
      ) {
        priceChanged = true
      }

      const subtotal = computeLineSubtotalIdr(sellPrice, entry.qty)

      return {
        productId: entry.productId,
        productSlug: liveProduct?.slug ?? entry.productSlug,
        productUnitId: entry.productUnitId,
        qty: entry.qty,
        name,
        unitName,
        unitSymbol,
        categoryName,
        image: imageUrl,
        sellPrice,
        expectedSellPrice: entry.expectedSellPrice,
        priceChanged,
        allowFractionalQty,
        deductionQty,
        availableBaseQty,
        maxOrderQty,
        subtotal,
        available,
        reason,
      }
    }),
  )

  const totalLines = computed(() => items.value.length)
  const totalQty = computed(() =>
    Math.round(items.value.reduce((sum, item) => sum + parseQtyNumber(item.qty), 0) * 1000) / 1000,
  )

  const subtotal = computed(() =>
    lineItems.value.reduce((sum, line) => (line.available ? sum + line.subtotal : sum), 0),
  )

  const isEmpty = computed(() => items.value.length === 0)

  const unavailableLines = computed(() =>
    lineItems.value.filter((line) => !line.available && line.reason !== 'PENDING_SYNC'),
  )

  const priceChangedLines = computed(() => lineItems.value.filter((line) => line.priceChanged))

  function getUnitQty(productUnitId) {
    return items.value.find((item) => item.productUnitId === productUnitId)?.qty ?? 0
  }

  function addToCart(product, unit, qty = 1) {
    if (!product || !unit) {
      return { success: false, reason: 'UNIT_NOT_FOUND' }
    }

    const parsedQty = Math.round(parseQtyNumber(qty) * 1000) / 1000
    if (parsedQty <= 0) {
      return { success: false, reason: 'INVALID_QTY' }
    }
    if (!unit.allowFractionalQty && !Number.isInteger(parsedQty)) {
      return { success: false, reason: 'FRACTIONAL_NOT_ALLOWED' }
    }

    const maxOrderQty = computeMaxUnitQty(
      unit.availableBaseQty,
      unit.deductionQty,
      Boolean(unit.allowFractionalQty),
    )
    if (!unit.inStock || maxOrderQty <= 0) {
      return { success: false, reason: 'OUT_OF_STOCK', availableStock: 0 }
    }

    const existing = items.value.find((item) => item.productUnitId === unit.id)
    const nextQty = Math.round(((existing?.qty ?? 0) + parsedQty) * 1000) / 1000
    if (nextQty > maxOrderQty + 1e-9) {
      return {
        success: false,
        reason: 'INSUFFICIENT_STOCK',
        availableStock: maxOrderQty,
        currentQty: existing?.qty ?? 0,
      }
    }

    // Simpan salinan data terbaru dari katalog server ke cache sinkronisasi
    liveProductsById.value = {
      ...liveProductsById.value,
      [product.id]: product,
    }

    if (existing) {
      existing.qty = nextQty
      existing.expectedSellPrice = unit.sellPrice
    } else {
      items.value.push({
        productId: product.id,
        productSlug: product.slug ?? product.id,
        productUnitId: unit.id,
        qty: nextQty,
        expectedSellPrice: unit.sellPrice,
        fallbackName: product.name,
        fallbackUnitName: unit.name,
        fallbackUnitSymbol: unit.unitSymbol,
        fallbackCategoryName: product.categoryName ?? product.category?.name ?? '',
        fallbackImageUrl: product.imageUrl ?? null,
      })
    }

    orderKeyManager.reset()
    return { success: true, item: { productUnitId: unit.id, qty: nextQty } }
  }

  function updateQuantity(productUnitId, nextQtyRaw) {
    const existing = items.value.find((item) => item.productUnitId === productUnitId)
    if (!existing) return { success: false, reason: 'NOT_IN_CART' }

    const parsedQty = Math.round(parseQtyNumber(nextQtyRaw) * 1000) / 1000
    if (parsedQty <= 0) return { success: false, reason: 'INVALID_QTY' }

    const liveProduct = liveProductsById.value[existing.productId]
    const liveUnit = liveProduct?.units?.find((u) => u.id === productUnitId)

    if (liveUnit) {
      if (!liveUnit.allowFractionalQty && !Number.isInteger(parsedQty)) {
        return { success: false, reason: 'FRACTIONAL_NOT_ALLOWED' }
      }
      const maxOrderQty = computeMaxUnitQty(
        liveUnit.availableBaseQty,
        liveUnit.deductionQty,
        Boolean(liveUnit.allowFractionalQty),
      )
      if (!liveUnit.inStock || maxOrderQty <= 0) {
        return { success: false, reason: 'OUT_OF_STOCK', availableStock: 0 }
      }
      if (parsedQty > maxOrderQty + 1e-9) {
        return { success: false, reason: 'INSUFFICIENT_STOCK', availableStock: maxOrderQty }
      }
    }

    existing.qty = parsedQty
    orderKeyManager.reset()
    return { success: true, item: { productUnitId, qty: parsedQty } }
  }

  function acknowledgePriceChanges() {
    for (const entry of items.value) {
      const liveProduct = liveProductsById.value[entry.productId]
      const liveUnit = liveProduct?.units?.find((u) => u.id === entry.productUnitId)
      if (liveUnit) {
        entry.expectedSellPrice = liveUnit.sellPrice
      }
    }
    orderKeyManager.reset()
  }

  function removeFromCart(productUnitId) {
    const index = items.value.findIndex((item) => item.productUnitId === productUnitId)
    if (index === -1) return { success: false, reason: 'NOT_IN_CART' }
    items.value.splice(index, 1)
    orderKeyManager.reset()
    return { success: true, productUnitId }
  }

  function clearCart() {
    const removed = items.value.length
    items.value.splice(0, items.value.length)
    orderKeyManager.reset()
    return { success: true, removed }
  }

  /**
   * Memvalidasi seluruh item draft keranjang langsung ke backend
   * (`GET /api/v1/public/products/:idOrSlug`) untuk mendeteksi perubahan harga,
   * produk/satuan nonaktif, atau perubahan ketersediaan stok.
   */
  async function syncAndValidateCart() {
    if (items.value.length === 0) {
      lastSyncedAt.value = new Date().toISOString()
      syncError.value = ''
      return { ok: true, valid: true }
    }

    syncing.value = true
    syncError.value = ''

    const uniqueProductIds = [...new Set(items.value.map((item) => item.productId))]
    const nextCache = { ...liveProductsById.value }

    try {
      await Promise.all(
        uniqueProductIds.map(async (productId) => {
          try {
            const res = await publicApi.getProductDetail(productId)
            const normalized = normalizePublicProduct(res.data)
            nextCache[productId] = normalized
          } catch (err) {
            if (isApiError(err) && err.status === 404) {
              // Produk tidak lagi aktif / tidak tersedia di katalog publik
              nextCache[productId] = null
            } else {
              throw err
            }
          }
        }),
      )

      liveProductsById.value = nextCache
      lastSyncedAt.value = new Date().toISOString()
      return {
        ok: true,
        valid: unavailableLines.value.length === 0,
        hasPriceChanges: priceChangedLines.value.length > 0,
      }
    } catch (err) {
      syncError.value = mapApiErrorMessage(
        err,
        'Gagal menyinkronkan harga dan stok terbaru dari server.',
      )
      return { ok: false, valid: false, message: syncError.value }
    } finally {
      syncing.value = false
    }
  }

  /**
   * Mengirim pesanan publik ke `POST /api/v1/public/web-orders` dengan
   * `Idempotency-Key` UUID v4 yang konsisten untuk retry payload yang sama.
   */
  async function submitWebOrder({ customerName, customerPhone, pickupTimeNote, customerNote }) {
    const payload = {
      customerName: String(customerName ?? '').trim(),
      customerPhone: String(customerPhone ?? '').trim(),
      pickupTimeNote: pickupTimeNote?.trim() ? pickupTimeNote.trim() : null,
      customerNote: customerNote?.trim() ? customerNote.trim() : null,
      items: items.value.map((entry) => ({
        productUnitId: entry.productUnitId,
        qty: toDecimal3String(entry.qty),
      })),
    }

    const idempotencyKey = orderKeyManager.getKey(payload)
    const res = await publicApi.createWebOrder(payload, idempotencyKey)
    orderKeyManager.reset()
    clearCart()
    return {
      ...res.data,
      idempotentReplayed: res.idempotentReplayed,
    }
  }

  return {
    items,
    lineItems,
    totalLines,
    totalQty,
    subtotal,
    isEmpty,
    unavailableLines,
    priceChangedLines,
    syncing,
    syncError,
    lastSyncedAt,
    getUnitQty,
    addToCart,
    updateQuantity,
    acknowledgePriceChanges,
    removeFromCart,
    clearCart,
    syncAndValidateCart,
    submitWebOrder,
  }
})
