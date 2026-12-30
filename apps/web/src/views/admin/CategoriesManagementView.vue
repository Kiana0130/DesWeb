<script setup>
import { onMounted, reactive, ref } from 'vue'
import { FolderTree, Pencil, Plus, RefreshCw, ToggleLeft, ToggleRight } from '@lucide/vue'

import { catalogApi, mapApiErrorMessage } from '@/api'
import BaseButton from '@/components/common/BaseButton.vue'
import BaseModal from '@/components/common/BaseModal.vue'
import ConfirmDialog from '@/components/common/ConfirmDialog.vue'
import EmptyState from '@/components/common/EmptyState.vue'
import FormField from '@/components/common/FormField.vue'
import InfoBanner from '@/components/common/InfoBanner.vue'
import StatusBadge from '@/components/common/StatusBadge.vue'
import { useToast } from '@/composables/useToast'
import { sanitizeSlug } from '@/utils/schemas'

const toast = useToast()

const categories = ref([])
const loading = ref(true)
const error = ref('')

const modalOpen = ref(false)
const saving = ref(false)
const seedingStandard = ref(false)
const editingCategory = ref(null)

const STANDARD_STORE_CATEGORIES = [
  { name: 'Sembako & Beras', slug: 'sembako-beras', icon: 'rice', sortOrder: 1 },
  { name: 'Telur', slug: 'telur', icon: 'kitchen', sortOrder: 2 },
  { name: 'Mie & Makanan Instan', slug: 'mie-makanan-instan', icon: 'kitchen', sortOrder: 3 },
  { name: 'Minuman & Air Galon', slug: 'minuman-air-galon', icon: 'drink', sortOrder: 4 },
  { name: 'Kopi, Teh & Susu', slug: 'kopi-teh-susu', icon: 'drink', sortOrder: 5 },
  { name: 'Biskuit, Wafer & Snack', slug: 'biskuit-wafer-snack', icon: 'package', sortOrder: 6 },
  { name: 'Bumbu & Saus', slug: 'bumbu-saus', icon: 'spice', sortOrder: 7 },
  { name: 'Roti & Kue', slug: 'roti-kue', icon: 'sugar', sortOrder: 8 },
  { name: 'Sabun, Popok & Kebersihan', slug: 'sabun-popok-kebersihan', icon: 'package', sortOrder: 9 },
  { name: 'Plastik, Thinwall & Kemasan', slug: 'plastik-thinwall-kemasan', icon: 'package', sortOrder: 10 },
  { name: 'Rokok & Korek', slug: 'rokok-korek', icon: 'package', sortOrder: 11 },
  { name: 'Lainnya', slug: 'lainnya', icon: 'package', sortOrder: 12 },
]

async function seedStandardCategories() {
  if (seedingStandard.value) return
  seedingStandard.value = true
  let added = 0
  try {
    for (const item of STANDARD_STORE_CATEGORIES) {
      try {
        await catalogApi.createCategory(item)
        added++
      } catch {
        // Lewati jika sudah ada
      }
    }
    await loadCategories()
    if (added > 0) {
      toast.success('Kategori standar dilengkapi', `${added} kategori toko baru berhasil ditambahkan (termasuk Telur).`)
    } else {
      toast.info('Sudah lengkap', 'Semua 12 kategori standar toko sudah tersedia.')
    }
  } finally {
    seedingStandard.value = false
  }
}
const toggleOpen = ref(false)
const toggleTarget = ref(null)

const form = reactive({
  name: '',
  slug: '',
  description: '',
  icon: 'package',
  sortOrder: 0,
  isActive: true,
})
const formError = ref('')

const ICON_OPTIONS = [
  { value: 'rice', label: 'Beras (Wheat)' },
  { value: 'oil', label: 'Minyak (Droplet)' },
  { value: 'sugar', label: 'Gula (Candy)' },
  { value: 'spice', label: 'Bumbu (CookingPot)' },
  { value: 'kitchen', label: 'Bahan Dapur (Utensils)' },
  { value: 'drink', label: 'Minuman (CupSoda)' },
  { value: 'package', label: 'Umum (Package)' },
]

