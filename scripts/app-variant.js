// With APP_VARIANT=test, an app builds as a separate test app: its own name, package and link scheme,
// so it installs next to the store app on one phone, and it may use plain http to reach an API running
// on a laptop on the same Wi-Fi. Without APP_VARIANT the config from app.json is used as it is.
const { withAndroidManifest } = require('expo/config-plugins');

const withCleartextTraffic = (config) =>
  withAndroidManifest(config, (mod) => {
    mod.modResults.manifest.application[0].$['android:usesCleartextTraffic'] = 'true';
    return mod;
  });

module.exports = ({ config }) => {
  if (process.env.APP_VARIANT !== 'test') return config;
  return withCleartextTraffic({
    ...config,
    name: `${config.name} Test`,
    // The API sends the payment page back to mealmate-test:// outside production (see isAllowedReturnUrl).
    scheme: `${config.scheme}-test`,
    ios: { ...config.ios, bundleIdentifier: `${config.ios.bundleIdentifier}.test` },
    android: { ...config.android, package: `${config.android.package}.test` },
  });
};
