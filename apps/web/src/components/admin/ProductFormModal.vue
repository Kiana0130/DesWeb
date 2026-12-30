<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { ChevronDown, ChevronUp, FolderPlus, ImagePlus, Plus, Sparkles, Trash2 } from '@lucide/vue'

import { catalogApi, inventoryApi, mapApiErrorMessage } from '@/api'
import BaseButton from '@/components/common/BaseButton.vue'
import BaseModal from '@/components/common/BaseModal.vue'
import FormField from '@/components/common/FormField.vue'
import { useToast } from '@/composables/useToast'
import { toDecimal3String } from '@/utils/decimal'
import { sanitizeSlug } from '@/utils/schemas'

const STANDARD_GROCERY_CATEGORIES = [
  { name: 'Beras, Gula, Minyak & Tepung', slug: 'beras-gula-minyak-tepung', sortOrder: 1 },
  { name: 'Telur', slug: 'telur', sortOrder: 2 },
  { name: 'Mie Instan & Pop Mie', slug: 'mie-instan-pop-mie', sortOrder: 3 },
  { name: 'Minuman & Es Krim', slug: 'minuman-es-krim', sortOrder: 4 },
  { name: 'Kopi & Minuman Sachet', slug: 'kopi-minuman-sachet', sortOrder: 5 },
  { name: 'Biskuit, Wafer & Kue', slug: 'biskuit-wafer-kue', sortOrder: 6 },
  { name: 'Jajanan, Permen & Roti', slug: 'jajanan-permen-roti', sortOrder: 7 },
  { name: 'Bumbu, Saus & Bahan Kue', slug: 'bumbu-saus-bahan-kue', sortOrder: 8 },
  { name: 'Plastik, Thinwall & Kemasan', slug: 'plastik-thinwall-kemasan', sortOrder: 9 },
  { name: 'Popok & Pembalut', slug: 'popok-pembalut', sortOrder: 10 },
  { name: 'Sabun, Kebersihan & Obat Nyamuk', slug: 'sabun-kebersihan-obat-nyamuk', sortOrder: 11 },
  { name: 'Rokok & Serba-serbi', slug: 'rokok-serba-serbi', sortOrder: 12 },
]

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  product: { type: Object, default: null },
  categories: { type: Array, default: () => [] },
})

const emit = defineEmits(['update:modelValue', 'saved', 'categories-updated'])
const toast = useToast()

const saving = ref(false)
const formError = ref('')
const showAdvanced = ref(false)

// Inline category helper
const addingCategory = ref(false)
const creatingCategory = ref(false)
const seedingCategories = ref(false)
const newCategoryName = ref('')
const localExtraCategories = ref([])

// Optional image upload saat tambah produk baru
const selectedPhotoFile = ref(null)
const selectedPhotoPreview = ref('')

// Preset sederhana: 'single' | 'retail_wholesale' | 'egg_tray' (Telur: Butir + 1/2 Rak + 1 Rak)
const sellPreset = ref('single')
const packStockCount = ref('')
const packBuyCost = ref('')

const packHelperMeta = computed(() => {
  if (sellPreset.value === 'egg_tray') {
    return { enabled: true, packName: 'Rak', packSize: 30, baseName: form.baseUnitName || 'Butir' }
  }
  if (sellPreset.value === 'retail_wholesale') {
    const qty = Math.max(2, Math.trunc(Number(form.wholesaleQtyInside) || 10))
    return {
      enabled: true,
      packName: form.wholesaleName || 'Dus / Renteng',
      packSize: qty,
      baseName: form.baseUnitName || 'Pcs',
    }
  }
  return { enabled: false, packName: '', packSize: 1, baseName: form.baseUnitName || 'Pcs' }
})

function onPackStockInput() {
  const packs = Number(packStockCount.value)
  if (Number.isFinite(packs) && packs > 0 && packHelperMeta.value.packSize > 1) {
    form.openingQty = String(Math.round(packs * packHelperMeta.value.packSize))
  }
}

function onPackBuyCostInput() {
  const cost = Number(packBuyCost.value)
  if (Number.isFinite(cost) && cost > 0 && packHelperMeta.value.packSize > 1) {
    form.openingUnitCost = String(Math.round(cost / packHelperMeta.value.packSize))
  }
}

const isEdit = computed(() => Boolean(props.product))

const availableCategories = computed(() => {
  const byId = new Map()
  for (const c of props.categories) byId.set(c.id, c)
  for (const c of localExtraCategories.value) byId.set(c.id, c)
  return Array.from(byId.values())
})

const form = reactive({
  sku: '',
  name: '',
  slug: '',
  categoryId: '',
  description: '',
  stockMode: 'SHARED',
  isFeatured: false,
  isActive: true,
  isWebVisible: true,
  // Mode mudah: stok awal + modal + batas stok
  openingQty: '',
  openingUnitCost: '',
  minStockQty: '5',
  targetStockQty: '20',
  // Satuan dasar (mode single & eceran)
  baseUnitName: 'Bungkus / Pcs',
  baseUnitSymbol: 'pcs',
  baseSellPrice: '',
  baseBarcode: '',
  // Satuan grosir (khusus preset retail_wholesale)
  wholesaleName: 'Renteng',
  wholesaleSymbol: 'rtg',
  wholesaleQtyInside: '10',
  wholesaleSellPrice: '',
  wholesaleBarcode: '',
  // Khusus preset telur (Butir + 1/2 Rak 15 + 1 Rak 30)
  eggHalfTrayPrice: '',
  eggFullTrayPrice: '',
  // Opsi lanjutan (mode SEPARATE / multi-unit kustom)
  stockPools: [],
  units: [],
})

const inputClass =
  'h-11 w-full rounded-xl border border-line bg-white px-3.5 text-sm text-ink transition-colors placeholder:text-muted/80 focus:border-brand-400 disabled:bg-surface disabled:text-muted'

function resetPhoto() {
  if (selectedPhotoPreview.value) {
    URL.revokeObjectURL(selectedPhotoPreview.value)
  }
  selectedPhotoFile.value = null
  selectedPhotoPreview.value = ''
}

