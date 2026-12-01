<script setup lang="ts">
import { APP_BRANDING, AUTH_LOGIN_PATH } from '~/config/app'
import { normalizeError } from '~/core/errors'
import { RecoverSchema } from '~/features/auth/schemas'
import { AuthService } from '~/features/auth/services/auth'

definePageMeta({ layout: 'auth' })
useHead({ title: `${APP_BRANDING.seo.title} — Crear o recuperar contraseña` })

const auth = new AuthService()
const email = ref('')
const message = ref<string | null>(null)
const isSending = ref(false)
const wasSent = ref(false)

async function send() {
  message.value = null
  const parsed = RecoverSchema.safeParse({ email: email.value.trim() })
  if (!parsed.success) {
    message.value = parsed.error.issues[0]?.message ?? 'Escribe un correo válido.'
    return
  }

  isSending.value = true
  try {
    await auth.requestPasswordReset(parsed.data.email)
    wasSent.value = true
  } catch (err) {
    message.value = normalizeError(err).message
  } finally {
    isSending.value = false
  }
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <div class="flex flex-col items-center gap-2 text-center">
      <h1 class="text-2xl font-bold">Crea o recupera tu contraseña</h1>
      <p class="text-sm text-balance text-muted-foreground">
        Te enviamos un enlace a tu correo de la empresa para que elijas tu contraseña.
      </p>
    </div>

    <p v-if="wasSent" class="rounded-md bg-muted px-3 py-2 text-center text-sm">
      Si ese correo está registrado, en unos minutos te llega el enlace. Revisa también la carpeta
      de spam.
    </p>

    <form v-else class="grid gap-6" @submit.prevent="send">
      <p
        v-if="message"
        class="rounded-md bg-destructive/10 px-3 py-2 text-center text-sm text-destructive"
      >
        {{ message }}
      </p>

      <div class="grid gap-2">
        <Label for="recover-email">Correo</Label>
        <Input
          id="recover-email"
          v-model="email"
          type="email"
          autocomplete="email"
          placeholder="tu@correo.com"
        />
      </div>

      <Button type="submit" class="w-full" :disabled="isSending">Enviar enlace</Button>
    </form>

    <NuxtLink
      :to="AUTH_LOGIN_PATH"
      class="text-center text-sm text-muted-foreground underline underline-offset-4"
    >
      Volver a iniciar sesión
    </NuxtLink>
  </div>
</template>
