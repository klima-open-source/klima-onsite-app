<script setup lang="ts">
import type { ClaimLimits } from '~/features/people/types'
import { BadgeCheckIcon } from '@lucide/vue'
import { CLAIM_LIMIT_LABELS, PEOPLE_TEXTS } from '~/features/people/labels'
import { ClaimSwitch } from '~/features/people/types'

const flow = useClaimSettings()


/** The confirmation the pending switch change asks: what turning it that way means. */
const question = computed(() => {
  const change = flow.change.target
  if (change === null) return null
  if (change.name === ClaimSwitch.CLAIMS_OPEN) {
    return change.value
      ? [PEOPLE_TEXTS.claimsOpenOpenTitle, PEOPLE_TEXTS.claimsOpenOpenWarning]
      : [PEOPLE_TEXTS.claimsOpenCloseTitle, PEOPLE_TEXTS.claimsOpenCloseWarning]
  }
  return change.value
    ? [PEOPLE_TEXTS.requiresCodeOnTitle, PEOPLE_TEXTS.requiresCodeOnWarning]
    : [PEOPLE_TEXTS.requiresCodeOffTitle, PEOPLE_TEXTS.requiresCodeOffWarning]
})

/** The names of the limits, in the order the server sent them. */
function limitNames(ranges: Record<keyof ClaimLimits, unknown>): (keyof ClaimLimits)[] {
  return (Object.keys(ranges) as (keyof ClaimLimits)[])
}

function askSwitch(name: ClaimSwitch, value: unknown) {
  flow.askSwitch(name, value === true)
}

function setLimit(name: keyof ClaimLimits, value: string | number) {
  if (flow.limitsDraft === null) return
  const typed = typeof value === 'number' ? value : value.trim() === '' ? null : Number(value)
  flow.limitsDraft[name] = typed === null || Number.isNaN(typed) ? null : typed
}

onMounted(() => void flow.load())
</script>

<template>
  <section class="flex flex-col gap-6">
    <p v-if="flow.notice" role="status" class="flex items-center gap-2 font-medium text-success">
      <BadgeCheckIcon class="size-5 shrink-0" aria-hidden="true" />
      {{ flow.notice }}
    </p>

    <AsyncView :query="flow.settings">
      <template #error="{ error }">
        <p role="alert" class="text-sm text-destructive">
          {{ PEOPLE_TEXTS.settingsLoadError }} {{ error.message }}
        </p>
      </template>
      <template #default="{ data }">
        <div class="flex flex-col gap-4">
          <p class="text-sm text-muted-foreground">
            {{ PEOPLE_TEXTS.lastChange(data.updatedBy, data.updatedAt ? new Date(data.updatedAt).toLocaleString('es-CO') : null) }}
          </p>
          <div class="flex items-start gap-3 rounded-xl border p-4">
            <GSwitch
              id="claims-open"
              class="mt-1"
              :model-value="data.claimsOpen"
              @update:model-value="askSwitch(ClaimSwitch.CLAIMS_OPEN, $event)"
            />
            <label for="claims-open" class="flex flex-col gap-1">
              <span class="text-base font-bold">{{ PEOPLE_TEXTS.claimsOpenLabel }}</span>
              <span class="text-sm">
                {{ data.claimsOpen ? PEOPLE_TEXTS.claimsOpenOn : PEOPLE_TEXTS.claimsOpenOff }}
              </span>
            </label>
          </div>

          <div class="flex items-start gap-3 rounded-xl border p-4">
            <GSwitch
              id="claim-requires-code"
              class="mt-1"
              :model-value="data.claimRequiresCode"
              @update:model-value="askSwitch(ClaimSwitch.REQUIRES_CODE, $event)"
            />
            <label for="claim-requires-code" class="flex flex-col gap-1">
              <span class="text-base font-bold">{{ PEOPLE_TEXTS.requiresCodeLabel }}</span>
              <span class="text-sm">
                {{
                  data.claimRequiresCode ? PEOPLE_TEXTS.requiresCodeOn : PEOPLE_TEXTS.requiresCodeOff
                }}
              </span>
            </label>
          </div>

          <form
            v-if="flow.limitsDraft"
            class="flex flex-col gap-4 rounded-xl border p-4"
            @submit.prevent="flow.saveLimits"
          >
            <h2 class="text-base font-bold">{{ PEOPLE_TEXTS.limitsTitle }}</h2>
            <div v-for="name in limitNames(data.ranges)" :key="name" class="flex flex-col gap-1">
              <GLabel :for="`limit-${name}`">{{ CLAIM_LIMIT_LABELS[name].label }}</GLabel>
              <Input
                :id="`limit-${name}`"
                type="number"
                inputmode="numeric"
                class="h-12 text-base"
                :min="data.ranges[name].min"
                :max="data.ranges[name].max"
                :model-value="flow.limitsDraft[name] ?? ''"
                :aria-invalid="flow.outOfRange.includes(name)"
                @update:model-value="setLimit(name, $event)"
              />
              <p
                :class="[
                  'text-xs',
                  flow.outOfRange.includes(name)
                    ? 'font-medium text-destructive'
                    : 'text-muted-foreground',
                ]"
              >
                {{ CLAIM_LIMIT_LABELS[name].hint }}
                {{ PEOPLE_TEXTS.limitsRange(data.ranges[name].min, data.ranges[name].max) }}
              </p>
            </div>
            <p v-if="flow.limitsSave.error" role="alert" class="text-sm font-medium text-destructive">
              {{ flow.limitsSave.error.message }}
            </p>
            <Button
              type="submit"
              class="h-12 text-base"
              :disabled="flow.limitsSave.busy || flow.outOfRange.length > 0"
            >
              {{ PEOPLE_TEXTS.limitsSave }}
            </Button>
          </form>
        </div>
      </template>
    </AsyncView>

    <ConfirmDialog
      :open="flow.change.target !== null"
      :title="question?.[0] ?? ''"
      :description="question?.[1] ?? ''"
      :confirm-label="PEOPLE_TEXTS.switchConfirm"
      :busy="flow.change.busy"
      :error="flow.change.error?.message"
      @confirm="flow.applySwitch"
      @cancel="flow.change.cancel"
    />
  </section>
</template>
