/**
 * The top of a home, in the attendance's light look: the round avatar with the
 * person's initials, the logo and the role; under it the place pill («0054 ·
 * Magangué Occidente», it opens nothing so it has no chevron) and, as a small
 * caption, the report of the moment (or what the recorder is doing).
 */
import React from 'react';
import { StyleSheet, View } from 'react-native';
import type { User } from '~/types/user';
import { HomeHeader } from '../../ui/HomeHeader';
import { JText } from '../../ui/JText';
import { PlacePill } from '../../ui/PlacePill';
import {
  JORNADA_COLORS,
  JORNADA_SPACE,
  SCREEN_GUTTER,
  TextRole,
  TextTone,
} from '../../ui/tokens';
import { LOOK_ICONS } from '../look/icons';
import { personInitials, projectLabel, roleLabel } from './casa';
import type { HomeProject } from './my-project';

const styles = StyleSheet.create({
  top: {
    backgroundColor: JORNADA_COLORS.fondo,
    paddingHorizontal: SCREEN_GUTTER,
    paddingBottom: JORNADA_SPACE.sm,
  },
  caption: { marginTop: JORNADA_SPACE.sm },
});

export function HomeTop(props: {
  user: User;
  project: HomeProject;
  /** The report's window («Reporte del mediodía») or what the recorder is doing. */
  caption: string;
}): React.JSX.Element {
  const { user } = props;
  return (
    <>
      <HomeHeader
        initials={personInitials(user)}
        name={user.name ?? null}
        role={roleLabel(user.role)}
        logo={LOOK_ICONS.logo}
      />
      <View style={styles.top}>
        <PlacePill
          label={projectLabel(props.project)}
          icon={LOOK_ICONS.place}
        />
        <View style={styles.caption}>
          <JText role={TextRole.BODY} tone={TextTone.SOFT}>
            {props.caption}
          </JText>
        </View>
      </View>
    </>
  );
}
