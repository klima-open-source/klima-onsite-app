<script setup lang="ts">
import type { RecordedAudio } from '~/composables/useRecorder'
import type { NoticeAudience, NoticeDelivery, NoticePublication } from '~/features/notices/types'
import { logger } from '~/core/logger'
import NoticeDiscordStatus from '~/features/notices/components/NoticeDiscordStatus.vue'
import NoticeRecorder from '~/features/notices/components/NoticeRecorder.vue'
import {
  audienceSize,
  composerHoldsWork,
  missingOnDiscord,
  NOTICE_MAX_LENGTH,
  OFFICE_REPORT_MAX_LENGTH,
  projectCount,
  sendFailureMessage,
  sendsToAll,
} from '~/features/notices/notices'
import { NewNoticeSchema } from '~/features/notices/schemas'
import { NoticesService } from '~/features/notices/services/notices'
import { NoticeKind, NoticeScope } from '~/features/notices/types'

/**
 * Writes an aviso or an office report and sends it. An aviso goes after a
 * confirmation that says how many people it will reach: it cannot be taken
 * back. An office report — by audio or by text — goes to the projects chosen,
 * and to each one's Discord thread. A regional leader picks among the projects
 * of her regions (the server hands her only those) and never «Todos».
 */
const props = defineProps<{ audience: NoticeAudience[] }>()
/** A notice went out, or reached more threads: the list of sent ones is read again. */
const emit = defineEmits<{ sent: [] }>()

/** What the last send did, kept on screen until the next one. */
interface SentResult {
  kind: NoticeKind
  delivery: NoticeDelivery
  /** Where it stands on Discord, as «Reintentar» leaves it. */
  discord: NoticePublication
}

const { user } = useAuth()
const guard = useReportGuard()
const service = new NoticesService()
const canSendToAll = computed(() => sendsToAll(user.value?.role))

const kind = ref(NoticeKind.NOTICE)
const body = ref('')
const scope = ref(canSendToAll.value ? NoticeScope.ALL : NoticeScope.PROJECTS)
const chosen = ref<string[]>([])
const recording = shallowRef<RecordedAudio | null>(null)
const isRecording = ref(false)
const confirming = ref(false)
const isSending = ref(false)
const error = ref<string | null>(null)
const result = ref<SentResult | null>(null)

/**
 * The notice's id, chosen here: sending the same thing again — a double tap,
 * a retry after a lost answer — reuses it, and the server saves it once. Any
 * change makes it another notice, with another id: what was edited after a
 * failure is never swallowed by an earlier copy that did arrive.
 */
const draftId = ref(crypto.randomUUID())
let lastAttempt: string | null = null

const isOfficeReport = computed(() => kind.value === NoticeKind.OFFICE_REPORT)
/** The audio goes instead of the text. */
const withAudio = computed(() => isOfficeReport.value && recording.value !== null)
const projectIds = computed(() =>
  !isOfficeReport.value && canSendToAll.value && scope.value === NoticeScope.ALL
    ? null
    : chosen.value,
)
const reach = computed(() => audienceSize(props.audience, projectIds.value))
const draft = computed(() =>
  NewNoticeSchema.safeParse({
    id: draftId.value,
    kind: kind.value,
    body: withAudio.value ? '' : body.value,
    projectIds: projectIds.value,
    hasAudio: withAudio.value,
  }),
)
const canSend = computed(
  () =>
    draft.value.success &&
    !isSending.value &&
    !isRecording.value &&
    (isOfficeReport.value || reach.value > 0),
)

/**
 * Call after anything a reload would lose changes — the recording, the audio
 * kept, the text, the confirmation, the send: a new version of the app waits
 * while the composer holds any of it (`useReportGuard().unsaved`).
 */
function updateHeld() {
  guard.unsaved.value = composerHoldsWork({
    recording: isRecording.value,
    sending: isSending.value,
    audioHeld: recording.value !== null,
    typed: body.value,
    confirming: confirming.value,
  })
}
onBeforeUnmount(() => {
  guard.unsaved.value = false
})

