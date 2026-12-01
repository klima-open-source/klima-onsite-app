<script setup lang="ts">
import { APP_BRANDING, AUTH_DEFAULT_REDIRECT_PATH, AUTH_RECOVER_PATH } from '~/config/app'
import { normalizeError } from '~/core/errors'
import { MIN_PASSWORD_LENGTH, NewPasswordSchema } from '~/features/auth/schemas'
import { AuthService } from '~/features/auth/services/auth'

/**
 * Where the emailed link lands. Supabase puts a short-lived session for the
 * link's owner in the URL fragment — the part after `#`, which browsers never
 * send to a server — so it is read here, in the browser, and removed from the
 * address bar straight away.
 */
definePageMeta({ layout: 'auth' })
useHead({ title: `${APP_BRANDING.seo.title} — Nueva contraseña` })

enum LinkParam {
  ACCESS_TOKEN = 'access_token',
  REFRESH_TOKEN = 'refresh_token',
  ERROR = 'error',
}

const auth = new AuthService()
const authState = useAuthState()

const tokens = ref<{ accessToken: string; refreshToken: string } | null>(null)
const isReady = ref(false)
const password = ref('')
const confirmation = ref('')
const message = ref<string | null>(null)
const isSaving = ref(false)

onMounted(() => {
  const params = new URLSearchParams(window.location.hash.slice(1))
  const accessToken = params.get(LinkParam.ACCESS_TOKEN)
  const refreshToken = params.get(LinkParam.REFRESH_TOKEN)

  if (accessToken && refreshToken && !params.get(LinkParam.ERROR)) {
    tokens.value = { accessToken, refreshToken }
  }

  // The tokens must not linger in the address bar, the history or a screenshot.
  window.history.replaceState(null, '', window.location.pathname)
  isReady.value = true
})

async function save() {
  message.value = null
  if (!tokens.value) return

  const parsed = NewPasswordSchema.safeParse({
    password: password.value,
    confirmation: confirmation.value,
  })
  if (!parsed.success) {
    message.value = parsed.error.issues[0]?.message ?? 'Revisa la contraseña.'
    return
  }

  isSaving.value = true
  try {
    const session = await auth.setPassword({ ...tokens.value, password: parsed.data.password })
    authState.value = { user: session.user }
    await navigateTo(AUTH_DEFAULT_REDIRECT_PATH, { replace: true })
  } catch (err) {
    message.value = normalizeError(err).message
  } finally {
    isSaving.value = false
  }
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <div class="flex flex-col items-center gap-2 text-center">
      <h1 class="text-2xl font-bold">Elige tu contraseña</h1>
      <p v-if="tokens" class="text-sm text-balance text-muted-foreground">
        Mínimo {{ MIN_PASSWORD_LENGTH }} caracteres. La usarás solo cuando el teléfono te pida
        iniciar sesión.
      </p>
    </div>

    <template v-if="isReady && !tokens">
      <p class="rounded-md bg-destructive/10 px-3 py-2 text-center text-sm text-destructive">
        Este enlace venció o ya se usó.
      </p>
      <Button as-child class="w-full">
        <NuxtLink :to="AUTH_RECOVER_PATH">Pedir un enlace nuevo</NuxtLink>
      </Button>
    </template>

    <form v-else-if="tokens" class="grid gap-6" @submit.prevent="save">
      <p
        v-if="message"
        class="rounded-md bg-destructive/10 px-3 py-2 text-center text-sm text-destructive"
      >
        {{ message }}
      </p>

      <div class="grid gap-2">
        <Label for="new-password">Contraseña nueva</Label>
        <Input id="new-password" v-model="password" type="password" autocomplete="new-password" />
      </div>
      <div class="grid gap-2">
        <Label for="new-password-confirmation">Repítela</Label>
        <Input
          id="new-password-confirmation"
          v-model="confirmation"
          type="password"
          autocomplete="new-password"
        />
      </div>

      <Button type="submit" class="w-full" :disabled="isSaving">Guardar y entrar</Button>
    </form>
  </div>
</template>
