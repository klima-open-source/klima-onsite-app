/**
 * «Inventario» opened from its card: the screen of the spoken inventory, over the storekeeper's home. One step at a
 * time — the screen with «Dictar movimientos», «Esto fue lo que entendí», the editor of a row and «Guardado» — each the
 * pure view of what `useInventoryFlow` holds. Back goes one step back, and out of the screen only when nothing is being
 * recorded or saved.
 */
import React from 'react';
import { projectLabel } from '../home/casa';
import type { HomeProject } from '../home/my-project';
import type { User } from '~/types/user';
import { EditMovementView } from './EditMovementView';
import { InventoryHomeView } from './InventoryHomeView';
import { ReviewView } from './ReviewView';
import { SavedView } from './SavedView';
import { InventoryStep, useInventoryFlow } from './use-inventory-flow';
import type { InventoryFlowDeps } from './use-inventory-flow';

export function InventoryFlow(props: {
  user: User;
  project: HomeProject;
  onDone: () => void;
  deps?: InventoryFlowDeps;
}): React.JSX.Element {
  const flow = useInventoryFlow({
    user: props.user,
    onExit: props.onDone,
    deps: props.deps,
  });

  if (flow.step === InventoryStep.EDIT && flow.editing) {
    return (
      <EditMovementView
        edit={flow.editing.edit}
        problem={flow.editing.problem}
        onChange={flow.changeEdit}
        onDone={flow.finishEdit}
        onCancel={flow.cancelEdit}
      />
    );
  }
  if (flow.step === InventoryStep.REVIEW) {
    return (
      <ReviewView
        rows={flow.rows}
        discarded={flow.discarded}
        saving={flow.saving}
        problem={flow.reviewProblem}
        onSaveAll={flow.saveAll}
        onEdit={flow.editRow}
        onDiscard={flow.discardRow}
        onBack={flow.back}
      />
    );
  }
  if (flow.step === InventoryStep.SAVED && flow.saved) {
    return (
      <SavedView
        kept={flow.saved.kept}
        discarded={flow.saved.discarded}
        onDone={flow.finish}
      />
    );
  }
  return (
    <InventoryHomeView
      projectLabel={projectLabel(props.project)}
      phase={flow.dictation.phase}
      seconds={flow.dictation.seconds}
      problem={flow.homeProblem}
      queued={flow.queued}
      sending={flow.sending}
      refusal={flow.refusal}
      waiting={flow.rows.length}
      unread={flow.unread}
      unreadable={flow.unreadable}
      nothingUnderstood={flow.nothingUnderstood}
      today={flow.today}
      balances={flow.balances}
      onToggleRecording={flow.dictation.toggle}
      onReview={flow.openReview}
      onDiscardRefused={flow.discardRefused}
      onMoreToday={flow.moreToday}
      onMoreBalances={flow.moreBalances}
      onBack={flow.back}
    />
  );
}
