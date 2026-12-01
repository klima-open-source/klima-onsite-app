<script setup lang="ts">
import { MAIN_CONTENT_ID } from '~/config/app'
</script>

<template>
  <SidebarProvider
    class="h-screen"
    :style="{
      '--sidebar-width': 'calc(var(--spacing) * 64)',
      '--header-height': 'calc(var(--spacing) * 12)',
    }"
  >
    <AppSidebar variant="inset" />

    <!--
      The inset's margin only frames it on a wide screen: on a phone it would leave a dead strip.
      Clipped, not hidden: an `overflow: hidden` box can still be scrolled, and bringing something
      into view (`scrollIntoView`) would shift the whole page up and leave a strip that takes no taps.
    -->
    <SidebarInset
      class="flex h-full min-h-0 flex-col overflow-hidden supports-[overflow:clip]:overflow-clip md:h-[calc(100%-1rem)]"
    >
      <SiteHeader />

      <div class="@container/main flex min-h-0 flex-1 flex-col overflow-auto">
        <div
          :id="MAIN_CONTENT_ID"
          tabindex="-1"
          class="flex min-h-full flex-1 flex-col px-4 pt-4 pb-8 outline-none md:px-8 md:pt-6"
        >
          <slot />
        </div>
      </div>
    </SidebarInset>
  </SidebarProvider>
</template>
