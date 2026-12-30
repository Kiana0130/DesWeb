<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { CheckCircle2, Plus, RefreshCw, ShoppingBag, Trash2 } from '@lucide/vue'

import { catalogApi, generateIdempotencyKey, inventoryApi, mapApiErrorMessage } from '@/api'
import BaseButton from '@/components/common/BaseButton.vue'
import BaseModal from '@/components/common/BaseModal.vue'
import ConfirmDialog from '@/components/common/ConfirmDialog.vue'
import EmptyState from '@/components/common/EmptyState.vue'
import FormField from '@/components/common/FormField.vue'
import InfoBanner from '@/components/common/InfoBanner.vue'
import StatusBadge from '@/components/common/StatusBadge.vue'
import { formatRupiah } from '@/composables/useFormatRupiah'
import { useToast } from '@/composables/useToast'
import { formatDateTimeWita } from '@/utils/date'
import { formatQty, toDecimal3String } from '@/utils/decimal'

const toast = useToast()

const purchases = ref([])
const products = ref([])
const loading = ref(true)
const error = ref('')

const createOpen = ref(false)
const saving = ref(false)
const formError = ref('')
const form = reactive({
  supplierName: '',
  note: '',
  items: [],
})

const receiveConfirmOpen = ref(false)
const receiveTarget = ref(null)
const receiving = ref(false)

const inputClass =
  'h-10 w-full rounded-xl border border-line bg-white px-3 text-sm text-ink focus:border-brand-400 disabled:bg-surface disabled:text-muted'

const draftTotal = computed(() =>
  form.items.reduce((sum, item) => sum + (Math.trunc(Number(item.lineTotalCost)) || 0), 0),
)

async function loadData() {
  loading.value = true
  error.value = ''
  try {
    const [purRes, prodRes] = await Promise.all([
      inventoryApi.listPurchases(),
      catalogApi.listAllProducts({ sort: 'name_asc' }),
    ])
    purchases.value = Array.isArray(purRes.data) ? purRes.data : []
    products.value = Array.isArray(prodRes.data) ? prodRes.data : []
  } catch (err) {
    error.value = mapApiErrorMessage(err, 'Gagal memuat data pembelian.')
  } finally {
    loading.value = false
  }
}

function makeEmptyItem() {
  const firstProd = products.value[0]
  const firstPool = firstProd?.stockPools?.[0]
  const firstUnit = firstProd?.units?.[0]
  return {
    productId: firstProd?.id ?? '',
    stockPoolId: firstPool?.id ?? '',
    productUnitId: firstUnit?.id ?? '',
    purchaseUnitLabel: firstUnit?.name ?? firstPool?.baseUnit ?? 'pcs',
    qtyReceived: '1',
    baseQtyAdded: firstUnit?.deductionQty ?? '1',
    lineTotalCost: '',
  }
}

function openCreate() {
  form.supplierName = ''
  form.note = ''
  form.items = [makeEmptyItem()]
  formError.value = ''
  createOpen.value = true
}

function recomputeBaseQty(item) {
  const prod = products.value.find((p) => p.id === item.productId)
  const unit = prod?.units?.find((u) => u.id === item.productUnitId)
  const qty = Number(item.qtyReceived) || 0
  const factor = Number(unit?.deductionQty) || 1
  if (qty > 0) {
    item.baseQtyAdded = String(Math.round(qty * factor * 1000) / 1000)
  }
}

function onProductChange(item) {
  const prod = products.value.find((p) => p.id === item.productId)
  const firstUnit = prod?.units?.[0]
  item.stockPoolId = prod?.stockPools?.[0]?.id ?? ''
  item.productUnitId = firstUnit?.id ?? ''
  item.purchaseUnitLabel = firstUnit?.name ?? prod?.stockPools?.[0]?.baseUnit ?? 'pcs'
  recomputeBaseQty(item)
}

