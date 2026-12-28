<script setup>
import { onMounted, reactive, ref } from 'vue'
import { KeyRound, Pencil, Plus, RefreshCw, ToggleLeft, ToggleRight, Users } from '@lucide/vue'

import { adminApi, mapApiErrorMessage } from '@/api'
import BaseButton from '@/components/common/BaseButton.vue'
import BaseModal from '@/components/common/BaseModal.vue'
import ConfirmDialog from '@/components/common/ConfirmDialog.vue'
import EmptyState from '@/components/common/EmptyState.vue'
import FormField from '@/components/common/FormField.vue'
import InfoBanner from '@/components/common/InfoBanner.vue'
import StatusBadge from '@/components/common/StatusBadge.vue'
import { useToast } from '@/composables/useToast'
import { formatDateTimeWita } from '@/utils/date'

const toast = useToast()

const users = ref([])
const loading = ref(true)
const error = ref('')

const createOpen = ref(false)
const createForm = reactive({ username: '', fullName: '', password: '' })
const creating = ref(false)
const createError = ref('')

const editOpen = ref(false)
const editTarget = ref(null)
const editForm = reactive({ fullName: '', password: '' })
const savingEdit = ref(false)
const editError = ref('')

const toggleOpen = ref(false)
const toggleTarget = ref(null)

const inputClass =
  'h-11 w-full rounded-xl border border-line bg-white px-3.5 text-sm text-ink focus:border-brand-400 disabled:bg-surface disabled:text-muted'

async function loadUsers() {
  loading.value = true
  error.value = ''
  try {
    const res = await adminApi.listUsers()
    users.value = Array.isArray(res.data) ? res.data : []
  } catch (err) {
    error.value = mapApiErrorMessage(err, 'Gagal memuat daftar akun pengguna.')
  } finally {
    loading.value = false
  }
}

function openCreate() {
  createForm.username = ''
  createForm.fullName = ''
  createForm.password = ''
  createError.value = ''
  createOpen.value = true
}

async function handleCreate() {
  if (creating.value) return
  createError.value = ''

  const username = createForm.username.trim().toLowerCase()
  const fullName = createForm.fullName.trim()
  if (!/^[a-z0-9_.-]{3,64}$/.test(username)) {
    createError.value = 'Username harus huruf kecil (3–64 karakter, hanya huruf/angka/._-).'
    return
  }
  if (!fullName) {
    createError.value = 'Nama lengkap kasir wajib diisi.'
    return
  }
  if (createForm.password.length < 8) {
    createError.value = 'Password minimal 8 karakter.'
    return
  }

  creating.value = true
  try {
    await adminApi.createCashier({ username, fullName, password: createForm.password })
    toast.success('Akun kasir dibuat', `Akun kasir ${username} berhasil ditambahkan.`)
    createForm.password = ''
    createOpen.value = false
    await loadUsers()
  } catch (err) {
    createError.value = mapApiErrorMessage(err, 'Gagal membuat akun kasir.')
  } finally {
    creating.value = false
  }
}

function openEdit(u) {
  editTarget.value = u
  editForm.fullName = u.fullName ?? ''
  editForm.password = ''
  editError.value = ''
  editOpen.value = true
}

async function handleSaveEdit() {
  if (!editTarget.value || savingEdit.value) return
  editError.value = ''

  const payload = {}
  if (editForm.fullName.trim() && editForm.fullName.trim() !== editTarget.value.fullName) {
    payload.fullName = editForm.fullName.trim()
  }
  if (editForm.password) {
    if (editForm.password.length < 8) {
      editError.value = 'Password baru minimal 8 karakter.'
      return
    }
    payload.password = editForm.password
  }
  if (Object.keys(payload).length === 0) {
    editOpen.value = false
    return
  }

  savingEdit.value = true
  try {
    await adminApi.updateUser(editTarget.value.id, payload)
    toast.success(
      'Akun diperbarui',
      payload.password
        ? `Data dan password ${editTarget.value.username} diperbarui. Semua sesi refresh lama dicabut.`
        : `Nama akun ${editTarget.value.username} diperbarui.`,
    )
    editForm.password = ''
    editOpen.value = false
    await loadUsers()
  } catch (err) {
    editError.value = mapApiErrorMessage(err, 'Gagal memperbarui akun.')
  } finally {
    savingEdit.value = false
  }
}

function askToggle(u) {
  if (u.role === 'OWNER') return
  if (u.isActive) {
    toggleTarget.value = u
    toggleOpen.value = true
    return
  }
  applyToggle(u)
}

async function applyToggle(u) {
  try {
    await adminApi.updateUser(u.id, { isActive: !u.isActive })
    toast.success(
      u.isActive ? 'Akun dinonaktifkan' : 'Akun diaktifkan',
      `Status akun ${u.username} berhasil diperbarui.`,
    )
    await loadUsers()
  } catch (err) {
    toast.error('Gagal mengubah status akun', mapApiErrorMessage(err))
  }
}

async function confirmDeactivate() {
  const target = toggleTarget.value
  toggleOpen.value = false
  toggleTarget.value = null
  if (target) await applyToggle(target)
}

onMounted(() => {
  loadUsers()
})
</script>

