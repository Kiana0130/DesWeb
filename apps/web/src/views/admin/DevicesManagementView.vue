<script setup>
import { computed, onMounted, ref } from 'vue'
import { CheckCircle2, RefreshCw, ShieldOff, Smartphone } from '@lucide/vue'

import { adminApi, isApiError, mapApiErrorMessage } from '@/api'
import BaseButton from '@/components/common/BaseButton.vue'
import ConfirmDialog from '@/components/common/ConfirmDialog.vue'
import EmptyState from '@/components/common/EmptyState.vue'
import InfoBanner from '@/components/common/InfoBanner.vue'
import StatusBadge from '@/components/common/StatusBadge.vue'
import { useToast } from '@/composables/useToast'
import { formatDateTimeWita } from '@/utils/date'

const toast = useToast()

const devices = ref([])
const quota = ref({ activeCount: 0, maxActivePosDevices: 5 })
const usersById = ref({})
const loading = ref(true)
const error = ref('')
const actionError = ref('')
const actingId = ref(null)

const revokeOpen = ref(false)
const revokeTarget = ref(null)

const quotaPercent = computed(() => {
  const max = Math.max(1, quota.value.maxActivePosDevices || 5)
  return Math.min(100, Math.round((quota.value.activeCount / max) * 100))
})

async function loadDevices() {
  loading.value = true
  error.value = ''
  try {
    const [devRes, usersRes] = await Promise.all([adminApi.listDevices(), adminApi.listUsers()])
    devices.value = devRes.data?.devices ?? []
    quota.value = devRes.data?.quota ?? { activeCount: 0, maxActivePosDevices: 5 }
    const map = {}
    for (const u of usersRes.data ?? []) {
      map[u.id] = u
    }
    usersById.value = map
  } catch (err) {
    error.value = mapApiErrorMessage(err, 'Gagal memuat daftar perangkat POS.')
  } finally {
    loading.value = false
  }
}

function registeredByName(userId) {
  const u = usersById.value[userId]
  return u ? `${u.fullName} (@${u.username})` : userId
}

function statusTone(status) {
  if (status === 'ACTIVE') return 'success'
  if (status === 'REVOKED') return 'danger'
  return 'warning'
}

async function handleActivate(dev) {
  if (actingId.value) return
  actingId.value = dev.id
  actionError.value = ''
  try {
    await adminApi.activateDevice(dev.id)
    toast.success('Perangkat diaktifkan', `${dev.name} kini berstatus ACTIVE dan siap digunakan di POS.`)
    await loadDevices()
  } catch (err) {
    const msg =
      isApiError(err) && err.code === 'DEVICE_LIMIT_REACHED'
        ? `Batas kuota perangkat POS aktif (${quota.value.maxActivePosDevices}) telah penuh. Cabut perangkat lain atau ubah batas kuota di menu Pengaturan.`
        : mapApiErrorMessage(err, 'Gagal mengaktifkan perangkat.')
    actionError.value = msg
    toast.error('Aktivasi gagal', msg)
  } finally {
    actingId.value = null
  }
}

function askRevoke(dev) {
  revokeTarget.value = dev
  revokeOpen.value = true
}

async function confirmRevoke() {
  const target = revokeTarget.value
  revokeOpen.value = false
  revokeTarget.value = null
  if (!target || actingId.value) return

  actingId.value = target.id
  actionError.value = ''
  try {
    await adminApi.revokeDevice(target.id)
    toast.success('Perangkat dicabut', `Akses POS untuk ${target.name} telah dicabut (REVOKED).`)
    await loadDevices()
  } catch (err) {
    actionError.value = mapApiErrorMessage(err, 'Gagal mencabut perangkat.')
    toast.error('Gagal mencabut perangkat', actionError.value)
  } finally {
    actingId.value = null
  }
}

onMounted(() => {
  loadDevices()
})
</script>

