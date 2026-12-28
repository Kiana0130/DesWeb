<script setup>
import { computed, onMounted } from 'vue'
import { RouterLink } from 'vue-router'
import { ArrowRight, BadgeCheck, Handshake, MapPin, Scale } from '@lucide/vue'

import InfoBanner from '@/components/common/InfoBanner.vue'
import ProductImage from '@/components/common/ProductImage.vue'
import { useStoreProfileStore } from '@/stores/storeProfile'

const storeProfileStore = useStoreProfileStore()

onMounted(() => {
  storeProfileStore.fetchProfile()
})

const profile = computed(() => storeProfileStore.profile)

const values = [
  {
    icon: BadgeCheck,
    title: 'Produk pilihan',
    description:
      'Kami memilih produk kebutuhan pokok yang layak untuk keluarga maupun kebutuhan usaha.',
  },
  {
    icon: Scale,
    title: 'Harga yang jelas',
    description:
      'Harga ditampilkan apa adanya di katalog, sehingga Anda mudah memperkirakan belanja.',
  },
  {
    icon: Handshake,
    title: 'Pelayanan ramah',
    description:
      'Belanja eceran atau kebutuhan usaha, kami bantu siapkan pesanan untuk diambil di toko.',
  },
]

const operationalRows = computed(() => [
  { key: 'address', label: 'Alamat', value: profile.value.address },
  { key: 'phone', label: 'Telepon', value: profile.value.phone },
  { key: 'whatsapp', label: 'WhatsApp', value: profile.value.whatsapp },
  { key: 'openingHours', label: 'Jam buka', value: profile.value.openingHours },
  { key: 'timezone', label: 'Zona waktu', value: `${profile.value.timezone} (WITA)` },
])

const hasOperationalInfo = computed(() =>
  Boolean(
    profile.value.address ||
      profile.value.phone ||
      profile.value.whatsapp ||
      profile.value.openingHours,
  ),
)
</script>

