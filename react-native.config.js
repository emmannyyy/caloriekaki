const androidBillingEnabled = /^(1|true)$/i.test(
  (process.env.EXPO_PUBLIC_ANDROID_BILLING || '').trim(),
);

module.exports = {
  dependencies: {
    '@maplibre/maplibre-react-native': { platforms: { ios: null } },
    'react-native-health-connect': { platforms: { ios: null } },
    '@kingstinct/react-native-healthkit': { platforms: { android: null } },
    'expo-maps': { platforms: { android: null } },
    ...(androidBillingEnabled ? {} : { 'expo-iap': { platforms: { android: null } } }),
  },
};