function initForm() {
  formError.value = ''
  showAdvanced.value = false
  addingCategory.value = false
  newCategoryName.value = ''
  packStockCount.value = ''
  packBuyCost.value = ''
  resetPhoto()

  if (props.product) {
    form.sku = props.product.sku ?? ''
    form.name = props.product.name ?? ''
    form.slug = props.product.slug ?? ''
    form.categoryId = props.product.categoryId ?? ''
    form.description = props.product.description ?? ''
    form.stockMode = props.product.stockMode ?? 'SHARED'
    form.isFeatured = Boolean(props.product.isFeatured)
    form.isActive = props.product.isActive !== false
    form.stockPools = []
    form.units = []
    return
  }

  sellPreset.value = 'single'
  form.sku = ''
  form.name = ''
  form.slug = ''
  form.categoryId = availableCategories.value[0]?.id ?? ''
  form.description = ''
  form.stockMode = 'SHARED'
  form.isFeatured = false
  form.isActive = true
  form.isWebVisible = true
  form.openingQty = ''
  form.openingUnitCost = ''
  form.minStockQty = '5'
  form.targetStockQty = '20'
  form.baseUnitName = 'Pcs'
  form.baseUnitSymbol = 'pcs'
  form.baseSellPrice = ''
  form.baseBarcode = ''
  form.wholesaleName = 'Renteng'
  form.wholesaleSymbol = 'rtg'
  form.wholesaleQtyInside = '10'
  form.wholesaleSellPrice = ''
  form.wholesaleBarcode = ''
  form.eggHalfTrayPrice = ''
  form.eggFullTrayPrice = ''
  form.stockPools = [
    { name: 'Stok Utama', baseUnit: 'pcs', minStockQty: '5', targetStockQty: '20' },
  ]
  form.units = [
    {
      stockPoolIndex: 0,
      name: 'Pcs',
      unitSymbol: 'pcs',
      deductionQty: '1',
      sellPrice: '',
      originalPrice: '',
      allowFractionalQty: false,
      isDefaultWebUnit: true,
      isWebVisible: true,
      barcode: '',
    },
  ]
}

watch(
  [() => props.modelValue, () => props.product],
  ([open]) => {
    if (open) initForm()
  },
  { immediate: true },
)

watch(
  availableCategories,
  (list) => {
    if (!isEdit.value && !form.categoryId && list.length > 0) {
      form.categoryId = list[0].id
    }
  },
  { immediate: true },
)

function onNameInput() {
  if (!isEdit.value) {
    form.slug = sanitizeSlug(form.name)
  }
}

function applyWholesaleShortcut(kind) {
  if (kind === 'renteng') {
    form.baseUnitName = 'Sachet'
    form.baseUnitSymbol = 'sct'
    form.wholesaleName = 'Renteng'
    form.wholesaleSymbol = 'rtg'
    form.wholesaleQtyInside = '10'
  } else if (kind === 'dus_mie') {
    form.baseUnitName = 'Bungkus'
    form.baseUnitSymbol = 'bks'
    form.wholesaleName = 'Dus'
    form.wholesaleSymbol = 'dus'
    form.wholesaleQtyInside = '40'
  } else if (kind === 'dus_minuman') {
    form.baseUnitName = 'Gelas / Botol'
    form.baseUnitSymbol = 'pcs'
    form.wholesaleName = 'Dus'
    form.wholesaleSymbol = 'dus'
    form.wholesaleQtyInside = '24'
  } else if (kind === 'box_jajan') {
    form.baseUnitName = 'Pcs'
    form.baseUnitSymbol = 'pcs'
    form.wholesaleName = 'Box'
    form.wholesaleSymbol = 'box'
    form.wholesaleQtyInside = '12'
  } else if (kind === 'slop_rokok') {
    form.baseUnitName = 'Bungkus'
    form.baseUnitSymbol = 'bks'
    form.wholesaleName = 'Slop'
    form.wholesaleSymbol = 'slop'
    form.wholesaleQtyInside = '10'
    form.isWebVisible = false
  }
}

function selectEggPreset() {
  sellPreset.value = 'egg_tray'
  form.baseUnitName = 'Butir'
  form.baseUnitSymbol = 'btr'
  form.isWebVisible = true
}

function onPhotoChange(event) {
  const file = event.target?.files?.[0]
  resetPhoto()
  if (!file) return
  if (file.size > 5 * 1024 * 1024) {
    formError.value = 'Ukuran foto maksimal 5 MB.'
    return
  }
  selectedPhotoFile.value = file
  selectedPhotoPreview.value = URL.createObjectURL(file)
}

async function handleQuickCreateCategory() {
  const name = newCategoryName.value.trim()
  if (!name || creatingCategory.value) return
  creatingCategory.value = true
  formError.value = ''
  try {
    const slug = sanitizeSlug(name)
    const res = await catalogApi.createCategory({
      name,
      slug,
      sortOrder: availableCategories.value.length + 1,
    })
    if (res.data?.id) {
      localExtraCategories.value.push(res.data)
      form.categoryId = res.data.id
    }
    newCategoryName.value = ''
    addingCategory.value = false
    emit('categories-updated')
    toast.success('Kategori ditambahkan', `Kategori "${name}" siap dipilih.`)
  } catch (err) {
    formError.value = mapApiErrorMessage(err, 'Gagal menambahkan kategori baru.')
  } finally {
    creatingCategory.value = false
  }
}

async function handleSeedStandardCategories() {
  if (seedingCategories.value) return
  seedingCategories.value = true
  formError.value = ''
  let createdCount = 0
  try {
    for (const item of STANDARD_GROCERY_CATEGORIES) {
      try {
        const res = await catalogApi.createCategory(item)
        if (res.data?.id) {
          localExtraCategories.value.push(res.data)
          if (!form.categoryId) form.categoryId = res.data.id
          createdCount++
        }
      } catch {
        // Lewati jika slug sudah ada
      }
    }
    emit('categories-updated')
    if (createdCount > 0) {
      toast.success(
        'Kategori sembako siap',
        `${createdCount} kategori sembako standar berhasil dibuat.`,
      )
    }
  } catch (err) {
    formError.value = mapApiErrorMessage(err, 'Gagal membuat kategori sembako standar.')
  } finally {
    seedingCategories.value = false
  }
}

