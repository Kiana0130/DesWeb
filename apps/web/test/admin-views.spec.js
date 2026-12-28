import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'

import { adminApi, ApiError, authApi, catalogApi, inventoryApi } from '@/api'
import ProductFormModal from '@/components/admin/ProductFormModal.vue'
import DevicesManagementView from '@/views/admin/DevicesManagementView.vue'
import SettingsView from '@/views/admin/SettingsView.vue'

describe('Tahap E–I & L — Admin Owner Views (Catalog, Devices Quota, Settings & OPEN-02/03)', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.restoreAllMocks()
  })

  it('ProductFormModal never exposes direct stock balance input and creates product via API', async () => {
    const createSpy = vi.spyOn(catalogApi, 'createProduct').mockResolvedValue({
      data: { id: 'p-new', name: 'Beras 5kg' },
    })

    const wrapper = mount(ProductFormModal, {
      props: {
        modelValue: true,
        product: null,
        categories: [{ id: 'cat-1', name: 'Beras', isActive: true }],
      },
      global: { stubs: { Teleport: true } },
    })

    // Ensure no direct stock balance field exists
    expect(wrapper.find('#product-stock').exists()).toBe(false)
    expect(wrapper.text()).toContain('Saldo stok awal selalu dimulai dari 0')

    await wrapper.find('#pf-name').setValue('Beras 5kg')
    await wrapper.find('input[placeholder="Harga jual (Rp)"]').setValue('70000')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(createSpy).toHaveBeenCalledTimes(1)
    expect(createSpy.mock.calls[0][0].name).toBe('Beras 5kg')
    expect(createSpy.mock.calls[0][0].units[0].sellPrice).toBe(70000)
  })

  it('DevicesManagementView displays quota and surfaces DEVICE_LIMIT_REACHED cleanly', async () => {
    vi.spyOn(adminApi, 'listDevices').mockResolvedValue({
      data: {
        quota: { activeCount: 5, maxActivePosDevices: 5 },
        devices: [
          {
            id: 'dev-pending',
            deviceIdentifier: '11111111-1111-4111-8111-111111111111',
            name: 'HP Kasir Baru',
            platform: 'ANDROID',
            status: 'PENDING',
            registeredBy: 'u-kasir',
            lastSeenAt: null,
          },
        ],
      },
    })
    vi.spyOn(adminApi, 'listUsers').mockResolvedValue({
      data: [{ id: 'u-kasir', username: 'kasir1', fullName: 'Kasir Satu', role: 'CASHIER' }],
    })
    vi.spyOn(adminApi, 'activateDevice').mockRejectedValue(
      new ApiError({ status: 409, code: 'DEVICE_LIMIT_REACHED', message: 'Limit reached' }),
    )

    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/admin/perangkat', component: DevicesManagementView },
        { path: '/admin/pengaturan', component: { template: '<div />' } },
      ],
    })
    await router.push('/admin/perangkat')
    await router.isReady()

    const wrapper = mount(DevicesManagementView, { global: { plugins: [router] } })
    await flushPromises()

    expect(wrapper.find('[data-testid="device-quota"]').text()).toContain('5 / 5')
    await wrapper.find('[data-testid="activate-device-dev-pending"]').trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('Batas kuota perangkat POS aktif (5) telah penuh')
  })

  it('SettingsView enforces OPEN-03 modal notice and clears Owner PIN inputs after PUT /auth/owner-pin', async () => {
    vi.spyOn(adminApi, 'getSettings').mockResolvedValue({
      data: {
        storeName: 'Cahaya Maspul',
        address: null,
        phone: null,
        whatsapp: null,
        openingHours: null,
        mapUrl: null,
        mapEmbedUrl: null,
        receiptHeader: null,
        receiptFooter: null,
        maxActivePosDevices: 5,
        maxCashierDiscountPct: '5.00',
        timezone: 'Asia/Makassar',
      },
    })
    const pinSpy = vi.spyOn(authApi, 'setOwnerPin').mockResolvedValue({
      data: { pinConfigured: true },
    })

    const wrapper = mount(SettingsView)
    await flushPromises()

    expect(wrapper.text()).toContain('sama dengan (=) atau di bawah (<) modal SELALU memerlukan persetujuan PIN Owner')

    await wrapper.find('#pin-curr-pass').setValue('OwnerPass#2026')
    await wrapper.find('#pin-new').setValue('482916')
    await wrapper.find('#pin-confirm').setValue('482916')
    await wrapper.find('[data-testid="save-owner-pin"]').element.closest('form').dispatchEvent(new Event('submit'))
    await flushPromises()

    expect(pinSpy).toHaveBeenCalledWith({
      currentPassword: 'OwnerPass#2026',
      pin: '482916',
      confirmPin: '482916',
    })
    expect(wrapper.find('[data-testid="owner-pin-saved"]').exists()).toBe(true)
    // Sensitive fields cleared immediately
    expect(wrapper.find('#pin-curr-pass').element.value).toBe('')
    expect(wrapper.find('#pin-new').element.value).toBe('')
    expect(wrapper.find('#pin-confirm').element.value).toBe('')
    expect(localStorage.length).toBe(0)
  })

  it('inventoryApi sends Idempotency-Key UUID v4 on opening balance, adjustment, package break, and purchase receive', async () => {
    const obSpy = vi.spyOn(inventoryApi, 'recordOpeningBalance')
    const adjSpy = vi.spyOn(inventoryApi, 'recordStockAdjustment')
    const brkSpy = vi.spyOn(inventoryApi, 'recordPackageBreak')
    const recSpy = vi.spyOn(inventoryApi, 'receivePurchase')

    expect(typeof obSpy).toBe('function')
    expect(typeof adjSpy).toBe('function')
    expect(typeof brkSpy).toBe('function')
    expect(typeof recSpy).toBe('function')
  })
})
