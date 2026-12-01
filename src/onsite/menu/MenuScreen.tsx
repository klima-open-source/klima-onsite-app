import React from 'react';
import { StyleSheet, View } from 'react-native';
import { MenuRow, MenuRowRole } from '../../ui/MenuRow';
import { SESSION_TEXTS } from '../home/texts';
import { MenuDestination, MenuEntry } from './menu';
import type { MenuItem } from './menu';

const ICONS: Record<MenuEntry, string> = {
  [MenuEntry.MY_ATTENDANCE]: 'log-in',
  [MenuEntry.OTHER_ATTENDANCE]: 'user-check',
  [MenuEntry.NOTICES]: 'message-square',
  [MenuEntry.RANKING]: 'award',
  [MenuEntry.BOARD]: 'grid',
  [MenuEntry.SEND_NOTICES]: 'send',
  [MenuEntry.SIGN_OUT]: 'log-out',
};

const styles = StyleSheet.create({ list: { alignSelf: 'stretch' } });

/**
 * The rows of the menu, as a list: the bottom sheet (☰) shows it over the
 * role's home, and a role whose home is the menu itself shows it as the screen.
 * Signing out can take up to ~16 s: its row says so, and every row refuses
 * the press until it ends (the session is about to go).
 */
export function MenuScreen(props: {
  items: readonly MenuItem[];
  signingOut: boolean;
  onSelect: (item: MenuItem) => void;
}): React.JSX.Element {
  return (
    <View style={styles.list}>
      {props.items.map(item => {
        const isSignOut = item.entry === MenuEntry.SIGN_OUT;
        return (
          <MenuRow
            key={item.entry}
            icon={ICONS[item.entry]}
            label={
              isSignOut && props.signingOut
                ? SESSION_TEXTS.signingOut
                : item.title
            }
            detail={
              item.destination === MenuDestination.ACTION
                ? undefined
                : item.detail ?? undefined
            }
            trailing={
              isSignOut && !props.signingOut && item.detail
                ? item.detail
                : undefined
            }
            role={MenuRowRole.BUTTON}
            disabled={props.signingOut}
            onPress={() => props.onSelect(item)}
          />
        );
      })}
    </View>
  );
}
