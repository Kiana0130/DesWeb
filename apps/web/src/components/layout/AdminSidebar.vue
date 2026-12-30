<script setup>
import { RouterLink, useRoute } from 'vue-router'
import {
  BarChart3,
  BookOpen,
  Boxes,
  ClipboardList,
  ExternalLink,
  FileSearch,
  FolderTree,
  LayoutDashboard,
  Package,
  Receipt,
  Settings,
  ShoppingBag,
  Smartphone,
  Users,
  X,
} from '@lucide/vue'

import AppLogo from '@/components/common/AppLogo.vue'

const props = defineProps({
  closable: { type: Boolean, default: false },
})

const emit = defineEmits(['navigate', 'close'])

const route = useRoute()

const navGroups = [
  {
    label: 'Operasional Harian',
    links: [
      { label: 'Dashboard', to: '/admin/dashboard', icon: LayoutDashboard },
      { label: 'Cek Harga & Kulakan', to: '/admin/cek-harga', icon: FileSearch },
      { label: 'Produk & Harga', to: '/admin/produk', icon: Package },
      { label: 'Stok & Inventaris', to: '/admin/inventaris', icon: Boxes },
      { label: 'Kulakan / Pembelian', to: '/admin/pembelian', icon: ShoppingBag },
      { label: 'Pesanan Web', to: '/admin/pesanan', icon: ClipboardList },
      { label: 'Riwayat Kasir POS', to: '/admin/transaksi-pos', icon: Receipt },
    ],
  },
  {
    label: 'Laporan & Pengaturan',
    links: [
      { label: 'Laporan & HPP', to: '/admin/laporan', icon: BarChart3 },
      { label: 'Kategori Barang', to: '/admin/kategori', icon: FolderTree },
      { label: 'Akun Kasir', to: '/admin/pengguna', icon: Users },
      { label: 'Perangkat HP POS', to: '/admin/perangkat', icon: Smartphone },
      { label: 'Pengaturan & PIN', to: '/admin/pengaturan', icon: Settings },
      { label: 'Audit Log', to: '/admin/audit-log', icon: FileSearch },
      { label: 'Panduan & Tutorial', to: '/admin/panduan', icon: BookOpen },
    ],
  },
]

function isActive(to) {
  return route.path === to || route.path.startsWith(`${to}/`)
}

function onNavigate() {
  emit('navigate')
}
</script>

<template>
  <aside class="flex h-full w-full flex-col overflow-y-auto bg-forest-700 text-white">
    <div class="flex items-center justify-between gap-2 px-5 pt-5 pb-4">
      <div class="flex min-w-0 flex-col gap-2">
        <AppLogo to="/admin/dashboard" size="sm" variant="light" :show-tagline="false" />
        <span class="text-[11px] font-semibold tracking-[0.16em] text-mint-200 uppercase">
          Admin Owner
        </span>
      </div>

      <button
        v-if="props.closable"
        type="button"
        class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-mint-100 transition-colors hover:bg-forest-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-300 lg:hidden"
        aria-label="Tutup menu admin"
        @click="emit('close')"
      >
        <X class="h-5 w-5" :stroke-width="1.8" aria-hidden="true" />
      </button>
    </div>

    <nav class="flex flex-1 flex-col gap-4 px-3 pb-4" aria-label="Navigasi admin">
      <div v-for="group in navGroups" :key="group.label" class="flex flex-col gap-1">
        <p class="px-3 text-[10px] font-bold tracking-[0.16em] text-mint-200/80 uppercase">
          {{ group.label }}
        </p>

        <RouterLink
          v-for="link in group.links"
          :key="link.to"
          :to="link.to"
          class="flex min-h-10 items-center gap-3 rounded-xl px-3 py-2 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-300"
          :class="
            isActive(link.to)
              ? 'bg-brand-500 text-white shadow-sm'
              : 'text-mint-100 hover:bg-forest-600'
          "
          :aria-current="isActive(link.to) ? 'page' : undefined"
          @click="onNavigate"
        >
          <component
            :is="link.icon"
            class="h-4 w-4 shrink-0"
            :stroke-width="1.9"
            aria-hidden="true"
          />
          <span class="truncate">{{ link.label }}</span>
        </RouterLink>
      </div>
    </nav>

    <div class="mt-auto flex flex-col gap-3 px-3 pt-3 pb-5">
      <RouterLink
        to="/"
        class="flex min-h-10 items-center gap-3 rounded-xl px-3 py-2 text-sm font-semibold text-mint-100 transition-colors hover:bg-forest-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-300"
        @click="onNavigate"
      >
        <ExternalLink class="h-4 w-4 shrink-0" :stroke-width="1.9" aria-hidden="true" />
        <span>Lihat Toko</span>
      </RouterLink>

      <div class="border-t border-forest-500/60 px-3 pt-3">
        <p class="text-[11px] font-semibold tracking-[0.16em] text-mint-200 uppercase">
          WITA · Asia/Makassar
        </p>
      </div>
    </div>
  </aside>
</template>
