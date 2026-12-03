<script setup lang="ts">
import { BadgeCheckIcon, TriangleAlertIcon } from '@lucide/vue'
import { useNow } from '@vueuse/core'
import ActivationKeyDialog from '~/features/people/components/ActivationKeyDialog.vue'
import {
  ACCESS_STATUS_LABELS,
  eraseSummary,
  eventLine,
  linkSummary,
  moveSummary,
  unlinkSummary,
  needsAttention,
  PEOPLE_TEXTS,
  reinstateSummary,
  resetSummary,
  retireSummary,
  ROLE_OPTION_LABELS,
} from '~/features/people/labels'
import { AccessStatus, ClaimableRole, PersonStatus } from '~/features/people/types'

/** The office sees every person; a resident the storekeepers of her own project. */
const props = defineProps<{ isOffice: boolean }>()

const choices = usePeopleProjects(props.isOffice)
const flow = usePeopleOfProject(choices)
const now = useNow({ interval: 60_000 })

const moveName = computed(
  () => choices.projects.data?.find(({ id }) => id === flow.moveProjectId)?.name ?? '',
)

const search = ref('')
const status = ref<PersonStatus | ''>('')
const role = ref<ClaimableRole | ''>('')
const projectId = ref('')

function narrow() {
  void flow.applyFilter({
    q: search.value,
    status: status.value || undefined,
    role: role.value || undefined,
    projectId: projectId.value || undefined,
  })
}

const quotaNear = computed(() => flow.quota !== null && flow.quota.used >= flow.quota.cap * 0.8)

function dateOf(iso: string): string {
  return new Date(iso).toLocaleDateString('es-CO', { day: 'numeric', month: 'long', year: 'numeric' })
}

