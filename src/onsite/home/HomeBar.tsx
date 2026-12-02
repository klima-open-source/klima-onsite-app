/**
 * The attendance's floating pill at the bottom of a home: the bell «Avisos»
 * (with the count of requests resolved since the person last opened it) and the
 * person «Mi registro» (which holds «Mi cuenta», «Qué registra la app» and the
 * numbers). Nothing on it is sample data.
 */
import React from 'react';
import { FloatingBar } from '../../ui/FloatingBar';
import type { MyBlocker } from '~/features/reports/types';
import { LOOK_ICONS } from '../look/icons';
import { REQUESTS_TEXTS } from '../notices/texts';
import { CASA_TEXTS } from './texts';

export function HomeBar(props: {
  /** The requests resolved since the person last opened «Avisos»: its count. */
  resolved: readonly MyBlocker[];
  disabled: boolean;
  onOpenAvisos: () => void;
  onOpenRecord: () => void;
}): React.JSX.Element {
  const { resolved, disabled } = props;
  return (
    <FloatingBar
      items={[
        {
          key: 'avisos',
          label: CASA_TEXTS.avisosTitle,
          icon: LOOK_ICONS.bell,
          badge:
            resolved.length > 0
              ? {
                  count: resolved.length,
                  label: REQUESTS_TEXTS.newCount(resolved.length),
                }
              : undefined,
          disabled,
          onPress: props.onOpenAvisos,
        },
        {
          key: 'record',
          label: CASA_TEXTS.recordTitle,
          icon: LOOK_ICONS.person,
          disabled,
          onPress: props.onOpenRecord,
        },
      ]}
    />
  );
}
