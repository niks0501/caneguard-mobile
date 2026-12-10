const { validateQaEnvironment } = require('./scripts/qa-env');
const { VALIDATION_API, PAIRED_API, VALIDATION_PACKAGE, VALIDATION_SCHEME, VALIDATION_SLUG } = require('./scripts/android-validation-identity');

const AUTH_LINK_SCHEME = 'caneguardmobile';
const AUTH_LINK_PATHS = ['/reset-password', '/verify-email'];

function readAuthLinkHost() {
  const value = process.env.EXPO_PUBLIC_AUTH_LINK_HOST?.trim();
  if (!value) {
    return null;
  }
  if (
    value.includes('://') ||
    value.includes('/') ||
    value.includes(':') ||
    value.includes(' ') ||
    value === 'localhost' ||
    /^127(?:\.\d{1,3}){3}$/.test(value)
  ) {
    throw new Error(
      'EXPO_PUBLIC_AUTH_LINK_HOST must be a public hostname without a scheme, port, or path.',
    );
  }
  return value.toLowerCase();
}

/**
 * Crash reporting uploads source maps and native symbols from release builds.
 * The Sentry Expo plugin is only added when the build environment supplies the
 * project coordinates and an auth token, so builds without Sentry credentials
 * are unchanged and no secret is ever committed. The token itself is not
 * written into the plugin config: the tooling reads SENTRY_AUTH_TOKEN directly.
 */
function readSentryExpoPluginConfig() {
  const organization = process.env.SENTRY_ORG?.trim();
  const project = process.env.SENTRY_PROJECT?.trim();
  const authToken = process.env.SENTRY_AUTH_TOKEN?.trim();
  if (!organization || !project || !authToken) {
    return null;
  }

  const url = process.env.SENTRY_URL?.trim();
  return {
    organization,
    project,
    ...(url ? { url } : {}),
  };
}

/**
 * Firebase (FCM) client config for Android push. EAS supplies it as a file
 * variable: GOOGLE_SERVICES_JSON holds the path of a file written for the
 * build, never the file contents. It is optional so local development, CI and
 * builds whose EAS environment has no such variable keep working unchanged
 * (push token registration then simply has no FCM config). The value is never
 * echoed, so a misconfigured variable cannot leak credentials into logs.
 */
function readGoogleServicesFile() {
  const value = process.env.GOOGLE_SERVICES_JSON?.trim();
  if (!value) {
    return undefined;
  }
  if (value.startsWith('{')) {
    throw new Error(
      'GOOGLE_SERVICES_JSON must be an EAS file variable (a path to google-services.json), not inline JSON.',
    );
  }
  return value;
}

/**
 * The deployment environment that crash reports are tagged with. Build
 * profiles name it through EAS_BUILD_PROFILE; `eas update` has no build
 * profile, so the update workflow names it through EXPO_PUBLIC_APP_ENVIRONMENT.
 */
function readAppEnvironment() {
  return (
    process.env.EAS_BUILD_PROFILE?.trim() ||
    process.env.EXPO_PUBLIC_APP_ENVIRONMENT?.trim() ||
    'development'
  );
}

module.exports = ({ config }) => {
  const isValidation = process.env.CANEGUARD_ANDROID_VALIDATION === '1';
  if (isValidation) {
    if (process.env.EAS_BUILD || process.env.EAS_BUILD_PROFILE || process.env.EAS_UPDATE ||
        process.env.NODE_ENV === 'production' || process.env.EXPO_PUBLIC_QA_MODE === 'true') {
      throw new Error('The Android validation variant is restricted to local debug builds.');
    }
    const expectedApi = process.env.CANEGUARD_ANDROID_PAIRED_VALIDATION === '1' ? PAIRED_API : VALIDATION_API;
    if (process.env.EXPO_NO_DOTENV !== '1' || process.env.EXPO_PUBLIC_API_BASE_URL !== expectedApi) {
      throw new Error('Use the Android validation launcher to set the local API and disable dotenv.');
    }
    const { eas: _eas, ...extra } = config.extra ?? {};
    const { googleServicesFile: _googleServicesFile, ...android } = config.android ?? {};
    const { ios: _ios, web: _web, ...base } = config;
    return {
      ...base,
      platforms: ['android'],
      name: 'CaneGuard Validation',
      slug: VALIDATION_SLUG,
      scheme: VALIDATION_SCHEME,
      updates: { enabled: false },
      extra: { ...extra, appEnvironment: 'development' },
      android: { ...android, package: VALIDATION_PACKAGE, intentFilters: [] },
    };
  }
  const isQa =
    process.env.EXPO_PUBLIC_QA_MODE === 'true' ||
    process.env.EAS_BUILD_PROFILE === 'qa';
  const easBuildProfile = process.env.EAS_BUILD_PROFILE;
  const isReleaseBuild =
    easBuildProfile === 'preview' ||
    easBuildProfile === 'qa' ||
    easBuildProfile === 'production' ||
    process.env.NODE_ENV === 'production';
  const authLinkHost = readAuthLinkHost();
  const sentryPluginConfig = readSentryExpoPluginConfig();
  const appEnvironment = readAppEnvironment();
  const googleServicesFile = readGoogleServicesFile();
  if (easBuildProfile === 'production' && !sentryPluginConfig) {
    throw new Error(
      'Production builds require SENTRY_ORG, SENTRY_PROJECT, and SENTRY_AUTH_TOKEN so source maps and native symbols are uploaded.',
    );
  }
  const plugins = [...(config.plugins ?? [])];
  if (sentryPluginConfig) {
    plugins.push(['@sentry/react-native/expo', sentryPluginConfig]);
  }

  if (isQa) {
    validateQaEnvironment(process.env, {
      localEnvFilePath: '.env.qa.local',
    });
  }

  const nextConfig = {
    ...config,
    // Custom schemes are deliberately debug-only. Release recovery links must
    // use verified HTTPS App Links so another app cannot claim the token.
    scheme: isReleaseBuild ? undefined : AUTH_LINK_SCHEME,
    plugins,
    extra: { ...config.extra, appEnvironment },
    android: {
      ...config.android,
      ...(googleServicesFile ? { googleServicesFile } : {}),
      intentFilters: authLinkHost
        ? [
            {
              action: 'VIEW',
              autoVerify: true,
              category: ['BROWSABLE', 'DEFAULT'],
              data: AUTH_LINK_PATHS.map((pathPrefix) => ({
                host: authLinkHost,
                pathPrefix,
                scheme: 'https',
              })),
            },
          ]
        : [],
    },
  };

  // A production config without a host intentionally has no auth deep-link
  // handler. The HTTPS link stays in the browser until the Web/API contract
  // supplies a host and assetlinks.json; no unverified token interception is
  // accepted as a fallback.
  return nextConfig;
};
