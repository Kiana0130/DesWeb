import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { reportsApi } from '@/api'
import { routes } from '@/router'
import AuditLogsView from '@/views/admin/AuditLogsView.vue'
import ReportsDashboardView from '@/views/admin/ReportsDashboardView.vue'

vi.mock('@/api', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    reportsApi: {
      getSalesSummary: vi.fn(),
      getSalesByProduct: vi.fn(),
      getSalesByCashier: vi.fn(),
      getPaymentsCashFlow: vi.fn(),
      getHppGrossProfit: vi.fn(),
      getInventoryValuation: vi.fn(),
      getReconciliationStatus: vi.fn(),
      listAuditLogs: vi.fn(),
      getAuditLogDetail: vi.fn(),
      getSystemMonitoring: vi.fn(),
    },
  }
})

describe('Fase 6A — Owner Reporting Dashboard & Audit Log Viewer (Vue)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('protects /admin/laporan and /admin/audit-log routes as Owner-only', () => {
    const adminRoute = routes.find((r) => r.path === '/admin')
    expect(adminRoute?.meta?.requiresAuth).toBe(true)
    expect(adminRoute?.meta?.requiresOwner).toBe(true)
    const childNames = (adminRoute?.children || []).map((c) => c.name)
    expect(childNames).toContain('admin-reports')
    expect(childNames).toContain('admin-audit-logs')
  })

  it('renders Sales Overview, switches period & HPP tab, and shows explicit API error without fake zeros', async () => {
    reportsApi.getSalesSummary.mockResolvedValueOnce({
      data: {
        range: { timezone: 'Asia/Makassar', period: 'daily', from: '2026-12-28', to: '2026-12-28' },
        summary: {
          transactionCount: 3,
          posTransactionCount: 2,
          webCompletedOrderCount: 1,
          grossSales: 310000,
          discountTotal: 2000,
          netSales: 308000,
          returnCount: 1,
          reversalCount: 0,
          returnAmount: 19000,
          refundCompletedAmount: 19000,
          netSalesAfterCorrections: 289000,
        },
        series: [
          { date: '2026-12-28', netSalesAfterCorrections: 289000 },
        ],
      },
    })

    const wrapper = mount(ReportsDashboardView)
    await flushPromises()

    expect(wrapper.find('[data-testid="kpi-net-sales"]').text()).toContain('289.000')
    expect(wrapper.find('[data-testid="report-error-banner"]').exists()).toBe(false)

    // Switch to HPP tab
    reportsApi.getHppGrossProfit.mockResolvedValueOnce({
      data: {
        range: { from: '2026-12-28', to: '2026-12-28' },
        summary: { netRevenue: 289000, totalHpp: 227600, grossProfit: 61400, grossMarginPct: '21.25' },
        breakdown: {
          pos: {
            netRevenue: 249000,
            historicalCostBeforeReturns: 210000,
            goodRestockCostCredit: 15000,
            damagedNoRestockCostRetained: 0,
            grossProfit: 54000,
          },
          web: { fulfilledRevenue: 40000, refundAdjustment: 0, historicalHpp: 32600, grossProfit: 7400 },
        },
        formulaNotes: { posRule: 'POS MWA', webRule: 'Web selesai MWA' },
      },
    })

    await wrapper.find('[data-testid="report-tab-hpp"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="kpi-gross-profit"]').text()).toContain('61.400')

    // Simulate API error on switching to cash flow tab -> MUST show error banner, NOT hide as Rp0!
    reportsApi.getPaymentsCashFlow.mockRejectedValueOnce(new Error('Koneksi API terputus'))
    await wrapper.find('[data-testid="report-tab-payments"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="report-error-banner"]').exists()).toBe(true)
  })

  it('renders read-only Audit Logs list, empty state, filter, and detail modal', async () => {
    reportsApi.listAuditLogs.mockResolvedValueOnce({
      data: [
        {
          id: 'log-1',
          action: 'STOCK_RECONCILIATION_PASSED',
          entityType: 'stock_reconciliation',
          entityId: null,
          actorFullName: 'Owner Toko',
          actorUsername: 'owner',
          createdAt: '2026-12-28T02:00:00.000Z',
        },
      ],
      meta: { pagination: { page: 1, limit: 25, totalItems: 1, totalPages: 1 } },
    })

    const wrapper = mount(AuditLogsView)
    await flushPromises()

    expect(wrapper.text()).toContain('STOCK_RECONCILIATION_PASSED')
    expect(wrapper.text()).toContain('Owner Toko')

    reportsApi.getAuditLogDetail.mockResolvedValueOnce({
      data: {
        id: 'log-1',
        action: 'STOCK_RECONCILIATION_PASSED',
        entityType: 'stock_reconciliation',
        entityId: null,
        actorFullName: 'Owner Toko',
        afterData: { overallStatus: 'PASSED' },
        createdAt: '2026-12-28T02:00:00.000Z',
      },
    })

    await wrapper.find('[data-testid="audit-detail-btn-log-1"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="audit-detail-modal"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="audit-detail-modal"]').text()).toContain('PASSED')

    // Empty state on filtered search
    reportsApi.listAuditLogs.mockResolvedValueOnce({
      data: [],
      meta: { pagination: { page: 1, limit: 25, totalItems: 0, totalPages: 1 } },
    })
    await wrapper.find('[data-testid="audit-filter-action"]').setValue('NON_EXISTENT')
    await wrapper.find('[data-testid="audit-apply-filter-btn"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="audit-empty"]').exists()).toBe(true)
  })
})
