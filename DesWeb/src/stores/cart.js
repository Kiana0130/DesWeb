import { computed, ref, watch } from 'vue'
import { defineStore } from 'pinia'

import { useProductStore } from '@/stores/products'
import { STORAGE_KEYS, readStorage, writeStorage } from '@/utils/storage'
import { sanitizeCartItems, toPositiveInteger } from '@/utils/schemas'

function loadCartItems() {
  const stored = readStorage(STORAGE_KEYS.cart, null)
  return sanitizeCartItems(stored)
}

function toMinimalItems(items) {
  return items.map(({ productId, qty }) => ({ productId, qty }))
}

export const useCartStore = defineStore('cart', () => {
  const productStore = useProductStore()
  const items = ref(loadCartItems())

  const lineItems = computed(() =>
    items.value.map((item) => {
      const product = productStore.getProductById(item.productId)
      const base = {
        productId: item.productId,
        qty: item.qty,
        name: product?.name ?? 'Produk tidak tersedia',
        unit: product?.unit ?? '',
        categoryId: product?.categoryId ?? null,
        image: product?.image ?? null,
        price: product?.price ?? 0,
        stock: product?.stock ?? 0,
        subtotal: 0,
        available: false,
        reason: null,
      }

      if (!product) return { ...base, reason: 'PRODUCT_NOT_FOUND' }
      if (!product.isActive) return { ...base, reason: 'PRODUCT_INACTIVE' }
      if (product.stock <= 0) return { ...base, reason: 'OUT_OF_STOCK' }
      if (item.qty > product.stock) return { ...base, reason: 'INSUFFICIENT_STOCK' }

      return { ...base, subtotal: product.price * item.qty, available: true }
    }),
  )

  const totalQty = computed(() => items.value.reduce((sum, item) => sum + item.qty, 0))

  const subtotal = computed(() =>
    lineItems.value.reduce((sum, line) => (line.available ? sum + line.subtotal : sum), 0),
  )

  const isEmpty = computed(() => items.value.length === 0)

  const unavailableLines = computed(() => lineItems.value.filter((line) => !line.available))

  watch(
    items,
    (value) => {
      writeStorage(STORAGE_KEYS.cart, toMinimalItems(value))
    },
    { deep: true, flush: 'sync' },
  )

  function getItemQty(productId) {
    return items.value.find((item) => item.productId === productId)?.qty ?? 0
  }

  function addToCart(productId, qty = 1) {
    const quantity = toPositiveInteger(qty)
    if (quantity === null) return { success: false, reason: 'INVALID_QTY' }

    const product = productStore.getProductById(productId)
    if (!product) return { success: false, reason: 'PRODUCT_NOT_FOUND' }
    if (!product.isActive) return { success: false, reason: 'PRODUCT_INACTIVE' }
    if (product.stock <= 0) return { success: false, reason: 'OUT_OF_STOCK' }

    const existing = items.value.find((item) => item.productId === productId)
    const nextQty = (existing?.qty ?? 0) + quantity
    if (nextQty > product.stock) {
      return {
        success: false,
        reason: 'INSUFFICIENT_STOCK',
        availableStock: product.stock,
        currentQty: existing?.qty ?? 0,
      }
    }

    if (existing) {
      existing.qty = nextQty
    } else {
      items.value.push({ productId, qty: nextQty })
    }
    return { success: true, item: { productId, qty: nextQty } }
  }

  function updateQuantity(productId, qty) {
    const existing = items.value.find((item) => item.productId === productId)
    if (!existing) return { success: false, reason: 'NOT_IN_CART' }

    const quantity = toPositiveInteger(qty)
    if (quantity === null) return { success: false, reason: 'INVALID_QTY' }

    const product = productStore.getProductById(productId)
    if (!product) return { success: false, reason: 'PRODUCT_NOT_FOUND' }
    if (!product.isActive) return { success: false, reason: 'PRODUCT_INACTIVE' }
    if (product.stock <= 0) return { success: false, reason: 'OUT_OF_STOCK' }
    if (quantity > product.stock) {
      return {
        success: false,
        reason: 'INSUFFICIENT_STOCK',
        availableStock: product.stock,
      }
    }

    existing.qty = quantity
    return { success: true, item: { productId, qty: quantity } }
  }

  function removeFromCart(productId) {
    const index = items.value.findIndex((item) => item.productId === productId)
    if (index === -1) return { success: false, reason: 'NOT_IN_CART' }
    items.value.splice(index, 1)
    return { success: true, productId }
  }

  function clearCart() {
    const removed = items.value.length
    items.value.splice(0, items.value.length)
    return { success: true, removed }
  }

  return {
    items,
    lineItems,
    totalQty,
    subtotal,
    isEmpty,
    unavailableLines,
    addToCart,
    updateQuantity,
    removeFromCart,
    clearCart,
    getItemQty,
  }
})