const inputClass =
  'h-11 w-full rounded-xl border border-line bg-white px-3.5 text-sm text-ink transition-colors placeholder:text-muted/80 focus:border-brand-400 disabled:bg-surface disabled:text-muted'

async function loadCategories() {
  loading.value = true
  error.value = ''
  try {
    const res = await catalogApi.listCategories()
    categories.value = Array.isArray(res.data) ? res.data : []
  } catch (err) {
    error.value = mapApiErrorMessage(err, 'Gagal memuat daftar kategori.')
  } finally {
    loading.value = false
  }
}

function openCreate() {
  editingCategory.value = null
  form.name = ''
  form.slug = ''
  form.description = ''
  form.icon = 'package'
  form.sortOrder = categories.value.length + 1
  form.isActive = true
  formError.value = ''
  modalOpen.value = true
}

function openEdit(cat) {
  editingCategory.value = cat
  form.name = cat.name ?? ''
  form.slug = cat.slug ?? ''
  form.description = cat.description ?? ''
  form.icon = cat.icon ?? 'package'
  form.sortOrder = Number(cat.sortOrder) || 0
  form.isActive = cat.isActive !== false
  formError.value = ''
  modalOpen.value = true
}

function autoGenerateSlug() {
  if (!editingCategory.value) {
    form.slug = sanitizeSlug(form.name)
  }
}

async function handleSave() {
  if (saving.value) return
  formError.value = ''

  const name = form.name.trim()
  const slug = sanitizeSlug(form.slug || name)
  if (!name) {
    formError.value = 'Nama kategori wajib diisi.'
    return
  }
  if (!slug) {
    formError.value = 'Slug kategori harus berisi huruf kecil/angka.'
    return
  }

  const payload = {
    name,
    slug,
    description: form.description.trim() || null,
    icon: form.icon || null,
    sortOrder: Math.max(0, Math.trunc(Number(form.sortOrder) || 0)),
    isActive: form.isActive,
  }

  saving.value = true
  try {
    if (editingCategory.value) {
      await catalogApi.updateCategory(editingCategory.value.id, payload)
      toast.success('Kategori diperbarui', `Kategori ${name} berhasil disimpan.`)
    } else {
      await catalogApi.createCategory(payload)
      toast.success('Kategori ditambahkan', `Kategori ${name} berhasil dibuat.`)
    }
    modalOpen.value = false
    await loadCategories()
  } catch (err) {
    formError.value = mapApiErrorMessage(err, 'Gagal menyimpan kategori.')
    toast.error('Gagal menyimpan kategori', formError.value)
  } finally {
    saving.value = false
  }
}

function requestToggle(cat) {
  if (cat.isActive) {
    toggleTarget.value = cat
    toggleOpen.value = true
  } else {
    applyToggle(cat)
  }
}

async function applyToggle(cat) {
  try {
    await catalogApi.updateCategory(cat.id, { isActive: !cat.isActive })
    toast.success(
      cat.isActive ? 'Kategori dinonaktifkan' : 'Kategori diaktifkan',
      `Status kategori ${cat.name} telah diperbarui.`,
    )
    await loadCategories()
  } catch (err) {
    toast.error('Gagal mengubah status', mapApiErrorMessage(err))
  }
}

async function confirmDeactivate() {
  const target = toggleTarget.value
  toggleOpen.value = false
  toggleTarget.value = null
  if (target) await applyToggle(target)
}

onMounted(() => {
  loadCategories()
})
</script>