<template>
  <div class="pb-4">
    <section class="mx-auto w-full max-w-6xl px-4 pt-6 sm:px-6 sm:pt-8 lg:px-8">
      <div class="grid items-center gap-8 lg:grid-cols-2 lg:gap-10">
        <div>
          <p class="text-[11px] font-bold tracking-[0.16em] text-forest-700 uppercase sm:text-xs">
            Toko dekat, manfaat untuk semua
          </p>

          <h1
            class="mt-3 text-3xl leading-[1.15] font-extrabold tracking-tight text-ink sm:text-4xl"
          >
            Kenal lebih dekat dengan {{ profile.storeName }}.
          </h1>

          <p class="mt-4 text-sm leading-relaxed text-ink-soft sm:text-base">
            {{ profile.storeName }} hadir untuk memudahkan belanja kebutuhan pokok keluarga dan
            pelaku usaha. Dari beras pilihan hingga bumbu dapur, semuanya tersedia dalam satu
            katalog yang sederhana dan mudah dijelajahi.
          </p>

          <p class="mt-3 text-sm leading-relaxed text-ink-soft sm:text-base">
            Kami percaya belanja yang baik dimulai dari produk yang layak, harga yang jelas, dan
            pelayanan yang ramah.
          </p>

          <div class="mt-5 flex flex-wrap gap-2">
            <span class="rounded-pill bg-mint-100 px-3 py-1.5 text-xs font-bold text-forest-700">
              Belanja eceran
            </span>
            <span class="rounded-pill bg-cream-100 px-3 py-1.5 text-xs font-bold text-amber-800">
              Kebutuhan usaha
            </span>
          </div>
        </div>

        <ProductImage
          :src="null"
          :alt="`Foto toko ${profile.storeName}`"
          ratio="4/3"
          rounded="3xl"
          placeholder-text="Foto toko belum tersedia"
        />
      </div>
    </section>

    <section
      class="mx-auto w-full max-w-6xl px-4 pt-12 sm:px-6 sm:pt-14 lg:px-8"
      aria-labelledby="nilai-heading"
    >
      <h2 id="nilai-heading" class="text-xl font-extrabold tracking-tight text-ink sm:text-2xl">
        Prinsip Layanan Kami
      </h2>

      <div class="mt-5 grid gap-3 sm:grid-cols-3 sm:gap-4">
        <article
          v-for="value in values"
          :key="value.title"
          class="rounded-card border border-line bg-white p-5 shadow-card"
        >
          <span
            class="flex h-11 w-11 items-center justify-center rounded-xl bg-mint-100 text-forest-700"
            aria-hidden="true"
          >
            <component :is="value.icon" class="h-5 w-5" :stroke-width="1.8" />
          </span>
          <h3 class="mt-4 text-base font-extrabold tracking-tight text-ink">{{ value.title }}</h3>
          <p class="mt-1.5 text-sm leading-relaxed text-muted">{{ value.description }}</p>
        </article>
      </div>
    </section>

    <section
      class="mx-auto w-full max-w-6xl px-4 pt-12 sm:px-6 sm:pt-14 lg:px-8"
      aria-labelledby="info-heading"
    >
      <h2 id="info-heading" class="text-xl font-extrabold tracking-tight text-ink sm:text-2xl">
        Mampir ke Toko Kami
      </h2>
      <p class="mt-1.5 max-w-2xl text-sm leading-relaxed text-muted sm:text-[15px]">
        Informasi operasional ditampilkan langsung dari pengaturan resmi {{ profile.storeName }}.
      </p>

      <InfoBanner
        v-if="storeProfileStore.error"
        class="mt-4"
        variant="warning"
        title="Profil toko belum dapat dimuat dari server"
        :description="storeProfileStore.error"
      />

      <div class="mt-5 grid gap-4 lg:grid-cols-2 lg:gap-5">
        <div class="rounded-card border border-line bg-white p-5 shadow-card sm:p-6">
          <p class="text-[11px] font-bold tracking-[0.16em] text-forest-700 uppercase">
            Informasi Toko
          </p>

          <dl class="mt-4 space-y-3 text-sm">
            <div class="flex gap-3">
              <dt class="w-28 shrink-0 text-muted">Nama toko</dt>
              <dd class="font-semibold text-ink">{{ profile.storeName }}</dd>
            </div>
            <div class="flex gap-3">
              <dt class="w-28 shrink-0 text-muted">Jenis usaha</dt>
              <dd class="font-semibold text-ink">{{ profile.type }}</dd>
            </div>
            <div class="flex gap-3">
              <dt class="w-28 shrink-0 text-muted">Tagline</dt>
              <dd class="text-ink-soft">{{ profile.tagline }}</dd>
            </div>
          </dl>

          <div class="mt-5 border-t border-line pt-4">
            <template v-if="hasOperationalInfo">
              <dl class="space-y-3 text-sm">
                <div v-for="row in operationalRows" :key="row.key" class="flex gap-3">
                  <dt class="w-28 shrink-0 text-muted">{{ row.label }}</dt>
                  <dd class="text-ink-soft">
                    <span v-if="row.value">{{ row.value }}</span>
                    <span v-else class="text-muted italic">Belum dikonfigurasi</span>
                  </dd>
                </div>
              </dl>
            </template>

            <InfoBanner
              v-else
              variant="info"
              title="Informasi operasional belum dikonfigurasi"
              description="Alamat, nomor kontak, dan jam buka toko belum diisi oleh Owner melalui pengaturan toko."
            />
          </div>
        </div>

        <div class="overflow-hidden rounded-card bg-mint-100 ring-1 ring-mint-200">
          <div v-if="profile.mapEmbedUrl" class="relative aspect-[4/3] w-full">
            <iframe
              :src="profile.mapEmbedUrl"
              :title="`Lokasi ${profile.storeName} di Google Maps`"
              class="absolute inset-0 h-full w-full border-0"
              loading="lazy"
              allowfullscreen
              referrerpolicy="strict-origin-when-cross-origin"
            />
          </div>

          <div
            v-else
            class="relative flex min-h-64 flex-col items-center justify-center p-6 text-center"
          >
            <MapPin class="h-10 w-10 text-forest-700" aria-hidden="true" />
            <p class="mt-4 text-sm font-extrabold text-ink">
              {{
                profile.mapUrl
                  ? 'Peta belum ditampilkan di halaman'
                  : 'Lokasi toko belum dikonfigurasi'
              }}
            </p>
            <p class="mt-1 text-xs text-muted">
              {{
                profile.mapUrl
                  ? 'Buka lokasi toko melalui Google Maps.'
                  : 'Pemilik toko belum mengatur koordinat atau tautan peta resmi.'
              }}
            </p>
          </div>

          <div v-if="profile.mapUrl" class="border-t border-line bg-white p-3 text-center">
            <a
              :href="profile.mapUrl"
              target="_blank"
              rel="noopener noreferrer"
              class="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm font-bold text-forest-700 transition-colors hover:bg-mint-50"
            >
              <MapPin class="h-4 w-4" aria-hidden="true" />
              Buka di Google Maps
              <ArrowRight class="h-4 w-4" aria-hidden="true" />
            </a>
          </div>
        </div>
      </div>
    </section>

    <section class="mx-auto w-full max-w-6xl px-4 pt-12 sm:px-6 sm:pt-14 lg:px-8">
      <div
        class="flex flex-col items-center gap-4 rounded-panel bg-white px-6 py-8 text-center ring-1 ring-line sm:py-10"
      >
        <h2 class="text-xl font-extrabold tracking-tight text-ink sm:text-2xl">
          Siap melihat produk kami?
        </h2>
        <p class="max-w-lg text-sm leading-relaxed text-muted sm:text-[15px]">
          Jelajahi katalog {{ profile.storeName }} dan temukan kebutuhan dapur untuk keluarga maupun
          usaha Anda.
        </p>
        <RouterLink
          to="/katalog"
          class="mt-1 inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-brand-500 px-6 text-sm font-bold text-forest-900 shadow-sm transition-colors hover:bg-brand-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
        >
          Lihat Katalog Produk
          <ArrowRight class="h-5 w-5" :stroke-width="2" aria-hidden="true" />
        </RouterLink>
      </div>
    </section>
  </div>
</template>
