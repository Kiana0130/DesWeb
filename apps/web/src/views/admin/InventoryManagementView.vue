<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue'
import {
  AlertTriangle,
  ArrowLeftRight,
  Boxes,
  ClipboardCheck,
  History,
  Pencil,
  Plus,
  RefreshCw,
  ShoppingCart,
  SlidersHorizontal,
  Trash2,
} from '@lucide/vue'

import { catalogApi, generateIdempotencyKey, inventoryApi, mapApiErrorMessage } from '@/api'
import BaseButton from '@/components/common/BaseButton.vue'
import BaseModal from '@/components/common/BaseModal.vue'
import ConfirmDialog from '@/components/common/ConfirmDialog.vue'
import EmptyState from '@/components/common/EmptyState.vue'
import FormField from '@/components/common/FormField.vue'
import InfoBanner from '@/components/common/InfoBanner.vue'
import PaginationBar from '@/components/common/PaginationBar.vue'
import StatusBadge from '@/components/common/StatusBadge.vue'
import { formatRupiah } from '@/composables/useFormatRupiah'
import { useToast } from '@/composables/useToast'
import { formatDateTimeWita } from '@/utils/date'
import { formatQty, parseQtyNumber, toDecimal3String, toDecimal4String } from '@/utils/decimal'

const toast = useToast()

const activeTab = ref('pools')
const loading = ref(false)
const error = ref('')

const pools = ref([])
const products = ref([])
const lowStock = ref([])
const shoppingList = ref([])
const movements = ref([])
const movementsPagination = ref({ page: 1, limit: 20, totalItems: 0, totalPages: 0 })
const movementFilter = reactive({ stockPoolId: '', movementType: '', from: '', to: '' })

// Pool config modal (NO stock balance fields allowed!)
const poolModalOpen = ref(false)
const editingPool = ref(null)
const savingPool = ref(false)
const poolForm = reactive({
  productId: '',
  name: '',
  baseUnit: 'pcs',
  minStockQty: '0',
  targetStockQty: '10',
  isActive: true,
})

// Opening balance form
const openingForm = reactive({ stockPoolId: '', qty: '', unitCost: '', reason: '' })
const savingOpening = ref(false)

// Adjustment form
const adjForm = reactive({ stockPoolId: '', direction: 'IN', qty: '', unitCost: '', reason: '' })
const savingAdj = ref(false)

// Package break form
const breakForm = reactive({
  productId: '',
  sourcePoolId: '',
  targetPoolId: '',
  sourceQtyDeducted: '',
  conversionFactor: '',
  note: '',
})
const confirmBreakOpen = ref(false)
const savingBreak = ref(false)

// Hard delete product from Inventaris
const deleteProductOpen = ref(false)
const deleteProductTarget = ref(null)
const deletingProduct = ref(false)

// Reconciliation (read-only)
const reconciling = ref(false)
const reconcilePoolId = ref('')
const reconcileReport = ref(null)

const inputClass =
  'h-11 w-full rounded-xl border border-line bg-white px-3.5 text-sm text-ink focus:border-brand-400 disabled:bg-surface disabled:text-muted'

const separateProducts = computed(() =>
  products.value.filter((p) => p.stockMode === 'SEPARATE' && (p.stockPools?.length ?? 0) >= 2),
)
const breakPoolsForProduct = computed(() =>
  pools.value.filter((p) => p.productId === breakForm.productId && p.isActive),
)
const breakPreviewTargetQty = computed(() => {
  const src = parseQtyNumber(breakForm.sourceQtyDeducted)
  const factor = parseQtyNumber(breakForm.conversionFactor)
  if (src <= 0 || factor <= 0) return 0
  return Math.round(src * factor * 1000) / 1000
})

const MOVEMENT_TYPES = [
  'OPENING_BALANCE',
  'PURCHASE_IN',
  'SALE_OUT',
  'SALE_RETURN_IN',
  'PACKAGE_BREAK_OUT',
  'PACKAGE_BREAK_IN',
  'ADJUSTMENT_IN',
  'ADJUSTMENT_OUT',
  'WEB_ORDER_RESERVE',
  'WEB_ORDER_RELEASE',
  'WEB_ORDER_FULFILL',
]

async function loadPoolsAndProducts() {
  loading.value = true
  error.value = ''
  try {
    const [poolsRes, productsRes] = await Promise.all([
      inventoryApi.listStockPools(),
      catalogApi.listAllProducts({ sort: 'name_asc' }),
    ])
    pools.value = Array.isArray(poolsRes.data) ? poolsRes.data : []
    products.value = Array.isArray(productsRes.data) ? productsRes.data : []
    if (!openingForm.stockPoolId && pools.value[0]) openingForm.stockPoolId = pools.value[0].id
    if (!adjForm.stockPoolId && pools.value[0]) adjForm.stockPoolId = pools.value[0].id
    if (!breakForm.productId && separateProducts.value[0]) {
      breakForm.productId = separateProducts.value[0].id
    }
  } catch (err) {
    error.value = mapApiErrorMessage(err, 'Gagal memuat data stock pool.')
  } finally {
    loading.value = false
  }
}

async function loadMovements(page = 1) {
  loading.value = true
  error.value = ''
  try {
    const res = await inventoryApi.listStockMovements({
      stockPoolId: movementFilter.stockPoolId || undefined,
      movementType: movementFilter.movementType || undefined,
      from: movementFilter.from || undefined,
      to: movementFilter.to || undefined,
      page,
      limit: 20,
    })
    movements.value = Array.isArray(res.data) ? res.data : []
    movementsPagination.value = res.pagination ?? {
      page,
      limit: 20,
      totalItems: movements.value.length,
      totalPages: 1,
    }
  } catch (err) {
    error.value = mapApiErrorMessage(err, 'Gagal memuat kartu stok.')
  } finally {
    loading.value = false
  }
}

