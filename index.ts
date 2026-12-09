import 'react-native-gesture-handler';
import './app/lib/rnCompatPolyfills';
import { registerRootComponent } from 'expo';
import { LogBox } from 'react-native';

/** Dependency still uses core SafeAreaView; substring match covers RN / Expo wording changes */
LogBox.ignoreLogs([/SafeAreaView has been deprecated/i]);

import App from './App';

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
registerRootComponent(App);
