// babel.config.js — required for Reanimated 4 / react-native-worklets.
//
// Reanimated 4 moved its Babel plugin out of react-native-reanimated and into
// react-native-worklets (`react-native-worklets/plugin`). babel-preset-expo
// (SDK 58) auto-includes it when react-native-worklets is installed, but ONLY
// if a babel config exists for Expo to extend. Without this file the worklet
// plugin may not be applied, and worklet functions (gesture callbacks,
// useAnimatedStyle, displayValueAt with 'worklet';) never get compiled for the
// UI thread — which crashes on first render/touch of any dial.
//
// See: https://docs.swmansion.com/react-native-reanimated/docs/guides/troubleshooting
module.exports = function (api) {
  api.cache(true);
  return {
    presets: ['babel-preset-expo'],
  };
};
