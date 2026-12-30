<script setup>
import { computed, nextTick, onMounted, ref } from 'vue'
import {
  Check,
  ClipboardCopy,
  Edit3,
  Plus,
  RefreshCw,
  Search,
  ShoppingBasket,
  Tag,
  Trash2,
  X,
} from '@lucide/vue'

import {
  catalogApi,
  inventoryApi,
  mapApiErrorMessage,
  SHOPPING_SOURCE_OPTIONS,
  shoppingNotesApi,
  sourceChannelLabel,
} from '@/api'
import BaseButton from '@/components/common/BaseButton.vue'
import { useFormatRupiah } from '@/composables/useFormatRupiah'
import { useToast } from '@/composables/useToast'

const { formatRupiah } = useFormatRupiah()
const toast = useToast()

const activeTab = ref('price') // 'price' | 'shopping'

// === CEK HARGA LAPTOP ===
const searchInputRef = ref(null)
const searchQuery = ref('')
const selectedCategory = ref('all')
const categories = ref([])
const products = ref([])
const loadingProducts = ref(true)
const productsError = ref('')

// Inline edit harga 1 klik
const editingUnitId = ref(null)
const editingUnitPrice = ref('')
const savingPrice = ref(false)

// Modal Isi Stok Cepat (langsung dari kartu barang, termasuk barang stok 0)
const restockProduct = ref(null)
const restockQty = ref('')
const restockCost = ref('')
const restockReason = ref('Isi stok masuk dari Cek Harga')
const savingRestock = ref(false)

function openRestockModal(product) {
  restockProduct.value = product
  restockQty.value = ''
  restockCost.value = ''
  restockReason.value = 'Isi stok masuk dari Cek Harga'
}

function closeRestockModal() {
  restockProduct.value = null
}

function addPackToRestockQty(deductionQty) {
  const step = Number(deductionQty) || 1
  const current = Number(restockQty.value) || 0
  restockQty.value = String(Math.round((current + step) * 1000) / 1000)
}

async function submitQuickRestock() {
  const prod = restockProduct.value
  const pool = prod?.stockPools?.[0]
  if (!prod || !pool) return
  const qtyNum = Number(restockQty.value)
  if (!Number.isFinite(qtyNum) || qtyNum <= 0) {
    toast.error('Jumlah belum diisi', 'Masukkan jumlah stok masuk lebih dari 0.')
    return
  }
  const costNum = restockCost.value !== '' ? Number(restockCost.value) : null
  savingRestock.value = true
  try {
    const payload = {
      stockPoolId: pool.id,
      direction: 'IN',
      qty: qtyNum.toFixed(3),
      reason: restockReason.value.trim() || 'Isi stok masuk dari Cek Harga',
    }
    if (costNum !== null && Number.isFinite(costNum) && costNum >= 0) {
      payload.unitCost = costNum.toFixed(4)
    }
    await inventoryApi.recordStockAdjustment(payload)
    toast.success('Stok bertambah', `${prod.name} +${qtyNum} ${pool.baseUnit} berhasil dicatat.`)
    closeRestockModal()
    await loadCatalog()
  } catch (err) {
    toast.error('Gagal menambah stok', mapApiErrorMessage(err))
  } finally {
    savingRestock.value = false
  }
}

// === DAFTAR BELANJA KULAKAN (BENGALON / SANGATTA / SALES) ===
const notes = ref([])
const loadingNotes = ref(false)
const noteFilterChannel = ref('ALL')
const noteForm = ref({
  productId: null,
  itemName: '',
  qtyLabel: '',
  sourceChannel: 'BENGALON',
  supplierOrNote: '',
})
const addingNote = ref(false)

const filteredProducts = computed(() => {
  const q = searchQuery.value.trim().toLowerCase()
  return products.value.filter((p) => {
    if (selectedCategory.value !== 'all' && p.categoryId !== selectedCategory.value) return false
    if (!q) return true
    const inName = (p.name ?? '').toLowerCase().includes(q)
    const inSku = (p.sku ?? '').toLowerCase().includes(q)
    const inUnit = (p.units ?? []).some((u) => (u.name ?? '').toLowerCase().includes(q))
    return inName || inSku || inUnit
  })
})

