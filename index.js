/**
 * @format
 */

import './src/platform/polyfills';
import { AppRegistry } from 'react-native';
import App from './App';
import { name as appName } from './app.json';
import {
  handlePresenceTransition,
  PRESENCE_TRANSITION_TASK,
} from './src/onsite/presence/background';

AppRegistry.registerComponent(appName, () => App);
// A geofence transition with the app closed (Android): judged without any screen.
AppRegistry.registerHeadlessTask(
  PRESENCE_TRANSITION_TASK,
  () => handlePresenceTransition,
);