onMounted(() => {
  void flow.people.reload()
  void flow.loadQuota()
  if (props.isOffice) void choices.load()
})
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
      :title="isOffice ? PEOPLE_TEXTS.peopleEmptyTitle : PEOPLE_TEXTS.storekeepersEmptyTitle"
      :description="
        isOffice ? PEOPLE_TEXTS.peopleEmptyDescription : PEOPLE_TEXTS.storekeepersEmptyDescription
      "
    />

    <p v-if="quotaNear && flow.quota" role="status" class="rounded-lg border-2 border-warning p-3 text-sm font-medium">
      {{ PEOPLE_TEXTS.keyQuotaNear(flow.quota.used, flow.quota.cap) }}
    </p>

    <form class="grid grid-cols-1 gap-2 sm:grid-cols-4" role="search" @submit.prevent="narrow">
      <label class="flex flex-col gap-1 text-sm font-medium sm:col-span-4">
        {{ PEOPLE_TEXTS.searchLabel }}
        <Input v-model="search" type="search" autocomplete="off" class="h-12" />
      </label>
      <label class="flex flex-col gap-1 text-sm font-medium">
        {{ PEOPLE_TEXTS.filterStatus }}
        <NativeSelect v-model="status" class="h-12" @update:model-value="narrow">
          <NativeSelectOption value="">{{ PEOPLE_TEXTS.filterAll }}</NativeSelectOption>
          <NativeSelectOption :value="PersonStatus.REGISTERED">{{ PEOPLE_TEXTS.filterNoActivated }}</NativeSelectOption>
          <NativeSelectOption :value="PersonStatus.ACTIVE">{{ ACCESS_STATUS_LABELS[AccessStatus.ACTIVE] }}</NativeSelectOption>
          <NativeSelectOption :value="PersonStatus.RETIRED">{{ ACCESS_STATUS_LABELS[AccessStatus.RETIRED] }}</NativeSelectOption>
        </NativeSelect>
      </label>
      <label class="flex flex-col gap-1 text-sm font-medium">
        {{ PEOPLE_TEXTS.filterRole }}
        <NativeSelect v-model="role" class="h-12" @update:model-value="narrow">
          <NativeSelectOption value="">{{ PEOPLE_TEXTS.filterAll }}</NativeSelectOption>
          <NativeSelectOption v-for="choice in Object.values(ClaimableRole)" :key="choice" :value="choice">
            {{ ROLE_OPTION_LABELS[choice] }}
          </NativeSelectOption>
        </NativeSelect>
      </label>
      <label v-if="isOffice" class="flex flex-col gap-1 text-sm font-medium">
        {{ PEOPLE_TEXTS.chooseProject }}
        <NativeSelect v-model="projectId" class="h-12" @update:model-value="narrow">
          <NativeSelectOption value="">{{ PEOPLE_TEXTS.filterAll }}</NativeSelectOption>
          <NativeSelectOption v-for="project in choices.projects.data ?? []" :key="project.id" :value="project.id">
            {{ project.name }}
          </NativeSelectOption>
        </NativeSelect>
      </label>
      <Button type="submit" variant="outline" class="h-12 self-end text-base">{{ PEOPLE_TEXTS.searchSubmit }}</Button>
    </form>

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
              variant="outline"
              :color="person.status === AccessStatus.ACTIVE ? 'success' : 'default'"
            >
              {{ ACCESS_STATUS_LABELS[person.status] }}
            </GBadge>
          </div>
          <p class="text-sm text-muted-foreground">
            {{ PEOPLE_TEXTS.cedulaEndsIn }} {{ person.cedulaLast4 }} · {{ person.company }}
          </p>
          <p class="text-sm">
            <strong>{{ ROLE_OPTION_LABELS[person.role] }}</strong> ·
            {{ person.project?.name ?? PEOPLE_TEXTS.noProject }}
          </p>
          <p class="text-sm">{{ eventLine(person) }}</p>
          <p v-if="person.deletionRequestedAt" class="text-sm font-bold">
            {{ PEOPLE_TEXTS.deletionRequested(dateOf(person.deletionRequestedAt)) }}
          </p>
          <p v-if="person.hasLinkedEmail" class="text-sm" :class="person.linkedEmailMismatch ? 'font-bold text-destructive' : ''">
            {{ person.linkedEmailMismatch ? PEOPLE_TEXTS.linkedEmailMismatch : PEOPLE_TEXTS.linkedEmail }}
          </p>
        </div>

        <div
          v-if="needsAttention(person, now)"
          class="flex items-start gap-2 rounded-lg border-2 border-warning p-3"
        >
          <TriangleAlertIcon class="mt-0.5 size-5 shrink-0" aria-hidden="true" />
          <div class="flex flex-col gap-1">
            <p class="font-bold">{{ PEOPLE_TEXTS.attentionBadge }}</p>
            <p class="text-sm">
              {{
                person.status === AccessStatus.BLOCKED
                  ? PEOPLE_TEXTS.blockedHint
                  : PEOPLE_TEXTS.attentionHint
              }}
            </p>
          </div>
        </div>

        <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <Button
            v-if="person.canReset"
            type="button"
            variant="outline"
            class="h-12 text-base"
            @click="flow.askReset(person)"
          >
            {{ PEOPLE_TEXTS.reset }}
          </Button>
          <Button
            v-if="person.canRetire"
            type="button"
            variant="outline"
            class="h-12 text-base"
            @click="flow.askRetire(person)"
          >
            {{ PEOPLE_TEXTS.retire }}
          </Button>
          <Button
            v-if="person.canReinstate"
            type="button"
            variant="outline"
            class="h-12 text-base"
            @click="flow.askReinstate(person)"
          >
            {{ PEOPLE_TEXTS.reinstate }}
          </Button>
          <Button
            v-if="person.canMove"
            type="button"
            variant="outline"
            class="h-12 text-base"
            @click="flow.askMove(person)"
          >
            {{ PEOPLE_TEXTS.move }}
          </Button>
          <Button
            v-if="isOffice && person.status !== AccessStatus.RETIRED"
            type="button"
            variant="outline"
            class="h-12 text-base"
            @click="flow.askLink(person)"
          >
            {{ PEOPLE_TEXTS.link }}
          </Button>
          <Button
            v-if="isOffice && person.hasLinkedEmail"
            type="button"
            variant="outline"
            class="h-12 text-base"
            @click="flow.askUnlink(person)"
          >
            {{ PEOPLE_TEXTS.unlink }}
          </Button>
          <Button
            v-if="isOffice && person.status === AccessStatus.REGISTERED"
            type="button"
            variant="outline"
            class="h-12 text-base"
            @click="flow.askRoleChange(person)"
          >
            {{ PEOPLE_TEXTS.changeRole }}
          </Button>
          <Button
            v-if="isOffice && person.deletionRequestedAt"
            type="button"
            variant="destructive"
            class="h-12 text-base"
            @click="flow.askErase(person)"
          >
            {{ PEOPLE_TEXTS.erase }}
          </Button>
        </div>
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
      :open="flow.reset.target !== null"
      :title="PEOPLE_TEXTS.resetTitle"
      :description="flow.reset.target ? resetSummary(flow.reset.target) : ''"
      :confirm-label="PEOPLE_TEXTS.resetConfirm"
      :busy="flow.reset.busy"
      :error="flow.reset.error?.message"
      @confirm="flow.resetAccess"
      @cancel="flow.reset.cancel"
    />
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
    <ConfirmDialog
      :open="flow.move.target !== null"
      :title="PEOPLE_TEXTS.moveTitle"
      :description="flow.move.target && moveName ? moveSummary(flow.move.target, moveName) : ''"
      :confirm-label="PEOPLE_TEXTS.moveConfirm"
      :busy="flow.move.busy"
      :confirm-disabled="flow.moveProjectId === null"
      :error="flow.move.error?.message"
      @confirm="flow.moveToProject"
      @cancel="flow.move.cancel"
    >
      <label class="flex flex-col gap-1 text-sm font-medium">
        {{ PEOPLE_TEXTS.moveChoose }}
        <NativeSelect
          :model-value="flow.moveProjectId ?? ''"
          class="h-12"
          :disabled="flow.move.busy"
          @update:model-value="flow.moveProjectId = String($event) || null"
        >
          <NativeSelectOption value="" disabled>{{ PEOPLE_TEXTS.chooseProject }}</NativeSelectOption>
          <NativeSelectOption
            v-for="project in choices.projects.data ?? []"
            :key="project.id"
            :value="project.id"
          >
            {{ project.name }}
          </NativeSelectOption>
        </NativeSelect>
      </label>
    </ConfirmDialog>

    <ConfirmDialog
      :open="flow.link.target !== null"
      :title="PEOPLE_TEXTS.linkTitle"
      :description="flow.link.target ? linkSummary(flow.link.target) : ''"
      :confirm-label="PEOPLE_TEXTS.linkConfirm"
      :busy="flow.link.busy"
      :confirm-disabled="flow.linkEmail.trim() === ''"
      :error="flow.link.error?.message"
      @confirm="flow.linkAccount"
      @cancel="flow.link.cancel"
    >
      <label class="flex flex-col gap-1 text-sm font-medium">
        {{ PEOPLE_TEXTS.linkEmail }}
        <Input
          v-model="flow.linkEmail"
          type="email"
          inputmode="email"
          autocomplete="off"
          class="h-12"
          :disabled="flow.link.busy"
        />
      </label>
    </ConfirmDialog>

    <ConfirmDialog
      :open="flow.unlink.target !== null"
      :title="PEOPLE_TEXTS.unlinkTitle"
      :description="flow.unlink.target ? unlinkSummary(flow.unlink.target) : ''"
      :confirm-label="PEOPLE_TEXTS.unlinkConfirm"
      :busy="flow.unlink.busy"
      :confirm-disabled="flow.unlinkEmail.trim() === ''"
      :error="flow.unlink.error?.message"
      @confirm="flow.unlinkAccount"
      @cancel="flow.unlink.cancel"
    >
      <label class="flex flex-col gap-1 text-sm font-medium">
        {{ PEOPLE_TEXTS.linkEmail }}
        <Input v-model="flow.unlinkEmail" type="email" inputmode="email" autocomplete="off" class="h-12" :disabled="flow.unlink.busy" />
      </label>
      <label class="flex flex-col gap-1 text-sm font-medium">
        {{ PEOPLE_TEXTS.unlinkReason }}
        <Input v-model="flow.unlinkReason" autocomplete="off" maxlength="200" class="h-12" :disabled="flow.unlink.busy" />
      </label>
    </ConfirmDialog>

    <ConfirmDialog
      :open="flow.eraser.target !== null"
      :title="PEOPLE_TEXTS.eraseTitle"
      :description="flow.eraser.target ? eraseSummary(flow.eraser.target) : ''"
      :confirm-label="PEOPLE_TEXTS.eraseConfirm"
      :busy="flow.eraser.busy"
      :error="flow.eraser.error?.message"
      @confirm="flow.erase"
      @cancel="flow.eraser.cancel"
    />
    <ConfirmDialog
      :open="flow.roleChange.target !== null"
      :title="PEOPLE_TEXTS.changeRoleTitle"
      :description="flow.roleChange.target?.name ?? ''"
      :confirm-label="PEOPLE_TEXTS.changeRoleConfirm"
      :busy="flow.roleChange.busy"
      :confirm-disabled="flow.newRole === null || flow.newRole === flow.roleChange.target?.role"
      :error="flow.roleChange.error?.message"
      @confirm="flow.changeRole"
      @cancel="flow.roleChange.cancel"
    >
      <label class="flex flex-col gap-1 text-sm font-medium">
        {{ PEOPLE_TEXTS.filterRole }}
        <NativeSelect
          :model-value="flow.newRole ?? ''"
          class="h-12"
          :disabled="flow.roleChange.busy"
          @update:model-value="flow.newRole = Object.values(ClaimableRole).find((r) => r === $event) ?? null"
        >
          <NativeSelectOption v-for="choice in Object.values(ClaimableRole)" :key="choice" :value="choice">
            {{ ROLE_OPTION_LABELS[choice] }}
          </NativeSelectOption>
        </NativeSelect>
      </label>
    </ConfirmDialog>

    <ActivationKeyDialog
      :activation-key="flow.key"
      :person-name="flow.keyOwner"
      @dismiss="flow.dismissKey"
    />
  </div>
</template>