<template>
  <div class="space-y-6">
    <header class="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 class="text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">Kategori Produk</h1>
        <p class="mt-1 text-sm leading-relaxed text-muted">
          Kelola kategori resmi yang tampil pada katalog pelanggan dan POS.
        </p>
      </div>

      <div class="flex flex-wrap items-center gap-2 self-start sm:self-auto">
        <BaseButton variant="outline" size="sm" :loading="seedingStandard" @click="seedStandardCategories">
          <template #icon-left>
            <FolderTree class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
          </template>
          Lengkapi 12 Kategori Toko
        </BaseButton>
        <BaseButton variant="outline" size="sm" :loading="loading" @click="loadCategories">
          <template #icon-left>
            <RefreshCw class="h-3.5 w-3.5" :stroke-width="2" aria-hidden="true" />
          </template>
          Muat Ulang
        </BaseButton>
        <BaseButton data-testid="add-category" @click="openCreate">
          <template #icon-left>
            <Plus class="h-4 w-4" :stroke-width="2" aria-hidden="true" />
          </template>
          Tambah Kategori
        </BaseButton>
      </div>
    </header>

    <InfoBanner v-if="error" variant="error" title="Gagal memuat kategori" :description="error" />

    <div
      v-if="loading && categories.length === 0"
      class="space-y-3"
      aria-label="Memuat kategori"
    >
      <div
        v-for="n in 4"
        :key="n"
        class="h-16 animate-pulse rounded-card border border-line bg-white"
      />
    </div>

    <div
      v-else-if="categories.length > 0"
      class="overflow-hidden rounded-card border border-line bg-white shadow-card"
    >
      <div
        class="hidden border-b border-line px-5 py-3 text-[11px] font-bold tracking-[0.1em] text-muted uppercase lg:grid lg:grid-cols-[minmax(0,2fr)_minmax(0,1.2fr)_5rem_7rem_6rem] lg:gap-4"
      >
        <span>Nama & Deskripsi</span>
        <span>Slug</span>
        <span>Urutan</span>
        <span>Status</span>
        <span class="text-right">Aksi</span>
      </div>

      <ul class="divide-y divide-line">
        <li v-for="cat in categories" :key="cat.id" class="px-4 py-4 sm:px-5">
          <div
            class="grid grid-cols-2 gap-3 lg:grid-cols-[minmax(0,2fr)_minmax(0,1.2fr)_5rem_7rem_6rem] lg:items-center lg:gap-4"
          >
            <div class="col-span-2 min-w-0 lg:col-span-1">
              <p class="truncate text-sm font-extrabold text-ink">{{ cat.name }}</p>
              <p class="mt-0.5 truncate text-xs text-muted">
                {{ cat.description || 'Tanpa deskripsi' }}
              </p>
            </div>

            <div class="min-w-0">
              <p class="text-[11px] text-muted uppercase lg:hidden">Slug</p>
              <p class="truncate font-mono text-xs text-ink-soft">{{ cat.slug }}</p>
            </div>

            <div>
              <p class="text-[11px] text-muted uppercase lg:hidden">Urutan</p>
              <p class="text-sm font-bold text-ink tabular-nums">{{ cat.sortOrder }}</p>
            </div>

            <div>
              <StatusBadge
                kind="generic"
                :label="cat.isActive ? 'Aktif' : 'Nonaktif'"
                :tone="cat.isActive ? 'success' : 'neutral'"
              />
            </div>

            <div class="col-span-2 flex justify-end gap-2 lg:col-span-1">
              <button
                type="button"
                class="flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-white text-ink-soft hover:border-brand-200 hover:bg-mint-50 hover:text-forest-700"
                :aria-label="`Edit ${cat.name}`"
                @click="openEdit(cat)"
              >
                <Pencil class="h-4 w-4" :stroke-width="1.9" aria-hidden="true" />
              </button>
              <button
                type="button"
                class="flex h-9 w-9 items-center justify-center rounded-xl border"
                :class="
                  cat.isActive
                    ? 'border-mint-300 bg-mint-100 text-forest-700 hover:bg-mint-200'
                    : 'border-brand-200 bg-brand-50 text-brand-700 hover:bg-brand-100'
                "
                :aria-label="cat.isActive ? `Nonaktifkan ${cat.name}` : `Aktifkan ${cat.name}`"
                @click="requestToggle(cat)"
              >
                <ToggleRight v-if="cat.isActive" class="h-5 w-5" :stroke-width="1.8" />
                <ToggleLeft v-else class="h-5 w-5" :stroke-width="1.8" />
              </button>
            </div>
          </div>
        </li>
      </ul>
    </div>

    <EmptyState
      v-else
      title="Belum ada kategori"
      description="Buat kategori pertama sebelum menambahkan produk ke katalog."
      :icon="FolderTree"
    >
      <template #action>
        <BaseButton @click="openCreate">Tambah Kategori</BaseButton>
      </template>
    </EmptyState>

    <BaseModal
      v-model="modalOpen"
      :title="editingCategory ? 'Edit Kategori' : 'Tambah Kategori'"
      size="md"
      :closable="!saving"
    >
      <form id="category-form" class="space-y-4" @submit.prevent="handleSave">
        <FormField id="cat-name" label="Nama kategori" required>
          <input
            id="cat-name"
            v-model="form.name"
            type="text"
            :disabled="saving"
            placeholder="Contoh: Beras & Biji-bijian"
            :class="inputClass"
            @input="autoGenerateSlug"
          />
        </FormField>

        <FormField id="cat-slug" label="Slug URL" hint="Huruf kecil dan tanda hubung." required>
          <input
            id="cat-slug"
            v-model="form.slug"
            type="text"
            :disabled="saving"
            placeholder="beras"
            :class="[inputClass, 'font-mono']"
          />
        </FormField>

        <div class="grid gap-4 sm:grid-cols-2">
          <FormField id="cat-icon" label="Ikon kategori">
            <select id="cat-icon" v-model="form.icon" :disabled="saving" :class="inputClass">
              <option v-for="opt in ICON_OPTIONS" :key="opt.value" :value="opt.value">
                {{ opt.label }}
              </option>
            </select>
          </FormField>

          <FormField id="cat-sort" label="Urutan tampil">
            <input
              id="cat-sort"
              v-model.number="form.sortOrder"
              type="number"
              min="0"
              step="1"
              :disabled="saving"
              :class="inputClass"
            />
          </FormField>
        </div>

        <FormField id="cat-desc" label="Deskripsi (opsional)">
          <textarea
            id="cat-desc"
            v-model="form.description"
            rows="2"
            :disabled="saving"
            placeholder="Deskripsi singkat kategori..."
            :class="[inputClass, 'h-auto py-2.5']"
          />
        </FormField>

        <label class="flex items-center gap-2.5 text-sm text-ink-soft">
          <input v-model="form.isActive" type="checkbox" class="h-4 w-4 accent-brand-600" />
          Aktif — tampil di katalog pelanggan
        </label>

        <p v-if="formError" class="rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700" role="alert">
          {{ formError }}
        </p>
      </form>

      <template #footer>
        <BaseButton variant="outline" :disabled="saving" @click="modalOpen = false">Batal</BaseButton>
        <BaseButton type="submit" form="category-form" :loading="saving">
          {{ editingCategory ? 'Simpan Perubahan' : 'Buat Kategori' }}
        </BaseButton>
      </template>
    </BaseModal>

    <ConfirmDialog
      v-model="toggleOpen"
      title="Nonaktifkan kategori?"
      :description="
        toggleTarget
          ? `Kategori ${toggleTarget.name} dan produknya tidak akan tampil di katalog publik selama dinonaktifkan.`
          : ''
      "
      confirm-label="Ya, nonaktifkan"
      variant="danger"
      @confirm="confirmDeactivate"
    />
  </div>
</template>