const filteredNotes = computed(() => {
  if (noteFilterChannel.value === 'ALL') return notes.value
  return notes.value.filter((n) => n.sourceChannel === noteFilterChannel.value)
})

const pendingNotesCount = computed(() => notes.value.filter((n) => !n.isBought).length)

async function loadCatalog() {
  loadingProducts.value = true
  productsError.value = ''
  try {
    const [catRes, prodRes] = await Promise.all([
      catalogApi.listCategories(),
      catalogApi.listProducts({ isActive: true, page: 1, limit: 500, sort: 'name_asc' }),
    ])
    categories.value = Array.isArray(catRes.data) ? catRes.data : []
    products.value = Array.isArray(prodRes.data) ? prodRes.data : []
  } catch (err) {
    productsError.value = mapApiErrorMessage(err, 'Gagal memuat daftar harga.')
  } finally {
    loadingProducts.value = false
  }
}

async function loadNotes() {
  loadingNotes.value = true
  try {
    const res = await shoppingNotesApi.list({ includeBought: true })
    notes.value = Array.isArray(res.data) ? res.data : []
  } catch (err) {
    toast.error('Gagal memuat daftar belanja', mapApiErrorMessage(err))
  } finally {
    loadingNotes.value = false
  }
}

function startEditPrice(unit) {
  editingUnitId.value = unit.id
  editingUnitPrice.value = String(unit.sellPrice ?? '')
}

function cancelEditPrice() {
  editingUnitId.value = null
  editingUnitPrice.value = ''
}

async function saveInlinePrice(product, unit) {
  const nextPrice = Math.trunc(Number(editingUnitPrice.value))
  if (!Number.isInteger(nextPrice) || nextPrice <= 0) {
    toast.error('Harga tidak valid', 'Masukkan angka Rupiah > 0.')
    return
  }
  savingPrice.value = true
  try {
    await catalogApi.updateProductUnit(unit.id, {
      sellPrice: nextPrice,
      reason: 'Update harga cepat dari Cek Harga Laptop',
    })
    unit.sellPrice = nextPrice
    toast.success('Harga diperbarui', `${product.name} (${unit.name}) -> ${formatRupiah(nextPrice)}`)
    cancelEditPrice()
  } catch (err) {
    toast.error('Gagal mengubah harga', mapApiErrorMessage(err))
  } finally {
    savingPrice.value = false
  }
}

async function quickSendToShopping(product) {
  const unitName = product.units?.[0]?.unitSymbol || 'pcs'
  try {
    await shoppingNotesApi.create({
      productId: product.id,
      itemName: product.name,
      qtyLabel: `1 dus / secukupnya (${unitName})`,
      sourceChannel: 'BENGALON',
    })
    await loadNotes()
    toast.success('Masuk Daftar Belanja', `${product.name} ditambahkan ke daftar kulakan.`)
  } catch (err) {
    toast.error('Gagal menambah ke daftar belanja', mapApiErrorMessage(err))
  }
}

async function handleAddNote() {
  if (addingNote.value) return
  if (!noteForm.value.itemName.trim() || !noteForm.value.qtyLabel.trim()) {
    toast.error('Data kurang lengkap', 'Nama barang dan jumlah belanja wajib diisi.')
    return
  }
  addingNote.value = true
  try {
    await shoppingNotesApi.create({
      productId: noteForm.value.productId || null,
      itemName: noteForm.value.itemName.trim(),
      qtyLabel: noteForm.value.qtyLabel.trim(),
      sourceChannel: noteForm.value.sourceChannel,
      supplierOrNote: noteForm.value.supplierOrNote.trim() || null,
    })
    noteForm.value = {
      productId: null,
      itemName: '',
      qtyLabel: '',
      sourceChannel: noteForm.value.sourceChannel,
      supplierOrNote: '',
    }
    await loadNotes()
    toast.success('Tercatat', 'Barang ditambahkan ke daftar belanja kulakan.')
  } catch (err) {
    toast.error('Gagal menyimpan catatan', mapApiErrorMessage(err))
  } finally {
    addingNote.value = false
  }
}