function addPoolRow() {
  if (form.stockMode !== 'SEPARATE') return
  form.stockPools.push({
    name: `Pool ${form.stockPools.length + 1}`,
    baseUnit: 'pcs',
    minStockQty: '0',
    targetStockQty: '10',
  })
}

function removePoolRow(index) {
  if (form.stockPools.length <= 1) return
  form.stockPools.splice(index, 1)
  for (const unit of form.units) {
    if (unit.stockPoolIndex >= form.stockPools.length) {
      unit.stockPoolIndex = 0
    }
  }
}

function addUnitRow() {
  form.units.push({
    stockPoolIndex: 0,
    name: '',
    unitSymbol: '',
    deductionQty: '1',
    sellPrice: '',
    originalPrice: '',
    allowFractionalQty: false,
    isDefaultWebUnit: false,
    isWebVisible: true,
    barcode: '',
  })
}

function removeUnitRow(index) {
  if (form.units.length <= 1) return
  form.units.splice(index, 1)
  if (!form.units.some((u) => u.isDefaultWebUnit)) {
    form.units[0].isDefaultWebUnit = true
  }
}

function setDefaultUnit(index) {
  form.units.forEach((u, i) => {
    u.isDefaultWebUnit = i === index
  })
}

function buildSimpleCreatePayload() {
  const baseUnitSymbol = form.baseUnitSymbol.trim() || 'pcs'
  const baseUnitName = form.baseUnitName.trim() || baseUnitSymbol
  const baseSellPrice = Math.trunc(Number(form.baseSellPrice))

  if (!Number.isInteger(baseSellPrice) || baseSellPrice <= 0) {
    throw new Error('Harga jual wajib diisi dengan angka lebih dari 0.')
  }

  const stockPools = [
    {
      name: 'Stok Utama',
      baseUnit: baseUnitSymbol,
      minStockQty: toDecimal3String(form.minStockQty || 0),
      targetStockQty: toDecimal3String(form.targetStockQty || 0),
    },
  ]

  const units = [
    {
      stockPoolIndex: 0,
      name: baseUnitName,
      unitSymbol: baseUnitSymbol,
      deductionQty: '1.000',
      sellPrice: baseSellPrice,
      originalPrice: null,
      allowFractionalQty: false,
      isDefaultWebUnit: true,
      isWebVisible: Boolean(form.isWebVisible),
      ...(form.baseBarcode.trim()
        ? { codes: [{ codeType: 'FACTORY_BARCODE', code: form.baseBarcode.trim() }] }
        : {}),
    },
  ]

  if (sellPreset.value === 'egg_tray') {
    const halfPrice = Math.trunc(Number(form.eggHalfTrayPrice))
    const fullPrice = Math.trunc(Number(form.eggFullTrayPrice))
    if (Number.isInteger(halfPrice) && halfPrice > 0) {
      units.push({
        stockPoolIndex: 0,
        name: '1/2 Rak (15 butir)',
        unitSymbol: '1/2rak',
        deductionQty: '15.000',
        sellPrice: halfPrice,
        originalPrice: null,
        allowFractionalQty: false,
        isDefaultWebUnit: false,
        isWebVisible: Boolean(form.isWebVisible),
      })
    }
    if (!Number.isInteger(fullPrice) || fullPrice <= 0) {
      throw new Error('Harga 1 Rak Telur (30 butir) wajib diisi.')
    }
    units.push({
      stockPoolIndex: 0,
      name: '1 Rak (30 butir)',
      unitSymbol: 'rak',
      deductionQty: '30.000',
      sellPrice: fullPrice,
      originalPrice: null,
      allowFractionalQty: false,
      isDefaultWebUnit: false,
      isWebVisible: Boolean(form.isWebVisible),
    })
  } else if (sellPreset.value === 'retail_wholesale') {
    const wholesaleName = form.wholesaleName.trim()
    const wholesaleSymbol = form.wholesaleSymbol.trim() || wholesaleName.toLowerCase().slice(0, 8)
    const qtyInside = Number(form.wholesaleQtyInside)
    const wholesaleSellPrice = Math.trunc(Number(form.wholesaleSellPrice))

    if (!wholesaleName || !Number.isFinite(qtyInside) || qtyInside <= 1) {
      throw new Error('Nama satuan grosir & jumlah isi per grosir (> 1) wajib diisi.')
    }
    if (!Number.isInteger(wholesaleSellPrice) || wholesaleSellPrice <= 0) {
      throw new Error('Harga jual grosir wajib diisi dengan angka lebih dari 0.')
    }

    units.push({
      stockPoolIndex: 0,
      name: `${wholesaleName} (isi ${qtyInside})`,
      unitSymbol: wholesaleSymbol,
      deductionQty: toDecimal3String(qtyInside),
      sellPrice: wholesaleSellPrice,
      originalPrice: null,
      allowFractionalQty: false,
      isDefaultWebUnit: false,
      isWebVisible: Boolean(form.isWebVisible),
      ...(form.wholesaleBarcode.trim()
        ? { codes: [{ codeType: 'FACTORY_BARCODE', code: form.wholesaleBarcode.trim() }] }
        : {}),
    })
  }

  return { stockMode: 'SHARED', stockPools, units }
}

