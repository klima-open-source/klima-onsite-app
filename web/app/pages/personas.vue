<script setup lang="ts">
import AccessSwitchPanel from '~/features/people/components/AccessSwitchPanel.vue'
import ImportPeoplePanel from '~/features/people/components/ImportPeoplePanel.vue'
import PeopleList from '~/features/people/components/PeopleList.vue'
import RegisterPersonPanel from '~/features/people/components/RegisterPersonPanel.vue'
import { PEOPLE_TEXTS } from '~/features/people/labels'
import { UserRole } from '~/types/user'

useHead({ title: 'Personas — Klima Onsite' })

enum Tab {
  REGISTER = 'register',
  PEOPLE = 'people',
  IMPORT = 'import',
  ACCESS = 'access',
}

// Which sections show is presentation only: the page needs `people:register` (middleware) and each endpoint
// asks for its own permission again.
const { user, can } = useAuth()
const isOffice = computed(() => user.value?.role === UserRole.ADMIN)
</script>

<template>
  <div class="mx-auto flex w-full max-w-3xl flex-col gap-6">
    <PageHeader :title="PEOPLE_TEXTS.pageTitle" :description="PEOPLE_TEXTS.pageDescription" />

    <GTabs :default-value="Tab.REGISTER">
      <GTabsList class="h-auto flex-wrap">
        <GTabsTrigger :value="Tab.REGISTER" class="h-11 text-base">
          {{ PEOPLE_TEXTS.tabRegister }}
        </GTabsTrigger>
        <GTabsTrigger v-if="can('people:retire')" :value="Tab.PEOPLE" class="h-11 text-base">
          {{ isOffice ? PEOPLE_TEXTS.tabPeople : PEOPLE_TEXTS.tabStorekeepers }}
        </GTabsTrigger>
        <GTabsTrigger v-if="isOffice" :value="Tab.IMPORT" class="h-11 text-base">
          {{ PEOPLE_TEXTS.tabImport }}
        </GTabsTrigger>
        <GTabsTrigger v-if="can('people:settings')" :value="Tab.ACCESS" class="h-11 text-base">
          {{ PEOPLE_TEXTS.tabAccess }}
        </GTabsTrigger>
      </GTabsList>

      <GTabsContent :value="Tab.REGISTER">
        <RegisterPersonPanel :is-office="isOffice" />
      </GTabsContent>
      <GTabsContent v-if="can('people:retire')" :value="Tab.PEOPLE">
        <PeopleList :is-office="isOffice" />
      </GTabsContent>
      <GTabsContent v-if="isOffice" :value="Tab.IMPORT">
        <ImportPeoplePanel />
      </GTabsContent>
      <GTabsContent v-if="can('people:settings')" :value="Tab.ACCESS">
        <AccessSwitchPanel />
      </GTabsContent>
    </GTabs>
  </div>
</template>
