<script setup lang="ts">
withDefaults(
  defineProps<{
    open: boolean
    title: string
    description: string
    confirmLabel: string
    cancelLabel?: string
    /** The call is on its way: both buttons wait. */
    busy?: boolean
    /** What the server answered when it refused; shown inside the dialog, which stays open. */
    error?: string | null
    /** Something the person still has to choose before confirming. */
    confirmDisabled?: boolean
  }>(),
  { cancelLabel: 'Cancelar', busy: false, error: null, confirmDisabled: false },
)

const emit = defineEmits<{ confirm: []; cancel: [] }>()

defineSlots<{ default?: () => unknown }>()
</script>

<template>
  <!-- The confirm button is a plain one, not the dialog's action: that one closes the dialog on its own,
       and here it closes only when the server has said yes. -->
  <AlertDialog :open="open" @update:open="(next) => !next && emit('cancel')">
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>{{ title }}</AlertDialogTitle>
        <AlertDialogDescription>{{ description }}</AlertDialogDescription>
      </AlertDialogHeader>
      <slot />
      <p v-if="error" role="alert" class="text-sm font-medium text-destructive">{{ error }}</p>
      <AlertDialogFooter class="gap-2">
        <Button
          type="button"
          variant="outline"
          class="h-12 text-base"
          :disabled="busy"
          @click="emit('cancel')"
        >
          {{ cancelLabel }}
        </Button>
        <Button
          type="button"
          class="h-12 text-base"
          :disabled="busy || confirmDisabled"
          @click="emit('confirm')"
        >
          {{ confirmLabel }}
        </Button>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
</template>