async function toggleNoteBought(note) {
  try {
    await shoppingNotesApi.update(note.id, { isBought: !note.isBought })
    await loadNotes()
  } catch (err) {
    toast.error('Gagal memperbarui status', mapApiErrorMessage(err))
  }
}

async function deleteNote(note) {
  try {
    await shoppingNotesApi.remove(note.id)
    await loadNotes()
  } catch (err) {
    toast.error('Gagal menghapus catatan', mapApiErrorMessage(err))
  }
}

async function clearBoughtNotes() {
  try {
    const res = await shoppingNotesApi.clearBought()
    await loadNotes()
    toast.success('Dibersihkan', `${res.data?.deletedCount ?? 0} item yang sudah dibeli dihapus.`)
  } catch (err) {
    toast.error('Gagal membersihkan daftar', mapApiErrorMessage(err))
  }
}

async function copyNotesForWhatsApp() {
  const pending = filteredNotes.value.filter((n) => !n.isBought)
  if (pending.length === 0) {
    toast.error('Tidak ada item', 'Semua barang di filter ini sudah dicentang atau kosong.')
    return
  }
  const title =
    noteFilterChannel.value === 'ALL'
      ? '*DAFTAR BELANJA KULAKAN — CAHAYA MASPUL*'
      : `*DAFTAR BELANJA (${sourceChannelLabel(noteFilterChannel.value).toUpperCase()}) — CAHAYA MASPUL*`
  const lines = [
    title,
    ...pending.map((n, i) => {
      const ch = noteFilterChannel.value === 'ALL' ? ` [${sourceChannelLabel(n.sourceChannel)}]` : ''
      const extra = n.supplierOrNote ? ` — ${n.supplierOrNote}` : ''
      return `${i + 1}. ${n.itemName} : ${n.qtyLabel}${ch}${extra}`
    }),
  ]
  try {
    await navigator.clipboard.writeText(lines.join('\n'))
    toast.success('Tersalin untuk WhatsApp', 'Tinggal tempel (Paste) di grup keluarga atau WA Sales!')
  } catch {
    toast.error('Gagal menyalin', 'Browser tidak mengizinkan akses clipboard otomatis.')
  }
}

onMounted(async () => {
  await Promise.all([loadCatalog(), loadNotes()])
  await nextTick()
  searchInputRef.value?.focus()
})
</script>

