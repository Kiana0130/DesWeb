import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'

import { ApiError, publicApi } from '@/api'
import ProductInfo from '@/components/customer/ProductInfo.vue'
import OrderSuccessModal from '@/components/customer/OrderSuccessModal.vue'
import { useCartStore } from '@/stores/cart'
import { normalizePublicProduct, useProductStore } from '@/stores/products'
import { useStoreProfileStore } from '@/stores/storeProfile'

const SAMPLE_MULTI_UNIT_PRODUCT = {
  id: 'prod-1',
  sku: 'MNYK-1L',
  name: 'Minyak Goreng 1L',
  slug: 'minyak-goreng-1l',
  description: 'Minyak goreng kemasan',
  imageUrl: null,
  isFeatured: true,
  category: { id: 'cat-1', name: 'Minyak', slug: 'minyak' },
  defaultUnit: {
    id: 'unit-btl',
    name: 'Botol 1L',
    unitSymbol: 'btl',
    deductionQty: '1.000',
    sellPrice: 20000,
    originalPrice: 22000,
    allowFractionalQty: false,
    isDefaultWebUnit: true,
    availableBaseQty: '25.000',
    inStock: true,
  },
  units: [
    {
      id: 'unit-btl',
      name: 'Botol 1L',
      unitSymbol: 'btl',
      deductionQty: '1.000',
      sellPrice: 20000,
      originalPrice: 22000,
      allowFractionalQty: false,
      isDefaultWebUnit: true,
      availableBaseQty: '25.000',
      inStock: true,
    },
    {
      id: 'unit-krt',
      name: 'Karton 12 Botol',
      unitSymbol: 'krt',
      deductionQty: '12.000',
      sellPrice: 230000,
      originalPrice: null,
      allowFractionalQty: false,
      isDefaultWebUnit: false,
      availableBaseQty: '25.000',
      inStock: true,
    },
  ],
}