async function loadAlertsAndShopping() {
  loading.value = true
  error.value = ''
  try {
    const [lowRes, shopRes] = await Promise.all([
      inventoryApi.listLowStock(),
      inventoryApi.listShoppingList(),
    ])
    lowStock.value = Array.isArray(lowRes.data) ? lowRes.data : []
    shoppingList.value = Array.isArray(shopRes.data) ? shopRes.data : []
  } catch (err) {
    error.value = mapApiErrorMessage(err, 'Gagal memuat daftar stok menipis dan belanja.')
  } finally {
    loading.value = false
  }
}

watch(activeTab, (tab) => {
  if (tab === 'movements') loadMovements(1)
  if (tab === 'alerts') loadAlertsAndShopping()
})

watch(
  () => breakForm.productId,
  () => {
    const list = breakPoolsForProduct.value
    breakForm.sourcePoolId = list[0]?.id ?? ''
    breakForm.targetPoolId = list[1]?.id ?? ''
  },
)

function openCreatePool() {
  editingPool.value = null
  poolForm.productId = products.value.find((p) => p.stockMode === 'SEPARATE')?.id ?? products.value[0]?.id ?? ''
  poolForm.name = ''
  poolForm.baseUnit = 'pcs'
  poolForm.minStockQty = '0'
  poolForm.targetStockQty = '10'
  poolForm.isActive = true
  poolModalOpen.value = true
}

function openEditPool(pool) {
  editingPool.value = pool
  poolForm.productId = pool.productId
  poolForm.name = pool.name
  poolForm.baseUnit = pool.baseUnit
  poolForm.minStockQty = String(pool.minStockQty)
  poolForm.targetStockQty = String(pool.targetStockQty)
  poolForm.isActive = pool.isActive !== false
  poolModalOpen.value = true
}

function jumpToAdjustPool(pool) {
  openingForm.stockPoolId = pool.id
  adjForm.stockPoolId = pool.id
  activeTab.value = 'mutations'
}

function sellPriceInfo(productId) {
  const prod = products.value.find((p) => p.id === productId)
  const units = prod?.units ?? []
  const u = units.find((x) => x.isDefaultWebUnit) ?? units[0]
  if (!u) return null
  return {
    price: Number(u.sellPrice) || 0,
    unitName: u.name || u.unitSymbol || 'satuan',
  }
}

function askHardDeletePoolProduct(pool) {
  deleteProductTarget.value = { id: pool.productId, name: pool.productName }
  deleteProductOpen.value = true
}

async function confirmHardDeletePoolProduct() {
  const target = deleteProductTarget.value
  deleteProductOpen.value = false
  deleteProductTarget.value = null
  if (!target || deletingProduct.value) return
  deletingProduct.value = true
  try {
    await catalogApi.deleteProduct(target.id)
    toast.success(
      'Barang dihapus permanen',
      `${target.name} berhasil dihapus permanen beserta stok dan satuannya.`,
    )
    await loadPoolsAndProducts()
  } catch (err) {
    toast.error('Tidak dapat menghapus permanen', mapApiErrorMessage(err))
  } finally {
    deletingProduct.value = false
  }
}

async function handleSavePool() {
  if (savingPool.value) return
  savingPool.value = true
  try {
    if (editingPool.value) {
      await inventoryApi.updateStockPool(editingPool.value.id, {
        name: poolForm.name.trim(),
        minStockQty: toDecimal3String(poolForm.minStockQty),
        targetStockQty: toDecimal3String(poolForm.targetStockQty),
        isActive: poolForm.isActive,
      })
      toast.success('Konfigurasi pool diperbarui', `Pool ${poolForm.name} berhasil disimpan.`)
    } else {
      await inventoryApi.createStockPool(poolForm.productId, {
        name: poolForm.name.trim(),
        baseUnit: poolForm.baseUnit.trim(),
        minStockQty: toDecimal3String(poolForm.minStockQty),
        targetStockQty: toDecimal3String(poolForm.targetStockQty),
      })
      toast.success('Stock pool ditambahkan', `Pool ${poolForm.name} berhasil dibuat.`)
    }
    poolModalOpen.value = false
    await loadPoolsAndProducts()
  } catch (err) {
    toast.error('Gagal menyimpan stock pool', mapApiErrorMessage(err))
  } finally {
    savingPool.value = false
  }
}

async function handleOpeningBalance() {
  if (savingOpening.value) return
  if (!openingForm.stockPoolId || parseQtyNumber(openingForm.qty) <= 0) {
    toast.error('Input tidak lengkap', 'Pilih stock pool dan isi kuantitas > 0.')
    return
  }
  savingOpening.value = true
  try {
    const res = await inventoryApi.recordOpeningBalance(
      {
        stockPoolId: openingForm.stockPoolId,
        qty: toDecimal3String(openingForm.qty),
        unitCost: toDecimal4String(openingForm.unitCost || 0),
        reason: openingForm.reason.trim() || undefined,
      },
      generateIdempotencyKey(),
    )
    toast.success(
      'Saldo awal dicatat',
      `Stok fisik kini ${formatQty(res.data?.onHandQty)} (seq #${res.data?.poolSeq}).`,
    )
    openingForm.qty = ''
    openingForm.unitCost = ''
    openingForm.reason = ''
    await loadPoolsAndProducts()
  } catch (err) {
    toast.error('Gagal mencatat saldo awal', mapApiErrorMessage(err))
  } finally {
    savingOpening.value = false
  }
}

