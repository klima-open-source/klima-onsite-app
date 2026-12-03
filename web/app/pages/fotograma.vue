<script setup lang="ts">
import type { PhotoFrame, PhotoPoint } from '~/features/fotograma/types'
import type { PhotoPointEdit } from '~/features/fotograma/schemas'
import FotogramaPicker from '~/features/fotograma/components/FotogramaPicker.vue'
import FotogramaPlayer from '~/features/fotograma/components/FotogramaPlayer.vue'
import PointEditor from '~/features/fotograma/components/PointEditor.vue'
import { FOTOGRAMA_TEXTS } from '~/features/fotograma/labels'
import { readAllPages } from '~/features/fotograma/pages'
import { daysCovered, framesPerDay, scrubberOf, withRepublished } from '~/features/fotograma/player'
import { FotogramaService } from '~/features/fotograma/services/fotograma'
import { normalizeError } from '~/core/errors'

useHead({ title: 'Fotograma — Klima Onsite' })

// The page needs `photos:watch` (middleware); every endpoint asks for its own permission again.
const { can } = useAuth()
const service = new FotogramaService()
const points = useQuery<PhotoPoint[]>()
const pointId = ref<string | null>(null)
const includeOthers = ref(false)
const notice = ref<string | null>(null)
const failure = ref<string | null>(null)

// The frames come a page at a time, as the player nears the end of what it has.
const frames = ref<PhotoFrame[]>([])
const hasMore = ref(false)
// Where the next page begins: the server's cursor, never a count of what is shown.
const next = ref<string | null>(null)
const loadingFirst = ref(false)
const loadingMore = ref(false)
const framesError = ref<string | null>(null)
let framesFor: string | null = null
/** Changes whenever the list starts over: a page asked for before that is dropped when it arrives, so pages never land out of order. */
let loadToken = 0

const editing = reactive({ busy: false, error: null as string | null })

const point = computed(() => points.data?.find((item) => item.id === pointId.value) ?? null)

function loadPoints() {
  return points.run(() => readAllPages((offset) => service.listPoints(offset)))
}
onMounted(loadPoints)

async function loadPage(id: string) {
  const mine = loadToken
  const page = await service.listFrames(id, next.value)
  if (framesFor !== id || mine !== loadToken) return
  frames.value = [...frames.value, ...page.items]
  hasMore.value = page.hasMore && page.next !== null
  next.value = page.next
}

watch(pointId, async (id) => {
  notice.value = null
  failure.value = null
  framesFor = id
  loadToken += 1
  frames.value = []
  hasMore.value = false
  next.value = null
  framesError.value = null
  if (!id) return
  loadingFirst.value = true
  try {
    await loadPage(id)
  } catch (err) {
    framesError.value = normalizeError(err).message
  } finally {
    loadingFirst.value = false
  }
})

async function loadMore() {
  const id = pointId.value
  if (!id || !hasMore.value || loadingMore.value || loadingFirst.value) return
  loadingMore.value = true
  try {
    await loadPage(id)
  } catch (err) {
    framesError.value = normalizeError(err).message
    hasMore.value = false
  } finally {
    loadingMore.value = false
  }
}

const days = computed(() => framesPerDay(frames.value, includeOthers.value))
const cells = computed(() => scrubberOf(days.value))
const covered = computed(() => daysCovered(frames.value))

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

async function republish(frameId: string) {
  notice.value = null
  failure.value = null
  try {
    await service.republish(frameId)
  } catch {
    failure.value = FOTOGRAMA_TEXTS.republishError
    return
  }
  // The frame is no longer set aside. Only that frame changes: the list is not read again, so the player keeps its place.
  frames.value = withRepublished(frames.value, frameId)
  notice.value = FOTOGRAMA_TEXTS.republished
}

async function editPoint(edit: PhotoPointEdit) {
  if (!pointId.value) return
  editing.busy = true
  editing.error = null
  notice.value = null
  try {
    await service.editPoint(pointId.value, edit)
    await loadPoints()
    notice.value = FOTOGRAMA_TEXTS.saved
  } catch (err) {
    editing.error = normalizeError(err).message || FOTOGRAMA_TEXTS.editError
  } finally {
    editing.busy = false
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

    <template v-if="pointId && point">
      <PointEditor
        v-if="can('photos:manage')"
        :point="point"
        :busy="editing.busy"
        :error="editing.error"
        @save="editPoint"
        @retire="editPoint"
      />
      <p v-else-if="point.retiredAt" class="text-sm text-muted-foreground">{{ FOTOGRAMA_TEXTS.retiredNote }}</p>

      <p v-if="notice" role="status" class="font-medium text-success">{{ notice }}</p>
      <p v-if="failure" role="alert" class="text-sm text-destructive">{{ failure }}</p>
      <p v-if="framesError" role="alert" class="text-sm text-destructive">
        {{ FOTOGRAMA_TEXTS.loadError }} {{ framesError }}
      </p>
      <p v-if="loadingFirst" role="status" class="py-8 text-center text-sm text-muted-foreground">
        {{ FOTOGRAMA_TEXTS.loadingMore }}
      </p>
      <p v-else-if="frames.length === 0 && !framesError" class="py-12 text-center text-sm text-muted-foreground">
        {{ FOTOGRAMA_TEXTS.noFrames }}
      </p>

      <div v-else-if="frames.length > 0" class="flex flex-col gap-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <p class="text-base font-semibold">
            {{ hasMore ? FOTOGRAMA_TEXTS.daysCoveredSoFar(covered) : FOTOGRAMA_TEXTS.daysCovered(covered) }}
          </p>
          <label class="flex items-center gap-2 text-sm">
            <GSwitch :model-value="includeOthers" @update:model-value="includeOthers = $event === true" />
            {{ FOTOGRAMA_TEXTS.includeOthers }}
          </label>
        </div>

        <FotogramaPlayer
          :days="days"
          :cells="cells"
          :can-set-reference="can('photos:create')"
          :can-republish="can('photos:manage')"
          :has-more="hasMore"
          :loading-more="loadingMore"
          @use-as-reference="useAsReference"
          @republish="republish"
          @need-more="loadMore"
        />
        <p v-if="days.length === 0" class="text-sm text-muted-foreground">{{ FOTOGRAMA_TEXTS.noFrames }}</p>
      </div>
    </template>
  </div>
</template>
