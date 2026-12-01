<script setup lang="ts">
import { APP_BRANDING, MAIN_CONTENT_ID } from '~/config/app'

// Fallback title/description: a page with its own `useHead` overrides this.
useHead({
  title: APP_BRANDING.seo.title,
  link: [
    { rel: 'icon', href: APP_BRANDING.favicon },
    // The icon an iPhone uses on the home screen.
    { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' },
  ],
  meta: [
    { name: 'theme-color', content: '#0f172a' },
    // Opened from the iPhone home screen, it runs full screen like an app. The second is the
    // standard name; Chrome warns that the first alone is deprecated.
    { name: 'apple-mobile-web-app-capable', content: 'yes' },
    { name: 'mobile-web-app-capable', content: 'yes' },
    // The name under the icon. The install card tells them to look for "Klima Onsite".
    { name: 'apple-mobile-web-app-title', content: APP_BRANDING.name },
    { name: 'description', content: APP_BRANDING.seo.description },
    { property: 'og:title', content: APP_BRANDING.seo.title },
    { property: 'og:description', content: APP_BRANDING.seo.description },
  ],
})
</script>

<template>
  <div>
    <NuxtRouteAnnouncer />
    <!-- Links the web app manifest: without it no browser offers to install the app. -->
    <NuxtPwaManifest />

    <a
      :href="`#${MAIN_CONTENT_ID}`"
      class="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-50 focus:rounded-md focus:bg-background focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:ring-2 focus:ring-ring"
    >
      Ir al contenido
    </a>

    <NuxtLayout>
      <NuxtPage />
    </NuxtLayout>

    <Toaster container-aria-label="Notificaciones" />
  </div>
</template>
