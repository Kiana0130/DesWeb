<script setup>
import { computed, reactive, ref, watch } from 'vue'
import {
  Barcode,
  Download,
  History,
  Image as ImageIcon,
  Layers,
  Plus,
  Printer,
  QrCode,
  Trash2,
  Upload,
} from '@lucide/vue'

import { catalogApi, mapApiErrorMessage } from '@/api'
import BaseButton from '@/components/common/BaseButton.vue'
import BaseModal from '@/components/common/BaseModal.vue'
import ConfirmDialog from '@/components/common/ConfirmDialog.vue'
import ProductImage from '@/components/common/ProductImage.vue'
import StatusBadge from '@/components/common/StatusBadge.vue'
import { formatRupiah } from '@/composables/useFormatRupiah'
import { useToast } from '@/composables/useToast'
import { formatDateTimeWita } from '@/utils/date'
import { formatQty, toDecimal3String } from '@/utils/decimal'
import { downloadQrSvg, generateQrSvg, printQrLabel } from '@/utils/qr'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  product: { type: Object, default: null },
})

const emit = defineEmits(['update:modelValue', 'changed'])
const toast = useToast()

const activeTab = ref('image')
const uploading = ref(false)
const deletingImage = ref(false)
const confirmDeleteImageOpen = ref(false)
const localImageUrl = ref(null)

// Units management
const addingUnit = ref(false)
const newUnit = reactive({
  stockPoolId: '',
  name: '',
  unitSymbol: '',
  deductionQty: '1',
  sellPrice: '',
  originalPrice: '',
  allowFractionalQty: false,
  isDefaultWebUnit: false,
  isWebVisible: true,
})

const editingUnitId = ref(null)
const editUnitForm = reactive({
  name: '',
  unitSymbol: '',
  deductionQty: '1',
  sellPrice: '',
  originalPrice: '',
  reason: '',
  allowFractionalQty: false,
  isDefaultWebUnit: false,
  isWebVisible: true,
  isActive: true,
})
const savingUnit = ref(false)

// Price histories
const selectedHistoryUnitId = ref('')
const priceHistories = ref([])
const historiesLoading = ref(false)

// Codes & QR label
const selectedCodeUnitId = ref('')
const codeForm = reactive({ codeType: 'INTERNAL_QR', code: '' })
const savingCode = ref(false)
const qrPreviewCode = ref(null)
const qrSvg = ref('')

const units = computed(() => props.product?.units ?? [])
const stockPools = computed(() => props.product?.stockPools ?? [])

const activeCodeUnit = computed(
  () => units.value.find((u) => u.id === selectedCodeUnitId.value) ?? units.value[0] ?? null,
)

const inputClass =
  'h-10 w-full rounded-xl border border-line bg-white px-3 text-sm text-ink focus:border-brand-400 disabled:bg-surface disabled:text-muted'

watch(
  [() => props.modelValue, () => props.product],
  ([open, prod]) => {
    if (!open || !prod) return
    localImageUrl.value = prod.imageUrl ?? null
    newUnit.stockPoolId = prod.stockPools?.[0]?.id ?? ''
    selectedHistoryUnitId.value = prod.units?.[0]?.id ?? ''
    selectedCodeUnitId.value = prod.units?.[0]?.id ?? ''
    editingUnitId.value = null
    qrPreviewCode.value = null
    qrSvg.value = ''
    if (activeTab.value === 'history' && selectedHistoryUnitId.value) {
      loadHistories(selectedHistoryUnitId.value)
    }
  },
  { immediate: true },
)

watch([activeTab, selectedHistoryUnitId], ([tab, unitId]) => {
  if (tab === 'history' && unitId && props.modelValue) {
    loadHistories(unitId)
  }
})

async function handleImageSelected(event) {
  const file = event.target.files?.[0]
  event.target.value = ''
  if (!file || !props.product) return

  if (file.size > 5 * 1024 * 1024) {
    toast.error('Ukuran file terlalu besar', 'Maksimal ukuran foto produk adalah 5 MB.')
    return
  }

  uploading.value = true
  try {
    const res = await catalogApi.uploadProductImage(props.product.id, file)
    localImageUrl.value = res.data?.imageUrl ?? null
    toast.success('Foto diunggah', 'Foto produk berhasil disimpan melalui Object Storage server.')
    emit('changed')
  } catch (err) {
    toast.error('Gagal mengunggah foto', mapApiErrorMessage(err))
  } finally {
    uploading.value = false
  }
}