const people = (count: number) => `${count} ${count === 1 ? 'persona' : 'personas'}`

/** What the line under the choice says, for an aviso: who it reaches, or what is missing. */
const reachLine = computed(() => {
  if (projectIds.value?.length === 0) return 'Elige al menos un proyecto.'
  if (reach.value === 0) return 'Esos proyectos no tienen residentes asignados.'
  return `Le llegará a ${people(reach.value)}.`
})

const chosenNames = computed(() =>
  props.audience
    .filter(({ projectId }) => chosen.value.includes(projectId))
    .map(({ name }) => name)
    .join(', '),
)

function choose(projectId: string, checked: boolean | 'indeterminate') {
  chosen.value =
    checked === true
      ? [...chosen.value, projectId]
      : chosen.value.filter((item) => item !== projectId)
}

function askToSend() {
  if (!canSend.value) return
  if (isOfficeReport.value) {
    void send()
    return
  }
  result.value = null
  error.value = null
  confirming.value = true
  updateHeld()
}

/** Everything that makes it this notice and no other. */
function signature(): string {
  const audio = recording.value
  return JSON.stringify([
    kind.value,
    withAudio.value ? '' : body.value,
    projectIds.value,
    withAudio.value && audio ? [audio.blob.size, audio.durationS] : null,
  ])
}

async function send() {
  if (!canSend.value) return
  const attempt = signature()
  if (attempt !== lastAttempt) draftId.value = crypto.randomUUID()
  lastAttempt = attempt

  const notice = draft.value
  if (!notice.success) return
  isSending.value = true
  updateHeld()
  error.value = null
  result.value = null
  try {
    const sentKind = kind.value
    const delivery = await service.send(notice.data, withAudio.value ? recording.value : null)
    result.value = { kind: sentKind, delivery, discord: delivery }
    body.value = ''
    chosen.value = []
    recording.value = null
    scope.value = canSendToAll.value ? NoticeScope.ALL : NoticeScope.PROJECTS
    lastAttempt = null
    draftId.value = crypto.randomUUID()
    emit('sent')
  } catch (err) {
    logger.error('notices', err)
    error.value = sendFailureMessage(err)
  } finally {
    isSending.value = false
    updateHeld()
  }
}

/** «Reintentar» went: where it stands now, here and in the list of sent notices. */
function onPublished(discord: NoticePublication) {
  if (result.value) result.value = { ...result.value, discord }
  emit('sent')
}

function deliveryLine({ kind: sentKind, delivery }: SentResult): string {
  if (sentKind === NoticeKind.OFFICE_REPORT) return `Enviado a ${projectCount(delivery.projects)}.`
  const phones =
    delivery.pushed > 0
      ? ` La notificación llegó a ${delivery.pushed} ${delivery.pushed === 1 ? 'celular' : 'celulares'}.`
      : ''
  return `Aviso enviado a ${people(delivery.recipients)}.${phones}`
}
</script>

