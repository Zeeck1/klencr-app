const appJson = require('./app.json');
const admobTestIds = require('./app/constants/admobTestIds.js');

const LAUNCH_BACKGROUND = '#1A1A2E';
const LAUNCH_LOGO = './assets/images/Flip-logo.png';

function iosUrlSchemeFromClientId(iosClientId) {
  const prefix = iosClientId.replace(/\.apps\.googleusercontent\.com$/i, '');
  return `com.googleusercontent.apps.${prefix}`;
}

const plugins = [...(appJson.expo.plugins ?? [])];
const iosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID?.trim();
const webClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID?.trim();

if (
  webClientId &&
  !plugins.some((entry) => Array.isArray(entry) && entry[0] === '@react-native-google-signin/google-signin')
) {
  const pluginOptions = iosClientId
    ? { iosUrlScheme: iosUrlSchemeFromClientId(iosClientId) }
    : { iosUrlScheme: 'com.googleusercontent.apps.placeholder' };

  plugins.push(['@react-native-google-signin/google-signin', pluginOptions]);
}

if (!plugins.some((entry) => Array.isArray(entry) && entry[0] === 'expo-splash-screen')) {
  plugins.push([
    'expo-splash-screen',
    {
      image: LAUNCH_LOGO,
      imageWidth: 220,
      resizeMode: 'contain',
      backgroundColor: LAUNCH_BACKGROUND,
    },
  ]);
}

if (!plugins.some((entry) => Array.isArray(entry) && entry[0] === 'expo-speech-recognition')) {
  plugins.push([
    'expo-speech-recognition',
    {
      microphonePermission: 'Allow klencr to use the microphone for voice input.',
      speechRecognitionPermission: 'Allow klencr to transcribe your speech into text.',
    },
  ]);
}

if (!plugins.some((entry) => Array.isArray(entry) && entry[0] === 'expo-notifications')) {
  plugins.push([
    'expo-notifications',
    {
      icon: './assets/icon.png',
      color: '#6C5CE7',
      defaultChannel: 'default',
    },
  ]);
}

if (!plugins.some((entry) => Array.isArray(entry) && entry[0] === 'react-native-google-mobile-ads')) {
  plugins.push([
    'react-native-google-mobile-ads',
    {
      androidAppId: admobTestIds.ANDROID_APP_ID,
      iosAppId: admobTestIds.IOS_APP_ID,
    },
  ]);
}

// AppCheckCore (via Google Sign-In / AdMob) needs modular headers on its Obj-C deps in static CocoaPods builds.
if (!plugins.some((entry) => Array.isArray(entry) && entry[0] === 'expo-build-properties')) {
  plugins.push([
    'expo-build-properties',
    {
      ios: {
        extraPods: [
          { name: 'GoogleUtilities/Environment', modular_headers: true },
          { name: 'GoogleUtilities/UserDefaults', modular_headers: true },
          { name: 'RecaptchaInterop', modular_headers: true },
        ],
      },
    },
  ]);
}

module.exports = {
  expo: {
    ...appJson.expo,
    splash: {
      ...(appJson.expo.splash ?? {}),
      image: LAUNCH_LOGO,
      resizeMode: 'contain',
      backgroundColor: LAUNCH_BACKGROUND,
    },
    ios: {
      ...(appJson.expo.ios ?? {}),
      infoPlist: {
        ...(appJson.expo.ios?.infoPlist ?? {}),
        UIBackgroundModes: ['remote-notification'],
        NSMicrophoneUsageDescription:
          'Allow klencr to use the microphone for voice input in AI Studio.',
        NSSpeechRecognitionUsageDescription:
          'Allow klencr to transcribe your speech into text in AI Studio.',
      },
    },
    plugins,
  },
};
