<script setup>
import { computed, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { ArrowRight, CookingPot, CupSoda, Droplet, Package, Sparkles, Wheat } from '@lucide/vue'

/**
 * Hero beranda. Bila `imageSrc` (foto lokal kebutuhan dapur) tersedia, foto
 * ditampilkan; selama kosong atau gagal dimuat, dipakai komposisi dekoratif
 * berwarna identitas.
 */
const props = defineProps({
  imageSrc: { type: String, default: null },
  imageAlt: { type: String, default: 'Bahan kebutuhan dapur: bawang, jahe, dan rempah' },
})

const imageFailed = ref(false)
const showImage = computed(() => Boolean(props.imageSrc) && !imageFailed.value)

const highlights = [
  { icon: Wheat, label: 'Beras' },
  { icon: Droplet, label: 'Minyak' },
  { icon: CookingPot, label: 'Bumbu' },
  { icon: CupSoda, label: 'Minuman' },
]
</script>

<template>
  <section class="mx-auto w-full max-w-6xl px-4 pt-6 sm:px-6 sm:pt-8 lg:px-8">
    <div
      class="grid items-center gap-8 overflow-hidden rounded-panel bg-mint-100 px-5 py-8 sm:px-8 sm:py-10 lg:grid-cols-5 lg:gap-10 lg:px-12 lg:py-14"
    >
      <div class="lg:col-span-3">
        <p
          class="flex items-center gap-2 text-[11px] font-bold tracking-[0.16em] text-forest-700 uppercase sm:text-xs"
        >
          <Package class="h-4 w-4 shrink-0" :stroke-width="1.9" aria-hidden="true" />
          Kebutuhan dapur harian
        </p>

        <h1
          class="mt-3 text-3xl leading-[1.12] font-extrabold tracking-tight text-ink sm:text-4xl lg:text-5xl"
        >
          Belanja kebutuhan harian, <span class="text-forest-700">lebih mudah.</span>
        </h1>

        <p class="mt-4 max-w-xl text-sm leading-relaxed text-muted sm:text-base">
          Dari beras, minyak, hingga bumbu dapur — pilih kebutuhanmu di katalog, lalu ambil pesanan
          langsung di toko. Praktis untuk kebutuhan keluarga maupun usaha.
        </p>

        <div class="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
          <RouterLink
            to="/katalog"
            class="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-brand-500 px-5 text-sm font-bold text-forest-900 shadow-sm transition-colors hover:bg-brand-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 sm:text-base"
          >
            <ArrowRight class="h-5 w-5" :stroke-width="2" aria-hidden="true" />
            Belanja Sekarang
          </RouterLink>

          <RouterLink
            to="/tentang-kami"
            class="inline-flex h-12 items-center justify-center rounded-xl border border-mint-300 bg-white/70 px-5 text-sm font-semibold text-forest-700 transition-colors hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 sm:text-base"
          >
            Kenali Toko Kami
          </RouterLink>
        </div>

        <p class="mt-4 text-xs font-medium text-forest-600 sm:text-sm">
          Eceran &amp; kebutuhan usaha · Pengambilan di toko
        </p>
      </div>

      <div class="lg:col-span-2">
        <div
          v-if="showImage"
          class="aspect-[4/3] overflow-hidden rounded-3xl bg-mint-200 shadow-card"
        >
          <img
            :src="imageSrc"
            :alt="imageAlt"
            class="h-full w-full object-cover object-center"
            width="1400"
            height="1050"
            loading="eager"
            fetchpriority="high"
            decoding="async"
            @error="imageFailed = true"
          />
        </div>

        <div
          v-else
          class="relative flex aspect-[4/3] flex-col justify-between overflow-hidden rounded-3xl bg-white/70 p-5 ring-1 ring-mint-200 sm:p-6"
          aria-hidden="true"
        >
          <div
            class="pointer-events-none absolute -top-10 -right-10 h-40 w-40 rounded-full bg-mint-200/70"
          />
          <div
            class="pointer-events-none absolute -bottom-12 -left-8 h-36 w-36 rounded-full bg-brand-100/70"
          />

          <div
            class="relative flex items-center gap-2 text-xs font-bold tracking-[0.14em] text-forest-700 uppercase"
          >
            <Sparkles class="h-4 w-4" :stroke-width="1.9" />
            Sembako pilihan
          </div>

          <div class="relative grid grid-cols-2 gap-2.5 sm:gap-3">
            <div
              v-for="item in highlights"
              :key="item.label"
              class="flex min-w-0 items-center gap-2 rounded-2xl bg-white px-2.5 py-2.5 shadow-card sm:gap-2.5 sm:px-3 sm:py-3"
            >
              <span
                class="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-mint-100 text-forest-700 sm:h-9 sm:w-9"
              >
                <component :is="item.icon" class="h-4 w-4 sm:h-5 sm:w-5" :stroke-width="1.8" />
              </span>
              <span class="truncate text-xs font-bold text-ink sm:text-sm">{{ item.label }}</span>
            </div>
          </div>

          <p class="relative text-xs leading-relaxed text-muted">
            Foto hero akan ditambahkan pada tahap aset visual.
          </p>
        </div>
      </div>
    </div>
  </section>
</template>