async function confirmDeleteImage() {
  if (!props.product) return
  confirmDeleteImageOpen.value = false
  deletingImage.value = true
  try {
    await catalogApi.deleteProductImage(props.product.id)
    localImageUrl.value = null
    toast.success('Foto dihapus', 'Foto produk berhasil dihapus.')
    emit('changed')
  } catch (err) {
    toast.error('Gagal menghapus foto', mapApiErrorMessage(err))
  } finally {
    deletingImage.value = false
  }
}

async function handleAddUnit() {
  if (!props.product || addingUnit.value) return
  const sellPrice = Math.trunc(Number(newUnit.sellPrice))
  if (!newUnit.stockPoolId || !newUnit.name.trim() || !newUnit.unitSymbol.trim() || sellPrice <= 0) {
    toast.error('Data satuan belum lengkap', 'Pilih stock pool, nama, simbol, dan harga jual > 0.')
    return
  }
  const originalPrice = newUnit.originalPrice !== '' ? Math.trunc(Number(newUnit.originalPrice)) : null

  addingUnit.value = true
  try {
    await catalogApi.createProductUnit(props.product.id, {
      stockPoolId: newUnit.stockPoolId,
      name: newUnit.name.trim(),
      unitSymbol: newUnit.unitSymbol.trim(),
      deductionQty: toDecimal3String(newUnit.deductionQty || 1),
      sellPrice,
      originalPrice,
      allowFractionalQty: newUnit.allowFractionalQty,
      isDefaultWebUnit: newUnit.isDefaultWebUnit,
      isWebVisible: newUnit.isWebVisible,
    })
    toast.success('Satuan ditambahkan', `Satuan ${newUnit.name} berhasil ditambahkan.`)
    newUnit.name = ''
    newUnit.unitSymbol = ''
    newUnit.deductionQty = '1'
    newUnit.sellPrice = ''
    newUnit.originalPrice = ''
    emit('changed')
  } catch (err) {
    toast.error('Gagal menambah satuan', mapApiErrorMessage(err))
  } finally {
    addingUnit.value = false
  }
}

function startEditUnit(u) {
  editingUnitId.value = u.id
  editUnitForm.name = u.name
  editUnitForm.unitSymbol = u.unitSymbol
  editUnitForm.deductionQty = String(u.deductionQty)
  editUnitForm.sellPrice = String(u.sellPrice)
  editUnitForm.originalPrice = u.originalPrice !== null && u.originalPrice !== undefined ? String(u.originalPrice) : ''
  editUnitForm.reason = ''
  editUnitForm.allowFractionalQty = Boolean(u.allowFractionalQty)
  editUnitForm.isDefaultWebUnit = Boolean(u.isDefaultWebUnit)
  editUnitForm.isWebVisible = Boolean(u.isWebVisible)
  editUnitForm.isActive = u.isActive !== false
}

async function handleSaveUnit(origUnit) {
  if (savingUnit.value) return
  const sellPrice = Math.trunc(Number(editUnitForm.sellPrice))
  const origPrice =
    editUnitForm.originalPrice !== '' ? Math.trunc(Number(editUnitForm.originalPrice)) : null

  const priceChanged =
    sellPrice !== origUnit.sellPrice || origPrice !== (origUnit.originalPrice ?? null)
  if (priceChanged && !editUnitForm.reason.trim()) {
    toast.error('Alasan wajib diisi', 'Setiap perubahan harga baku wajib menyertakan alasan untuk riwayat harga.')
    return
  }

  savingUnit.value = true
  try {
    await catalogApi.updateProductUnit(origUnit.id, {
      name: editUnitForm.name.trim(),
      unitSymbol: editUnitForm.unitSymbol.trim(),
      deductionQty: toDecimal3String(editUnitForm.deductionQty || 1),
      sellPrice,
      originalPrice: origPrice,
      ...(priceChanged ? { reason: editUnitForm.reason.trim() } : {}),
      allowFractionalQty: editUnitForm.allowFractionalQty,
      isDefaultWebUnit: editUnitForm.isDefaultWebUnit,
      isWebVisible: editUnitForm.isWebVisible,
      isActive: editUnitForm.isActive,
    })
    toast.success('Satuan diperbarui', `Satuan ${editUnitForm.name} berhasil disimpan.`)
    editingUnitId.value = null
    emit('changed')
  } catch (err) {
    toast.error('Gagal memperbarui satuan', mapApiErrorMessage(err))
  } finally {
    savingUnit.value = false
  }
}

