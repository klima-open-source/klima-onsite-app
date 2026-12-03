<script setup lang="ts">
import { BadgeCheckIcon } from '@lucide/vue'
import {
  CLAIMABLE_ROLE_LABELS,
  PEOPLE_TEXTS,
  PERSON_STATUS_LABELS,
  reinstateSummary,
  retireSummary,
} from '~/features/people/labels'
import { PersonStatus } from '~/features/people/types'

/** The office sees every person and also brings a retired one back; a resident sees and retires her own storekeepers. */
const props = defineProps<{ isOffice: boolean }>()

const flow = usePeopleOfProject()

onMounted(() => void flow.people.reload())
</script>

<template>
  <div class="flex flex-col gap-4">
    <p v-if="flow.notice" role="status" class="flex items-center gap-2 font-medium text-success">
      <BadgeCheckIcon class="size-5 shrink-0" aria-hidden="true" />
      {{ flow.notice }}
    </p>

    <p v-if="flow.people.error" role="alert" class="text-sm text-destructive">
      {{ PEOPLE_TEXTS.peopleLoadError }} {{ flow.people.error.message }}
    </p>

    <EmptyState
      v-if="flow.people.items.length === 0 && !flow.people.isLoading && !flow.people.error"
      :title="props.isOffice ? PEOPLE_TEXTS.peopleEmptyTitle : PEOPLE_TEXTS.storekeepersEmptyTitle"
      :description="
        props.isOffice
          ? PEOPLE_TEXTS.peopleEmptyDescription
          : PEOPLE_TEXTS.storekeepersEmptyDescription
      "
    />

    <ul class="flex flex-col gap-3">
      <li
        v-for="person in flow.people.items"
        :key="person.id"
        class="flex flex-col gap-3 rounded-xl border p-4"
      >
        <div class="flex flex-col gap-1">
          <div class="flex flex-wrap items-center gap-2">
            <p class="text-lg font-bold">{{ person.name }}</p>
            <GBadge
              :color="person.status === PersonStatus.ACTIVE ? 'success' : 'default'"
              variant="outline"
            >
              {{ PERSON_STATUS_LABELS[person.status] }}
            </GBadge>
          </div>
          <p class="text-sm text-muted-foreground">
            Cédula terminada en {{ person.cedulaLast4 }} · {{ person.company }}
          </p>
          <p class="text-sm">
            <strong>{{ CLAIMABLE_ROLE_LABELS[person.role] }}</strong> ·
            {{ person.project?.name ?? PEOPLE_TEXTS.noProject }}
          </p>
        </div>

        <Button
          v-if="person.status === PersonStatus.ACTIVE && person.canRetire"
          type="button"
          variant="outline"
          class="h-12 text-base"
          @click="flow.askRetire(person)"
        >
          {{ PEOPLE_TEXTS.retire }}
        </Button>
        <Button
          v-if="person.status === PersonStatus.RETIRED && props.isOffice"
          type="button"
          variant="outline"
          class="h-12 text-base"
          @click="flow.askReinstate(person)"
        >
          {{ PEOPLE_TEXTS.reinstate }}
        </Button>
      </li>
    </ul>

    <Button
      v-if="flow.people.hasMore"
      variant="outline"
      class="h-12 self-center text-base"
      :disabled="flow.people.isLoading"
      @click="flow.people.more"
    >
      {{ PEOPLE_TEXTS.loadMore }}
    </Button>

    <ConfirmDialog
      :open="flow.retirement.target !== null"
      :title="PEOPLE_TEXTS.retireTitle"
      :description="flow.retirement.target ? retireSummary(flow.retirement.target) : ''"
      :confirm-label="PEOPLE_TEXTS.retireConfirm"
      :busy="flow.retirement.busy"
      :error="flow.retirement.error?.message"
      @confirm="flow.retire"
      @cancel="flow.retirement.cancel"
    />
    <ConfirmDialog
      :open="flow.reinstatement.target !== null"
      :title="PEOPLE_TEXTS.reinstateTitle"
      :description="flow.reinstatement.target ? reinstateSummary(flow.reinstatement.target) : ''"
      :confirm-label="PEOPLE_TEXTS.reinstateConfirm"
      :busy="flow.reinstatement.busy"
      :error="flow.reinstatement.error?.message"
      @confirm="flow.reinstate"
      @cancel="flow.reinstatement.cancel"
    />
  </div>
</template>
