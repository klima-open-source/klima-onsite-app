<script setup lang="ts">
import { APP_BRANDING, AUTH_DEFAULT_REDIRECT_PATH } from '~/config/app'
import LoginForm from '~/features/auth/components/LoginForm.vue'
import { decodeRedirect } from '~/features/auth/redirect'
import InstallCard from '~/features/install/components/InstallCard.vue'

definePageMeta({ layout: 'auth' })

useHead({ title: `${APP_BRANDING.seo.title} — Iniciar sesión` })

const route = useRoute()

// Set by the OAuth callback when it could not complete the sign-in.
const signInError = computed(() =>
  route.query.error ? 'No pudimos iniciar tu sesión. Intenta de nuevo.' : null,
)

/** Where to land after signing in, honouring the `?redirect=` the auth guard set. */
function onSuccess() {
  const redirect = typeof route.query.redirect === 'string' ? route.query.redirect : null
  return navigateTo(decodeRedirect(redirect) ?? AUTH_DEFAULT_REDIRECT_PATH, { replace: true })
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <!-- The link residents get opens here: installing comes first, before signing in. -->
    <ClientOnly><InstallCard /></ClientOnly>
    <LoginForm :sign-in-error="signInError" @success="onSuccess" />
  </div>
</template>