<template>
  <div class="space-y-6">
    <header class="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 class="text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">Perangkat POS</h1>
        <p class="mt-1 text-sm leading-relaxed text-muted">
          Setujui pendaftaran HP kasir baru (PENDING → ACTIVE) atau cabut akses perangkat (REVOKED).
        </p>
      </div>
      <BaseButton variant="outline" size="sm" :loading="loading" @click="loadDevices">
        <template #icon-left>
          <RefreshCw class="h-3.5 w-3.5" />
        </template>
        Muat Ulang
      </BaseButton>
    </header>

    <!-- Kuota Perangkat Aktif -->
    <section class="rounded-card border border-line bg-white p-5 shadow-card">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p class="text-xs font-bold tracking-wide text-muted uppercase">Kuota Perangkat POS Aktif</p>
          <p class="mt-1 text-xl font-extrabold text-ink tabular-nums" data-testid="device-quota">
            {{ quota.activeCount }} / {{ quota.maxActivePosDevices }} perangkat aktif
          </p>
        </div>
        <RouterLink
          to="/admin/pengaturan"
          class="text-xs font-bold text-forest-700 underline underline-offset-2 hover:text-brand-600"
        >
          Ubah batas kuota di Pengaturan →
        </RouterLink>
      </div>
      <div class="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-surface">
        <div
          class="h-full rounded-full transition-all"
          :class="quota.activeCount >= quota.maxActivePosDevices ? 'bg-amber-500' : 'bg-brand-500'"
          :style="{ width: `${quotaPercent}%` }"
        />
      </div>
    </section>

    <InfoBanner v-if="error" variant="error" title="Gagal memuat perangkat" :description="error" />
    <InfoBanner
      v-if="actionError"
      variant="error"
      title="Tindakan perangkat ditolak"
      :description="actionError"
      dismissible
    />

    <div
      v-if="devices.length > 0"
      class="overflow-hidden rounded-card border border-line bg-white shadow-card"
    >
      <ul class="divide-y divide-line">
        <li
          v-for="dev in devices"
          :key="dev.id"
          class="flex flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-5"
        >
          <div class="min-w-0 space-y-0.5">
            <p class="text-sm font-extrabold text-ink">{{ dev.name }}</p>
            <p class="text-xs text-ink-soft">
              Didaftarkan oleh: <strong>{{ registeredByName(dev.registeredBy) }}</strong>
            </p>
            <p class="text-xs text-muted">
              {{ dev.platform }}
              <template v-if="dev.osVersion"> · OS {{ dev.osVersion }}</template>
              <template v-if="dev.appVersion"> · App {{ dev.appVersion }}</template>
              · UUID <span class="font-mono">{{ dev.deviceIdentifier }}</span>
            </p>
            <p class="text-[11px] text-muted">
              Terakhir terlihat: {{ dev.lastSeenAt ? formatDateTimeWita(dev.lastSeenAt) : '—' }}
            </p>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <StatusBadge kind="generic" :label="dev.status" :tone="statusTone(dev.status)" />

            <BaseButton
              v-if="dev.status === 'PENDING'"
              size="sm"
              :loading="actingId === dev.id"
              :data-testid="`activate-device-${dev.id}`"
              @click="handleActivate(dev)"
            >
              <template #icon-left>
                <CheckCircle2 class="h-4 w-4" />
              </template>
              Aktifkan
            </BaseButton>

            <BaseButton
              v-if="dev.status !== 'REVOKED'"
              variant="outline"
              size="sm"
              :loading="actingId === dev.id"
              :data-testid="`revoke-device-${dev.id}`"
              @click="askRevoke(dev)"
            >
              <template #icon-left>
                <ShieldOff class="h-4 w-4 text-rose-600" />
              </template>
              Cabut Akses
            </BaseButton>
          </div>
        </li>
      </ul>
    </div>

    <EmptyState
      v-else-if="!loading"
      title="Belum ada perangkat POS terdaftar"
      description="Perangkat HP Android yang login ke aplikasi POS akan muncul di sini dengan status PENDING untuk disetujui Owner."
      :icon="Smartphone"
    />

    <ConfirmDialog
      v-model="revokeOpen"
      title="Cabut akses perangkat POS?"
      :description="
        revokeTarget
          ? `Perangkat ${revokeTarget.name} akan berstatus REVOKED dan seluruh sesi aktifnya segera dicabut.`
          : ''
      "
      confirm-label="Ya, cabut akses"
      variant="danger"
      @confirm="confirmRevoke"
    />
  </div>
</template>