async function handleAdjustment() {
  if (savingAdj.value) return
  if (!adjForm.stockPoolId || parseQtyNumber(adjForm.qty) <= 0 || !adjForm.reason.trim()) {
    toast.error('Input tidak lengkap', 'Stock pool, kuantitas > 0, dan alasan wajib diisi.')
    return
  }
  savingAdj.value = true
  try {
    const payload = {
      stockPoolId: adjForm.stockPoolId,
      direction: adjForm.direction,
      qty: toDecimal3String(adjForm.qty),
      reason: adjForm.reason.trim(),
    }
    if (adjForm.direction === 'IN' && adjForm.unitCost !== '') {
      payload.unitCost = toDecimal4String(adjForm.unitCost)
    }
    const res = await inventoryApi.recordStockAdjustment(payload, generateIdempotencyKey())
    toast.success(
      'Penyesuaian stok dicatat',
      `${res.data?.movementType} berhasil · stok kini ${formatQty(res.data?.onHandQty)}.`,
    )
    adjForm.qty = ''
    adjForm.unitCost = ''
    adjForm.reason = ''
    await loadPoolsAndProducts()
  } catch (err) {
    toast.error('Gagal mencatat penyesuaian', mapApiErrorMessage(err))
  } finally {
    savingAdj.value = false
  }
}

function requestPackageBreak() {
  if (
    !breakForm.sourcePoolId ||
    !breakForm.targetPoolId ||
    breakForm.sourcePoolId === breakForm.targetPoolId ||
    breakPreviewTargetQty.value <= 0
  ) {
    toast.error('Input tidak valid', 'Pilih dua pool berbeda pada produk yang sama dan isi jumlah & konversi > 0.')
    return
  }
  confirmBreakOpen.value = true
}

async function confirmPackageBreak() {
  confirmBreakOpen.value = false
  savingBreak.value = true
  try {
    const res = await inventoryApi.recordPackageBreak(
      {
        sourcePoolId: breakForm.sourcePoolId,
        targetPoolId: breakForm.targetPoolId,
        sourceQtyDeducted: toDecimal3String(breakForm.sourceQtyDeducted),
        conversionFactor: toDecimal3String(breakForm.conversionFactor),
        note: breakForm.note.trim() || undefined,
      },
      generateIdempotencyKey(),
    )
    toast.success(
      'Pecah kemasan berhasil',
      `Menambah ${formatQty(res.data?.targetQtyAdded)} ke pool tujuan secara atomik.`,
    )
    breakForm.sourceQtyDeducted = ''
    breakForm.conversionFactor = ''
    breakForm.note = ''
    await loadPoolsAndProducts()
  } catch (err) {
    toast.error('Gagal memecah kemasan', mapApiErrorMessage(err))
  } finally {
    savingBreak.value = false
  }
}

async function runReconcile() {
  if (reconciling.value) return
  reconciling.value = true
  try {
    const res = await inventoryApi.reconcileInventory(
      reconcilePoolId.value ? { stockPoolId: reconcilePoolId.value } : {},
    )
    reconcileReport.value = res.data
    if (res.data?.overallStatus === 'PASSED') {
      toast.success('Rekonsiliasi stok PASSED', 'Seluruh pool dan ledger stok konsisten.')
    } else {
      toast.warning('Anomali terdeteksi', `Terdapat ${res.data?.anomalousPools ?? 0} pool dengan anomali.`)
    }
  } catch (err) {
    toast.error('Gagal menjalankan rekonsiliasi', mapApiErrorMessage(err))
  } finally {
    reconciling.value = false
  }
}

function poolLabel(poolId) {
  const p = pools.value.find((item) => item.id === poolId)
  return p ? `${p.productName} — ${p.name}` : poolId
}

function healthTone(health) {
  if (health === 'OUT_OF_STOCK') return 'danger'
  if (health === 'LOW_STOCK') return 'warning'
  return 'success'
}

const tabs = [
  { id: 'pools', label: 'Stock Pools', icon: Boxes },
  { id: 'mutations', label: 'Saldo Awal & Penyesuaian', icon: SlidersHorizontal },
  { id: 'break', label: 'Pecah Kemasan', icon: ArrowLeftRight },
  { id: 'movements', label: 'Kartu Stok', icon: History },
  { id: 'alerts', label: 'Stok Menipis & Belanja', icon: ShoppingCart },
  { id: 'reconcile', label: 'Rekonsiliasi', icon: ClipboardCheck },
]

onMounted(() => {
  loadPoolsAndProducts()
})
</script>

