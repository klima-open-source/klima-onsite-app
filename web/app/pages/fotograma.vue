<script setup lang="ts">
import type { PhotoFrame, PhotoPoint } from '~/features/fotograma/types'
import FotogramaPicker from '~/features/fotograma/components/FotogramaPicker.vue'
import FotogramaPlayer from '~/features/fotograma/components/FotogramaPlayer.vue'
import { FOTOGRAMA_TEXTS } from '~/features/fotograma/labels'
import { readAllPages } from '~/features/fotograma/pages'
import { daysCovered, framesPerDay, scrubberOf } from '~/features/fotograma/player'
import { FotogramaService } from '~/features/fotograma/services/fotograma'

useHead({ title: 'Fotograma — Klima Onsite' })

// The page needs `photos:watch` (middleware); every endpoint asks for its own permission again.
const { can } = useAuth()
const service = new FotogramaService()
const points = useQuery<PhotoPoint[]>()
const frames = useQuery<PhotoFrame[]>()
const pointId = ref<string | null>(null)
const includeOthers = ref(false)
const notice = ref<string | null>(null)
const failure = ref<string | null>(null)

onMounted(() => points.run(() => readAllPages((offset) => service.listPoints(offset))))

watch(pointId, (id) => {
  notice.value = null
  failure.value = null
  if (id) void frames.run(() => readAllPages((offset) => service.listFrames(id, offset)))
})

const days = computed(() => framesPerDay(frames.data ?? [], includeOthers.value))
const cells = computed(() => scrubberOf(days.value))

async function useAsReference(frameId: string) {
  if (!pointId.value) return
  notice.value = null
  failure.value = null
  try {
    await service.useAsReference(pointId.value, frameId)
    notice.value = FOTOGRAMA_TEXTS.referenceChanged
  } catch {
    failure.value = FOTOGRAMA_TEXTS.referenceError
  }
}
</script>

<template>
  <div class="mx-auto flex w-full max-w-3xl flex-col gap-6">
    <PageHeader :title="FOTOGRAMA_TEXTS.pageTitle" :description="FOTOGRAMA_TEXTS.pageDescription" />

    <AsyncView :query="points">
      <template #empty>
        <p class="py-12 text-center text-sm text-muted-foreground">{{ FOTOGRAMA_TEXTS.noPoints }}</p>
      </template>
      <template #error="{ error }">
        <p role="alert" class="text-sm text-destructive">{{ FOTOGRAMA_TEXTS.loadError }} {{ error.message }}</p>
      </template>
      <template #default="{ data }">
        <FotogramaPicker :points="data" :point-id="pointId" @select="pointId = $event" />
      </template>
    </AsyncView>

    <template v-if="pointId">
      <AsyncView :query="frames">
        <template #error="{ error }">
          <p role="alert" class="text-sm text-destructive">{{ FOTOGRAMA_TEXTS.loadError }} {{ error.message }}</p>
        </template>
        <template #empty>
          <p class="py-12 text-center text-sm text-muted-foreground">{{ FOTOGRAMA_TEXTS.noFrames }}</p>
        </template>
        <template #default="{ data }">
          <div class="flex flex-col gap-4">
            <div class="flex flex-wrap items-center justify-between gap-3">
              <p class="text-base font-semibold">{{ FOTOGRAMA_TEXTS.daysCovered(daysCovered(data)) }}</p>
              <label class="flex items-center gap-2 text-sm">
                <GSwitch :model-value="includeOthers" @update:model-value="includeOthers = $event === true" />
                {{ FOTOGRAMA_TEXTS.includeOthers }}
              </label>
            </div>

            <p v-if="notice" role="status" class="font-medium text-success">{{ notice }}</p>
            <p v-if="failure" role="alert" class="text-sm text-destructive">{{ failure }}</p>

            <FotogramaPlayer
              :days="days"
              :cells="cells"
              :can-set-reference="can('photos:create')"
              @use-as-reference="useAsReference"
            />
            <p v-if="days.length === 0" class="text-sm text-muted-foreground">{{ FOTOGRAMA_TEXTS.noFrames }}</p>
          </div>
        </template>
      </AsyncView>
    </template>
  </div>
</template>
