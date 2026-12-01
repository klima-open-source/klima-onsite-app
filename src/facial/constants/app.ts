import { version } from '../../../package.json';

// La versión vive en package.json, android/app/build.gradle (versionName) y
// ios/Facial.xcodeproj (MARKETING_VERSION), actualizadas juntas en cada release.
// Se lee de package.json por ser la única accesible desde JS sin dependencia nativa.
export const APP_VERSION = version;
