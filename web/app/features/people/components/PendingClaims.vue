<script setup lang="ts">
import { useNow } from '@vueuse/core'
import { BadgeCheckIcon } from '@lucide/vue'
import {
  approveSummary,
  CLAIMABLE_ROLE_LABELS,
  claimNotes,
  elapsedSince,
  PEOPLE_TEXTS,
  REJECT_REASON_LABELS,
  rejectSummary,
} from '~/features/people/labels'
import { claimKeepsRole } from '~/features/people/claims'
import { ClaimableRole, RejectReason } from '~/features/people/types'

const props = defineProps<{
  /** The office chooses the role; a resident gives what the server says. */
  isOffice: boolean
}>()

const decisions = useClaimDecisions(props.isOffice)
const now = useNow({ interval: 60_000 })

const REASONS = Object.values(RejectReason)

function role(value: unknown): ClaimableRole {
  return Object.values(ClaimableRole).find((candidate) => candidate === value) ?? ClaimableRole.STOREKEEPER
}

function reason(value: unknown): RejectReason | null {
  return REASONS.find((candidate) => candidate === value) ?? null
}

onMounted(() => void decisions.claims.reload())
</script>

<template>
  <div class="flex flex-col gap-4">
    <p v-if="decisions.notice" role="status" class="flex items-center gap-2 font-medium text-success">
      <BadgeCheckIcon class="size-5 shrink-0" aria-hidden="true" />
      {{ decisions.notice }}
    </p>

    <p v-if="decisions.claims.error" role="alert" class="text-sm text-destructive">
      {{ PEOPLE_TEXTS.pendingLoadError }} {{ decisions.claims.error.message }}
    </p>

    <EmptyState
      v-if="
        decisions.claims.items.length === 0 &&
        !decisions.claims.isLoading &&
        !decisions.claims.error
      "
      :title="PEOPLE_TEXTS.pendingEmptyTitle"
      :description="PEOPLE_TEXTS.pendingEmptyDescription"
    />

    <ul class="flex flex-col gap-3">
      <li
        v-for="claim in decisions.claims.items"
        :key="claim.id"
        class="flex flex-col gap-3 rounded-xl border p-4"
      >
        <div class="flex flex-col gap-1">
          <p class="text-lg font-bold">{{ claim.claimedName }}</p>
          <p class="text-sm text-muted-foreground">
            {{ PEOPLE_TEXTS.cedulaEndsIn }} {{ claim.cedulaLast4 }} · {{ claim.company }}
          </p>
          <p class="text-sm">
            {{ PEOPLE_TEXTS.claimsRole }} <strong>{{ CLAIMABLE_ROLE_LABELS[claim.requestedRole] }}</strong> en
            {{ claim.project.name }}
          </p>
          <p class="text-sm text-muted-foreground">{{ elapsedSince(claim.createdAt, now) }}</p>
        </div>

        <ul v-if="claimNotes(claim).length > 0" class="flex flex-col gap-2">
          <li v-for="note in claimNotes(claim)" :key="note.badge" class="flex flex-col gap-1">
            <GBadge color="warning" class="self-start whitespace-normal">{{ note.badge }}</GBadge>
            <p class="text-sm">{{ note.hint }}</p>
          </li>
        </ul>

        <div v-if="claim.canDecide" class="grid grid-cols-2 gap-2">
          <Button type="button" class="h-12 text-base" @click="decisions.askApprove(claim)">
            {{ PEOPLE_TEXTS.approve }}
          </Button>
          <Button
            type="button"
            variant="outline"
            class="h-12 text-base"
            @click="decisions.askReject(claim)"
          >
            {{ PEOPLE_TEXTS.reject }}
          </Button>
        </div>
        <GBadge v-else variant="outline" class="self-start whitespace-normal">
          {{ claim.heldForOffice ? PEOPLE_TEXTS.badgeHeldForOffice : PEOPLE_TEXTS.badgeCannotDecide }}
        </GBadge>
      </li>
    </ul>

    <Button
      v-if="decisions.claims.hasMore"
      variant="outline"
      class="h-12 self-center text-base"
      :disabled="decisions.claims.isLoading"
      @click="decisions.claims.more"
    >
      {{ PEOPLE_TEXTS.loadMore }}
    </Button>

    <ConfirmDialog
      :open="decisions.approval.target !== null"
      :title="PEOPLE_TEXTS.approveTitle"
      :description="
        decisions.approval.target
          ? approveSummary(decisions.approval.target, decisions.role)
          : ''
      "
      :confirm-label="PEOPLE_TEXTS.approveConfirm"
      :busy="decisions.approval.busy"
      :error="decisions.approval.error?.message"
      @confirm="decisions.approve"
      @cancel="decisions.approval.cancel"
    >
      <p
        v-if="decisions.approval.target && claimKeepsRole(decisions.approval.target)"
        class="text-sm font-medium"
      >
        {{ PEOPLE_TEXTS.keepsRole(CLAIMABLE_ROLE_LABELS[decisions.approval.target.effectiveRole]) }}
      </p>
      <label v-else-if="decisions.roleChoices.length > 1" class="flex flex-col gap-1 text-sm font-medium">
        {{ PEOPLE_TEXTS.roleChoiceLabel }}
        <NativeSelect
          :model-value="decisions.role"
          class="h-12"
          :disabled="decisions.approval.busy"
          @update:model-value="decisions.role = role($event)"
        >
          <NativeSelectOption v-for="choice in decisions.roleChoices" :key="choice" :value="choice">
            {{ CLAIMABLE_ROLE_LABELS[choice] }}
          </NativeSelectOption>
        </NativeSelect>
      </label>
    </ConfirmDialog>

    <ConfirmDialog
      :open="decisions.rejection.target !== null"
      :title="PEOPLE_TEXTS.rejectTitle"
      :description="decisions.rejection.target ? rejectSummary(decisions.rejection.target) : ''"
      :confirm-label="PEOPLE_TEXTS.rejectConfirm"
      :busy="decisions.rejection.busy"
      :confirm-disabled="!decisions.canReject"
      :error="decisions.rejection.error?.message"
      @confirm="decisions.reject"
      @cancel="decisions.rejection.cancel"
    >
      <label class="flex flex-col gap-1 text-sm font-medium">
        {{ PEOPLE_TEXTS.rejectReasonLabel }}
        <NativeSelect
          :model-value="decisions.reason ?? ''"
          class="h-12"
          :disabled="decisions.rejection.busy"
          @update:model-value="decisions.reason = reason($event)"
        >
          <NativeSelectOption value="" disabled>{{ PEOPLE_TEXTS.chooseReason }}</NativeSelectOption>
          <NativeSelectOption v-for="choice in REASONS" :key="choice" :value="choice">
            {{ REJECT_REASON_LABELS[choice] }}
          </NativeSelectOption>
        </NativeSelect>
        <span v-if="!decisions.canReject" class="text-xs font-normal text-muted-foreground">
          {{ PEOPLE_TEXTS.rejectReasonRequired }}
        </span>
      </label>
    </ConfirmDialog>
  </div>
</template>
