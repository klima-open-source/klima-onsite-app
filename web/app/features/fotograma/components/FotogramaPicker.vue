<script setup lang="ts">
import type { PhotoPoint } from '~/features/fotograma/types'
import { FOTOGRAMA_TEXTS } from '~/features/fotograma/labels'

/** Pick an obra and one of its points. The points come with their obra, so the obras are the ones they name. */
const props = defineProps<{ points: PhotoPoint[]; pointId: string | null }>()
const emit = defineEmits<{ select: [pointId: string | null] }>()

interface Obra {
  id: string
  label: string
}

const obras = computed<Obra[]>(() => {
  const seen = new Map<string, Obra>()
  for (const point of props.points) {
    if (!seen.has(point.projectId)) {
      seen.set(point.projectId, { id: point.projectId, label: `${point.projectCode} · ${point.projectName}` })
    }
  }
  return [...seen.values()]
})

const obraId = ref<string>('')
const ofObra = computed(() => props.points.filter((point) => point.projectId === obraId.value))

// The obra of the point already chosen, or the first obra there is.
watchEffect(() => {
  const chosen = props.points.find((point) => point.id === props.pointId)
  if (chosen) obraId.value = chosen.projectId
  else if (!obras.value.some((obra) => obra.id === obraId.value)) obraId.value = obras.value[0]?.id ?? ''
})

function pickObra(id: string) {
  obraId.value = id
  emit('select', null)
}
</script>

<template>
  <div class="flex flex-col gap-3 sm:flex-row">
    <label class="flex flex-1 flex-col gap-1 text-sm font-medium">
      {{ FOTOGRAMA_TEXTS.obra }}
      <NativeSelect :model-value="obraId" @update:model-value="pickObra(String($event))">
        <NativeSelectOption v-for="obra in obras" :key="obra.id" :value="obra.id">
          {{ obra.label }}
        </NativeSelectOption>
      </NativeSelect>
    </label>
    <label class="flex flex-1 flex-col gap-1 text-sm font-medium">
      {{ FOTOGRAMA_TEXTS.point }}
      <NativeSelect
        :model-value="pointId ?? ''"
        @update:model-value="emit('select', String($event) || null)"
      >
        <NativeSelectOption value="">{{ FOTOGRAMA_TEXTS.pickPoint }}</NativeSelectOption>
        <NativeSelectOption v-for="point in ofObra" :key="point.id" :value="point.id">
          {{ point.name }}{{ point.retiredAt ? ` (${FOTOGRAMA_TEXTS.retired})` : '' }}
        </NativeSelectOption>
      </NativeSelect>
    </label>
  </div>
</template>
