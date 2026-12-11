const productionProject = 'siouxfallscoc-hub-app';
const productionHost = 'app.siouxfallschurchofchrist.org';

module.exports = ({ config }) => {
  if (process.env.HUB_BUILD_VARIANT === 'beta') {
    const required = [
      'EXPO_PUBLIC_HUB_ORIGIN',
      'EXPO_PUBLIC_FIREBASE_API_KEY',
      'EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN',
      'EXPO_PUBLIC_FIREBASE_PROJECT_ID',
      'EXPO_PUBLIC_FIREBASE_APP_ID',
    ];
    const missing = required.filter(name => !process.env[name]?.trim());
    if (missing.length) throw new Error(`Beta connection is incomplete. Set ${missing.join(', ')}.`);

    const hub = new URL(process.env.EXPO_PUBLIC_HUB_ORIGIN);
    if (hub.protocol !== 'https:' || hub.pathname !== '/' || hub.username || hub.password || hub.search || hub.hash) {
      throw new Error('Use an HTTPS origin for the beta Hub server.');
    }
    const project = process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID.trim().toLowerCase();
    const authDomain = process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN.trim().toLowerCase();
    if (hub.hostname === productionHost || project === productionProject || authDomain.startsWith(productionProject + '.')) {
      throw new Error('Use the isolated Firebase project and Hub origin for the beta.');
    }
  }

  return {
    ...config,
    plugins: [...(config.plugins ?? []), ['expo-image-picker', {
      photosPermission: 'Allow The Church Commons to select a family photo for the church directory.',
      cameraPermission: false,
      microphonePermission: false,
    }]],
    ios: { ...config.ios, bundleIdentifier: 'org.siouxfallschurchofchrist.hub' },
    android: {
      ...config.android,
      package: 'org.thechurchcommons.hub',
      googleServicesFile: process.env.GOOGLE_SERVICES_JSON || config.android?.googleServicesFile,
    },
  };
};
