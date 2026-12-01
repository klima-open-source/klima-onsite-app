<script setup lang="ts">
import { CheckIcon, LoaderCircleIcon, SearchIcon } from '@lucide/vue'
import { useEventListener, useOnline } from '@vueuse/core'
import { matchProjects } from '~/features/assignments/search'
import { siteMatesLine } from '~/features/assignments/site'

/**
 * «¿Cuál es tu obra?»: what a resident nobody has assigned sees on first entry,
 * and only then. They search, pick one project and confirm; from there on the
 * project is theirs and only an admin changes it. Projects that share a
 * terrain come as one entry, with every code: choosing it covers them all.
 */
const emit = defineEmits<{ chosen: [] }>()
defineSlots<{
  /** The server offers nothing to choose: what the page says then. */
  empty?: () => unknown
}>()

const { options, refusal, isChoosing, load, choose } = useMyProject()
const online = useOnline()

const search = ref('')
const selectedId = ref<string | null>(null)

/** The server offers nothing: this person does not choose, an admin assigns. */
const mustAsk = computed(() => options.data?.length === 0)
const matches = computed(() => matchProjects(options.data ?? [], search.value))
/** Only a project still in view can be confirmed: what is sent is what is read. */
const selected = computed(() => matches.value.find(({ id }) => id === selectedId.value) ?? null)

function loadWithSignal() {
  if (navigator.onLine) void load()
}

onMounted(loadWithSignal)
useEventListener(window, 'online', loadWithSignal)
/** «Volver a revisar», from the page: what may be chosen, asked again. */
defineExpose({ recheck: loadWithSignal })

async function confirm() {
  if (!selected.value) return
  if (await choose(selected.value.id)) emit('chosen')
}
</script>

<template>
  <!-- Nothing to pick from: the project of whoever already chose, or was assigned, is an admin's to give. -->
  <slot v-if="mustAsk" name="empty" />
  <section v-else aria-labelledby="project-gate-title" class="flex flex-col gap-4">
    <div class="flex flex-col gap-1 pt-3">
      <h1 id="project-gate-title" class="text-[26px] leading-8 font-bold">¿Cuál es tu obra?</h1>
      <p class="text-lg leading-6 text-foreground/80">Solo te lo preguntamos esta vez.</p>
    </div>

    <p
      v-if="!online"
      role="alert"
      class="rounded-xl border-2 border-foreground bg-warning/20 px-3 py-2 text-lg font-bold"
    >
      Necesitas señal para elegir tu obra.
    </p>

    <div v-if="options.isLoading && !options.data" class="flex justify-center py-12">
      <LoaderCircleIcon class="size-8 motion-safe:animate-spin" aria-label="Cargando" />
    </div>

    <div v-else-if="options.error && !options.data" class="flex flex-col gap-3">
      <p role="alert" class="text-lg font-bold">{{ options.error.message }}</p>
      <Button variant="outline" class="h-14 border-2 px-5 text-lg" @click="loadWithSignal">
        Volver a cargar
      </Button>
    </div>

    <template v-else-if="options.data && !mustAsk">
      <!-- The size and weight a phone in the sun needs; the primitive is for a desk. -->
      <InputGroup class="h-15 rounded-xl border-2 border-foreground">
        <InputGroupAddon>
          <SearchIcon class="size-6 text-foreground" aria-hidden="true" />
        </InputGroupAddon>
        <InputGroupInput
          v-model="search"
          type="search"
          autocomplete="off"
          enterkeyhint="search"
          aria-label="Buscar obra"
          class="h-full text-xl md:text-xl"
        />
      </InputGroup>

      <ul class="flex flex-col gap-2.5" aria-label="Obras">
        <li v-for="item in matches" :key="item.id">
          <Button
            type="button"
            :variant="item.id === selectedId ? 'default' : 'outline'"
            :class="[
              'h-auto min-h-17 w-full justify-start gap-3 rounded-xl border-2 px-4 py-2 text-left text-xl leading-6 whitespace-normal',
              item.id === selectedId
                ? 'border-primary font-bold'
                : 'border-foreground font-semibold',
            ]"
            :aria-pressed="item.id === selectedId"
            @click="selectedId = item.id"
          >
            <CheckIcon v-if="item.id === selectedId" class="size-6 shrink-0" aria-hidden="true" />
            <span>
              {{ item.code }} · {{ item.name }}
              <span v-if="siteMatesLine(item)" class="block text-lg font-normal">
                {{ siteMatesLine(item) }}
              </span>
            </span>
          </Button>
        </li>
      </ul>

      <!-- Stays in reach under a long list. -->
      <div
        class="sticky bottom-0 -mx-4 flex flex-col gap-2 bg-background px-4 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:-mx-8 md:px-8"
      >
        <p v-if="refusal" role="alert" class="text-lg font-bold">{{ refusal.message }}</p>
        <Button
          type="button"
          class="h-17 w-full rounded-xl text-xl font-bold tracking-wide"
          :disabled="!selected || !online || isChoosing"
          @click="confirm"
        >
          <LoaderCircleIcon
            v-if="isChoosing"
            class="size-6 motion-safe:animate-spin"
            aria-hidden="true"
          />
          ESTA ES MI OBRA
        </Button>
      </div>
    </template>
  </section>
</template>