function onUnitChange(item) {
  const prod = products.value.find((p) => p.id === item.productId)
  const unit = prod?.units?.find((u) => u.id === item.productUnitId)
  if (unit) {
    item.purchaseUnitLabel = unit.name
    if (unit.stockPoolId) item.stockPoolId = unit.stockPoolId
  }
  recomputeBaseQty(item)
}

function poolsForProduct(productId) {
  return products.value.find((p) => p.id === productId)?.stockPools ?? []
}

function unitsForProduct(productId) {
  return products.value.find((p) => p.id === productId)?.units ?? []
}

function addItemRow() {
  form.items.push(makeEmptyItem())
}

function removeItemRow(idx) {
  if (form.items.length > 1) form.items.splice(idx, 1)
}

async function handleCreate() {
  if (saving.value) return
  formError.value = ''

  if (!form.supplierName.trim()) {
    formError.value = 'Nama supplier wajib diisi.'
    return
  }

  const itemsPayload = []
  for (const row of form.items) {
    const cost = Math.trunc(Number(row.lineTotalCost))
    if (!row.productId || !row.stockPoolId || !row.purchaseUnitLabel.trim() || !Number.isInteger(cost) || cost < 0) {
      formError.value = 'Lengkapi produk, tujuan stok, satuan beli, jumlah, dan total biaya beli (Rp).'
      return
    }
    itemsPayload.push({
      productId: row.productId,
      stockPoolId: row.stockPoolId,
      productUnitId: row.productUnitId || null,
      purchaseUnitLabel: row.purchaseUnitLabel.trim(),
      qtyReceived: toDecimal3String(row.qtyReceived || 1),
      baseQtyAdded: toDecimal3String(row.baseQtyAdded || 1),
      lineTotalCost: cost,
    })
  }

  saving.value = true
  try {
    const res = await inventoryApi.createPurchase({
      supplierName: form.supplierName.trim(),
      note: form.note.trim() || undefined,
      items: itemsPayload,
    })
    toast.success('Draft pembelian dibuat', `Nomor ${res.data?.purchaseNumber ?? ''} siap diterima.`)
    createOpen.value = false
    await loadData()
  } catch (err) {
    formError.value = mapApiErrorMessage(err, 'Gagal membuat draft pembelian.')
  } finally {
    saving.value = false
  }
}

function askReceive(purchase) {
  receiveTarget.value = purchase
  receiveConfirmOpen.value = true
}

async function confirmReceive() {
  const target = receiveTarget.value
  receiveConfirmOpen.value = false
  receiveTarget.value = null
  if (!target || receiving.value) return

  receiving.value = true
  try {
    const res = await inventoryApi.receivePurchase(target.id, generateIdempotencyKey())
    const movedCount = res.data?.movements?.length ?? 0
    toast.success(
      'Pembelian diterima',
      `${target.purchaseNumber} berstatus RECEIVED · ${movedCount} mutasi PURCHASE_IN & MWA diperbarui.`,
    )
    await loadData()
  } catch (err) {
    toast.error('Gagal menerima pembelian', mapApiErrorMessage(err))
  } finally {
    receiving.value = false
  }
}

function statusTone(status) {
  if (status === 'RECEIVED') return 'success'
  if (status === 'CANCELLED') return 'danger'
  return 'warning'
}

onMounted(() => {
  loadData()
})
</script>

