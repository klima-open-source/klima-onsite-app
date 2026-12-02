<script setup lang="ts">
import ClaimSettingsPanel from '~/features/people/components/ClaimSettingsPanel.vue'
import JoinCodePanel from '~/features/people/components/JoinCodePanel.vue'
import PendingClaims from '~/features/people/components/PendingClaims.vue'
import PeopleOfProject from '~/features/people/components/PeopleOfProject.vue'
import { PEOPLE_TEXTS } from '~/features/people/labels'
import { UserRole } from '~/types/user'

useHead({ title: 'Personas — Klima Onsite' })

enum Tab {
  PENDING = 'pending',
  PEOPLE = 'people',
  CODE = 'code',
  SETTINGS = 'settings',
}

// Which sections show is presentation only: the page needs `people:approve` (middleware) and each endpoint
// asks for its own permission again.
const { user, can } = useAuth()
const isOffice = computed(() => user.value?.role === UserRole.ADMIN)
const { total: pendingCount } = usePendingClaimsCount()
</script>

<template>
  <div class="mx-auto flex w-full max-w-3xl flex-col gap-6">
    <PageHeader :title="PEOPLE_TEXTS.pageTitle" :description="PEOPLE_TEXTS.pageDescription" />

    <GTabs :default-value="Tab.PENDING">
      <GTabsList class="h-auto flex-wrap">
        <GTabsTrigger :value="Tab.PENDING" class="h-11 text-base">
          {{ PEOPLE_TEXTS.tabPendingCount(pendingCount) }}
        </GTabsTrigger>
        <GTabsTrigger v-if="can('people:retire')" :value="Tab.PEOPLE" class="h-11 text-base">
          {{ isOffice ? PEOPLE_TEXTS.tabPeople : PEOPLE_TEXTS.tabStorekeepers }}
        </GTabsTrigger>
        <GTabsTrigger v-if="can('people:code')" :value="Tab.CODE" class="h-11 text-base">
          {{ PEOPLE_TEXTS.tabCode }}
        </GTabsTrigger>
        <GTabsTrigger v-if="can('people:settings')" :value="Tab.SETTINGS" class="h-11 text-base">
          {{ PEOPLE_TEXTS.tabSettings }}
        </GTabsTrigger>
      </GTabsList>

      <GTabsContent :value="Tab.PENDING">
        <PendingClaims :is-office="isOffice" />
      </GTabsContent>
      <GTabsContent v-if="can('people:retire')" :value="Tab.PEOPLE">
        <PeopleOfProject :is-office="isOffice" />
      </GTabsContent>
      <GTabsContent v-if="can('people:code')" :value="Tab.CODE">
        <JoinCodePanel :is-office="isOffice" />
      </GTabsContent>
      <GTabsContent v-if="can('people:settings')" :value="Tab.SETTINGS">
        <ClaimSettingsPanel />
      </GTabsContent>
    </GTabs>
  </div>
</template>
