<script setup lang="ts">
import { BadgeCheckIcon } from '@lucide/vue'
import {
  IMPORT_OUTCOME_LABELS,
  IMPORT_PROBLEM_LABELS,
  LINK_OUTCOME_LABELS,
  PEOPLE_TEXTS,
  ROLE_OPTION_LABELS,
} from '~/features/people/labels'
import { ClaimableRole } from '~/features/people/types'

// The office's only (the page shows the tab to it and the server asks for the office again).
const choices = usePeopleProjects(true)
const flow = useImportPeople(choices)

function role(value: unknown): ClaimableRole | null {
  return Object.values(ClaimableRole).find((candidate) => candidate === value) ?? null
}

onMounted(() => void choices.load())
</script>

<template>
  <section class="flex flex-col gap-4">
    <p class="text-sm text-muted-foreground">{{ PEOPLE_TEXTS.importDescription }}</p>

    <div v-if="choices.projects.error" role="alert" class="flex flex-col gap-2 text-sm text-destructive">
      <p>{{ PEOPLE_TEXTS.importProjectLoadError }} {{ choices.projects.error.message }}</p>
      <Button type="button" variant="outline" class="h-12 self-start text-base" @click="flow.retryProjects">
        {{ PEOPLE_TEXTS.importProjectRetry }}
      </Button>
    </div>
    <p v-else-if="choices.projects.data === null" role="status" class="text-sm text-muted-foreground">
      {{ PEOPLE_TEXTS.importProjectsLoading }}
    </p>

    <div class="flex flex-col gap-1">
      <GLabel for="import-text">{{ PEOPLE_TEXTS.importTextLabel }}</GLabel>
      <Textarea
        id="import-text"
        v-model="flow.text"
        rows="6"
        autocomplete="off"
        spellcheck="false"
        class="font-mono text-sm"
        :placeholder="PEOPLE_TEXTS.importPlaceholder"
      />
    </div>

    <div v-if="flow.rows.length > 0" class="flex flex-col gap-2">
      <h3 class="text-base font-bold">{{ PEOPLE_TEXTS.importPreview }}</h3>
      <div class="overflow-x-auto">
        <GTable>
          <GTableHeader>
            <GTableRow>
              <GTableHead>{{ PEOPLE_TEXTS.importColumnNumber }}</GTableHead>
              <GTableHead>{{ PEOPLE_TEXTS.importColumnName }}</GTableHead>
              <GTableHead>{{ PEOPLE_TEXTS.importColumnRole }}</GTableHead>
              <GTableHead>{{ PEOPLE_TEXTS.importColumnProblem }}</GTableHead>
            </GTableRow>
          </GTableHeader>
          <GTableBody>
            <GTableRow v-for="row in flow.rows" :key="row.number">
              <GTableCell>{{ row.number }}</GTableCell>
              <GTableCell>
                <span class="font-medium">{{ row.name }}</span>
                <span class="block text-xs text-muted-foreground">
                  {{ row.company }} · {{ row.project ? row.project.name : PEOPLE_TEXTS.importNoProject }}
                </span>
              </GTableCell>
              <GTableCell>
                <NativeSelect
                  :aria-label="PEOPLE_TEXTS.importRoleFor(row.name)"
                  :model-value="row.role ?? ''"
                  @update:model-value="flow.chooseRole(row.key, role($event))"
                >
                  <NativeSelectOption value="">
                    {{ row.mappedRole ? ROLE_OPTION_LABELS[row.mappedRole] : PEOPLE_TEXTS.importRoleNone }}
                  </NativeSelectOption>
                  <NativeSelectOption v-for="choice in Object.values(ClaimableRole)" :key="choice" :value="choice">
                    {{ ROLE_OPTION_LABELS[choice] }}
                  </NativeSelectOption>
                </NativeSelect>
              </GTableCell>
              <GTableCell class="text-sm">
                {{ row.problem ? IMPORT_PROBLEM_LABELS[row.problem] : '' }}
              </GTableCell>
            </GTableRow>
          </GTableBody>
        </GTable>
      </div>
      <p class="text-sm font-medium">{{ PEOPLE_TEXTS.importCount(flow.sendable.length, flow.rows.length) }}</p>
    </div>

    <p v-if="flow.error" role="alert" class="text-sm text-destructive">
      {{ PEOPLE_TEXTS.importInterrupted }} {{ flow.error.message }}
    </p>

    <label v-if="flow.unresolved > 0 && flow.projectsReady" class="flex items-start gap-2 rounded-lg border-2 border-warning p-3 text-sm">
      <input v-model="flow.withoutProject" type="checkbox" class="mt-1 size-5 shrink-0" />
      <span class="font-medium">{{ PEOPLE_TEXTS.importWithoutProject(flow.unresolved) }}</span>
    </label>

    <Button
      type="button"
      class="h-12 text-base"
      :disabled="!flow.canSubmit"
      @click="flow.submit"
    >
      {{ flow.busy ? PEOPLE_TEXTS.importBusy : PEOPLE_TEXTS.importSubmit }}
    </Button>

    <div v-if="flow.summary" role="status" class="flex flex-col gap-2 rounded-xl border p-4">
      <h3 class="flex items-center gap-2 text-base font-bold">
        <BadgeCheckIcon class="size-5 shrink-0" aria-hidden="true" />
        {{ PEOPLE_TEXTS.importSummaryTitle }}
      </h3>
      <ul class="text-sm">
        <li v-for="entry in flow.summary.counts" :key="entry.outcome">
          {{ IMPORT_OUTCOME_LABELS[entry.outcome] }}: {{ entry.count }}
        </li>
      </ul>
      <p v-if="flow.summary.skipped > 0" class="text-sm text-muted-foreground">
        {{ PEOPLE_TEXTS.importSkipped(flow.summary.skipped) }}
      </p>
      <template v-if="flow.summary.emailFailed.length > 0">
        <h4 class="text-sm font-bold">{{ PEOPLE_TEXTS.importEmailFailedTitle }}</h4>
        <ul class="text-sm">
          <li v-for="entry in flow.summary.emailFailed" :key="entry.number">
            {{ PEOPLE_TEXTS.importFailedRow(entry.number) }}: {{ entry.emailOutcome ? LINK_OUTCOME_LABELS[entry.emailOutcome] : '' }}
          </li>
        </ul>
      </template>
      <template v-if="flow.summary.failed.length > 0">
        <h4 class="text-sm font-bold">{{ PEOPLE_TEXTS.importFailedTitle }}</h4>
        <ul class="text-sm">
          <li v-for="entry in flow.summary.failed" :key="entry.number">
            {{ PEOPLE_TEXTS.importFailedRow(entry.number) }}: {{ IMPORT_OUTCOME_LABELS[entry.outcome] }}
          </li>
        </ul>
      </template>
    </div>
  </section>
</template>
