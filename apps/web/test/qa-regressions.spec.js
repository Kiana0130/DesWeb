import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { catalogApi, publicApi, reportsApi, shoppingNotesApi } from '@/api'
import { useProductStore } from '@/stores/products'
import AuditLogsView from '@/views/admin/AuditLogsView.vue'
import PriceCheckView from '@/views/admin/PriceCheckView.vue'
import ReportsDashboardView from '@/views/admin/ReportsDashboardView.vue'

describe('QA Regression Suite — Pagination, Limit Cap & Storefront Fallback', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.restoreAllMocks()
  })

  it('catalogApi.listAllProducts paginates with limit <= 100 and never sends limit > 100', async () => {
    const seenLimits = []
    const spy = vi.spyOn(catalogApi, 'listProducts').mockImplementation(async (params = {}) => {
      seenLimits.push(params.limit)
      if (params.page === 1) {
        return {
          data: Array.from({ length: 100 }, (_, i) => ({ id: `p1-${i}`, name: `Produk ${i}` })),
          pagination: { page: 1, limit: 100, totalItems: 105, totalPages: 2 },
        }
      }
      return {
        data: Array.from({ length: 5 }, (_, i) => ({ id: `p2-${i}`, name: `Produk ${100 + i}` })),
        pagination: { page: 2, limit: 100, totalItems: 105, totalPages: 2 },
      }
    })

    const res = await catalogApi.listAllProducts({ isActive: true, sort: 'name_asc' })
    expect(spy).toHaveBeenCalledTimes(2)
    expect(seenLimits.every((l) => l >= 1 && l <= 100)).toBe(true)
    expect(res.data).toHaveLength(105)
  })

  it('PriceCheckView loads products using safe limit <= 100 and renders items without 400 error', async () => {
    vi.spyOn(catalogApi, 'listCategories').mockResolvedValue({
      data: [{ id: 'cat-1', name: 'Telur', slug: 'telur' }],
    })
    const listSpy = vi.spyOn(catalogApi, 'listProducts').mockResolvedValue({
      data: [
        {
          id: 'prod-1',
          name: 'Telur Ayam Ras',
          categoryId: 'cat-1',
          category: { id: 'cat-1', name: 'Telur' },
          stockPools: [{ id: 'pool-1', availableQty: '60.000', onHandQty: '60.000', baseUnit: 'btr' }],
          units: [
            {
              id: 'unit-1',
              name: '1 Rak (30 butir)',
              unitSymbol: 'rak',
              deductionQty: '30.000',
              sellPrice: 60000,
              isWebVisible: true,
              isActive: true,
            },
          ],
        },
      ],
      pagination: { page: 1, limit: 100, totalItems: 1, totalPages: 1 },
    })
    vi.spyOn(shoppingNotesApi, 'list').mockResolvedValue({ data: [] })

    const wrapper = mount(PriceCheckView, {
      global: {
        stubs: { RouterLink: { template: '<a><slot /></a>' } },
      },
    })
    await flushPromises()

    expect(listSpy).toHaveBeenCalled()
    for (const [params] of listSpy.mock.calls) {
      expect(params.limit).toBeLessThanOrEqual(100)
    }
    expect(wrapper.text()).toContain('Telur Ayam Ras')
    expect(wrapper.text()).toContain('Rp60.000')
    expect(wrapper.text()).not.toContain('limit must not be greater than 100')
  })

  it('useProductStore.fetchFeaturedProducts falls back to newest products when no featured products exist', async () => {
    const getSpy = vi
      .spyOn(publicApi, 'getProducts')
      .mockResolvedValueOnce({ data: [] })
      .mockResolvedValueOnce({
        data: [
          {
            id: 'prod-latest',
            name: 'Indomie Goreng',
            slug: 'indomie-goreng',
            isFeatured: false,
            category: { id: 'c1', name: 'Mie & Makanan Instan', slug: 'mie' },
            units: [
              {
                id: 'u1',
                name: 'Bungkus',
                unitSymbol: 'bks',
                deductionQty: '1.000',
                sellPrice: 3500,
                availableBaseQty: '40.000',
                inStock: true,
                isDefaultWebUnit: true,
              },
            ],
          },
        ],
      })

    const store = useProductStore()
    const items = await store.fetchFeaturedProducts({ limit: 8 })

    expect(getSpy).toHaveBeenCalledTimes(2)
    expect(store.featuredIsFallback).toBe(true)
    expect(items).toHaveLength(1)
    expect(items[0].name).toBe('Indomie Goreng')
  })

  it('AuditLogsView pagination button triggers page 2 fetch via @change', async () => {
    const listSpy = vi.spyOn(reportsApi, 'listAuditLogs').mockImplementation(async ({ page }) => ({
      data: [
        {
          id: `log-${page}`,
          action: 'PRODUCT_CREATED',
          entityType: 'product',
          entityId: 'p1',
          actorFullName: 'Owner',
          createdAt: '2026-12-30T10:00:00Z',
        },
      ],
      pagination: { page, limit: 25, totalItems: 40, totalPages: 2 },
    }))

    const wrapper = mount(AuditLogsView)
    await flushPromises()
    expect(listSpy).toHaveBeenCalledWith(expect.objectContaining({ page: 1 }))

    await wrapper.get('[data-testid="pagination-next"]').trigger('click')
    await flushPromises()
    expect(listSpy).toHaveBeenCalledWith(expect.objectContaining({ page: 2 }))
  })

  it('ReportsDashboardView product tab pagination triggers page 2 fetch via @change', async () => {
    vi.spyOn(reportsApi, 'getSalesSummary').mockResolvedValue({
      data: {
        range: { from: '2026-12-30', to: '2026-12-30' },
        summary: {
          transactionCount: 1,
          grossSales: 10000,
          discountTotal: 0,
          netSales: 10000,
          returnCount: 0,
          refundTotal: 0,
          netSalesAfterCorrections: 10000,
          itemsSoldCount: 1,
        },
        byChannel: {
          pos: { transactionCount: 1, netSales: 10000, netSalesAfterCorrections: 10000 },
          web: { transactionCount: 0, netSales: 0, netSalesAfterCorrections: 0 },
        },
        series: [],
      },
    })
    const prodSpy = vi
      .spyOn(reportsApi, 'getSalesByProduct')
      .mockImplementation(async ({ page }) => ({
        data: {
          items: [
            {
              productUnitId: `u-${page}`,
              productName: `Produk Halaman ${page}`,
              unitName: 'Pcs',
              unitSymbol: 'pcs',
              grossQty: '1.000',
              returnedQty: '0.000',
              netQty: '1.000',
              discountAmount: 0,
              netRevenue: 5000,
            },
          ],
        },
        pagination: { page, limit: 20, totalItems: 30, totalPages: 2 },
      }))

    const wrapper = mount(ReportsDashboardView)
    await flushPromises()

    // Switch to "Per Produk & Satuan" tab
    const productTabBtn = wrapper
      .findAll('button')
      .find((b) => b.text().includes('Per Produk & Satuan'))
    await productTabBtn.trigger('click')
    await flushPromises()
    expect(prodSpy).toHaveBeenCalledWith(expect.objectContaining({ page: 1 }))

    await wrapper.get('[data-testid="pagination-next"]').trigger('click')
    await flushPromises()
    expect(prodSpy).toHaveBeenCalledWith(expect.objectContaining({ page: 2 }))
  })
})