describe('Tahap D & L — Customer Storefront, Multi-Unit Selection, Cart Validation & Idempotent Web Order', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    localStorage.clear()
    vi.restoreAllMocks()
  })

  it('loads public catalog with search (q), category filter, sort, and pagination', async () => {
    const spy = vi.spyOn(publicApi, 'getProducts').mockResolvedValue({
      data: [SAMPLE_MULTI_UNIT_PRODUCT],
      pagination: { page: 1, limit: 12, totalItems: 15, totalPages: 2 },
    })

    const productStore = useProductStore()
    productStore.setSearchQuery('minyak')
    productStore.setCategoryFilter('minyak')
    productStore.setSortBy('price_asc')
    await productStore.fetchCatalog({ page: 1, limit: 12 })

    expect(spy).toHaveBeenCalledWith({
      q: 'minyak',
      category: 'minyak',
      sort: 'price_asc',
      page: 1,
      limit: 12,
    })
    expect(productStore.products).toHaveLength(1)
    expect(productStore.hasMore).toBe(true)
  })

  it('allows selecting between multiple units in ProductInfo and updates displayed price', async () => {
    const normalized = normalizePublicProduct(SAMPLE_MULTI_UNIT_PRODUCT)
    const wrapper = mount(ProductInfo, {
      props: {
        product: normalized,
        selectedUnitId: 'unit-btl',
        qty: 1,
      },
    })

    expect(wrapper.find('[data-testid="detail-price"]').text()).toContain('Rp20.000')
    await wrapper.find('[data-testid="unit-option-unit-krt"]').trigger('click')
    expect(wrapper.emitted('update:selectedUnitId')?.[0]).toEqual(['unit-krt'])

    await wrapper.setProps({ selectedUnitId: 'unit-krt' })
    expect(wrapper.find('[data-testid="detail-price"]').text()).toContain('Rp230.000')
  })

  it('detects server price changes and stock reductions during syncAndValidateCart', async () => {
    const normalized = normalizePublicProduct(SAMPLE_MULTI_UNIT_PRODUCT)
    const cartStore = useCartStore()
    const added = cartStore.addToCart(normalized, normalized.units[1], 2) // 2 Karton = 24 btl <= 25
    expect(added.success).toBe(true)

    // Server now has higher price (235,000) and lower available stock (15 btl -> max 1 karton)
    vi.spyOn(publicApi, 'getProductDetail').mockResolvedValue({
      data: {
        ...SAMPLE_MULTI_UNIT_PRODUCT,
        units: SAMPLE_MULTI_UNIT_PRODUCT.units.map((u) =>
          u.id === 'unit-krt'
            ? { ...u, sellPrice: 235000, availableBaseQty: '15.000' }
            : { ...u, availableBaseQty: '15.000' },
        ),
      },
    })

    const validation = await cartStore.syncAndValidateCart()
    expect(validation.ok).toBe(true)
    expect(validation.valid).toBe(false)
    expect(validation.hasPriceChanges).toBe(true)
    expect(cartStore.lineItems[0].reason).toBe('INSUFFICIENT_STOCK')
    expect(cartStore.lineItems[0].maxOrderQty).toBe(1)
    expect(cartStore.lineItems[0].priceChanged).toBe(true)
  })

  it('reuses the exact same Idempotency-Key across retries of submitWebOrder and clears cart on success', async () => {
    const normalized = normalizePublicProduct(SAMPLE_MULTI_UNIT_PRODUCT)
    const cartStore = useCartStore()
    cartStore.addToCart(normalized, normalized.units[0], 2)

    const seenKeys = []
    vi.spyOn(publicApi, 'createWebOrder').mockImplementation(async (payload, key) => {
      seenKeys.push(key)
      if (seenKeys.length === 1) {
        throw new ApiError({ status: 0, code: 'NETWORK_ERROR', isNetworkError: true })
      }
      return {
        data: {
          order: {
            id: 'ord-1',
            orderNumber: 'WO-20260601-0001',
            customerName: payload.customerName,
            customerPhone: payload.customerPhone,
            orderStatus: 'baru',
            paymentStatus: 'unpaid',
            stockReserved: false,
            totalAmount: 40000,
            createdAt: '2026-06-01T01:00:00.000Z',
          },
          items: [
            {
              id: 'oi-1',
              productNameSnapshot: 'Minyak Goreng 1L',
              unitNameSnapshot: 'Botol 1L',
              qty: '2.000',
              unitPriceSnapshot: 20000,
              lineSubtotal: 40000,
            },
          ],
        },
        idempotentReplayed: false,
      }
    })

    // First attempt fails due to network
    await expect(
      cartStore.submitWebOrder({ customerName: 'Rina', customerPhone: '08123456789' }),
    ).rejects.toBeInstanceOf(ApiError)

    // Retry reuses the EXACT same UUID v4 key!
    const res = await cartStore.submitWebOrder({ customerName: 'Rina', customerPhone: '08123456789' })
    expect(seenKeys).toHaveLength(2)
    expect(seenKeys[0]).toBe(seenKeys[1])
    expect(res.order.orderNumber).toBe('WO-20260601-0001')
    expect(cartStore.isEmpty).toBe(true)
  })

  it('displays server orderNumber, baru/unpaid statuses, and hides WhatsApp link when unconfigured', async () => {
    const storeProfile = useStoreProfileStore()
    storeProfile.profile.whatsapp = null

    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', component: { template: '<div />' } },
        { path: '/katalog', component: { template: '<div />' } },
      ],
    })
    await router.push('/')
    await router.isReady()

    const wrapper = mount(OrderSuccessModal, {
      props: {
        modelValue: true,
        orderResult: {
          order: {
            orderNumber: 'WO-20260601-0009',
            customerName: 'Rina',
            orderStatus: 'baru',
            paymentStatus: 'unpaid',
            totalAmount: 40000,
            createdAt: '2026-06-01T01:00:00.000Z',
          },
          items: [
            {
              id: 'oi-1',
              productNameSnapshot: 'Minyak Goreng 1L',
              unitNameSnapshot: 'Botol 1L',
              qty: '2.000',
              unitPriceSnapshot: 20000,
              lineSubtotal: 40000,
            },
          ],
        },
      },
      global: {
        plugins: [router],
        stubs: { Teleport: true },
      },
    })

    expect(wrapper.find('[data-testid="success-order-number"]').text()).toBe('WO-20260601-0009')
    expect(wrapper.text()).toContain('Pesanan Baru')
    expect(wrapper.text()).toContain('Belum Dibayar')
    expect(wrapper.find('[data-testid="success-wa-link"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="wa-not-configured"]').exists()).toBe(true)
  })
})
