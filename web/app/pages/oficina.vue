<script setup lang="ts">
import type { ResidentNotice } from '~/features/notices/types'
import { ArrowLeftIcon, Building2Icon, MegaphoneIcon } from '@lucide/vue'
import { useNow } from '@vueuse/core'
import NoticeAudioPlayer from '~/features/notices/components/NoticeAudioPlayer.vue'
import { noticeTime } from '~/features/notices/notices'
import { NoticeKind } from '~/features/notices/types'
import { noticeAckProps, UsageEvent } from '~/features/usage/events'

// A field screen, opened from the report's menu: no sidebar, and the light theme.
definePageMeta({ layout: 'field', colorMode: 'light' })
useHead({ title: 'Avisos de la oficina — Klima Onsite' })

/**
 * The notices and office reports sent to this person, each until they tap
 * «Entendido» — notifications on or not. Whoever also sends notices (a regional
 * leader with a project of her own) receives here like anyone else; what she
 * sent is on «Avisos». Shown without signal from the copy on the phone; an
 * «Entendido» given then is sent when it returns. An office report's audio
 * needs signal.
 */
const { notices, refresh, acknowledge } = useNotices()
const now = useNow({ interval: 60_000 })
const { track } = useUsage()
// The notice under the finger goes away: the second tap of a double tap must not confirm the next one.
const { settling, settle } = useSettling()

onMounted(refresh)

/** A copy stored on the phone by the app before office reports has no kind: an aviso. */
const isOfficeReport = (notice: ResidentNotice) => notice.kind === NoticeKind.OFFICE_REPORT

function confirm(notice: ResidentNotice) {
  if (settling.value) return
  settle()
  acknowledge(notice.id)
  track(UsageEvent.NOTICE_ACKNOWLEDGED, noticeAckProps(notice.createdAt, new Date()))
}
</script>

<template>
  <div>
    <header class="flex min-h-[60px] items-center gap-2 border-b-2 py-1 pr-4 pl-1">
      <Button as-child variant="ghost" class="size-14 shrink-0 rounded-xl">
        <NuxtLink to="/" aria-label="Volver"
          ><ArrowLeftIcon class="size-7" aria-hidden="true"
        /></NuxtLink>
      </Button>
      <h1 class="text-xl leading-7 font-bold">Avisos de la oficina</h1>
    </header>

    <ClientOnly>
      <section
        aria-label="Avisos"
        aria-live="polite"
        :class="['flex flex-col gap-3 px-4 pt-4 pb-8', settling && 'pointer-events-none']"
      >
        <article
          v-for="notice in notices"
          :key="notice.id"
          class="flex flex-col gap-3 rounded-xl border-2 border-foreground bg-background p-3 text-foreground"
        >
          <div class="flex items-start gap-2">
            <Building2Icon
              v-if="isOfficeReport(notice)"
              class="mt-0.5 size-6 shrink-0"
              aria-hidden="true"
            />
            <MegaphoneIcon v-else class="mt-0.5 size-6 shrink-0" aria-hidden="true" />
            <div class="flex min-w-0 flex-1 flex-col">
              <template v-if="isOfficeReport(notice)">
                <h2 class="text-lg font-bold">Reporte de oficina</h2>
                <p class="text-lg wrap-anywhere text-foreground/80">
                  {{ notice.authorName }} · {{ noticeTime(notice.createdAt, now) }}
                </p>
              </template>
              <template v-else>
                <h2 class="text-lg font-bold wrap-anywhere">Aviso de {{ notice.authorName }}</h2>
                <p class="text-lg text-foreground/80">{{ noticeTime(notice.createdAt, now) }}</p>
              </template>
            </div>
          </div>
          <p class="text-lg break-words whitespace-pre-line">{{ notice.body }}</p>
          <NoticeAudioPlayer
            v-if="isOfficeReport(notice) && notice.hasAudio"
            :notice-id="notice.id"
          />
          <Button
            type="button"
            class="h-14 w-full text-xl font-bold"
            :aria-label="
              isOfficeReport(notice)
                ? `Entendido, reporte de oficina de ${notice.authorName}`
                : `Entendido, aviso de ${notice.authorName}`
            "
            @click="confirm(notice)"
          >
            Entendido
          </Button>
        </article>

        <p v-if="notices.length === 0" class="py-6 text-center text-lg text-foreground/80">
          No tienes avisos sin leer.
        </p>
      </section>
    </ClientOnly>
  </div>
</template>
