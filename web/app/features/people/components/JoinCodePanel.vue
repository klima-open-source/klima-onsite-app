<script setup lang="ts">
import { CheckIcon, CopyIcon } from '@lucide/vue'
import { useClipboard } from '@vueuse/core'
import { logger } from '~/core/logger'
import { PEOPLE_TEXTS } from '~/features/people/labels'

const props = defineProps<{ isOffice: boolean }>()

const flow = useJoinCode(props.isOffice)
const { copy, copied } = useClipboard({ copiedDuring: 2000 })

const rotatedAt = computed(() => {
  const when = flow.status.data?.rotatedAt
  return when ? new Date(when).toLocaleString('es-CO') : null
})

async function copyCode() {
  if (flow.code === null) return
  try {
    await copy(flow.code)
  } catch (err) {
    logger.error('people', err)
  }
}

onMounted(() => void flow.load())
</script>

<template>
  <section class="flex flex-col gap-4">
    <p class="text-sm text-muted-foreground">{{ PEOPLE_TEXTS.codeDescription }}</p>
    <p v-if="flow.status.error" role="alert" class="text-sm text-destructive">
      {{ PEOPLE_TEXTS.codeStatusError }} {{ flow.status.error.message }}
    </p>
    <p v-else-if="flow.status.data" class="text-sm font-medium">
      {{ rotatedAt ? PEOPLE_TEXTS.codeRotatedAt(rotatedAt) : PEOPLE_TEXTS.codeNever }}
    </p>

    <p v-if="flow.projects.error" role="alert" class="text-sm text-destructive">
      {{ PEOPLE_TEXTS.codeProjectsError }} {{ flow.projects.error.message }}
    </p>
    <label v-if="flow.projects.data" class="flex flex-col gap-1 text-sm font-medium">
      {{ PEOPLE_TEXTS.codeProjectLabel }}
      <NativeSelect
        :model-value="flow.projectId ?? ''"
        class="h-12"
        @update:model-value="flow.projectId = String($event) || null"
      >
        <NativeSelectOption value="">{{ PEOPLE_TEXTS.codeOwnProject }}</NativeSelectOption>
        <NativeSelectOption v-for="project in flow.projects.data" :key="project.id" :value="project.id">
          {{ project.name }}
        </NativeSelectOption>
      </NativeSelect>
    </label>

    <Button type="button" class="h-12 self-start text-base" @click="flow.askRotate">
      {{ PEOPLE_TEXTS.codeGenerate }}
    </Button>

    <ConfirmDialog
      :open="flow.rotation.target !== null"
      :title="PEOPLE_TEXTS.codeConfirmTitle"
      :description="
        flow.rotation.target?.project
          ? PEOPLE_TEXTS.codeConfirmProject(flow.rotation.target.project.name)
          : PEOPLE_TEXTS.codeConfirmDescription
      "
      :confirm-label="PEOPLE_TEXTS.codeConfirm"
      :busy="flow.rotation.busy"
      :error="
        flow.rotation.error
          ? `${flow.rotation.error.message} ${PEOPLE_TEXTS.codeRotateFailed}`
          : null
      "
      @confirm="flow.rotate"
      @cancel="flow.rotation.cancel"
    />

    <!-- The code lives only while this is open: any way of closing it wipes it. -->
    <Dialog :open="flow.code !== null" @update:open="(open) => !open && flow.dismiss()">
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{{ PEOPLE_TEXTS.codeShownTitle }}</DialogTitle>
          <DialogDescription>{{ PEOPLE_TEXTS.codeShownInstruction }}</DialogDescription>
        </DialogHeader>
        <p
          class="rounded-lg bg-muted py-6 text-center font-mono text-4xl font-bold tracking-widest select-all"
          data-testid="join-code"
        >
          {{ flow.code }}
        </p>
        <DialogFooter class="gap-2">
          <Button type="button" variant="outline" class="h-12 text-base" @click="copyCode">
            <CheckIcon v-if="copied" class="size-5" aria-hidden="true" />
            <CopyIcon v-else class="size-5" aria-hidden="true" />
            {{ copied ? PEOPLE_TEXTS.codeCopied : PEOPLE_TEXTS.codeCopy }}
          </Button>
          <Button type="button" class="h-12 text-base" @click="flow.dismiss">
            {{ PEOPLE_TEXTS.codeClose }}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </section>
</template>
