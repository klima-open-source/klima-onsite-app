<script setup lang="ts">
import type { PhotoPointEdit } from '~/features/fotograma/schemas'
import type { PhotoPoint } from '~/features/fotograma/types'
import { pointEditOf, retirementOf } from '~/features/fotograma/edit'
import { FOTOGRAMA_TEXTS } from '~/features/fotograma/labels'
import { PHOTO_POINT_HINT_MAX, PHOTO_POINT_NAME_MAX } from '~/features/fotograma/rules'

/**
 * What the admin does to a point: rename it, change its hint, retire it or bring it back. The page owns the call
 * (through the service) and says how it went; this only gathers what changed and asks before retiring.
 */
const props = defineProps<{
  point: PhotoPoint
  busy: boolean
  /** What the server answered when it refused; shown here, in words. */
  error: string | null
}>()
const emit = defineEmits<{ save: [edit: PhotoPointEdit]; retire: [edit: PhotoPointEdit] }>()

const name = ref(props.point.name)
const hint = ref(props.point.hint ?? '')
const problem = ref<string | null>(null)
const confirming = ref(false)

// Another point, or the same one saved: the form starts from what it says now.
watch(
  () => [props.point.id, props.point.name, props.point.hint] as const,
  () => {
    name.value = props.point.name
    hint.value = props.point.hint ?? ''
    problem.value = null
  },
)

const retired = computed(() => props.point.retiredAt !== null)

function save() {
  const result = pointEditOf(props.point, { name: name.value, hint: hint.value })
  if ('problem' in result) {
    problem.value = result.problem
    return
  }
  problem.value = null
  emit('save', result.edit)
}

function retire() {
  confirming.value = false
  emit('retire', retirementOf(props.point))
}
</script>

<template>
  <section class="flex flex-col gap-3 rounded-xl border p-4" aria-labelledby="point-editor-title">
    <h2 id="point-editor-title" class="text-base font-semibold">{{ FOTOGRAMA_TEXTS.editPoint }}</h2>
    <p v-if="retired" class="text-sm text-muted-foreground">{{ FOTOGRAMA_TEXTS.retiredNote }}</p>

    <div class="flex flex-col gap-3 sm:flex-row">
      <label class="flex flex-1 flex-col gap-1 text-sm font-medium">
        {{ FOTOGRAMA_TEXTS.nameLabel }}
        <Input v-model="name" :maxlength="PHOTO_POINT_NAME_MAX" :disabled="busy" />
      </label>
      <label class="flex flex-[2] flex-col gap-1 text-sm font-medium">
        {{ FOTOGRAMA_TEXTS.hintLabel }}
        <Input v-model="hint" :maxlength="PHOTO_POINT_HINT_MAX" :disabled="busy" />
      </label>
    </div>

    <p v-if="problem || error" role="alert" class="text-sm text-destructive">{{ problem ?? error }}</p>

    <div class="flex flex-wrap gap-2">
      <Button type="button" class="h-11" :disabled="busy" @click="save">{{ FOTOGRAMA_TEXTS.save }}</Button>
      <Button type="button" variant="outline" class="h-11" :disabled="busy" @click="confirming = true">
        {{ retired ? FOTOGRAMA_TEXTS.reactivate : FOTOGRAMA_TEXTS.retire }}
      </Button>
    </div>

    <ConfirmDialog
      :open="confirming"
      :title="retired ? FOTOGRAMA_TEXTS.reactivateTitle : FOTOGRAMA_TEXTS.retireTitle"
      :description="retired ? FOTOGRAMA_TEXTS.reactivateDescription : FOTOGRAMA_TEXTS.retireDescription"
      :confirm-label="retired ? FOTOGRAMA_TEXTS.confirmReactivate : FOTOGRAMA_TEXTS.confirmRetire"
      :busy="busy"
      @confirm="retire"
      @cancel="confirming = false"
    />
  </section>
</template>
