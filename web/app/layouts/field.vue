<script setup lang="ts">
import { MAIN_CONTENT_ID } from '~/config/app'
</script>

<!--
  The field screens: no sidebar, nothing around the page. Each draws its own top row, and the
  report fits a 360 × 800 phone without scrolling. On a wider screen it keeps a phone's width.
-->
<template>
  <main
    :id="MAIN_CONTENT_ID"
    tabindex="-1"
    class="mx-auto flex min-h-dvh w-full max-w-md flex-col bg-background text-foreground outline-none"
  >
    <slot />
  </main>
</template>
