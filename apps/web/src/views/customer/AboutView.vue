<script setup>
import { computed } from 'vue'
import { RouterLink } from 'vue-router'
import { ArrowRight, BadgeCheck, Handshake, MapPin, Scale } from '@lucide/vue'

import InfoBanner from '@/components/common/InfoBanner.vue'
import ProductImage from '@/components/common/ProductImage.vue'
import { STORE_PROFILE } from '@/data/store'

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
  { key: 'address', label: 'Alamat', value: STORE_PROFILE.address, icon: MapPin },
  { key: 'phone', label: 'Telepon', value: STORE_PROFILE.phone, icon: null },
  { key: 'openingHours', label: 'Jam buka', value: STORE_PROFILE.openingHours, icon: null },
])

const hasOperationalInfo = computed(() => operationalRows.value.some((row) => Boolean(row.value)))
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
            Kenal lebih dekat dengan {{ STORE_PROFILE.name }}.
          </h1>

          <p class="mt-4 text-sm leading-relaxed text-ink-soft sm:text-base">
            {{ STORE_PROFILE.name }} hadir untuk memudahkan belanja kebutuhan pokok keluarga dan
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
          alt="Foto toko Cahaya Maspul"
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
        Informasi operasional toko ditampilkan dari konfigurasi resmi {{ STORE_PROFILE.name }}.
      </p>

      <div class="mt-5 grid gap-4 lg:grid-cols-2 lg:gap-5">
        <div class="rounded-card border border-line bg-white p-5 shadow-card sm:p-6">
          <p class="text-[11px] font-bold tracking-[0.16em] text-forest-700 uppercase">
            Informasi Toko
          </p>

          <dl class="mt-4 space-y-3 text-sm">
            <div class="flex gap-3">
              <dt class="w-28 shrink-0 text-muted">Nama toko</dt>
              <dd class="font-semibold text-ink">{{ STORE_PROFILE.name }}</dd>
            </div>
            <div class="flex gap-3">
              <dt class="w-28 shrink-0 text-muted">Jenis usaha</dt>
              <dd class="font-semibold text-ink">{{ STORE_PROFILE.type }}</dd>
            </div>
            <div class="flex gap-3">
              <dt class="w-28 shrink-0 text-muted">Tagline</dt>
              <dd class="text-ink-soft">{{ STORE_PROFILE.tagline }}</dd>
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
              title="Informasi operasional belum tersedia"
              :description="STORE_PROFILE.dataNotice"
            />
          </div>
        </div>


        <div class="overflow-hidden rounded-card bg-mint-100 ring-1 ring-mint-200">
          <!-- Peta Google Maps -->
          <div
            v-if="STORE_PROFILE.mapEmbedUrl"
            class="relative aspect-[4/3] w-full"
          >
            <iframe
              :src="STORE_PROFILE.mapEmbedUrl"
              title="Lokasi Cahaya Maspul di Google Maps"
              class="absolute inset-0 h-full w-full border-0"
              loading="lazy"
              allowfullscreen
              referrerpolicy="strict-origin-when-cross-origin"
            />
          </div>

          <!-- Fallback jika URL embed belum tersedia -->
          <div
            v-else
            class="relative flex min-h-64 flex-col items-center justify-center p-6 text-center"
          >
            <MapPin class="h-10 w-10 text-forest-700" />
            <p class="mt-4 text-sm font-extrabold text-ink">
              {{ STORE_PROFILE.mapUrl
                ? 'Peta belum ditampilkan di halaman'
                : 'Lokasi toko belum dikonfigurasi' }}
            </p>
            <p class="mt-1 text-xs text-muted">
              Buka lokasi toko melalui Google Maps.
            </p>
          </div>

          <!-- Tombol buka Google Maps -->
          <div
            v-if="STORE_PROFILE.mapUrl"
            class="border-t border-line bg-white p-3 text-center"
          >
            <a
              :href="STORE_PROFILE.mapUrl"
              target="_blank"
              rel="noopener noreferrer"
              class="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm font-bold text-forest-700 transition-colors hover:bg-mint-50"
            >
              <MapPin class="h-4 w-4" />
              Buka di Google Maps
              <ArrowRight class="h-4 w-4" />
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
          Jelajahi katalog {{ STORE_PROFILE.name }} dan temukan kebutuhan dapur untuk keluarga
          maupun usaha Anda.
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
