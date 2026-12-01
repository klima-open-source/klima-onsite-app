<script setup lang="ts">
import type { MissingReaders, NoticePublication, SentNotice } from '~/features/notices/types'
import { LoaderCircleIcon } from '@lucide/vue'
import { useNow } from '@vueuse/core'
import { normalizeError } from '~/core/errors'
import NoticeDiscordStatus from '~/features/notices/components/NoticeDiscordStatus.vue'
import { missingOnDiscord, noticeTime, readSummary } from '~/features/notices/notices'
import { NoticesService } from '~/features/notices/services/notices'
import { NoticeKind } from '~/features/notices/types'

/**
 * The notices sent, newest first, with how many of their recipients confirmed
 * each. Opening one lists who is still missing. On the caller's own, where it
 * did not reach Discord: the failed posts with «Reintentar», and the projects
 * with no thread yet.
 */
defineProps<{ notices: SentNotice[] }>()

const service = new NoticesService()
const now = useNow({ interval: 60_000 })
/** The notice opened, one at a time. */
const open = ref<string | null>(null)

const missing = ref<MissingReaders | null>(null)
/** Where «Reintentar» left each notice on Discord, until the list is read again. */
const retried = ref<Record<string, NoticePublication>>({})

function missingOf(notice: SentNotice): number {
  const publication = retried.value[notice.id]
  return publication ? missingOnDiscord(publication) : notice.unpostedProjects
}

function threadlessOf(notice: SentNotice): number {
  return retried.value[notice.id]?.threadless ?? notice.threadlessProjects
}

async function toggle(noticeId: string) {
  if (open.value === noticeId) {
    open.value = null
    return
  }
  open.value = noticeId
  missing.value = { noticeId, isLoading: true, names: null, error: null }

  let outcome: Pick<MissingReaders, 'names' | 'error'>
  try {
    outcome = { names: await service.listUnread(noticeId), error: null }
  } catch (err) {
    outcome = { names: null, error: normalizeError(err) }
  }

  // The last answer to arrive is not always the one still wanted: if another
  // notice was opened meanwhile, this one's answer — or failure — is not for it.
  if (open.value !== noticeId) return
  missing.value = { noticeId, isLoading: false, ...outcome }
}
</script>

<template>
  <ul class="flex flex-col gap-3">
    <li
      v-for="notice in notices"
      :key="notice.id"
      class="flex flex-col gap-2 rounded-xl border p-4 sm:p-5"
    >
      <div class="flex flex-wrap items-center justify-between gap-2">
        <p class="text-sm text-muted-foreground">
          <span
            v-if="notice.kind === NoticeKind.OFFICE_REPORT"
            class="font-semibold text-foreground"
          >
            Reporte de oficina ·
          </span>
          {{ notice.authorName }} · {{ noticeTime(notice.createdAt, now) }}
        </p>
        <GBadge :color="notice.read >= notice.recipients ? 'success' : 'warning'">
          {{ readSummary(notice.read, notice.recipients) }}
        </GBadge>
      </div>

      <p class="text-base break-words whitespace-pre-line">{{ notice.body }}</p>

      <NoticeDiscordStatus
        v-if="notice.mine"
        :notice-id="notice.id"
        :missing="missingOf(notice)"
        :threadless="threadlessOf(notice)"
        @published="retried = { ...retried, [notice.id]: $event }"
      />

      <template v-if="notice.read < notice.recipients">
        <Button
          type="button"
          variant="outline"
          class="self-start"
          :aria-expanded="open === notice.id"
          :aria-controls="`notice-missing-${notice.id}`"
          @click="toggle(notice.id)"
        >
          {{ open === notice.id ? 'Ocultar' : 'Ver quién falta' }}
        </Button>

        <div
          v-if="open === notice.id"
          :id="`notice-missing-${notice.id}`"
          class="rounded-lg bg-muted p-3 text-sm"
        >
          <LoaderCircleIcon
            v-if="missing?.isLoading"
            class="size-5 motion-safe:animate-spin"
            aria-label="Cargando"
          />
          <p v-else-if="missing?.error" role="alert" class="text-destructive">
            {{ missing.error.message }}
          </p>
          <template v-else-if="missing?.names">
            <p class="mb-1 font-medium">Falta que lo lean:</p>
            <ul class="list-inside list-disc">
              <li v-for="name in missing.names" :key="name">{{ name }}</li>
            </ul>
          </template>
        </div>
      </template>
    </li>
  </ul>
</template>