<template>
  <div class="space-y-6">
    <header class="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 class="text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">Akun Kasir</h1>
        <p class="mt-1 text-sm leading-relaxed text-muted">
          Setiap anggota keluarga memiliki akun kasir individual. Pendaftaran akun Owner tidak
          tersedia di sini.
        </p>
      </div>

      <div class="flex items-center gap-2 self-start sm:self-auto">
        <BaseButton variant="outline" size="sm" :loading="loading" @click="loadUsers">
          <template #icon-left>
            <RefreshCw class="h-3.5 w-3.5" />
          </template>
          Muat Ulang
        </BaseButton>
        <BaseButton data-testid="add-cashier" @click="openCreate">
          <template #icon-left>
            <Plus class="h-4 w-4" />
          </template>
          Tambah Kasir
        </BaseButton>
      </div>
    </header>

    <InfoBanner v-if="error" variant="error" title="Gagal memuat pengguna" :description="error" />

    <div
      v-if="users.length > 0"
      class="overflow-hidden rounded-card border border-line bg-white shadow-card"
    >
      <ul class="divide-y divide-line">
        <li
          v-for="u in users"
          :key="u.id"
          class="flex flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-5"
        >
          <div class="min-w-0">
            <p class="text-sm font-extrabold text-ink">
              {{ u.fullName }}
              <span class="ml-1.5 font-mono text-xs font-semibold text-muted">@{{ u.username }}</span>
            </p>
            <p class="mt-0.5 text-xs text-muted">
              Login terakhir: {{ u.lastLoginAt ? formatDateTimeWita(u.lastLoginAt) : 'Belum pernah login' }}
            </p>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <StatusBadge
              kind="generic"
              :label="u.role"
              :tone="u.role === 'OWNER' ? 'mint' : 'info'"
            />
            <StatusBadge
              kind="generic"
              :label="u.isActive ? 'Aktif' : 'Nonaktif'"
              :tone="u.isActive ? 'success' : 'neutral'"
            />

            <BaseButton variant="outline" size="sm" @click="openEdit(u)">
              <template #icon-left>
                <Pencil class="h-3.5 w-3.5" />
              </template>
              Edit / Reset Password
            </BaseButton>

            <button
              v-if="u.role !== 'OWNER'"
              type="button"
              class="flex h-9 w-9 items-center justify-center rounded-xl border"
              :class="
                u.isActive
                  ? 'border-mint-300 bg-mint-100 text-forest-700 hover:bg-mint-200'
                  : 'border-brand-200 bg-brand-50 text-brand-700 hover:bg-brand-100'
              "
              :title="u.isActive ? 'Nonaktifkan kasir' : 'Aktifkan kasir'"
              @click="askToggle(u)"
            >
              <ToggleRight v-if="u.isActive" class="h-5 w-5" />
              <ToggleLeft v-else class="h-5 w-5" />
            </button>
          </div>
        </li>
      </ul>
    </div>

    <EmptyState
      v-else-if="!loading"
      title="Belum ada akun"
      description="Tambahkan akun kasir individual untuk anggota keluarga yang mengoperasikan POS."
      :icon="Users"
    />

    <!-- Modal Tambah Kasir -->
    <BaseModal v-model="createOpen" title="Tambah Akun Kasir" size="md" :closable="!creating">
      <form id="create-cashier-form" class="space-y-4" @submit.prevent="handleCreate">
        <FormField id="uc-user" label="Username (huruf kecil)" required>
          <input
            id="uc-user"
            v-model="createForm.username"
            type="text"
            autocomplete="off"
            placeholder="contoh: kasir_budi"
            :class="[inputClass, 'font-mono']"
          />
        </FormField>

        <FormField id="uc-name" label="Nama Lengkap" required>
          <input
            id="uc-name"
            v-model="createForm.fullName"
            type="text"
            placeholder="Contoh: Budi Santoso"
            :class="inputClass"
          />
        </FormField>

        <FormField id="uc-pass" label="Password Awal (minimal 8 karakter)" required>
          <input
            id="uc-pass"
            v-model="createForm.password"
            type="password"
            autocomplete="new-password"
            placeholder="Minimal 8 karakter"
            :class="inputClass"
          />
        </FormField>

        <p v-if="createError" class="rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700" role="alert">
          {{ createError }}
        </p>
      </form>

      <template #footer>
        <BaseButton variant="outline" @click="createOpen = false">Batal</BaseButton>
        <BaseButton type="submit" form="create-cashier-form" :loading="creating">Buat Akun Kasir</BaseButton>
      </template>
    </BaseModal>

    <!-- Modal Edit & Reset Password -->
    <BaseModal
      v-model="editOpen"
      :title="editTarget ? `Edit Akun @${editTarget.username}` : 'Edit Akun'"
      size="md"
      :closable="!savingEdit"
    >
      <form id="edit-user-form" class="space-y-4" @submit.prevent="handleSaveEdit">
        <FormField id="ue-name" label="Nama Lengkap" required>
          <input id="ue-name" v-model="editForm.fullName" type="text" :class="inputClass" />
        </FormField>

        <FormField
          id="ue-pass"
          label="Reset Password (opsional)"
          hint="Kosongkan jika tidak ingin mengubah password. Mengubah password mencabut seluruh refresh token lama."
        >
          <input
            id="ue-pass"
            v-model="editForm.password"
            type="password"
            autocomplete="new-password"
            placeholder="Password baru minimal 8 karakter"
            :class="inputClass"
          />
        </FormField>

        <p v-if="editError" class="rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700" role="alert">
          {{ editError }}
        </p>
      </form>

      <template #footer>
        <BaseButton variant="outline" @click="editOpen = false">Batal</BaseButton>
        <BaseButton type="submit" form="edit-user-form" :loading="savingEdit">
          <template #icon-left>
            <KeyRound class="h-4 w-4" />
          </template>
          Simpan Perubahan
        </BaseButton>
      </template>
    </BaseModal>

    <ConfirmDialog
      v-model="toggleOpen"
      title="Nonaktifkan akun kasir?"
      :description="
        toggleTarget
          ? `Akun ${toggleTarget.username} tidak dapat login dan seluruh sesi aktifnya akan dicabut.`
          : ''
      "
      confirm-label="Ya, nonaktifkan"
      variant="danger"
      @confirm="confirmDeactivate"
    />
  </div>
</template>