<template>
  <div class="space-y-6">
    <header class="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 class="text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">Inventaris & Stok</h1>
        <p class="mt-1 text-sm leading-relaxed text-muted">
          Pantau stock pool, mutasi stok atomik, pecah kemasan, daftar belanja otomatis, dan
          rekonsiliasi ledger.
        </p>
      </div>
      <div class="flex items-center gap-2">
        <BaseButton variant="outline" size="sm" :loading="loading" @click="loadPoolsAndProducts">
          <template #icon-left>
            <RefreshCw class="h-3.5 w-3.5" />
          </template>
          Muat Ulang
        </BaseButton>
        <BaseButton size="sm" @click="openCreatePool">
          <template #icon-left>
            <Plus class="h-4 w-4" />
          </template>
          Tambah Pool
        </BaseButton>
      </div>
    </header>

    <div class="flex flex-wrap gap-1.5">
      <button
        v-for="t in tabs"
        :key="t.id"
        type="button"
        class="inline-flex h-10 shrink-0 items-center gap-2 rounded-xl px-3.5 text-sm font-semibold transition-colors"
        :class="
          activeTab === t.id
            ? 'bg-forest-700 text-white shadow-sm'
            : 'border border-line bg-white text-ink-soft hover:bg-mint-50'
        "
        @click="activeTab = t.id"
      >
        <component :is="t.icon" class="h-4 w-4" :stroke-width="1.9" aria-hidden="true" />
        {{ t.label }}
      </button>
    </div>

    <InfoBanner v-if="error" variant="error" title="Gagal memuat data inventaris" :description="error" />

    <!-- TAB 1: STOCK POOLS -->
    <section v-if="activeTab === 'pools'" class="space-y-4">
      <div
        v-if="pools.length > 0"
        class="overflow-hidden rounded-card border border-line bg-white shadow-card"
      >
        <div
          class="hidden border-b border-line px-5 py-3 text-[11px] font-bold tracking-[0.1em] text-muted uppercase lg:grid lg:grid-cols-[minmax(0,2fr)_6rem_5.5rem_6rem_7rem_7.5rem_5.5rem_11.5rem] lg:gap-3"
        >
          <span>Barang &amp; Harga Jual</span>
          <span>Stok Fisik</span>
          <span>Ditahan Web</span>
          <span>Siap Jual</span>
          <span>Min / Target</span>
          <span>Harga Beli Agen</span>
          <span>Status</span>
          <span class="text-right">Aksi</span>
        </div>

        <ul class="divide-y divide-line">
          <li v-for="pool in pools" :key="pool.id" class="px-4 py-4 sm:px-5">
            <div
              class="grid grid-cols-2 gap-3 lg:grid-cols-[minmax(0,2fr)_6rem_5.5rem_6rem_7rem_7.5rem_5.5rem_11.5rem] lg:items-center lg:gap-3"
            >
              <div class="col-span-2 min-w-0 lg:col-span-1">
                <p class="truncate text-sm font-extrabold text-ink">{{ pool.productName }}</p>
                <p class="text-xs text-muted">
                  {{ pool.name }} · Satuan hitung stok: <strong class="text-ink-soft">{{ pool.baseUnit }}</strong>
                </p>
                <p v-if="sellPriceInfo(pool.productId)" class="mt-0.5 text-xs font-bold text-forest-700">
                  Harga Jual: {{ formatRupiah(sellPriceInfo(pool.productId).price) }} /
                  {{ sellPriceInfo(pool.productId).unitName }}
                </p>
              </div>
              <div>
                <p class="text-[11px] font-semibold text-muted lg:hidden">Stok Fisik (Jumlah Barang)</p>
                <p class="text-sm font-bold text-ink tabular-nums">
                  {{ formatQty(pool.onHandQty) }} <span class="text-xs font-semibold text-muted">{{ pool.baseUnit }}</span>
                </p>
              </div>
              <div>
                <p class="text-[11px] font-semibold text-muted lg:hidden">Ditahan Pesanan Web</p>
                <p class="text-sm font-semibold text-sky-700 tabular-nums">
                  {{ formatQty(pool.reservedQty) }} <span class="text-xs font-normal text-muted">{{ pool.baseUnit }}</span>
                </p>
              </div>
              <div>
                <p class="text-[11px] font-semibold text-muted lg:hidden">Stok Siap Jual</p>
                <p class="text-sm font-extrabold text-forest-700 tabular-nums">
                  {{ formatQty(pool.availableQty) }} <span class="text-xs font-semibold text-forest-600">{{ pool.baseUnit }}</span>
                </p>
              </div>
              <div>
                <p class="text-[11px] font-semibold text-muted lg:hidden">Batas Min / Target Stok</p>
                <p class="text-xs text-ink-soft tabular-nums">
                  {{ formatQty(pool.minStockQty) }} / {{ formatQty(pool.targetStockQty) }} {{ pool.baseUnit }}
                </p>
              </div>
              <div>
                <p class="text-[11px] font-semibold text-muted lg:hidden">Harga Beli Agen (Modal)</p>
                <p class="text-xs font-bold text-ink tabular-nums">
                  {{ formatRupiah(Number(pool.avgUnitCost)) }}
                  <span class="font-normal text-muted">/ {{ pool.baseUnit }}</span>
                </p>
              </div>
              <div>
                <StatusBadge
                  kind="generic"
                  :label="
                    pool.stockHealth === 'OUT_OF_STOCK'
                      ? 'Habis'
                      : pool.stockHealth === 'LOW_STOCK'
                        ? 'Menipis'
                        : 'Sehat'
                  "
                  :tone="healthTone(pool.stockHealth)"
                />
              </div>
              <div class="col-span-2 flex items-center justify-end gap-1.5 lg:col-span-1">
                <button
                  type="button"
                  class="inline-flex h-9 items-center gap-1 rounded-xl border border-brand-200 bg-mint-50 px-2.5 text-xs font-bold whitespace-nowrap text-forest-800 hover:bg-mint-100"
                  title="Tambah atau kurangi jumlah stok fisik barang ini"
                  @click="jumpToAdjustPool(pool)"
                >
                  <SlidersHorizontal class="h-3.5 w-3.5 shrink-0" />
                  Atur Stok
                </button>
                <button
                  type="button"
                  class="flex h-9 w-9 items-center justify-center rounded-xl border border-line text-ink-soft hover:bg-mint-50 hover:text-forest-700"
                  title="Edit batas min/target stok (tanpa mengubah jumlah fisik)"
                  @click="openEditPool(pool)"
                >
                  <Pencil class="h-4 w-4" />
                </button>
                <button
                  type="button"
                  class="flex h-9 w-9 items-center justify-center rounded-xl border border-rose-200 bg-rose-50 text-rose-600 hover:bg-rose-100 hover:text-rose-700"
                  :title="`Hapus permanen ${pool.productName}`"
                  :aria-label="`Hapus permanen ${pool.productName}`"
                  @click="askHardDeletePoolProduct(pool)"
                >
                  <Trash2 class="h-4 w-4" />
                </button>
              </div>
            </div>
          </li>
        </ul>
      </div>
      <EmptyState
        v-else-if="!loading"
        title="Belum ada stock pool"
        description="Buat produk terlebih dahulu untuk menghasilkan stock pool."
        :icon="Boxes"
      />
    </section>

    <!-- TAB 2: OPENING BALANCE & ADJUSTMENT -->
    <section v-if="activeTab === 'mutations'" class="grid gap-5 lg:grid-cols-2">
      <div class="rounded-card border border-line bg-white p-5 shadow-card">
        <h2 class="text-base font-extrabold text-ink">Saldo Awal (Opening Balance)</h2>
        <p class="mt-1 text-xs text-muted">
          Mencatat stok awal dan modal dasar pada stock pool baru melalui ledger
          <code class="font-mono">OPENING_BALANCE</code>.
        </p>

        <form class="mt-4 space-y-3" @submit.prevent="handleOpeningBalance">
          <FormField id="ob-pool" label="Stock Pool" required>
            <select id="ob-pool" v-model="openingForm.stockPoolId" :class="inputClass">
              <option v-for="p in pools" :key="p.id" :value="p.id">
                {{ p.productName }} — {{ p.name }} (Fisik: {{ formatQty(p.onHandQty) }} {{ p.baseUnit }})
              </option>
            </select>
          </FormField>

          <div class="grid gap-3 sm:grid-cols-2">
            <FormField id="ob-qty" label="Kuantitas Awal" required>
              <input
                id="ob-qty"
                v-model="openingForm.qty"
                type="number"
                min="0.001"
                step="0.001"
                placeholder="20"
                :class="inputClass"
              />
            </FormField>
            <FormField id="ob-cost" label="Modal per Satuan Dasar (Rp)" required>
              <input
                id="ob-cost"
                v-model="openingForm.unitCost"
                type="number"
                min="0"
                step="1"
                placeholder="15000"
                :class="inputClass"
              />
            </FormField>
          </div>

          <FormField id="ob-reason" label="Keterangan (opsional)">
            <input
              id="ob-reason"
              v-model="openingForm.reason"
              type="text"
              placeholder="Stok opname awal pembukaan sistem"
              :class="inputClass"
            />
          </FormField>

          <BaseButton type="submit" :loading="savingOpening" block>
            Catat Saldo Awal
          </BaseButton>
        </form>
      </div>

      <div class="rounded-card border border-line bg-white p-5 shadow-card">
        <h2 class="text-base font-extrabold text-ink">Penyesuaian Stok (Adjustment IN / OUT)</h2>
        <p class="mt-1 text-xs text-muted">
          Mencatat koreksi opname, barang rusak, atau selisih stok dengan alasan wajib.
        </p>

        <form class="mt-4 space-y-3" @submit.prevent="handleAdjustment">
          <FormField id="adj-pool" label="Stock Pool" required>
            <select id="adj-pool" v-model="adjForm.stockPoolId" :class="inputClass">
              <option v-for="p in pools" :key="p.id" :value="p.id">
                {{ p.productName }} — {{ p.name }} (Tersedia: {{ formatQty(p.availableQty) }} {{ p.baseUnit }})
              </option>
            </select>
          </FormField>

          <div class="grid gap-3 sm:grid-cols-2">
            <FormField id="adj-dir" label="Arah Mutasi" required>
              <select id="adj-dir" v-model="adjForm.direction" :class="inputClass">
                <option value="IN">IN (Tambah Stok)</option>
                <option value="OUT">OUT (Kurangi Stok)</option>
              </select>
            </FormField>
            <FormField id="adj-qty" label="Kuantitas" required>
              <input
                id="adj-qty"
                v-model="adjForm.qty"
                type="number"
                min="0.001"
                step="0.001"
                placeholder="1"
                :class="inputClass"
              />
            </FormField>
          </div>

          <FormField
            v-if="adjForm.direction === 'IN'"
            id="adj-cost"
            label="Modal Satuan (opsional, default MWA saat ini)"
          >
            <input
              id="adj-cost"
              v-model="adjForm.unitCost"
              type="number"
              min="0"
              step="1"
              placeholder="Kosongkan untuk pakai MWA saat ini"
              :class="inputClass"
            />
          </FormField>

          <FormField id="adj-reason" label="Alasan Penyesuaian" required>
            <input
              id="adj-reason"
              v-model="adjForm.reason"
              type="text"
              placeholder="Contoh: Selisih hasil stok opname mingguan / kemasan bocor"
              :class="inputClass"
            />
          </FormField>

          <BaseButton type="submit" :loading="savingAdj" block>
            Simpan Penyesuaian Stok
          </BaseButton>
        </form>
      </div>
    </section>

    <!-- TAB 3: PACKAGE BREAK -->
    <section v-if="activeTab === 'break'" class="rounded-card border border-line bg-white p-5 shadow-card">
      <h2 class="text-base font-extrabold text-ink">Pemecahan Kemasan (Package Break)</h2>
      <p class="mt-1 text-xs text-muted">
        Memindahkan stok dan biaya modal MWA secara atomik antar stock pool pada produk bermode
        <code class="font-mono">SEPARATE</code>.
      </p>

      <div v-if="separateProducts.length === 0" class="mt-4">
        <InfoBanner
          variant="info"
          title="Belum ada produk dengan mode SEPARATE dan minimal 2 pool"
          description="Pemecahan kemasan tersedia untuk produk yang memiliki minimal dua stock pool terpisah (mis. Karton → Pcs)."
        />
      </div>

      <form v-else class="mt-4 grid gap-4 sm:grid-cols-2" @submit.prevent="requestPackageBreak">
        <FormField id="brk-prod" label="Produk (Mode SEPARATE)" required class="sm:col-span-2">
          <select id="brk-prod" v-model="breakForm.productId" :class="inputClass">
            <option v-for="prod in separateProducts" :key="prod.id" :value="prod.id">
              {{ prod.name }}
            </option>
          </select>
        </FormField>

        <FormField id="brk-src" label="Pool Sumber (Dikurangi)" required>
          <select id="brk-src" v-model="breakForm.sourcePoolId" :class="inputClass">
            <option v-for="p in breakPoolsForProduct" :key="p.id" :value="p.id">
              {{ p.name }} (Tersedia: {{ formatQty(p.availableQty) }} {{ p.baseUnit }})
            </option>
          </select>
        </FormField>

        <FormField id="brk-tgt" label="Pool Tujuan (Ditambah)" required>
          <select id="brk-tgt" v-model="breakForm.targetPoolId" :class="inputClass">
            <option v-for="p in breakPoolsForProduct" :key="p.id" :value="p.id">
              {{ p.name }} (Fisik: {{ formatQty(p.onHandQty) }} {{ p.baseUnit }})
            </option>
          </select>
        </FormField>

        <FormField id="brk-qty" label="Jumlah Sumber Dipecah" required>
          <input
            id="brk-qty"
            v-model="breakForm.sourceQtyDeducted"
            type="number"
            min="0.001"
            step="0.001"
            placeholder="1"
            :class="inputClass"
          />
        </FormField>

        <FormField id="brk-factor" label="Faktor Konversi (Isi per 1 sumber)" required>
          <input
            id="brk-factor"
            v-model="breakForm.conversionFactor"
            type="number"
            min="0.001"
            step="0.001"
            placeholder="12"
            :class="inputClass"
          />
        </FormField>

        <FormField id="brk-note" label="Catatan (opsional)" class="sm:col-span-2">
          <input
            id="brk-note"
            v-model="breakForm.note"
            type="text"
            placeholder="Contoh: Buka 1 karton untuk isi rak eceran"
            :class="inputClass"
          />
        </FormField>

        <div class="rounded-xl bg-mint-50 p-3.5 text-sm text-forest-700 sm:col-span-2">
          Pratinjau konversi:
          <strong>{{ formatQty(breakForm.sourceQtyDeducted || 0) }}</strong> sumber ×
          <strong>{{ formatQty(breakForm.conversionFactor || 0) }}</strong> =
          <strong>{{ formatQty(breakPreviewTargetQty) }}</strong> masuk ke pool tujuan (saldo akhir
          dan MWA dihitung atomik oleh server).
        </div>

        <div class="sm:col-span-2">
          <BaseButton type="submit" :loading="savingBreak">Proses Pecah Kemasan</BaseButton>
        </div>
      </form>
    </section>

    <!-- TAB 4: MOVEMENTS -->
    <section v-if="activeTab === 'movements'" class="space-y-4">
      <div class="grid gap-3 rounded-card border border-line bg-white p-4 shadow-card sm:grid-cols-2 lg:grid-cols-5">
        <select v-model="movementFilter.stockPoolId" :class="inputClass">
          <option value="">Semua Stock Pool</option>
          <option v-for="p in pools" :key="p.id" :value="p.id">{{ p.productName }} — {{ p.name }}</option>
        </select>

        <select v-model="movementFilter.movementType" :class="inputClass">
          <option value="">Semua Jenis Mutasi</option>
          <option v-for="mt in MOVEMENT_TYPES" :key="mt" :value="mt">{{ mt }}</option>
        </select>

        <input v-model="movementFilter.from" type="date" :class="inputClass" aria-label="Tanggal mulai (WITA)" />
        <input v-model="movementFilter.to" type="date" :class="inputClass" aria-label="Tanggal akhir (WITA)" />

        <BaseButton :loading="loading" @click="loadMovements(1)">Terapkan Filter</BaseButton>
      </div>

      <div
        v-if="movements.length > 0"
        class="overflow-hidden rounded-card border border-line bg-white shadow-card"
      >
        <ul class="divide-y divide-line">
          <li v-for="m in movements" :key="m.id" class="px-4 py-3.5 text-sm sm:px-5">
            <div class="flex flex-wrap items-start justify-between gap-2">
              <div class="min-w-0">
                <p class="font-bold text-ink">
                  {{ poolLabel(m.stockPoolId) }}
                  <span class="ml-1 font-mono text-xs text-muted">#{{ m.poolSeq }}</span>
                </p>
                <p class="mt-0.5 text-xs text-muted">
                  {{ formatDateTimeWita(m.createdAt) }}
                  <span v-if="m.reason"> · {{ m.reason }}</span>
                </p>
              </div>

              <div class="flex flex-wrap items-center gap-2">
                <StatusBadge kind="generic" :label="m.movementType" tone="info" />
                <span
                  class="font-mono text-sm font-extrabold tabular-nums"
                  :class="parseQtyNumber(m.qtyDelta) >= 0 ? 'text-brand-700' : 'text-rose-600'"
                >
                  {{ parseQtyNumber(m.qtyDelta) > 0 ? '+' : '' }}{{ formatQty(m.qtyDelta) }}
                </span>
              </div>
            </div>
            <p class="mt-1.5 text-xs text-ink-soft tabular-nums">
              Fisik: {{ formatQty(m.onHandBefore) }} → <strong>{{ formatQty(m.onHandAfter) }}</strong>
              · Reservasi: {{ formatQty(m.reservedBefore) }} → {{ formatQty(m.reservedAfter) }}
              · MWA: {{ formatRupiah(Number(m.avgCostBefore)) }} → {{ formatRupiah(Number(m.avgCostAfter)) }}
            </p>
          </li>
        </ul>
      </div>

      <EmptyState
        v-else-if="!loading"
        title="Belum ada mutasi stok"
        description="Riwayat pergerakan stok akan tercatat otomatis di sini."
        :icon="History"
      />

      <PaginationBar
        :page="movementsPagination.page"
        :total-pages="movementsPagination.totalPages"
        :total-items="movementsPagination.totalItems"
        :loading="loading"
        @change="loadMovements"
      />
    </section>

    <!-- TAB 5: LOW STOCK & SHOPPING LIST -->
    <section v-if="activeTab === 'alerts'" class="grid gap-5 lg:grid-cols-2">
      <div class="rounded-card border border-line bg-white p-5 shadow-card">
        <h2 class="text-base font-extrabold text-ink">Peringatan Stok Menipis ({{ lowStock.length }})</h2>
        <ul v-if="lowStock.length > 0" class="mt-3 divide-y divide-line">
          <li v-for="p in lowStock" :key="p.id" class="flex items-center justify-between gap-3 py-3 text-sm">
            <div class="min-w-0">
              <p class="truncate font-bold text-ink">{{ p.productName }} — {{ p.name }}</p>
              <p class="text-xs text-muted">
                Tersedia {{ formatQty(p.availableQty) }} {{ p.baseUnit }} (Min {{ formatQty(p.minStockQty) }})
              </p>
            </div>
            <StatusBadge
              kind="generic"
              :label="p.stockHealth === 'OUT_OF_STOCK' ? 'Habis' : 'Menipis'"
              :tone="healthTone(p.stockHealth)"
            />
          </li>
        </ul>
        <p v-else class="mt-3 text-sm text-muted">Semua stock pool berada di atas batas minimum.</p>
      </div>

      <div class="rounded-card border border-line bg-white p-5 shadow-card">
        <h2 class="text-base font-extrabold text-ink">
          Daftar Belanja Otomatis ({{ shoppingList.length }})
        </h2>
        <p class="mt-1 text-xs text-muted">
          Dihitung server berdasarkan <code class="font-mono">max(0, target - tersedia)</code>.
        </p>
        <ul v-if="shoppingList.length > 0" class="mt-3 divide-y divide-line">
          <li
            v-for="item in shoppingList"
            :key="item.stockPoolId"
            class="flex items-center justify-between gap-3 py-3 text-sm"
          >
            <div class="min-w-0">
              <p class="truncate font-bold text-ink">{{ item.productName }} — {{ item.poolName }}</p>
              <p class="text-xs text-muted">
                Tersedia {{ formatQty(item.availableQty) }} · Target {{ formatQty(item.targetStockQty) }} {{ item.baseUnit }}
              </p>
            </div>
            <div class="text-right">
              <p class="font-extrabold text-forest-700 tabular-nums">
                Beli {{ formatQty(item.suggestedBuyQty) }} {{ item.baseUnit }}
              </p>
              <p class="text-xs text-muted tabular-nums">
                Est. {{ formatRupiah(item.estimatedBuyCost) }}
              </p>
            </div>
          </li>
        </ul>
        <p v-else class="mt-3 text-sm text-muted">Tidak ada barang yang perlu dibelanjakan saat ini.</p>
      </div>
    </section>

    <!-- TAB 6: RECONCILIATION -->
    <section v-if="activeTab === 'reconcile'" class="space-y-4">
      <div class="rounded-card border border-line bg-white p-5 shadow-card">
        <h2 class="text-base font-extrabold text-ink">Verifikasi & Rekonsiliasi Ledger Stok</h2>
        <p class="mt-1 text-xs leading-relaxed text-muted">
          Pemeriksaan bersifat <strong>read-only</strong>: memverifikasi kelengkapan urutan
          <code class="font-mono">pool_seq</code>, kesesuaian agregat movement dengan saldo fisik,
          kontinuitas biaya MWA, dan keselarasan reservasi pesanan website. Sistem <strong>tidak</strong>
          mengubah saldo stok secara diam-diam.
        </p>

        <div class="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
          <select v-model="reconcilePoolId" :class="[inputClass, 'sm:max-w-md']">
            <option value="">Periksa seluruh stock pool</option>
            <option v-for="p in pools" :key="p.id" :value="p.id">
              {{ p.productName }} — {{ p.name }}
            </option>
          </select>

          <BaseButton :loading="reconciling" data-testid="run-reconcile" @click="runReconcile">
            <template #icon-left>
              <ClipboardCheck class="h-4 w-4" />
            </template>
            Jalankan Verifikasi Stok
          </BaseButton>
        </div>

        <div v-if="reconcileReport" class="mt-5 space-y-4">
          <div class="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface p-4">
            <StatusBadge
              kind="generic"
              size="md"
              :label="reconcileReport.overallStatus"
              :tone="reconcileReport.overallStatus === 'PASSED' ? 'success' : 'danger'"
            />
            <p class="text-xs text-ink-soft">
              Diperiksa {{ formatDateTimeWita(reconcileReport.checkedAt) }} ·
              Total {{ reconcileReport.totalPoolsChecked }} pool ·
              Sehat {{ reconcileReport.healthyPools }} ·
              Pool baru kosong {{ reconcileReport.newEmptyPools }} ·
              Anomali {{ reconcileReport.anomalousPools }}
            </p>
          </div>

          <ul class="divide-y divide-line rounded-2xl border border-line">
            <li v-for="rp in reconcileReport.pools" :key="rp.stockPoolId" class="p-3.5 text-sm">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <p class="font-bold text-ink">
                  {{ rp.poolName }}
                  <span class="font-mono text-xs text-muted">
                    (seq {{ rp.lastMovementSeq }}, {{ rp.movementCount }} movement)
                  </span>
                </p>
                <StatusBadge
                  kind="generic"
                  :label="rp.classification"
                  :tone="
                    rp.classification === 'ANOMALY'
                      ? 'danger'
                      : rp.classification === 'NEW_EMPTY'
                        ? 'info'
                        : 'success'
                  "
                />
              </div>
              <div v-if="rp.anomalies?.length" class="mt-2 space-y-1">
                <p
                  v-for="(a, i) in rp.anomalies"
                  :key="i"
                  class="flex items-start gap-1.5 rounded-lg bg-rose-50 px-2.5 py-1.5 text-xs text-rose-700"
                >
                  <AlertTriangle class="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span><strong>{{ a.code }}:</strong> {{ a.message }}</span>
                </p>
              </div>
            </li>
          </ul>
        </div>
      </div>
    </section>

    <!-- MODAL TAMBAH / EDIT KONFIGURASI POOL -->
    <BaseModal
      v-model="poolModalOpen"
      :title="editingPool ? 'Edit Konfigurasi Stock Pool' : 'Tambah Stock Pool'"
      size="md"
      :closable="!savingPool"
    >
      <form id="pool-config-form" class="space-y-4" @submit.prevent="handleSavePool">
        <FormField v-if="!editingPool" id="pc-prod" label="Produk" required>
          <select id="pc-prod" v-model="poolForm.productId" :class="inputClass">
            <option v-for="prod in products" :key="prod.id" :value="prod.id">
              {{ prod.name }} ({{ prod.stockMode }})
            </option>
          </select>
        </FormField>

        <FormField id="pc-name" label="Nama Stock Pool" required>
          <input id="pc-name" v-model="poolForm.name" type="text" :class="inputClass" />
        </FormField>

        <FormField v-if="!editingPool" id="pc-base" label="Satuan Dasar" required>
          <input id="pc-base" v-model="poolForm.baseUnit" type="text" placeholder="pcs / kg / btl" :class="inputClass" />
        </FormField>

        <div class="grid gap-3 sm:grid-cols-2">
          <FormField id="pc-min" label="Minimum Stok">
            <input id="pc-min" v-model="poolForm.minStockQty" type="number" min="0" step="0.001" :class="inputClass" />
          </FormField>
          <FormField id="pc-target" label="Target Stok">
            <input id="pc-target" v-model="poolForm.targetStockQty" type="number" min="0" step="0.001" :class="inputClass" />
          </FormField>
        </div>

        <label v-if="editingPool" class="flex items-center gap-2 text-sm text-ink-soft">
          <input v-model="poolForm.isActive" type="checkbox" class="h-4 w-4 accent-brand-600" />
          Pool aktif
        </label>

        <p class="text-xs text-muted">
          Saldo stok fisik tidak dapat diubah langsung di sini; gunakan Saldo Awal, Pembelian, atau
          Penyesuaian Stok.
        </p>
      </form>

      <template #footer>
        <BaseButton variant="outline" @click="poolModalOpen = false">Batal</BaseButton>
        <BaseButton type="submit" form="pool-config-form" :loading="savingPool">Simpan</BaseButton>
      </template>
    </BaseModal>

    <ConfirmDialog
      v-model="confirmBreakOpen"
      title="Konfirmasi pecah kemasan?"
      :description="`Mengurangi ${formatQty(breakForm.sourceQtyDeducted || 0)} dari pool sumber dan menambahkan ${formatQty(breakPreviewTargetQty)} ke pool tujuan secara atomik.`"
      confirm-label="Ya, pecah kemasan"
      @confirm="confirmPackageBreak"
    />

    <ConfirmDialog
      v-model="deleteProductOpen"
      title="Hapus permanen barang ini?"
      :description="
        deleteProductTarget
          ? `${deleteProductTarget.name} beserta seluruh stok, satuan, barcode, dan fotonya akan DIHAPUS PERMANEN dari database dan tidak dapat dikembalikan. (Jika sudah pernah dipakai transaksi/pesanan, sistem akan otomatis menolak demi menjaga laporan keuangan.)`
          : ''
      "
      confirm-label="Ya, Hapus Permanen"
      variant="danger"
      @confirm="confirmHardDeletePoolProduct"
    />
  </div>
</template>
