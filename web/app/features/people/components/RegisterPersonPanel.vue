<script setup lang="ts">
import { normalizeCedula } from '~/features/auth/cedula'
import { PEOPLE_TEXTS, registerSummary, ROLE_OPTION_LABELS } from '~/features/people/labels'
import { RegistrationField } from '~/features/people/registration'
import { ClaimableRole } from '~/features/people/types'
import ActivationKeyDialog from '~/features/people/components/ActivationKeyDialog.vue'

const props = defineProps<{
  /** The office picks the role and the project; a resident registers storekeepers on her own project. */
  isOffice: boolean
}>()

const choices = usePeopleProjects(props.isOffice)
const flow = useRegisterPerson(props.isOffice, choices)

const cedulaDigits = computed(() => normalizeCedula(flow.form.cedula))

function role(value: unknown): ClaimableRole {
  return Object.values(ClaimableRole).find((candidate) => candidate === value) ?? ClaimableRole.STOREKEEPER
}

onMounted(() => void choices.load())
</script>

<template>
  <section class="flex flex-col gap-4">
    <p class="text-sm text-muted-foreground">{{ PEOPLE_TEXTS.registerDescription }}</p>

    <p v-if="choices.projects.error" role="alert" class="text-sm text-destructive">
      {{ PEOPLE_TEXTS.projectsError }} {{ choices.projects.error.message }}
    </p>
    <p
      v-else-if="!isOffice && choices.projects.data && choices.projects.data.length === 0"
      role="alert"
      class="text-sm font-medium"
    >
      {{ PEOPLE_TEXTS.noOwnProject }}
    </p>

    <form class="flex flex-col gap-4" @submit.prevent="flow.ask">
      <div class="flex flex-col gap-1">
        <GLabel for="person-cedula">{{ PEOPLE_TEXTS.cedulaLabel }}</GLabel>
        <Input
          id="person-cedula"
          v-model="flow.form.cedula"
          inputmode="numeric"
          autocomplete="off"
          class="h-12 text-base"
          :aria-invalid="flow.problems.includes(RegistrationField.CEDULA)"
          aria-describedby="register-cedula-problem"
        />
        <p class="text-xs text-muted-foreground">{{ PEOPLE_TEXTS.cedulaHint }}</p>
        <p v-if="cedulaDigits" class="text-sm font-medium">
          {{ PEOPLE_TEXTS.cedulaNormalized(cedulaDigits) }}
        </p>
        <p v-if="flow.problems.includes(RegistrationField.CEDULA)" id="register-cedula-problem" role="alert" class="text-sm text-destructive">
          {{ PEOPLE_TEXTS.problemCedula }}
        </p>
      </div>

      <div class="flex flex-col gap-1">
        <GLabel for="person-name">{{ PEOPLE_TEXTS.nameLabel }}</GLabel>
        <Input
          id="person-name"
          v-model="flow.form.name"
          autocomplete="off"
          class="h-12 text-base"
          :aria-invalid="flow.problems.includes(RegistrationField.NAME)"
          aria-describedby="register-name-problem"
        />
        <p v-if="flow.problems.includes(RegistrationField.NAME)" id="register-name-problem" role="alert" class="text-sm text-destructive">
          {{ PEOPLE_TEXTS.problemName }}
        </p>
      </div>

      <div class="flex flex-col gap-1">
        <GLabel for="person-company">{{ PEOPLE_TEXTS.companyLabel }}</GLabel>
        <Input
          id="person-company"
          v-model="flow.form.company"
          autocomplete="off"
          class="h-12 text-base"
          :aria-invalid="flow.problems.includes(RegistrationField.COMPANY)"
          aria-describedby="register-company-problem"
        />
        <p v-if="flow.problems.includes(RegistrationField.COMPANY)" id="register-company-problem" role="alert" class="text-sm text-destructive">
          {{ PEOPLE_TEXTS.problemCompany }}
        </p>
      </div>

      <div class="flex flex-col gap-1">
        <GLabel for="person-role">{{ PEOPLE_TEXTS.roleLabel }}</GLabel>
        <NativeSelect
          id="person-role"
          :model-value="flow.effective.role"
          class="h-12"
          :disabled="!isOffice"
          @update:model-value="flow.form.role = role($event)"
        >
          <NativeSelectOption v-for="choice in flow.roleChoices" :key="choice" :value="choice">
            {{ ROLE_OPTION_LABELS[choice] }}
          </NativeSelectOption>
        </NativeSelect>
      </div>

      <div v-if="isOffice" class="flex flex-col gap-1">
        <GLabel for="person-project">{{ PEOPLE_TEXTS.projectLabel }}</GLabel>
        <NativeSelect
          id="person-project"
          aria-describedby="register-project-problem"
          :model-value="flow.form.projectId ?? ''"
          class="h-12"
          @update:model-value="flow.form.projectId = String($event) || null"
        >
          <NativeSelectOption value="">{{ PEOPLE_TEXTS.chooseProject }}</NativeSelectOption>
          <NativeSelectOption
            v-for="project in choices.projects.data ?? []"
            :key="project.id"
            :value="project.id"
          >
            {{ project.name }}
          </NativeSelectOption>
        </NativeSelect>
        <p v-if="flow.problems.includes(RegistrationField.PROJECT)" id="register-project-problem" role="alert" class="text-sm text-destructive">
          {{ PEOPLE_TEXTS.problemProject }}
        </p>
      </div>

      <Button type="submit" class="h-12 text-base">{{ PEOPLE_TEXTS.registerContinue }}</Button>
    </form>

    <ConfirmDialog
      :open="flow.confirmation.target !== null"
      :title="PEOPLE_TEXTS.registerConfirmTitle"
      :description="
        flow.confirmation.target
          ? registerSummary(flow.confirmation.target, flow.projectName)
          : ''
      "
      :confirm-label="PEOPLE_TEXTS.registerConfirm"
      :busy="flow.confirmation.busy"
      :error="flow.confirmation.error?.message"
      @confirm="flow.register"
      @cancel="flow.confirmation.cancel"
    />

    <ActivationKeyDialog
      :activation-key="flow.key"
      :person-name="flow.registered?.name ?? null"
      @dismiss="flow.dismiss"
    />
  </section>
</template>
