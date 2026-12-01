<script setup lang="ts">
import { CloudUploadIcon, TriangleAlertIcon } from '@lucide/vue'
import { AUTH_LOGIN_PATH } from '~/config/app'
import { SKIP_REASON_LABELS } from '~/features/reports/labels'
import { reportName } from '~/features/reports/today'

/**
 * What needs the resident about the reports on this phone: one refused, one
 * held back for lack of access, files left out, an expired session, or reports
 * stuck with signal. Only a refused report is shown as a failure. A report
 * waiting for signal is doing exactly what it should: the screen's one
 * «Sin señal» band says so, not this.
 */
const {
  othersWaiting,
  waitingCount,
  stuck,
  rejected,
  blocked,
  skipped,
  dismissSkipped,
  retry,
  isSyncing,
  lastResult,
  sync,
} = useOutbox()
const sessionExpired = computed(() => lastResult.value?.stoppedBy === 'UNAUTHORIZED')

function signInAgain() {
  // A full page load, so the server decides whether the session is still good.
  return navigateTo(AUTH_LOGIN_PATH, { external: true })
}
</script>

<template>
  <div class="flex flex-col gap-3 empty:hidden">
    <Alert v-if="sessionExpired" variant="destructive">
      <TriangleAlertIcon />
      <AlertTitle class="text-lg">Tu sesión venció</AlertTitle>
      <AlertDescription class="flex flex-col items-start gap-2 text-lg">
        Tus reportes están guardados en el teléfono. Inicia sesión para enviarlos.
        <Button class="h-14 px-5 text-lg" @click="signInAgain">Iniciar sesión</Button>
      </AlertDescription>
    </Alert>

    <div
      v-else-if="stuck"
      role="status"
      class="flex flex-wrap items-center gap-2 rounded-lg border-2 bg-muted p-3"
    >
      <CloudUploadIcon class="size-6 shrink-0" aria-hidden="true" />
      <span class="flex-1 text-lg font-medium">
        {{ waitingCount }} {{ waitingCount === 1 ? 'reporte' : 'reportes' }} por enviar
      </span>
      <Button variant="outline" class="h-14 px-5 text-lg" @click="sync()">Enviar ahora</Button>
    </div>

    <Alert v-for="entry in rejected" :key="entry.submission.id" variant="destructive">
      <TriangleAlertIcon />
      <AlertTitle class="text-lg">
        No se pudo enviar tu {{ reportName(entry.submission.capturedAt) }}
      </AlertTitle>
      <AlertDescription class="text-lg">
        <p>{{ entry.lastError }} Está guardado en este teléfono.</p>
        <Button
          class="mt-2 h-14 px-5 text-lg"
          :disabled="isSyncing"
          @click="retry(entry.submission.id)"
        >
          Reintentar
        </Button>
      </AlertDescription>
    </Alert>

    <Alert v-for="entry in blocked" :key="entry.submission.id">
      <TriangleAlertIcon />
      <AlertDescription class="text-lg">
        Tu {{ reportName(entry.submission.capturedAt) }} aún no se pudo enviar: no tienes acceso a
        esa obra. Sigue guardado y se intenta de nuevo. Avísale a tu coordinador.
      </AlertDescription>
    </Alert>

    <div
      v-for="notice in skipped"
      :key="notice.reportId"
      role="status"
      class="flex flex-wrap items-center gap-2 rounded-lg border-2 bg-muted p-3"
    >
      <span class="flex-1 text-lg">
        {{ notice.reasons.length > 1 ? 'Algunos archivos' : 'Un archivo' }} de tu
        {{ reportName(notice.capturedAt) }} no se pudo enviar:
        {{ notice.reasons.map((reason) => SKIP_REASON_LABELS[reason]).join(' y ') }}. El resto del
        reporte sí llegó.
      </span>
      <Button variant="outline" class="h-14 px-5 text-lg" @click="dismissSkipped(notice.reportId)">
        Entendido
      </Button>
    </div>

    <p v-if="othersWaiting > 0" class="text-lg">
      Hay {{ othersWaiting }} {{ othersWaiting === 1 ? 'reporte' : 'reportes' }} de otra persona en
      este teléfono. Se enviarán cuando esa persona inicie sesión aquí.
    </p>
  </div>
</template>
