/**
 * Whether the phone has a network, from NetInfo (spec §5.6). Only a phone
 * that says "no network" stops the outbox from trying; when it cannot tell,
 * the app tries, as the web does with `navigator.onLine`. NetInfo is set up
 * on first use, never when the app loads, and never to ping a server of its
 * own: the app makes no request it was not asked to make.
 */
import NetInfo from '@react-native-community/netinfo';

let configured = false;

function netInfo(): typeof NetInfo {
  if (!configured) {
    NetInfo.configure({ reachabilityShouldRun: () => false });
    configured = true;
  }
  return NetInfo;
}

/** False only when the phone says it has no network; null when it cannot tell. */
export async function isConnected(): Promise<boolean | null> {
  try {
    return (await netInfo().fetch()).isConnected;
  } catch {
    return null;
  }
}

/** Calls `onRegained` each time the phone goes from no network to a network. Returns the unsubscribe. */
export function onConnectivityRegained(onRegained: () => void): () => void {
  let last: boolean | null | undefined;
  return netInfo().addEventListener(state => {
    const before = last;
    last = state.isConnected;
    if (before === false && state.isConnected !== false) onRegained();
  });
}