<template>
  <form class="flex flex-col gap-5 rounded-xl border p-4 sm:p-6" @submit.prevent="askToSend">
    <GTabs v-model="kind">
      <GTabsList aria-label="Qué envías">
        <GTabsTrigger :value="NoticeKind.NOTICE">Aviso</GTabsTrigger>
        <GTabsTrigger :value="NoticeKind.OFFICE_REPORT">Reporte de oficina</GTabsTrigger>
      </GTabsList>
    </GTabs>

    <div v-if="isOfficeReport" class="flex flex-col gap-3">
      <p id="office-report-prompt" class="text-base font-semibold">
        Cuenta los avances de la semana: pagos, compras, conexión…
      </p>
      <NoticeRecorder
        v-model="recording"
        v-model:active="isRecording"
        @update:model-value="updateHeld"
        @update:active="updateHeld"
      />
      <template v-if="!recording">
        <Textarea
          id="notice-body"
          v-model="body"
          :maxlength="OFFICE_REPORT_MAX_LENGTH"
          rows="6"
          class="min-h-36 text-base"
          aria-labelledby="office-report-prompt"
          aria-describedby="notice-count"
          @update:model-value="updateHeld"
        />
        <p id="notice-count" class="self-end text-sm text-muted-foreground tabular-nums">
          {{ body.length }}/{{ OFFICE_REPORT_MAX_LENGTH }}
        </p>
      </template>
    </div>

    <div v-else class="flex flex-col gap-2">
      <GLabel for="notice-body" class="text-base font-semibold">Texto del aviso</GLabel>
      <Textarea
        id="notice-body"
        v-model="body"
        :maxlength="NOTICE_MAX_LENGTH"
        rows="4"
        class="min-h-28 text-base"
        placeholder="Ej.: Mañana no se entra a la planta antes de las 7:00 a. m."
        aria-describedby="notice-count"
        @update:model-value="updateHeld"
      />
      <p id="notice-count" class="self-end text-sm text-muted-foreground tabular-nums">
        {{ body.length }}/{{ NOTICE_MAX_LENGTH }}
      </p>
    </div>

    <fieldset class="flex flex-col gap-3">
      <legend class="mb-3 text-base font-semibold">¿A quién le llega?</legend>
      <RadioGroup v-if="!isOfficeReport && canSendToAll" v-model="scope" class="gap-3">
        <div class="flex items-center gap-2">
          <RadioGroupItem id="notice-scope-all" :value="NoticeScope.ALL" />
          <GLabel for="notice-scope-all" class="text-base">Todos los residentes</GLabel>
        </div>
        <div class="flex items-center gap-2">
          <RadioGroupItem id="notice-scope-projects" :value="NoticeScope.PROJECTS" />
          <GLabel for="notice-scope-projects" class="text-base">
            Los residentes de ciertos proyectos
          </GLabel>
        </div>
      </RadioGroup>

      <ul
        v-if="projectIds !== null"
        aria-label="Proyectos"
        class="flex max-h-72 flex-col gap-3 overflow-y-auto rounded-lg border p-3"
      >
        <li v-for="project in audience" :key="project.projectId" class="flex items-center gap-2">
          <Checkbox
            :id="`notice-project-${project.projectId}`"
            :model-value="chosen.includes(project.projectId)"
            @update:model-value="choose(project.projectId, $event)"
          />
          <GLabel :for="`notice-project-${project.projectId}`" class="text-base font-normal">
            {{ project.name }}
            <span class="text-muted-foreground">
              · {{ people(project.residentIds.length) }}{{ project.inAll ? '' : ' · de prueba' }}
            </span>
          </GLabel>
        </li>
      </ul>

      <p v-if="!isOfficeReport" class="text-base font-medium" aria-live="polite">
        {{ reachLine }}
      </p>
    </fieldset>

    <p v-if="error" role="alert" class="text-base font-medium text-destructive">{{ error }}</p>
    <div v-else-if="result" class="flex flex-col gap-2">
      <p role="status" class="text-base font-medium">{{ deliveryLine(result) }}</p>
      <NoticeDiscordStatus
        :notice-id="result.delivery.id"
        :missing="missingOnDiscord(result.discord)"
        :threadless="result.discord.threadless"
        @published="onPublished"
      />
    </div>

    <Button type="submit" class="h-12 self-start px-6 text-base font-semibold" :disabled="!canSend">
      <template v-if="isSending">Enviando…</template>
      <template v-else-if="isOfficeReport">Enviar a {{ projectCount(chosen.length) }}</template>
      <template v-else>Enviar aviso</template>
    </Button>

    <AlertDialog v-model:open="confirming" @update:open="updateHeld">
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>¿Enviar a {{ people(reach) }}?</AlertDialogTitle>
          <AlertDialogDescription>
            {{
              projectIds === null
                ? 'A todos los residentes.'
                : `A los residentes de ${chosenNames}.`
            }}
            Un aviso enviado no se puede borrar ni cambiar.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Revisar</AlertDialogCancel>
          <AlertDialogAction @click="send">Enviar</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </form>
</template>
