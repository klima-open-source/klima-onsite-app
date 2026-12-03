<script setup lang="ts">
import { BadgeCheckIcon } from '@lucide/vue'
import { PEOPLE_TEXTS } from '~/features/people/labels'

const flow = useAccessSwitch()

onMounted(() => void flow.load())
</script>

<template>
  <section class="flex flex-col gap-4">
    <p v-if="flow.notice" role="status" class="flex items-center gap-2 font-medium text-success">
      <BadgeCheckIcon class="size-5 shrink-0" aria-hidden="true" />
      {{ flow.notice }}
    </p>

    <AsyncView :query="flow.state">
      <template #error="{ error }">
        <p role="alert" class="text-sm text-destructive">
          {{ PEOPLE_TEXTS.accessLoadError }} {{ error.message }}
        </p>
      </template>
      <template #default="{ data }">
        <div class="flex items-start gap-3 rounded-xl border p-4">
          <GSwitch
            id="access-enabled"
            class="mt-1"
            :model-value="data.enabled"
            @update:model-value="flow.ask($event === true)"
          />
          <label for="access-enabled" class="flex flex-col gap-1">
            <span class="text-base font-bold">{{ PEOPLE_TEXTS.accessLabel }}</span>
            <span class="text-sm">{{ data.enabled ? PEOPLE_TEXTS.accessOn : PEOPLE_TEXTS.accessOff }}</span>
          </label>
        </div>
      </template>
    </AsyncView>

    <ConfirmDialog
      :open="flow.change.target !== null"
      :title="flow.change.target ? PEOPLE_TEXTS.accessOnTitle : PEOPLE_TEXTS.accessOffTitle"
      :description="flow.change.target ? PEOPLE_TEXTS.accessOnWarning : PEOPLE_TEXTS.accessOffWarning"
      :confirm-label="PEOPLE_TEXTS.switchConfirm"
      :busy="flow.change.busy"
      :error="flow.change.error?.message"
      @confirm="flow.apply"
      @cancel="flow.change.cancel"
    />
  </section>
</template>
