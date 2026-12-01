<script setup lang="ts">
import type { NoticeAudience, SentNotice } from '~/features/notices/types'
import NoticeComposer from '~/features/notices/components/NoticeComposer.vue'
import NoticeList from '~/features/notices/components/NoticeList.vue'
import OfficeReminderToggle from '~/features/notices/components/OfficeReminderToggle.vue'
import { officeReportDue, owesOfficeReport } from '~/features/notices/notices'
import { NoticesService } from '~/features/notices/services/notices'

useHead({ title: 'Avisos — Klima Onsite' })

const { user } = useAuth()
const today = useToday()
const service = new NoticesService()
const audience = useQuery<NoticeAudience[]>()
const sent = useQuery<SentNotice[]>()

/** Monday, Wednesday and Friday, to whoever owes it, until their own went out today. */
const reportDue = computed(
  () => sent.data !== null && officeReportDue(user.value?.role, sent.data, today.value),
)

function loadSent() {
  return sent.run(() => service.listSent())
}

onMounted(() => {
  void audience.run(() => service.loadAudience())
  void loadSent()
})
</script>

<template>
  <div class="mx-auto flex w-full max-w-3xl flex-col gap-6">
    <PageHeader
      title="Avisos"
      description="Avisos y reportes de oficina para la gente de las obras. Les aparecen en «Avisos de la oficina» hasta que tocan «Entendido», como notificación a quienes las activaron, y en el hilo de Discord de cada obra elegida."
    />

    <p
      v-if="reportDue"
      role="status"
      class="rounded-lg border border-warning bg-warning/10 p-3 text-base font-semibold"
    >
      Hoy toca el reporte de oficina.
    </p>

    <OfficeReminderToggle v-if="owesOfficeReport(user?.role)" />

    <AsyncView :query="audience">
      <template #default="{ data }">
        <NoticeComposer :audience="data" @sent="loadSent" />
      </template>
      <template #empty>
        <p class="py-6 text-center text-sm text-muted-foreground">
          No hay proyectos activos a los que enviar un aviso.
        </p>
      </template>
      <template #error>
        <p role="alert" class="py-6 text-center text-sm text-destructive">
          No pudimos cargar los proyectos. Revisa tu conexión y vuelve a abrir la página.
        </p>
      </template>
    </AsyncView>

    <section aria-labelledby="sent-notices" class="flex flex-col gap-3">
      <h2 id="sent-notices" class="text-lg font-semibold">Enviados</h2>
      <AsyncView :query="sent">
        <template #default="{ data }">
          <NoticeList :notices="data" />
        </template>
        <template #empty>
          <p class="py-6 text-center text-sm text-muted-foreground">
            Aún no se ha enviado ningún aviso.
          </p>
        </template>
        <template #error>
          <p role="alert" class="py-6 text-center text-sm text-destructive">
            No pudimos cargar los avisos enviados. Revisa tu conexión y vuelve a abrir la página.
          </p>
        </template>
      </AsyncView>
    </section>
  </div>
</template>
