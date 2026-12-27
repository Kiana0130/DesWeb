<script setup>
import { RouterView } from 'vue-router'

import ToastHost from '@/components/common/ToastHost.vue'
import CustomerFooter from '@/components/layout/CustomerFooter.vue'
import CustomerHeader from '@/components/layout/CustomerHeader.vue'
</script>

<template>
  <div class="flex min-h-screen flex-col overflow-x-hidden">
    <CustomerHeader />

    <main class="flex-1">
      <RouterView />
    </main>

    <CustomerFooter />
    <ToastHost />
  </div>
</template>