<template>
  <div class="space-y-6">
    <header class="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 class="text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">Pembelian Stok</h1>
        <p class="mt-1 text-sm leading-relaxed text-muted">
          Buat draft pembelian supplier dan terima barang untuk memperbarui saldo stok serta modal
          MWA secara atomik.
        </p>
      </div>

      <div class="flex items-center gap-2 self-start sm:self-auto">
        <BaseButton variant="outline" size="sm" :loading="loading" @click="loadData">
          <template #icon-left>
            <RefreshCw class="h-3.5 w-3.5" />
          </template>
          Muat Ulang
        </BaseButton>
        <BaseButton data-testid="add-purchase" @click="openCreate">
          <template #icon-left>
            <Plus class="h-4 w-4" />
          </template>
          Buat Draft Pembelian
        </BaseButton>
      </div>
    </header>

    <InfoBanner v-if="error" variant="error" title="Gagal memuat pembelian" :description="error" />

    <div v-if="loading && purchases.length === 0" class="space-y-3">
      <div
        v-for="n in 3"
        :key="n"
        class="h-24 animate-pulse rounded-card border border-line bg-white"
      />
    </div>

    <div v-else-if="purchases.length > 0" class="space-y-4">
      <article
        v-for="p in purchases"
        :key="p.id"
        class="rounded-card border border-line bg-white p-5 shadow-card"
      >
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p class="font-mono text-sm font-extrabold text-ink">{{ p.purchaseNumber }}</p>
            <p class="text-sm font-semibold text-ink-soft">{{ p.supplierName }}</p>
            <p class="mt-0.5 text-xs text-muted">
              Dibuat {{ formatDateTimeWita(p.createdAt) }}
              <template v-if="p.receivedAt"> · Diterima {{ formatDateTimeWita(p.receivedAt) }}</template>
            </p>
          </div>

          <div class="flex items-center gap-3">
            <div class="text-right">
              <p class="text-xs text-muted">Total Biaya</p>
              <p class="text-base font-extrabold text-ink tabular-nums">{{ formatRupiah(p.totalCost) }}</p>
            </div>
            <StatusBadge kind="generic" :label="p.status" :tone="statusTone(p.status)" />
            <BaseButton
              v-if="p.status === 'DRAFT'"
              size="sm"
              :loading="receiving"
              :data-testid="`receive-purchase-${p.id}`"
              @click="askReceive(p)"
            >
              <template #icon-left>
                <CheckCircle2 class="h-4 w-4" />
              </template>
              Terima Barang
            </BaseButton>
          </div>
        </div>

        <ul v-if="p.items?.length" class="mt-3 divide-y divide-line rounded-xl border border-line bg-surface px-3.5 text-xs">
          <li
            v-for="it in p.items"
            :key="it.id"
            class="flex flex-wrap items-center justify-between gap-2 py-2"
          >
            <span>
              <strong>{{ formatQty(it.qtyReceived) }} {{ it.purchaseUnitLabel }}</strong>
              (masuk {{ formatQty(it.baseQtyAdded) }} satuan dasar · modal/dasar
              {{ formatRupiah(Number(it.unitCostPerBase)) }})
            </span>
            <span class="font-bold text-ink tabular-nums">{{ formatRupiah(it.lineTotalCost) }}</span>
          </li>
        </ul>
      </article>
    </div>

    <EmptyState
      v-else
      title="Belum ada pembelian stok"
      description="Buat draft pembelian untuk mencatat barang masuk dari supplier."
      :icon="ShoppingBag"
    >
      <template #action>
        <BaseButton @click="openCreate">Buat Draft Pembelian</BaseButton>
      </template>
    </EmptyState>

    <BaseModal v-model="createOpen" title="Buat Draft Pembelian" size="xl" :closable="!saving">
      <form id="purchase-form" class="space-y-4" @submit.prevent="handleCreate">
        <div class="grid gap-4 sm:grid-cols-2">
          <FormField id="pur-supplier" label="Nama Supplier / Grosir" required>
            <input
              id="pur-supplier"
              v-model="form.supplierName"
              type="text"
              placeholder="Contoh: PT Sembako Nusantara"
              :class="inputClass"
            />
          </FormField>
          <FormField id="pur-note" label="Catatan (opsional)">
            <input
              id="pur-note"
              v-model="form.note"
              type="text"
              placeholder="Nomor faktur / keterangan"
              :class="inputClass"
            />
          </FormField>
        </div>

        <div class="space-y-3 rounded-2xl border border-line bg-surface p-4">
          <div class="flex items-center justify-between">
            <h3 class="text-sm font-extrabold text-ink">Item Pembelian</h3>
            <BaseButton type="button" variant="outline" size="sm" @click="addItemRow">
              <template #icon-left>
                <Plus class="h-3.5 w-3.5" />
              </template>
              Tambah Baris
            </BaseButton>
          </div>

          <div
            v-for="(row, idx) in form.items"
            :key="idx"
            class="space-y-2 rounded-xl border border-line bg-white p-3"
          >
            <div class="grid gap-2 sm:grid-cols-3">
              <select v-model="row.productId" :class="inputClass" @change="onProductChange(row)">
                <option v-for="prod in products" :key="prod.id" :value="prod.id">
                  {{ prod.name }}
                </option>
              </select>

              <select v-model="row.stockPoolId" :class="inputClass">
                <option v-for="pl in poolsForProduct(row.productId)" :key="pl.id" :value="pl.id">
                  Pool: {{ pl.name }} ({{ pl.baseUnit }})
                </option>
              </select>

              <select v-model="row.productUnitId" :class="inputClass" @change="onUnitChange(row)">
                <option value="">Tanpa tautan satuan</option>
                <option v-for="u in unitsForProduct(row.productId)" :key="u.id" :value="u.id">
                  Unit: {{ u.name }} (isi {{ formatQty(u.deductionQty) }})
                </option>
              </select>
            </div>

            <div class="grid gap-2 sm:grid-cols-[1fr_1fr_1fr_1fr_auto] sm:items-end">
              <div>
                <label class="mb-1 block text-[11px] font-semibold text-muted">Satuan Beli</label>
                <input v-model="row.purchaseUnitLabel" type="text" placeholder="Mis. Dus / Rak" :class="inputClass" />
              </div>
              <div>
                <label class="mb-1 block text-[11px] font-semibold text-muted">Jumlah Beli</label>
                <input
                  v-model="row.qtyReceived"
                  type="number"
                  min="0.001"
                  step="0.001"
                  placeholder="Mis. 5"
                  :class="inputClass"
                  @input="recomputeBaseQty(row)"
                />
              </div>
              <div>
                <label class="mb-1 block text-[11px] font-semibold text-muted">Total Masuk Satuan Terkecil</label>
                <input v-model="row.baseQtyAdded" type="number" min="0.001" step="0.001" placeholder="Otomatis terhitung" :class="inputClass" />
              </div>
              <div>
                <label class="mb-1 block text-[11px] font-semibold text-muted">Total Harga Beli Agen (Rp)</label>
                <input v-model="row.lineTotalCost" type="number" min="0" step="1" placeholder="Mis. 250000" :class="inputClass" />
              </div>
              <button
                v-if="form.items.length > 1"
                type="button"
                class="flex h-10 w-10 items-center justify-center rounded-xl border border-line text-rose-600 hover:bg-rose-50"
                aria-label="Hapus baris pembelian"
                @click="removeItemRow(idx)"
              >
                <Trash2 class="h-4 w-4" />
              </button>
            </div>
          </div>

          <div class="flex items-center justify-between pt-2 text-sm">
            <span class="font-semibold text-muted">Ringkasan Total Biaya</span>
            <span class="text-base font-extrabold text-ink tabular-nums">{{ formatRupiah(draftTotal) }}</span>
          </div>
        </div>

        <p v-if="formError" class="rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700" role="alert">
          {{ formError }}
        </p>
      </form>

      <template #footer>
        <BaseButton variant="outline" @click="createOpen = false">Batal</BaseButton>
        <BaseButton type="submit" form="purchase-form" :loading="saving">Simpan Draft</BaseButton>
      </template>
    </BaseModal>

    <ConfirmDialog
      v-model="receiveConfirmOpen"
      title="Terima barang pembelian ini?"
      :description="
        receiveTarget
          ? `Penerimaan ${receiveTarget.purchaseNumber} akan menambah stok fisik secara atomik (PURCHASE_IN) dan menghitung ulang rata-rata modal (MWA).`
          : ''
      "
      confirm-label="Ya, terima barang"
      @confirm="confirmReceive"
    />
  </div>
</template>