<template>
  <div class="space-y-5">
    <!-- Header & Mode Switch -->
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 class="text-2xl font-extrabold tracking-tight text-ink">
          Cek Harga Cepat &amp; Belanja Kulakan
        </h1>
        <p class="mt-0.5 text-sm text-muted">
          Ketik nama barang langsung dari keyboard laptop meja kasir, ubah harga 1 klik, atau kelola
          daftar kulakan Bengalon / Sangatta / Sales.
        </p>
      </div>

      <div class="flex flex-wrap gap-2">
        <button
          type="button"
          class="inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition-colors"
          :class="
            activeTab === 'price'
              ? 'bg-forest-700 text-white shadow-sm'
              : 'border border-line bg-white text-ink hover:bg-mint-50'
          "
          @click="activeTab = 'price'"
        >
          <Tag class="h-4 w-4" aria-hidden="true" />
          Cek Harga ({{ filteredProducts.length }})
        </button>

        <button
          type="button"
          class="inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition-colors"
          :class="
            activeTab === 'shopping'
              ? 'bg-forest-700 text-white shadow-sm'
              : 'border border-line bg-white text-ink hover:bg-mint-50'
          "
          @click="activeTab = 'shopping'"
        >
          <ShoppingBasket class="h-4 w-4" aria-hidden="true" />
          Belanja Kulakan ({{ pendingNotesCount }})
        </button>
      </div>
    </div>

    <!-- TAB 1: CEK HARGA LAPTOP -->
    <template v-if="activeTab === 'price'">
      <section class="rounded-2xl border border-line bg-white p-4 shadow-sm">
        <div class="flex flex-wrap items-center gap-3">
          <div class="relative min-w-[260px] flex-1">
            <Search
              class="pointer-events-none absolute top-1/2 left-3.5 h-5 w-5 -translate-y-1/2 text-muted"
              aria-hidden="true"
            />
            <input
              ref="searchInputRef"
              v-model="searchQuery"
              type="text"
              placeholder="Ketik cepat: mamypoko, thinwall 650, darmi, teh gelas, telur, troy, kanji..."
              class="h-12 w-full rounded-xl border-2 border-brand-300 bg-white pr-10 pl-11 text-base font-medium text-ink focus:border-brand-600 focus:outline-none"
            />
            <button
              v-if="searchQuery"
              type="button"
              class="absolute top-1/2 right-3 -translate-y-1/2 rounded-lg p-1 text-muted hover:bg-surface"
              @click="searchQuery = ''"
            >
              <X class="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <BaseButton variant="outline" :disabled="loadingProducts" @click="loadCatalog">
            <RefreshCw class="h-4 w-4" aria-hidden="true" />
            Segarkan
          </BaseButton>
        </div>

        <!-- Filter Kategori -->
        <div v-if="categories.length > 0" class="mt-3 flex flex-wrap gap-1.5">
          <button
            type="button"
            class="rounded-full px-3 py-1 text-xs font-bold transition-colors"
            :class="
              selectedCategory === 'all'
                ? 'bg-forest-700 text-white'
                : 'border border-line bg-surface text-ink hover:bg-mint-50'
            "
            @click="selectedCategory = 'all'"
          >
            Semua
          </button>
          <button
            v-for="cat in categories"
            :key="cat.id"
            type="button"
            class="rounded-full px-3 py-1 text-xs font-bold transition-colors"
            :class="
              selectedCategory === cat.id
                ? 'bg-forest-700 text-white'
                : 'border border-line bg-surface text-ink hover:bg-mint-50'
            "
            @click="selectedCategory = cat.id"
          >
            {{ cat.name }}
          </button>
        </div>
      </section>

      <p
        v-if="productsError"
        class="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
      >
        {{ productsError }}
      </p>

      <div
        v-else-if="loadingProducts"
        class="grid gap-3 md:grid-cols-2 xl:grid-cols-3"
        aria-label="Memuat daftar harga toko"
      >
        <div
          v-for="n in 6"
          :key="n"
          class="rounded-2xl border border-line bg-white p-4 shadow-sm"
        >
          <div class="h-5 w-2/3 animate-pulse rounded-lg bg-line" />
          <div class="mt-2 h-3.5 w-1/3 animate-pulse rounded bg-surface" />
          <div class="mt-4 space-y-2">
            <div class="h-12 w-full animate-pulse rounded-xl bg-mint-50" />
            <div class="h-12 w-full animate-pulse rounded-xl bg-mint-50" />
          </div>
        </div>
      </div>

      <div
        v-else-if="filteredProducts.length === 0"
        class="rounded-2xl border border-line bg-white p-10 text-center text-sm text-muted"
      >
        Barang tidak ditemukan. Coba kata kunci lain atau tambahkan di menu <strong>Produk &amp; Harga</strong>.
      </div>

      <div v-else class="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        <article
          v-for="prod in filteredProducts"
          :key="prod.id"
          class="card-interactive flex flex-col justify-between rounded-2xl border border-line bg-white p-4 shadow-sm"
        >
          <div>
            <div class="flex items-start justify-between gap-2">
              <div>
                <h2 class="text-base font-extrabold text-ink">{{ prod.name }}</h2>
                <p class="mt-0.5 text-xs text-muted">
                  {{ prod.category?.name ?? 'Umum' }}
                  <span v-if="prod.stockPools?.[0]">
                    · Sisa stok:
                    <strong class="price-tabular text-ink">{{ prod.stockPools[0].availableQty ?? prod.stockPools[0].onHandQty ?? '0' }}</strong>
                    {{ prod.stockPools[0].baseUnit }}
                  </span>
                </p>
              </div>
              <div class="flex shrink-0 flex-wrap items-center gap-1.5">
                <button
                  v-if="prod.stockPools?.[0]"
                  type="button"
                  title="Isi atau tambah stok barang ini"
                  class="press-feedback inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-bold transition-colors"
                  :class="
                    Number(prod.stockPools[0].availableQty ?? prod.stockPools[0].onHandQty ?? 0) <= 0
                      ? 'border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100'
                      : 'border-brand-200 bg-mint-50 text-forest-800 hover:bg-mint-100'
                  "
                  @click="openRestockModal(prod)"
                >
                  <Plus class="h-3.5 w-3.5" aria-hidden="true" />
                  {{
                    Number(prod.stockPools[0].availableQty ?? prod.stockPools[0].onHandQty ?? 0) <= 0
                      ? 'Stok 0 · Isi Stok'
                      : 'Isi Stok'
                  }}
                </button>
                <button
                  type="button"
                  title="Masukkan ke Daftar Belanja Kulakan"
                  class="press-feedback inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-xs font-bold text-sky-800 transition-colors hover:bg-sky-100"
                  @click="quickSendToShopping(prod)"
                >
                  <ShoppingBasket class="h-3.5 w-3.5" aria-hidden="true" />
                  + Belanja
                </button>
              </div>
            </div>

            <div class="mt-3 space-y-2">
              <div
                v-for="unit in prod.units"
                :key="unit.id"
                class="flex items-center justify-between gap-2 rounded-xl border border-brand-200 bg-mint-50 px-3 py-2"
              >
                <div class="min-w-0">
                  <p class="text-xs font-bold text-forest-800">{{ unit.name }}</p>
                  <p v-if="!unit.isWebVisible" class="text-xs font-semibold text-amber-700">
                    Internal (tidak tampil di web)
                  </p>
                </div>

                <div v-if="editingUnitId === unit.id" class="flex items-center gap-1.5">
                  <input
                    v-model="editingUnitPrice"
                    type="number"
                    min="1"
                    class="price-tabular h-9 w-28 rounded-lg border border-brand-400 bg-white px-2 text-sm font-bold text-ink"
                    @keyup.enter="saveInlinePrice(prod, unit)"
                  />
                  <button
                    type="button"
                    :disabled="savingPrice"
                    class="press-feedback rounded-lg bg-brand-600 p-2 text-white hover:bg-brand-700"
                    @click="saveInlinePrice(prod, unit)"
                  >
                    <Check class="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    class="press-feedback rounded-lg border border-line bg-white p-2 text-muted"
                    @click="cancelEditPrice"
                  >
                    <X class="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>

                <div v-else class="flex items-center gap-2">
                  <span class="price-tabular text-lg font-black text-forest-800">
                    {{ formatRupiah(unit.sellPrice) }}
                  </span>
                  <button
                    type="button"
                    title="Ubah harga jual"
                    class="press-feedback rounded-lg border border-line bg-white p-1.5 text-muted hover:border-brand-400 hover:text-forest-700"
                    @click="startEditPrice(unit)"
                  >
                    <Edit3 class="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </article>
      </div>
    </template>

    <!-- TAB 2: DAFTAR BELANJA KULAKAN -->
    <template v-else>
      <section class="rounded-2xl border border-line bg-white p-4 shadow-sm">
        <h2 class="mb-3 text-base font-extrabold text-ink">
          Tambah Catatan Barang Mau Habis
        </h2>
        <form class="grid gap-3 md:grid-cols-5" @submit.prevent="handleAddNote">
          <input
            v-model="noteForm.itemName"
            type="text"
            placeholder="Nama barang (mis. Telur Ayam / Thinwall 650ml)"
            class="h-11 rounded-xl border border-line bg-white px-3 text-sm text-ink md:col-span-2"
          />
          <input
            v-model="noteForm.qtyLabel"
            type="text"
            placeholder="Jumlah (mis. 20 rak / 5 pack)"
            class="h-11 rounded-xl border border-line bg-white px-3 text-sm text-ink"
          />
          <select
            v-model="noteForm.sourceChannel"
            class="h-11 rounded-xl border border-line bg-white px-3 text-sm text-ink"
          >
            <option v-for="opt in SHOPPING_SOURCE_OPTIONS" :key="opt.value" :value="opt.value">
              {{ opt.label }}
            </option>
          </select>
          <BaseButton type="submit" :disabled="addingNote">
            <Plus class="h-4 w-4" aria-hidden="true" />
            {{ addingNote ? 'Simpan...' : 'Tambah' }}
          </BaseButton>
          <input
            v-model="noteForm.supplierOrNote"
            type="text"
            placeholder="Catatan opsional (mis. Sales Pak Budi / merk Darmi)"
            class="h-10 rounded-xl border border-line bg-surface px-3 text-sm text-ink md:col-span-5"
          />
        </form>
      </section>

      <section class="rounded-2xl border border-line bg-white p-4 shadow-sm">
        <div class="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div class="flex flex-wrap gap-1.5">
            <button
              type="button"
              class="rounded-full px-3 py-1 text-xs font-bold"
              :class="
                noteFilterChannel === 'ALL'
                  ? 'bg-forest-700 text-white'
                  : 'border border-line bg-surface text-ink'
              "
              @click="noteFilterChannel = 'ALL'"
            >
              Semua ({{ notes.length }})
            </button>
            <button
              v-for="opt in SHOPPING_SOURCE_OPTIONS"
              :key="opt.value"
              type="button"
              class="rounded-full px-3 py-1 text-xs font-bold"
              :class="
                noteFilterChannel === opt.value
                  ? 'bg-forest-700 text-white'
                  : 'border border-line bg-surface text-ink'
              "
              @click="noteFilterChannel = opt.value"
            >
              {{ opt.label }}
            </button>
          </div>

          <div class="flex flex-wrap gap-2">
            <BaseButton size="sm" variant="outline" @click="copyNotesForWhatsApp">
              <ClipboardCopy class="h-4 w-4" aria-hidden="true" />
              Salin untuk WhatsApp
            </BaseButton>
            <BaseButton size="sm" variant="outline" @click="clearBoughtNotes">
              <Trash2 class="h-4 w-4" aria-hidden="true" />
              Bersihkan yang Sudah Dibeli
            </BaseButton>
          </div>
        </div>

        <div v-if="loadingNotes" class="space-y-3 py-4" aria-label="Memuat daftar belanja">
          <div v-for="n in 4" :key="n" class="flex items-center justify-between gap-3 py-2">
            <div class="space-y-2 flex-1">
              <div class="h-4 w-1/2 animate-pulse rounded bg-line" />
              <div class="h-3 w-1/3 animate-pulse rounded bg-surface" />
            </div>
            <div class="h-8 w-8 animate-pulse rounded-lg bg-surface" />
          </div>
        </div>

        <div v-else-if="filteredNotes.length === 0" class="py-8 text-center text-sm text-muted">
          Belum ada catatan belanja kulakan di kategori ini.
        </div>

        <ul v-else class="divide-y divide-line">
          <li
            v-for="item in filteredNotes"
            :key="item.id"
            class="flex items-center justify-between gap-3 py-3 transition-opacity duration-200"
            :class="item.isBought ? 'opacity-65' : 'opacity-100'"
          >
            <label class="flex min-w-0 flex-1 cursor-pointer items-start gap-3">
              <input
                :checked="item.isBought"
                type="checkbox"
                class="mt-1 h-5 w-5 rounded border-line text-brand-600 focus:ring-brand-500"
                @change="toggleNoteBought(item)"
              />
              <div class="min-w-0">
                <p
                  class="text-sm font-bold"
                  :class="item.isBought ? 'text-muted line-through' : 'text-ink'"
                >
                  {{ item.itemName }}
                  <span class="ml-1 rounded-md bg-mint-100 px-2 py-0.5 text-xs font-extrabold text-forest-800">
                    {{ item.qtyLabel }}
                  </span>
                </p>
                <p class="mt-0.5 text-xs text-muted">
                  {{ sourceChannelLabel(item.sourceChannel) }}
                  <span v-if="item.supplierOrNote"> · {{ item.supplierOrNote }}</span>
                  · Dicatat oleh {{ item.createdByName }}
                </p>
              </div>
            </label>

            <button
              type="button"
              class="rounded-lg border border-red-200 p-2 text-red-600 hover:bg-red-50"
              title="Hapus catatan"
              @click="deleteNote(item)"
            >
              <Trash2 class="h-4 w-4" aria-hidden="true" />
            </button>
          </li>
        </ul>
      </section>
    </template>

    <!-- MODAL ISI STOK CEPAT -->
    <div
      v-if="restockProduct"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Isi Stok Cepat"
    >
      <div class="w-full max-w-md rounded-2xl border border-line bg-white p-5 shadow-xl">
        <div class="flex items-start justify-between gap-2">
          <div>
            <h2 class="text-lg font-extrabold text-ink">Isi / Tambah Stok</h2>
            <p class="text-xs text-muted">
              {{ restockProduct.name }} · Sisa saat ini:
              <strong class="price-tabular text-ink">
                {{ restockProduct.stockPools?.[0]?.availableQty ?? restockProduct.stockPools?.[0]?.onHandQty ?? '0' }}
                {{ restockProduct.stockPools?.[0]?.baseUnit ?? 'pcs' }}
              </strong>
            </p>
          </div>
          <button
            type="button"
            class="rounded-lg p-1.5 text-muted hover:bg-surface"
            @click="closeRestockModal"
          >
            <X class="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div class="mt-4 space-y-3">
          <div v-if="(restockProduct.units ?? []).some((u) => Number(u.deductionQty) > 1)">
            <p class="mb-1.5 text-xs font-bold text-forest-800">
              Tambah cepat sesuai kemasan (otomatis dikonversi ke {{ restockProduct.stockPools?.[0]?.baseUnit }}):
            </p>
            <div class="flex flex-wrap gap-1.5">
              <button
                v-for="u in restockProduct.units.filter((x) => Number(x.deductionQty) > 1)"
                :key="u.id"
                type="button"
                class="press-feedback rounded-full border border-brand-300 bg-mint-50 px-3 py-1 text-xs font-bold text-forest-800 hover:bg-mint-100"
                @click="addPackToRestockQty(u.deductionQty)"
              >
                +1 {{ u.name }} (+{{ Number(u.deductionQty) }} {{ restockProduct.stockPools?.[0]?.baseUnit }})
              </button>
            </div>
          </div>

          <div>
            <label class="mb-1 block text-xs font-semibold text-ink-soft">
              Jumlah Stok Masuk (dalam {{ restockProduct.stockPools?.[0]?.baseUnit ?? 'pcs' }}) *
            </label>
            <input
              v-model="restockQty"
              type="number"
              min="0.001"
              step="any"
              placeholder="Contoh: 300 (untuk 10 rak telur)"
              class="price-tabular h-11 w-full rounded-xl border border-line bg-white px-3 text-sm font-bold text-ink"
            />
          </div>

          <div>
            <label class="mb-1 block text-xs font-semibold text-ink-soft">
              Harga Beli / Modal per {{ restockProduct.stockPools?.[0]?.baseUnit ?? 'pcs' }} (Rp, opsional)
            </label>
            <input
              v-model="restockCost"
              type="number"
              min="0"
              step="50"
              placeholder="Kosongkan jika harga beli tidak berubah"
              class="price-tabular h-11 w-full rounded-xl border border-line bg-white px-3 text-sm text-ink"
            />
          </div>

          <div>
            <label class="mb-1 block text-xs font-semibold text-ink-soft">Catatan (opsional)</label>
            <input
              v-model="restockReason"
              type="text"
              class="h-10 w-full rounded-xl border border-line bg-surface px-3 text-sm text-ink"
            />
          </div>
        </div>

        <div class="mt-5 flex justify-end gap-2">
          <BaseButton variant="outline" @click="closeRestockModal">Batal</BaseButton>
          <BaseButton :loading="savingRestock" @click="submitQuickRestock">
            Simpan Tambah Stok
          </BaseButton>
        </div>
      </div>
    </div>
  </div>
</template>
