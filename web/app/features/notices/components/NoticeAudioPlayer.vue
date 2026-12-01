<script setup lang="ts">
import { LoaderCircleIcon, PlayIcon } from '@lucide/vue'
import { useObjectUrl, useOnline } from '@vueuse/core'
import { logger } from '~/core/logger'
import { NoticesService } from '~/features/notices/services/notices'

/**
 * «Oír el audio» of an office report. Fetched only when asked — it can weigh a
 * few megabytes — with the session, so only whoever the report is for hears
 * it; then played on the phone's own player, which stays on screen where the
 * browser lets nothing start by itself (iPhone).
 */
const props = defineProps<{ noticeId: string }>()

const service = new NoticesService()
const online = useOnline()
const audio = shallowRef<Blob | null>(null)
// Released when the page goes: a recording is not left behind in memory.
const url = useObjectUrl(audio)
const player = ref<HTMLAudioElement | null>(null)
const isLoading = ref(false)
const failed = ref(false)

async function listen() {
  if (isLoading.value) return
  isLoading.value = true
  failed.value = false
  try {
    audio.value = await service.loadAudio(props.noticeId)
    await nextTick()
    // Refused where only a tap on the player starts it: the player is right there.
    await player.value?.play().catch(() => undefined)
  } catch (err) {
    logger.error('notices', err)
    failed.value = true
  } finally {
    isLoading.value = false
  }
}
</script>

<template>
  <audio v-if="url" ref="player" :src="url" controls class="h-14 w-full" />
  <template v-else>
    <Button
      type="button"
      variant="outline"
      class="h-14 w-full text-xl font-bold"
      :disabled="!online || isLoading"
      @click="listen"
    >
      <LoaderCircleIcon
        v-if="isLoading"
        class="size-6 motion-safe:animate-spin"
        aria-hidden="true"
      />
      <PlayIcon v-else class="size-6" aria-hidden="true" />
      Oír el audio
    </Button>
    <p v-if="failed" role="alert" class="text-lg font-semibold">
      No se pudo cargar el audio. Inténtalo de nuevo.
    </p>
  </template>
</template>
