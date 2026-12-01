<script setup lang="ts">
import type { NoticePublication } from '~/features/notices/types'
import { normalizeError } from '~/core/errors'
import { logger } from '~/core/logger'
import { missingOnDiscordLine, threadlessLine } from '~/features/notices/notices'
import { NoticesService } from '~/features/notices/services/notices'

/**
 * Where a notice did not reach Discord, in two lines. The posts that failed,
 * with «Reintentar», which posts again only where it is missing. The projects
 * that have no thread yet, quietly and with no button: nothing can be retried
 * there — once a project gets its thread, it counts as missing and is offered.
 */
const props = defineProps<{ noticeId: string; missing: number; threadless: number }>()
const emit = defineEmits<{ published: [publication: NoticePublication] }>()

const service = new NoticesService()
const isRetrying = ref(false)
const error = ref<string | null>(null)

async function retry() {
  if (isRetrying.value) return
  isRetrying.value = true
  error.value = null
  try {
    emit('published', await service.publish(props.noticeId))
  } catch (err) {
    logger.error('notices', err)
    error.value = normalizeError(err).message
  } finally {
    isRetrying.value = false
  }
}
</script>

<template>
  <div v-if="missing > 0 || threadless > 0" class="flex flex-col gap-2">
    <div v-if="missing > 0" class="flex flex-wrap items-center gap-3">
      <p role="status" class="text-base font-medium">{{ missingOnDiscordLine(missing) }}</p>
      <Button type="button" variant="outline" :disabled="isRetrying" @click="retry">
        {{ isRetrying ? 'Reintentando…' : 'Reintentar' }}
      </Button>
      <p v-if="error" role="alert" class="w-full text-base font-medium text-destructive">
        {{ error }}
      </p>
    </div>
    <p v-if="threadless > 0" class="text-sm text-muted-foreground">
      {{ threadlessLine(threadless) }}
    </p>
  </div>
</template>