async function loadHistories(unitId) {
  if (!unitId) return
  historiesLoading.value = true
  try {
    const res = await catalogApi.listPriceHistories(unitId)
    priceHistories.value = Array.isArray(res.data) ? res.data : []
  } catch (err) {
    toast.error('Gagal memuat riwayat harga', mapApiErrorMessage(err))
  } finally {
    historiesLoading.value = false
  }
}

async function handleAddCode() {
  const unit = activeCodeUnit.value
  if (!unit || savingCode.value) return
  if (codeForm.codeType === 'FACTORY_BARCODE' && !codeForm.code.trim()) {
    toast.error('Barcode wajib diisi', 'Masukkan nilai barcode pabrik.')
    return
  }

  savingCode.value = true
  try {
    const payload = { codeType: codeForm.codeType }
    if (codeForm.code.trim()) payload.code = codeForm.code.trim()
    const res = await catalogApi.createProductCode(unit.id, payload)
    toast.success('Kode ditambahkan', `Kode ${res.data?.code ?? ''} berhasil didaftarkan.`)
    codeForm.code = ''
    emit('changed')
  } catch (err) {
    toast.error('Gagal menambah kode', mapApiErrorMessage(err))
  } finally {
    savingCode.value = false
  }
}

async function deactivateCode(codeObj) {
  try {
    await catalogApi.deactivateProductCode(codeObj.id)
    toast.success('Kode dinonaktifkan', `Kode ${codeObj.code} telah dinonaktifkan.`)
    if (qrPreviewCode.value?.id === codeObj.id) {
      qrPreviewCode.value = null
      qrSvg.value = ''
    }
    emit('changed')
  } catch (err) {
    toast.error('Gagal menonaktifkan kode', mapApiErrorMessage(err))
  }
}

async function previewQr(codeObj) {
  qrPreviewCode.value = codeObj
  qrSvg.value = await generateQrSvg(codeObj.code, { width: 180 })
}

function handleDownloadQr() {
  if (!qrPreviewCode.value || !qrSvg.value) return
  downloadQrSvg(qrSvg.value, `${qrPreviewCode.value.code}.svg`)
}

function handlePrintQr() {
  if (!qrPreviewCode.value || !qrSvg.value || !props.product || !activeCodeUnit.value) return
  printQrLabel({
    svgMarkup: qrSvg.value,
    productName: props.product.name,
    unitName: activeCodeUnit.value.name,
    sellPriceLabel: formatRupiah(activeCodeUnit.value.sellPrice),
    code: qrPreviewCode.value.code,
  })
}

function getPoolName(poolId) {
  return stockPools.value.find((p) => p.id === poolId)?.name ?? poolId
}

const tabs = [
  { id: 'image', label: 'Foto Produk', icon: ImageIcon },
  { id: 'units', label: 'Satuan & Harga', icon: Layers },
  { id: 'history', label: 'Riwayat Harga', icon: History },
  { id: 'codes', label: 'Barcode & QR', icon: Barcode },
]
</script>