function buildAdvancedCreatePayload() {
  const poolsToSend =
    form.stockMode === 'SHARED' ? form.stockPools.slice(0, 1) : form.stockPools

  const stockPools = poolsToSend.map((p) => ({
    name: p.name.trim() || 'Stok Utama',
    baseUnit: p.baseUnit.trim() || 'pcs',
    minStockQty: toDecimal3String(p.minStockQty || 0),
    targetStockQty: toDecimal3String(p.targetStockQty || 0),
  }))

  const units = []
  for (const u of form.units) {
    const sellPrice = Math.trunc(Number(u.sellPrice))
    if (!u.name.trim() || !u.unitSymbol.trim() || !Number.isInteger(sellPrice) || sellPrice <= 0) {
      throw new Error('Setiap satuan wajib memiliki nama, simbol, dan harga jual > 0.')
    }
    const origPrice =
      u.originalPrice !== '' && u.originalPrice !== null
        ? Math.trunc(Number(u.originalPrice))
        : null
    if (origPrice !== null && (!Number.isInteger(origPrice) || origPrice <= sellPrice)) {
      throw new Error('Harga asli promo harus lebih besar dari harga jual.')
    }

    const codes = u.barcode?.trim()
      ? [{ codeType: 'FACTORY_BARCODE', code: u.barcode.trim() }]
      : undefined

    units.push({
      stockPoolIndex: form.stockMode === 'SHARED' ? 0 : Math.max(0, Number(u.stockPoolIndex) || 0),
      name: u.name.trim(),
      unitSymbol: u.unitSymbol.trim(),
      deductionQty: toDecimal3String(u.deductionQty || 1),
      sellPrice,
      originalPrice: origPrice,
      allowFractionalQty: Boolean(u.allowFractionalQty),
      isDefaultWebUnit: Boolean(u.isDefaultWebUnit),
      isWebVisible: Boolean(u.isWebVisible),
      ...(codes ? { codes } : {}),
    })
  }

  return { stockMode: form.stockMode, stockPools, units }
}