<template>
  <BaseModal
    :model-value="props.modelValue"
    :title="product ? `Kelola Produk · ${product.name}` : 'Kelola Produk'"
    size="xl"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <div v-if="product" class="space-y-5">
      <div class="flex gap-1.5 overflow-x-auto border-b border-line pb-3">
        <button
          v-for="t in tabs"
          :key="t.id"
          type="button"
          class="inline-flex h-10 shrink-0 items-center gap-2 rounded-xl px-3.5 text-sm font-semibold transition-colors"
          :class="
            activeTab === t.id
              ? 'bg-forest-700 text-white'
              : 'bg-surface text-ink-soft hover:bg-mint-50'
          "
          @click="activeTab = t.id"
        >
          <component :is="t.icon" class="h-4 w-4" :stroke-width="1.9" aria-hidden="true" />
          {{ t.label }}
        </button>
      </div>

      <!-- TAB 1: FOTO PRODUK -->
      <div v-if="activeTab === 'image'" class="grid gap-5 sm:grid-cols-2">
        <div>
          <ProductImage
            :src="localImageUrl"
            :alt="`Foto ${product.name}`"
            ratio="square"
            rounded="2xl"
          />
        </div>
        <div class="flex flex-col justify-between gap-4">
          <div class="space-y-2">
            <h3 class="text-sm font-extrabold text-ink">Foto Produk (Object Storage)</h3>
            <p class="text-xs leading-relaxed text-muted">
              Unggah foto berformat JPEG, PNG, atau WebP (maks. 5 MB). Gambar diproses di backend
              dan ditayangkan melalui signed URL tanpa credential Object Storage di browser.
            </p>
          </div>

          <div class="flex flex-wrap gap-2">
            <label
              class="inline-flex h-11 cursor-pointer items-center gap-2 rounded-xl bg-brand-500 px-4 text-sm font-bold text-forest-900 shadow-sm hover:bg-brand-400"
            >
              <Upload class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
              <span>{{ uploading ? 'Mengunggah...' : 'Unggah Foto Baru' }}</span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                class="sr-only"
                :disabled="uploading"
                @change="handleImageSelected"
              />
            </label>

            <BaseButton
              v-if="localImageUrl"
              variant="outline"
              :loading="deletingImage"
              @click="confirmDeleteImageOpen = true"
            >
              <template #icon-left>
                <Trash2 class="h-4 w-4 text-rose-600" />
              </template>
              Hapus Foto
            </BaseButton>
          </div>
        </div>
      </div>

      <!-- TAB 2: SATUAN & HARGA -->
      <div v-if="activeTab === 'units'" class="space-y-5">
        <div class="space-y-3">
          <h3 class="text-sm font-extrabold text-ink">Daftar Satuan Jual</h3>
          <div
            v-for="u in units"
            :key="u.id"
            class="rounded-2xl border border-line bg-white p-4"
          >
            <div v-if="editingUnitId !== u.id" class="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p class="text-sm font-extrabold text-ink">
                  {{ u.name }} ({{ u.unitSymbol }})
                  <span v-if="u.isDefaultWebUnit" class="ml-1 rounded-pill bg-mint-100 px-2 py-0.5 text-[10px] font-bold text-forest-700">
                    Default Web
                  </span>
                </p>
                <p class="mt-0.5 text-xs text-muted">
                  Pool: {{ getPoolName(u.stockPoolId) }} · Konversi {{ formatQty(u.deductionQty) }} ·
                  {{ u.allowFractionalQty ? 'Bisa pecahan' : 'Bulat' }} ·
                  {{ u.isWebVisible ? 'Tampil di Web' : 'POS saja' }}
                </p>
              </div>
              <div class="flex items-center gap-3">
                <div class="text-right">
                  <p class="text-sm font-extrabold text-ink tabular-nums">{{ formatRupiah(u.sellPrice) }}</p>
                  <p v-if="u.originalPrice" class="text-xs text-muted line-through tabular-nums">
                    {{ formatRupiah(u.originalPrice) }}
                  </p>
                </div>
                <StatusBadge
                  kind="generic"
                  :label="u.isActive ? 'Aktif' : 'Nonaktif'"
                  :tone="u.isActive ? 'success' : 'neutral'"
                />
                <BaseButton variant="outline" size="sm" @click="startEditUnit(u)">Edit</BaseButton>
              </div>
            </div>

            <div v-else class="space-y-3">
              <div class="grid gap-3 sm:grid-cols-3">
                <input v-model="editUnitForm.name" type="text" placeholder="Nama satuan" :class="inputClass" />
                <input v-model="editUnitForm.unitSymbol" type="text" placeholder="Simbol" :class="inputClass" />
                <input v-model="editUnitForm.deductionQty" type="number" step="0.001" placeholder="Konversi" :class="inputClass" />
                <input v-model="editUnitForm.sellPrice" type="number" min="1" step="1" placeholder="Harga jual" :class="inputClass" />
                <input v-model="editUnitForm.originalPrice" type="number" min="1" step="1" placeholder="Harga coret" :class="inputClass" />
                <input
                  v-model="editUnitForm.reason"
                  type="text"
                  placeholder="Alasan ubah harga (wajib jika harga berubah)"
                  :class="inputClass"
                />
              </div>
              <div class="flex flex-wrap gap-4 text-xs text-ink-soft">
                <label class="flex items-center gap-1.5">
                  <input v-model="editUnitForm.allowFractionalQty" type="checkbox" class="accent-brand-600" />
                  Pecahan
                </label>
                <label class="flex items-center gap-1.5">
                  <input v-model="editUnitForm.isWebVisible" type="checkbox" class="accent-brand-600" />
                  Tampil Web
                </label>
                <label class="flex items-center gap-1.5">
                  <input v-model="editUnitForm.isDefaultWebUnit" type="checkbox" class="accent-brand-600" />
                  Default Web
                </label>
                <label class="flex items-center gap-1.5">
                  <input v-model="editUnitForm.isActive" type="checkbox" class="accent-brand-600" />
                  Aktif
                </label>
              </div>
              <div class="flex justify-end gap-2">
                <BaseButton variant="outline" size="sm" @click="editingUnitId = null">Batal</BaseButton>
                <BaseButton size="sm" :loading="savingUnit" @click="handleSaveUnit(u)">Simpan</BaseButton>
              </div>
            </div>
          </div>
        </div>

        <div class="rounded-2xl border border-line bg-surface p-4">
          <h4 class="text-sm font-extrabold text-ink">Tambah Satuan Baru</h4>
          <div class="mt-3 grid gap-3 sm:grid-cols-3">
            <select v-model="newUnit.stockPoolId" :class="inputClass">
              <option v-for="p in stockPools" :key="p.id" :value="p.id">
                Pool: {{ p.name }} ({{ p.baseUnit }})
              </option>
            </select>
            <input v-model="newUnit.name" type="text" placeholder="Nama (mis. Karton 12 pcs)" :class="inputClass" />
            <input v-model="newUnit.unitSymbol" type="text" placeholder="Simbol (mis. krt)" :class="inputClass" />
            <input v-model="newUnit.deductionQty" type="number" step="0.001" placeholder="Konversi (mis. 12)" :class="inputClass" />
            <input v-model="newUnit.sellPrice" type="number" min="1" step="1" placeholder="Harga jual (Rp)" :class="inputClass" />
            <input v-model="newUnit.originalPrice" type="number" min="1" step="1" placeholder="Harga coret (opsional)" :class="inputClass" />
          </div>
          <div class="mt-3 flex flex-wrap items-center justify-between gap-3">
            <div class="flex flex-wrap gap-4 text-xs text-ink-soft">
              <label class="flex items-center gap-1.5">
                <input v-model="newUnit.allowFractionalQty" type="checkbox" class="accent-brand-600" />
                Pecahan
              </label>
              <label class="flex items-center gap-1.5">
                <input v-model="newUnit.isWebVisible" type="checkbox" class="accent-brand-600" />
                Tampil Web
              </label>
              <label class="flex items-center gap-1.5">
                <input v-model="newUnit.isDefaultWebUnit" type="checkbox" class="accent-brand-600" />
                Default Web
              </label>
            </div>
            <BaseButton size="sm" :loading="addingUnit" @click="handleAddUnit">
              <template #icon-left>
                <Plus class="h-3.5 w-3.5" />
              </template>
              Tambah Satuan
            </BaseButton>
          </div>
        </div>
      </div>

      <!-- TAB 3: RIWAYAT HARGA -->
      <div v-if="activeTab === 'history'" class="space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <label class="text-sm font-bold text-ink" for="history-unit-select">Pilih Satuan</label>
          <select id="history-unit-select" v-model="selectedHistoryUnitId" :class="[inputClass, 'sm:w-72']">
            <option v-for="u in units" :key="u.id" :value="u.id">
              {{ u.name }} ({{ formatRupiah(u.sellPrice) }})
            </option>
          </select>
        </div>

        <p v-if="historiesLoading" class="text-sm text-muted">Memuat riwayat harga...</p>
        <div
          v-else-if="priceHistories.length > 0"
          class="overflow-hidden rounded-2xl border border-line bg-white"
        >
          <ul class="divide-y divide-line">
            <li v-for="h in priceHistories" :key="h.id" class="px-4 py-3 text-sm">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <p class="font-bold text-ink tabular-nums">
                  {{ formatRupiah(h.oldSellPrice) }} → {{ formatRupiah(h.newSellPrice) }}
                </p>
                <span class="text-xs text-muted">{{ formatDateTimeWita(h.createdAt) }}</span>
              </div>
              <p class="mt-1 text-xs text-ink-soft">Alasan: {{ h.reason }}</p>
            </li>
          </ul>
        </div>
        <p v-else class="rounded-2xl border border-line bg-surface p-4 text-sm text-muted">
          Belum ada riwayat perubahan harga baku pada satuan ini.
        </p>
      </div>

      <!-- TAB 4: BARCODE & QR -->
      <div v-if="activeTab === 'codes'" class="space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <label class="text-sm font-bold text-ink" for="code-unit-select">Satuan Target</label>
          <select id="code-unit-select" v-model="selectedCodeUnitId" :class="[inputClass, 'sm:w-72']">
            <option v-for="u in units" :key="u.id" :value="u.id">
              {{ u.name }} ({{ u.unitSymbol }})
            </option>
          </select>
        </div>

        <div class="rounded-2xl border border-line bg-surface p-4">
          <div class="grid gap-3 sm:grid-cols-[12rem_1fr_auto]">
            <select v-model="codeForm.codeType" :class="inputClass">
              <option value="INTERNAL_QR">QR Internal (Auto CMQR)</option>
              <option value="FACTORY_BARCODE">Barcode Pabrik</option>
            </select>
            <input
              v-model="codeForm.code"
              type="text"
              :placeholder="
                codeForm.codeType === 'INTERNAL_QR'
                  ? 'Kosongkan untuk generate otomatis dari server'
                  : 'Masukkan kode barcode pabrik'
              "
              :class="[inputClass, 'font-mono']"
            />
            <BaseButton size="md" :loading="savingCode" @click="handleAddCode">
              <template #icon-left>
                <Plus class="h-4 w-4" />
              </template>
              Tambah Kode
            </BaseButton>
          </div>
        </div>

        <div
          v-if="activeCodeUnit?.codes?.length"
          class="overflow-hidden rounded-2xl border border-line bg-white"
        >
          <ul class="divide-y divide-line">
            <li
              v-for="c in activeCodeUnit.codes"
              :key="c.id"
              class="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm"
            >
              <div>
                <p class="font-mono font-bold text-ink">{{ c.code }}</p>
                <p class="text-xs text-muted">{{ c.codeType }}</p>
              </div>
              <div class="flex items-center gap-2">
                <StatusBadge
                  kind="generic"
                  :label="c.isActive ? 'Aktif' : 'Nonaktif'"
                  :tone="c.isActive ? 'success' : 'neutral'"
                />
                <BaseButton
                  v-if="c.isActive && c.codeType === 'INTERNAL_QR'"
                  variant="outline"
                  size="sm"
                  @click="previewQr(c)"
                >
                  <template #icon-left>
                    <QrCode class="h-3.5 w-3.5" />
                  </template>
                  Label QR
                </BaseButton>
                <BaseButton
                  v-if="c.isActive"
                  variant="outline"
                  size="sm"
                  @click="deactivateCode(c)"
                >
                  Nonaktifkan
                </BaseButton>
              </div>
            </li>
          </ul>
        </div>
        <p v-else class="rounded-2xl border border-line bg-surface p-4 text-sm text-muted">
          Satuan ini belum memiliki barcode pabrik maupun QR internal.
        </p>

        <!-- Preview & Print/Download Label QR Internal -->
        <div
          v-if="qrPreviewCode && qrSvg"
          class="flex flex-col items-center gap-3 rounded-2xl border border-mint-300 bg-mint-50 p-5 text-center"
          data-testid="qr-label-preview"
        >
          <p class="text-xs font-bold tracking-wider text-forest-700 uppercase">
            Pratinjau Label QR Internal (Kode Server)
          </p>
          <div class="rounded-xl border border-line bg-white p-4 shadow-sm">
            <p class="text-xs font-extrabold text-ink">{{ product.name }}</p>
            <p class="text-[11px] text-muted">{{ activeCodeUnit?.name }}</p>
            <div class="my-2 inline-block" v-html="qrSvg" />
            <p class="font-mono text-xs font-bold text-ink">{{ qrPreviewCode.code }}</p>
          </div>
          <div class="flex flex-wrap gap-2">
            <BaseButton variant="outline" size="sm" @click="handleDownloadQr">
              <template #icon-left>
                <Download class="h-3.5 w-3.5" />
              </template>
              Unduh SVG
            </BaseButton>
            <BaseButton size="sm" @click="handlePrintQr">
              <template #icon-left>
                <Printer class="h-3.5 w-3.5" />
              </template>
              Cetak Label
            </BaseButton>
          </div>
        </div>
      </div>
    </div>

    <template #footer>
      <BaseButton variant="outline" @click="emit('update:modelValue', false)">Tutup</BaseButton>
    </template>
  </BaseModal>

  <ConfirmDialog
    v-model="confirmDeleteImageOpen"
    title="Hapus foto produk?"
    description="Foto akan dihapus dari Object Storage dan produk kembali menggunakan placeholder."
    confirm-label="Ya, hapus foto"
    variant="danger"
    @confirm="confirmDeleteImage"
  />
</template>