async function handleSubmit() {
  if (saving.value) return
  formError.value = ''

  const name = form.name.trim()
  const slug = sanitizeSlug(form.slug || name)
  if (!name) {
    formError.value = 'Nama barang wajib diisi.'
    return
  }
  if (!slug) {
    formError.value = 'Nama barang tidak valid untuk alamat produk.'
    return
  }
  if (!form.categoryId) {
    formError.value = 'Pilih kategori dulu, atau buat kategori baru di atas.'
    return
  }

  saving.value = true
  try {
    if (isEdit.value) {
      const res = await catalogApi.updateProduct(props.product.id, {
        sku: form.sku.trim() || null,
        name,
        slug,
        categoryId: form.categoryId,
        description: form.description.trim() || null,
        isFeatured: form.isFeatured,
        isActive: form.isActive,
      })
      toast.success('Barang diperbarui', `${name} berhasil diperbarui.`)
      emit('saved', res.data)
      emit('update:modelValue', false)
      return
    }

    const useAdvancedStructure = showAdvanced.value && form.stockMode === 'SEPARATE'
    const { stockMode, stockPools, units } = useAdvancedStructure
      ? buildAdvancedCreatePayload()
      : buildSimpleCreatePayload()

    const openingQtyNum = Number(form.openingQty || 0)
    const openingCostNum = Number(form.openingUnitCost || 0)
    if (form.openingQty !== '' && (!Number.isFinite(openingQtyNum) || openingQtyNum < 0)) {
      throw new Error('Stok awal tidak boleh negatif.')
    }
    if (form.openingUnitCost !== '' && (!Number.isFinite(openingCostNum) || openingCostNum < 0)) {
      throw new Error('Harga beli / modal tidak boleh negatif.')
    }

    const res = await catalogApi.createProduct({
      sku: form.sku.trim() || null,
      name,
      slug,
      categoryId: form.categoryId,
      description: form.description.trim() || null,
      stockMode,
      isFeatured: form.isFeatured,
      isActive: form.isActive,
      stockPools,
      units,
    })

    const createdProduct = res.data
    const notices = []

    // Catat stok awal otomatis bila Owner mengisinya langsung di form
    const primaryPoolId = createdProduct?.stockPools?.[0]?.id
    if (primaryPoolId && openingQtyNum > 0) {
      try {
        await inventoryApi.recordOpeningBalance({
          stockPoolId: primaryPoolId,
          qty: toDecimal3String(openingQtyNum),
          unitCost: `${Math.max(0, openingCostNum).toFixed(4)}`,
          reason: 'Stok awal saat tambah barang',
        })
        notices.push(`stok awal ${openingQtyNum}`)
      } catch (stockErr) {
        notices.push(`stok awal gagal dicatat (${mapApiErrorMessage(stockErr)})`)
      }
    }

    // Upload foto produk otomatis bila dipilih
    if (createdProduct?.id && selectedPhotoFile.value) {
      try {
        await catalogApi.uploadProductImage(createdProduct.id, selectedPhotoFile.value)
        notices.push('foto terunggah')
      } catch (imgErr) {
        notices.push(`foto gagal diunggah (${mapApiErrorMessage(imgErr)})`)
      }
    }

    toast.success(
      'Barang ditambahkan',
      notices.length > 0 ? `${name} tersimpan (${notices.join(', ')}).` : `${name} berhasil disimpan.`,
    )
    emit('saved', createdProduct)
    emit('update:modelValue', false)
  } catch (err) {
    formError.value =
      err instanceof Error && !err.code
        ? err.message
        : mapApiErrorMessage(err, 'Gagal menyimpan barang.')
    toast.error('Gagal menyimpan barang', formError.value)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <BaseModal
    :model-value="props.modelValue"
    :title="isEdit ? 'Edit Informasi Barang' : 'Tambah Barang Baru'"
    size="xl"
    :closable="!saving"
    :close-on-backdrop="false"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <form id="admin-product-form" class="space-y-5" novalidate @submit.prevent="handleSubmit">
      <!-- 1. Identitas Dasar -->
      <div class="grid gap-4 sm:grid-cols-2">
        <FormField id="pf-name" label="Nama Barang" required class="sm:col-span-2">
          <input
            id="pf-name"
            v-model="form.name"
            type="text"
            :disabled="saving"
            placeholder="Contoh: Indomie Goreng, Roma Kelapa 300g, Gula Pasir 1 kg, Beras 10 kg"
            :class="inputClass"
            @input="onNameInput"
          />
        </FormField>

        <!-- Kategori + helper inline -->
        <div class="space-y-2 sm:col-span-2">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <label for="pf-category" class="text-sm font-semibold text-ink">
              Kategori <span class="text-red-600">*</span>
            </label>
            <div class="flex flex-wrap gap-2">
              <button
                v-if="availableCategories.length === 0"
                type="button"
                class="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-60"
                :disabled="seedingCategories"
                @click="handleSeedStandardCategories"
              >
                <Sparkles class="h-3.5 w-3.5" aria-hidden="true" />
                {{ seedingCategories ? 'Membuat...' : 'Isi 12 Kategori Toko' }}
              </button>
              <button
                type="button"
                class="inline-flex items-center gap-1 rounded-lg border border-line bg-white px-2.5 py-1 text-xs font-semibold text-forest-700 hover:bg-mint-50"
                @click="addingCategory = !addingCategory"
              >
                <FolderPlus class="h-3.5 w-3.5" aria-hidden="true" />
                {{ addingCategory ? 'Tutup' : '+ Kategori Baru' }}
              </button>
            </div>
          </div>

          <div
            v-if="availableCategories.length === 0"
            class="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900"
          >
            Belum ada kategori di toko. Klik <strong>Isi 12 Kategori Toko</strong> untuk membuat
            kategori otomatis sesuai isi toko, atau klik <strong>+ Kategori Baru</strong> di atas.
          </div>

          <select
            v-else
            id="pf-category"
            v-model="form.categoryId"
            :disabled="saving"
            :class="inputClass"
          >
            <option value="">-- Pilih kategori --</option>
            <option v-for="cat in availableCategories" :key="cat.id" :value="cat.id">
              {{ cat.name }}
            </option>
          </select>

          <div
            v-if="addingCategory"
            class="flex gap-2 rounded-xl border border-brand-200 bg-mint-50 p-2.5"
          >
            <input
              v-model="newCategoryName"
              type="text"
              placeholder="Nama kategori baru (mis. Mie Instan, Jajanan, Beras)"
              class="h-10 flex-1 rounded-lg border border-line bg-white px-3 text-sm text-ink"
              @keyup.enter.prevent="handleQuickCreateCategory"
            />
            <BaseButton
              type="button"
              size="sm"
              :disabled="creatingCategory || !newCategoryName.trim()"
              @click="handleQuickCreateCategory"
            >
              {{ creatingCategory ? 'Simpan...' : 'Tambah' }}
            </BaseButton>
          </div>
        </div>
      </div>

      <!-- 2. Cara Jual & Harga (khusus Tambah Baru) -->
      <template v-if="!isEdit">
        <div class="space-y-3 rounded-2xl border border-line bg-surface p-4">
          <div>
            <p class="text-sm font-bold text-ink">Cara Jual & Harga</p>
            <p class="text-xs text-muted">
              Pilih sesuai cara jual di toko (stok otomatis terhubung bila jual eceran &amp; grosir).
            </p>
          </div>

          <div class="grid gap-2 sm:grid-cols-3">
            <button
              type="button"
              class="rounded-xl border p-3 text-left transition-colors"
              :class="
                sellPreset === 'single'
                  ? 'border-brand-500 bg-brand-50 text-forest-900'
                  : 'border-line bg-white text-ink hover:bg-mint-50'
              "
              @click="sellPreset = 'single'"
            >
              <p class="text-sm font-bold">Satuan Biasa</p>
              <p class="text-xs text-muted">Gula 1 kg, Beras, Tepung, MamyPoko, Thinwall</p>
            </button>

            <button
              type="button"
              class="rounded-xl border p-3 text-left transition-colors"
              :class="
                sellPreset === 'retail_wholesale'
                  ? 'border-brand-500 bg-brand-50 text-forest-900'
                  : 'border-line bg-white text-ink hover:bg-mint-50'
              "
              @click="sellPreset = 'retail_wholesale'"
            >
              <p class="text-sm font-bold">Eceran + Renteng / Box / Dus / Slop</p>
              <p class="text-xs text-muted">Kopi, Mie, Minuman Dus, Wafer Box, Rokok</p>
            </button>

            <button
              type="button"
              class="rounded-xl border p-3 text-left transition-colors"
              :class="
                sellPreset === 'egg_tray'
                  ? 'border-brand-500 bg-brand-50 text-forest-900'
                  : 'border-line bg-white text-ink hover:bg-mint-50'
              "
              @click="selectEggPreset"
            >
              <p class="text-sm font-bold">Telur (3 Satuan)</p>
              <p class="text-xs text-muted">Butir + 1/2 Rak (15) + 1 Rak (30)</p>
            </button>
          </div>

          <!-- Shortcut cepat untuk Eceran + Grosir -->
          <div v-if="sellPreset === 'retail_wholesale'" class="flex flex-wrap items-center gap-2 pt-1">
            <span class="text-xs font-semibold text-muted">Contoh cepat:</span>
            <button
              type="button"
              class="rounded-full border border-line bg-white px-3 py-1 text-xs font-semibold text-ink hover:border-brand-400"
              @click="applyWholesaleShortcut('renteng')"
            >
              Kopi / Bumbu (Renteng 10)
            </button>
            <button
              type="button"
              class="rounded-full border border-line bg-white px-3 py-1 text-xs font-semibold text-ink hover:border-brand-400"
              @click="applyWholesaleShortcut('dus_mie')"
            >
              Mie Instan (Dus 40)
            </button>
            <button
              type="button"
              class="rounded-full border border-line bg-white px-3 py-1 text-xs font-semibold text-ink hover:border-brand-400"
              @click="applyWholesaleShortcut('dus_minuman')"
            >
              Minuman (Dus 24)
            </button>
            <button
              type="button"
              class="rounded-full border border-line bg-white px-3 py-1 text-xs font-semibold text-ink hover:border-brand-400"
              @click="applyWholesaleShortcut('box_jajan')"
            >
              Wafer / Jajan (Box 12)
            </button>
            <button
              type="button"
              class="rounded-full border border-line bg-white px-3 py-1 text-xs font-semibold text-ink hover:border-brand-400"
              @click="applyWholesaleShortcut('slop_rokok')"
            >
              Rokok (Bungkus + Slop 10)
            </button>
          </div>

          <!-- Input Harga Satuan Utama / Eceran -->
          <div class="rounded-xl border border-line bg-white p-3.5">
            <p class="mb-2.5 text-xs font-bold tracking-wide text-forest-700 uppercase">
              {{ sellPreset === 'single' ? 'Harga Jual' : '1. Harga Eceran (Satuan Kecil)' }}
            </p>
            <div class="grid gap-3 sm:grid-cols-3">
              <div>
                <label class="mb-1 block text-xs font-semibold text-ink-soft">Nama Satuan</label>
                <input
                  v-model="form.baseUnitName"
                  type="text"
                  placeholder="Pcs / Bungkus / Sachet / 1 kg"
                  :class="inputClass"
                />
              </div>
              <div>
                <label class="mb-1 block text-xs font-semibold text-ink-soft">Simbol Satuan</label>
                <input
                  v-model="form.baseUnitSymbol"
                  type="text"
                  placeholder="pcs / bks / kg / krng"
                  :class="inputClass"
                />
              </div>
              <div>
                <label class="mb-1 block text-xs font-semibold text-ink-soft">
                  Harga Jual (Rp) <span class="text-red-600">*</span>
                </label>
                <input
                  v-model="form.baseSellPrice"
                  type="number"
                  min="1"
                  step="100"
                  placeholder="Contoh: 3500"
                  :class="inputClass"
                />
              </div>
              <div class="sm:col-span-3">
                <label class="mb-1 block text-xs font-semibold text-ink-soft">
                  Barcode Kemasan (opsional)
                </label>
                <input
                  v-model="form.baseBarcode"
                  type="text"
                  placeholder="Kosongkan jika tidak ada barcode (atau scan lewat aplikasi HP)"
                  :class="inputClass"
                />
              </div>
            </div>
          </div>

          <!-- Input Harga Telur 1/2 Rak & 1 Rak -->
          <div
            v-if="sellPreset === 'egg_tray'"
            class="rounded-xl border border-brand-200 bg-white p-3.5"
          >
            <p class="mb-2.5 text-xs font-bold tracking-wide text-forest-700 uppercase">
              2. Harga Telur per 1/2 Rak (15 butir) &amp; 1 Rak (30 butir)
            </p>
            <div class="grid gap-3 sm:grid-cols-2">
              <div>
                <label class="mb-1 block text-xs font-semibold text-ink-soft">
                  Harga 1/2 Rak / 15 butir (Rp, opsional)
                </label>
                <input
                  v-model="form.eggHalfTrayPrice"
                  type="number"
                  min="0"
                  step="500"
                  placeholder="Contoh: 30000"
                  :class="inputClass"
                />
              </div>
              <div>
                <label class="mb-1 block text-xs font-semibold text-ink-soft">
                  Harga 1 Rak / 30 butir (Rp) <span class="text-red-600">*</span>
                </label>
                <input
                  v-model="form.eggFullTrayPrice"
                  type="number"
                  min="1"
                  step="500"
                  placeholder="Contoh: 58000"
                  :class="inputClass"
                />
              </div>
            </div>
          </div>

          <!-- Input Harga Grosir (Renteng / Box / Dus / Slop) -->
          <div
            v-if="sellPreset === 'retail_wholesale'"
            class="rounded-xl border border-brand-200 bg-white p-3.5"
          >
            <p class="mb-2.5 text-xs font-bold tracking-wide text-forest-700 uppercase">
              2. Harga Grosir (Renteng / Box / Dus / Slop)
            </p>
            <div class="grid gap-3 sm:grid-cols-3">
              <div>
                <label class="mb-1 block text-xs font-semibold text-ink-soft">Nama Grosir</label>
                <input
                  v-model="form.wholesaleName"
                  type="text"
                  placeholder="Renteng / Pack / Dus"
                  :class="inputClass"
                />
              </div>
              <div>
                <label class="mb-1 block text-xs font-semibold text-ink-soft">
                  Isi per Grosir (berapa {{ form.baseUnitSymbol || 'pcs' }}?)
                </label>
                <input
                  v-model="form.wholesaleQtyInside"
                  type="number"
                  min="2"
                  placeholder="10 atau 40"
                  :class="inputClass"
                />
              </div>
              <div>
                <label class="mb-1 block text-xs font-semibold text-ink-soft">
                  Harga Grosir (Rp) <span class="text-red-600">*</span>
                </label>
                <input
                  v-model="form.wholesaleSellPrice"
                  type="number"
                  min="1"
                  step="100"
                  placeholder="Contoh: 18000"
                  :class="inputClass"
                />
              </div>
              <div class="sm:col-span-3">
                <label class="mb-1 block text-xs font-semibold text-ink-soft">
                  Barcode Dus / Pack (opsional)
                </label>
                <input
                  v-model="form.wholesaleBarcode"
                  type="text"
                  placeholder="Opsional — jika dus/pack punya barcode berbeda"
                  :class="inputClass"
                />
              </div>
            </div>
          </div>
        </div>

        <!-- 3. Stok Awal, Harga Beli & Foto (langsung di form ini!) -->
        <div class="grid gap-4 rounded-2xl border border-line bg-surface p-4 sm:grid-cols-2">
          <div class="rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-xs leading-relaxed text-sky-900 sm:col-span-2">
            <strong class="font-bold">Penjelasan Stok &amp; Harga Beli:</strong>
            Stok awal dan harga beli selalu dicatat dalam
            <strong>satuan terkecil ({{ form.baseUnitName || form.baseUnitSymbol || 'pcs' }})</strong>
            supaya saat pembeli beli eceran maupun {{ packHelperMeta.enabled ? packHelperMeta.packName.toLowerCase() : 'satuan besar' }},
            stok otomatis terpotong akurat.
            <span v-if="packHelperMeta.enabled">
              Kalau lebih ingat jumlah/harga per {{ packHelperMeta.packName.toLowerCase() }}, cukup ketik di kotak <strong>Hitung Cepat</strong> di bawah — nanti otomatis dihitung!
            </span>
          </div>

          <div
            v-if="packHelperMeta.enabled"
            class="grid gap-3 rounded-xl border border-brand-200 bg-mint-50/70 p-3 sm:col-span-2 sm:grid-cols-2"
          >
            <p class="text-xs font-bold text-forest-800 sm:col-span-2">
              Hitung Cepat dari {{ packHelperMeta.packName }} (1 {{ packHelperMeta.packName }} = {{ packHelperMeta.packSize }} {{ packHelperMeta.baseName }}) — opsional:
            </p>
            <div>
              <label class="mb-1 block text-xs font-semibold text-ink-soft">
                Punya berapa {{ packHelperMeta.packName }} sekarang?
              </label>
              <input
                v-model="packStockCount"
                type="number"
                min="0"
                step="0.5"
                :placeholder="sellPreset === 'egg_tray' ? 'Mis. 10 (otomatis 300 butir)' : `Mis. 2 (otomatis ${packHelperMeta.packSize * 2})`"
                :class="inputClass"
                @input="onPackStockInput"
              />
            </div>
            <div>
              <label class="mb-1 block text-xs font-semibold text-ink-soft">
                Harga Modal / Beli di Agen 1 {{ packHelperMeta.packName }} (Rp)
              </label>
              <input
                v-model="packBuyCost"
                type="number"
                min="0"
                step="500"
                :placeholder="sellPreset === 'egg_tray' ? 'Mis. 54000 (otomatis Rp1.800/butir)' : 'Mis. 112000'"
                :class="inputClass"
                @input="onPackBuyCostInput"
              />
            </div>
          </div>

          <div>
            <label class="mb-1 block text-xs font-semibold text-ink-soft">
              Stok Awal Sekarang (dalam {{ form.baseUnitName || form.baseUnitSymbol || 'pcs' }})
            </label>
            <input
              v-model="form.openingQty"
              type="number"
              min="0"
              :placeholder="sellPreset === 'egg_tray' ? 'Contoh: 300 butir (boleh kosong dulu)' : 'Contoh: 40 (boleh kosong dulu)'"
              :class="inputClass"
            />
            <p class="mt-1 text-xs text-muted">
              Boleh kosong (0) kalau mau catat harga dulu — nanti bisa langsung diisi kapan saja lewat tombol <strong>+ Isi Stok</strong> di Cek Harga atau menu <strong>Stok &amp; Inventaris</strong>.
            </p>
          </div>

          <div>
            <label class="mb-1 block text-xs font-semibold text-ink-soft">
              Harga Modal / Beli di Agen per {{ form.baseUnitName || form.baseUnitSymbol || 'pcs' }} (Rp)
            </label>
            <input
              v-model="form.openingUnitCost"
              type="number"
              min="0"
              step="50"
              :placeholder="sellPreset === 'egg_tray' ? 'Contoh: 1800 per butir' : 'Contoh: 2800 (untuk hitung untung)'"
              :class="inputClass"
            />
            <p class="mt-1 text-xs text-muted">
              Ini <strong>harga kulakan/modal dari agen</strong> (bukan harga jual ke pembeli). Boleh dikosongkan jika belum tahu modalnya.
            </p>
          </div>

          <div>
            <label class="mb-1 block text-xs font-semibold text-ink-soft">
              Ingatkan Jika Stok Sisa &le;
            </label>
            <input v-model="form.minStockQty" type="number" min="0" :class="inputClass" />
          </div>

          <div>
            <label class="mb-1 block text-xs font-semibold text-ink-soft">
              Target Stok Ideal
            </label>
            <input v-model="form.targetStockQty" type="number" min="0" :class="inputClass" />
          </div>

          <!-- Tampil di Website Pelanggan? (bisa dimatikan untuk rokok/barang internal) -->
          <div class="rounded-xl border border-line bg-white px-3.5 py-2.5 sm:col-span-2">
            <label class="flex cursor-pointer items-center justify-between gap-3 text-sm">
              <div>
                <span class="font-semibold text-ink">Tampilkan di Website Pelanggan?</span>
                <p class="text-xs text-muted">
                  Matikan untuk barang seperti <strong>Rokok</strong> agar hanya muncul di Cek Harga &amp; Kasir keluarga.
                </p>
              </div>
              <input
                v-model="form.isWebVisible"
                type="checkbox"
                class="h-5 w-5 rounded border-line text-brand-600 focus:ring-brand-500"
              />
            </label>
          </div>

          <!-- Foto Produk opsional -->
          <div class="sm:col-span-2">
            <label class="mb-1 block text-xs font-semibold text-ink-soft">
              Foto Barang (opsional, maks 5 MB)
            </label>
            <div class="flex flex-wrap items-center gap-3">
              <label
                class="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-brand-400 bg-white px-4 py-2.5 text-xs font-semibold text-forest-700 hover:bg-mint-50"
              >
                <ImagePlus class="h-4 w-4" aria-hidden="true" />
                <span>{{ selectedPhotoFile ? 'Ganti Foto' : 'Pilih / Ambil Foto' }}</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  class="hidden"
                  @change="onPhotoChange"
                />
              </label>
              <img
                v-if="selectedPhotoPreview"
                :src="selectedPhotoPreview"
                alt="Pratinjau foto"
                class="h-14 w-14 rounded-xl border border-line object-cover"
              />
              <button
                v-if="selectedPhotoFile"
                type="button"
                class="text-xs font-semibold text-red-600 hover:underline"
                @click="resetPhoto"
              >
                Hapus foto
              </button>
            </div>
          </div>
        </div>
      </template>

      <!-- 4. Opsi Lanjutan (terlipat secara default agar tidak membingungkan) -->
      <div class="rounded-2xl border border-line bg-white">
        <button
          type="button"
          class="flex w-full items-center justify-between px-4 py-3 text-left text-xs font-semibold text-ink-soft hover:bg-surface"
          @click="showAdvanced = !showAdvanced"
        >
          <span>Opsi Lanjutan (Deskripsi, Kode SKU, Unggulan, Mode Stok Terpisah)</span>
          <ChevronUp v-if="showAdvanced" class="h-4 w-4" aria-hidden="true" />
          <ChevronDown v-else class="h-4 w-4" aria-hidden="true" />
        </button>

        <div v-if="showAdvanced" class="space-y-4 border-t border-line p-4">
          <div class="grid gap-4 sm:grid-cols-2">
            <FormField id="pf-sku" label="Kode SKU (opsional)">
              <input
                id="pf-sku"
                v-model="form.sku"
                type="text"
                :disabled="saving"
                placeholder="Mis. MIE-GRG-01"
                :class="inputClass"
              />
            </FormField>

            <FormField id="pf-slug" label="Alamat URL Produk (otomatis)">
              <input
                id="pf-slug"
                v-model="form.slug"
                type="text"
                :disabled="saving"
                placeholder="otomatis-dari-nama"
                :class="inputClass"
              />
            </FormField>
          </div>

          <FormField id="pf-desc" label="Catatan / Deskripsi Produk">
            <textarea
              id="pf-desc"
              v-model="form.description"
              rows="2"
              :disabled="saving"
              placeholder="Opsional..."
              class="w-full rounded-xl border border-line bg-white px-3.5 py-2.5 text-sm text-ink placeholder:text-muted/80 focus:border-brand-400"
            />
          </FormField>

          <div class="flex flex-wrap gap-6">
            <label class="inline-flex items-center gap-2 text-sm font-medium text-ink">
              <input
                v-model="form.isActive"
                type="checkbox"
                class="h-4 w-4 rounded border-line text-brand-600 focus:ring-brand-500"
              />
              Barang aktif dijual
            </label>
            <label class="inline-flex items-center gap-2 text-sm font-medium text-ink">
              <input
                v-model="form.isFeatured"
                type="checkbox"
                class="h-4 w-4 rounded border-line text-brand-600 focus:ring-brand-500"
              />
              Tampilkan di Produk Unggulan Website
            </label>
          </div>

          <template v-if="!isEdit">
            <FormField id="pf-mode" label="Mode Stok (standar: Gabungan)">
              <select id="pf-mode" v-model="form.stockMode" :disabled="saving" :class="inputClass">
                <option value="SHARED">Gabungan (Disarankan — 1 stok untuk eceran &amp; grosir)</option>
                <option value="SEPARATE">Terpisah (Khusus barang yang stok dus &amp; ecerannya dipisah)</option>
              </select>
            </FormField>

            <template v-if="form.stockMode === 'SEPARATE'">
              <div class="space-y-2 rounded-xl border border-line bg-surface p-3">
                <div class="flex items-center justify-between">
                  <span class="text-xs font-bold text-ink">Daftar Pool Stok Terpisah</span>
                  <BaseButton size="sm" variant="outline" @click="addPoolRow">
                    <Plus class="h-3.5 w-3.5" aria-hidden="true" /> Tambah Pool
                  </BaseButton>
                </div>
                <div
                  v-for="(pool, idx) in form.stockPools"
                  :key="idx"
                  class="grid gap-2 rounded-lg border border-line bg-white p-2.5 sm:grid-cols-4"
                >
                  <input v-model="pool.name" type="text" placeholder="Nama Pool" :class="inputClass" />
                  <input v-model="pool.baseUnit" type="text" placeholder="Satuan (pcs/dus)" :class="inputClass" />
                  <input v-model="pool.minStockQty" type="number" min="0" placeholder="Min stok" :class="inputClass" />
                  <div class="flex gap-1">
                    <input v-model="pool.targetStockQty" type="number" min="0" placeholder="Target" :class="inputClass" />
                    <button
                      v-if="form.stockPools.length > 1"
                      type="button"
                      class="rounded-lg border border-red-200 px-2 text-red-600"
                      @click="removePoolRow(idx)"
                    >
                      <Trash2 class="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </div>

              <div class="space-y-2 rounded-xl border border-line bg-surface p-3">
                <div class="flex items-center justify-between">
                  <span class="text-xs font-bold text-ink">Satuan Jual per Pool</span>
                  <BaseButton size="sm" variant="outline" @click="addUnitRow">
                    <Plus class="h-3.5 w-3.5" aria-hidden="true" /> Tambah Satuan
                  </BaseButton>
                </div>
                <div
                  v-for="(unit, idx) in form.units"
                  :key="idx"
                  class="space-y-2 rounded-lg border border-line bg-white p-2.5"
                >
                  <div class="grid gap-2 sm:grid-cols-3">
                    <input v-model="unit.name" type="text" placeholder="Nama satuan" :class="inputClass" />
                    <input v-model="unit.unitSymbol" type="text" placeholder="Simbol" :class="inputClass" />
                    <input v-model="unit.sellPrice" type="number" min="1" placeholder="Harga Rp" :class="inputClass" />
                  </div>
                  <div class="flex flex-wrap items-center gap-3 text-xs">
                    <select v-model.number="unit.stockPoolIndex" class="h-9 rounded-lg border border-line px-2">
                      <option v-for="(p, pIdx) in form.stockPools" :key="pIdx" :value="pIdx">
                        Pool: {{ p.name || `#${pIdx + 1}` }}
                      </option>
                    </select>
                    <label class="inline-flex items-center gap-1">
                      <input
                        :checked="unit.isDefaultWebUnit"
                        type="radio"
                        name="default-web-unit-adv"
                        @change="setDefaultUnit(idx)"
                      />
                      Default Web
                    </label>
                    <button
                      v-if="form.units.length > 1"
                      type="button"
                      class="ml-auto text-red-600"
                      @click="removeUnitRow(idx)"
                    >
                      Hapus
                    </button>
                  </div>
                </div>
              </div>
            </template>
          </template>
        </div>
      </div>

      <p
        v-if="formError"
        role="alert"
        class="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm font-medium text-red-700"
      >
        {{ formError }}
      </p>
    </form>

    <template #footer>
      <div class="flex items-center justify-end gap-3">
        <BaseButton variant="outline" :disabled="saving" @click="emit('update:modelValue', false)">
          Batal
        </BaseButton>
        <BaseButton type="submit" form="admin-product-form" :disabled="saving">
          {{ saving ? 'Menyimpan...' : isEdit ? 'Simpan Perubahan' : 'Simpan Barang' }}
        </BaseButton>
      </div>
    </template>
  </BaseModal>
</template>
