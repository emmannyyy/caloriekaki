const fs = require('node:fs');
const path = require('node:path');
const {
  AndroidConfig,
  createRunOncePlugin,
  withAndroidManifest,
  withAndroidStyles,
  withAppBuildGradle,
  withDangerousMod,
  withGradleProperties,
  withSettingsGradle,
} = require('expo/config-plugins');

const BILLING_PERMISSION = 'com.android.vending.BILLING';
const AUTOLINKING_MARKER = '// otterly-android-billing-autolinking';

function isAndroidBillingEnabled() {
  return /^(1|true)$/i.test((process.env.EXPO_PUBLIC_ANDROID_BILLING || '').trim());
}

const BACKUP_RULES_NAME = 'otterly_backup_rules';
const DATA_EXTRACTION_RULES_NAME = 'otterly_data_extraction_rules';

const BACKUP_RULES_XML = `<?xml version="1.0" encoding="utf-8"?>
<full-backup-content>
  <exclude domain="file" path="physique_vault" />
  <exclude domain="file" path="physique_vault/" />
  <exclude domain="file" path="health-private" />
  <exclude domain="file" path="health-private/" />
  <exclude domain="file" path="health-private/workouts" />
  <exclude domain="file" path="health-private/workouts/" />
  <exclude domain="file" path="health-private/workouts/health-workouts.db" />
  <exclude domain="file" path="health-private/workouts/health-workouts.db-wal" />
  <exclude domain="file" path="health-private/workouts/health-workouts.db-shm" />
  <exclude domain="file" path="health-written.json" />
  <exclude domain="sharedpref" path="SecureStore" />
  <exclude domain="sharedpref" path="SecureStore.xml" />
</full-backup-content>
`;

const DATA_EXTRACTION_RULES_XML = `<?xml version="1.0" encoding="utf-8"?>
<data-extraction-rules>
  <cloud-backup>
    <exclude domain="file" path="physique_vault" />
    <exclude domain="file" path="physique_vault/" />
    <exclude domain="file" path="health-private" />
    <exclude domain="file" path="health-private/" />
    <exclude domain="file" path="health-private/workouts" />
    <exclude domain="file" path="health-private/workouts/" />
    <exclude domain="file" path="health-private/workouts/health-workouts.db" />
    <exclude domain="file" path="health-private/workouts/health-workouts.db-wal" />
    <exclude domain="file" path="health-private/workouts/health-workouts.db-shm" />
    <exclude domain="file" path="health-written.json" />
    <exclude domain="sharedpref" path="SecureStore" />
    <exclude domain="sharedpref" path="SecureStore.xml" />
  </cloud-backup>
  <device-transfer>
    <exclude domain="file" path="physique_vault" />
    <exclude domain="file" path="physique_vault/" />
    <exclude domain="file" path="health-private" />
    <exclude domain="file" path="health-private/" />
    <exclude domain="file" path="health-private/workouts" />
    <exclude domain="file" path="health-private/workouts/" />
    <exclude domain="file" path="health-private/workouts/health-workouts.db" />
    <exclude domain="file" path="health-private/workouts/health-workouts.db-wal" />
    <exclude domain="file" path="health-private/workouts/health-workouts.db-shm" />
    <exclude domain="file" path="health-written.json" />
    <exclude domain="sharedpref" path="SecureStore" />
    <exclude domain="sharedpref" path="SecureStore.xml" />
  </device-transfer>
</data-extraction-rules>
`;

const HEALTH_CONNECT_PACKAGE = 'com.google.android.apps.healthdata';
const RATIONALE_ACTION = 'androidx.health.ACTION_SHOW_PERMISSIONS_RATIONALE';
const VIEW_PERMISSION_USAGE_ALIAS = 'ViewPermissionUsageActivity';

function withBackupXml(config) {
  return withDangerousMod(config, [
    'android',
    async (modConfig) => {
      const xmlDir = path.join(
        modConfig.modRequest.platformProjectRoot,
        'app',
        'src',
        'main',
        'res',
        'xml',
      );
      fs.mkdirSync(xmlDir, { recursive: true });
      fs.writeFileSync(path.join(xmlDir, `${BACKUP_RULES_NAME}.xml`), BACKUP_RULES_XML, 'utf8');
      fs.writeFileSync(
        path.join(xmlDir, `${DATA_EXTRACTION_RULES_NAME}.xml`),
        DATA_EXTRACTION_RULES_XML,
        'utf8',
      );
      return modConfig;
    },
  ]);
}

function withOtterlyManifest(config) {
  return withAndroidManifest(config, (modConfig) => {
    const manifest = modConfig.modResults;
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(manifest);
    const mainActivity = AndroidConfig.Manifest.getMainActivityOrThrow(manifest);

    app.$['android:allowBackup'] = 'true';
    app.$['android:fullBackupContent'] = `@xml/${BACKUP_RULES_NAME}`;
    app.$['android:dataExtractionRules'] = `@xml/${DATA_EXTRACTION_RULES_NAME}`;

    // Query Health Connect provider package so getSdkStatus works on Android 11+.
    if (!Array.isArray(manifest.manifest.queries)) {
      manifest.manifest.queries = [];
    }
    const hasHealthQuery = manifest.manifest.queries.some((entry) =>
      (entry.package || []).some((pkg) => pkg.$?.['android:name'] === HEALTH_CONNECT_PACKAGE),
    );
    if (!hasHealthQuery) {
      manifest.manifest.queries.push({
        package: [{ $: { 'android:name': HEALTH_CONNECT_PACKAGE } }],
      });
    }

    // Ensure Android 13 Health Connect rationale intent filter exists once.
    if (!Array.isArray(mainActivity['intent-filter'])) {
      mainActivity['intent-filter'] = [];
    }
    const hasRationale = mainActivity['intent-filter'].some((filter) =>
      (filter.action || []).some((action) => action.$?.['android:name'] === RATIONALE_ACTION),
    );
    if (!hasRationale) {
      mainActivity['intent-filter'].push({
        action: [{ $: { 'android:name': RATIONALE_ACTION } }],
      });
    }

    // Ensure Android 14+ ViewPermissionUsageActivity alias exists once.
    if (!Array.isArray(app['activity-alias'])) {
      app['activity-alias'] = [];
    }
    const hasAlias = app['activity-alias'].some(
      (alias) => alias.$?.['android:name'] === VIEW_PERMISSION_USAGE_ALIAS,
    );
    if (!hasAlias) {
      app['activity-alias'].push({
        $: {
          'android:name': VIEW_PERMISSION_USAGE_ALIAS,
          'android:exported': 'true',
          'android:targetActivity': mainActivity.$['android:name'],
          'android:permission': 'android.permission.START_VIEW_PERMISSION_USAGE',
        },
        'intent-filter': [
          {
            action: [{ $: { 'android:name': 'android.intent.action.VIEW_PERMISSION_USAGE' } }],
            category: [{ $: { 'android:name': 'android.intent.category.HEALTH_PERMISSIONS' } }],
          },
        ],
      });
    }

    // Always strip background location; strip Play Billing unless EXPO_PUBLIC_ANDROID_BILLING is enabled.
    const billingEnabled = isAndroidBillingEnabled();
    const blocked = new Set(['android.permission.ACCESS_BACKGROUND_LOCATION']);
    if (!billingEnabled) blocked.add(BILLING_PERMISSION);

    if (!Array.isArray(manifest.manifest['uses-permission'])) {
      manifest.manifest['uses-permission'] = [];
    }
    manifest.manifest['uses-permission'] = manifest.manifest['uses-permission'].filter(
      (perm) => !blocked.has(perm.$?.['android:name']),
    );
    if (billingEnabled) {
      const hasBilling = manifest.manifest['uses-permission'].some(
        (perm) => perm.$?.['android:name'] === BILLING_PERMISSION,
      );
      if (!hasBilling) {
        manifest.manifest['uses-permission'].push({
          $: { 'android:name': BILLING_PERMISSION },
        });
      }
    }

    return modConfig;
  });
}

function withLightSystemBars(config) {
  return withAndroidStyles(config, (modConfig) => {
    const styles = modConfig.modResults;
    const appTheme = (styles.resources.style || []).find(
      (style) => style.$?.name === 'AppTheme',
    );
    if (appTheme) {
      if (!Array.isArray(appTheme.item)) appTheme.item = [];
      const setItem = (name, value) => {
        const existing = appTheme.item.find((item) => item.$?.name === name);
        if (existing) existing._ = value;
        else appTheme.item.push({ $: { name }, _: value });
      };
      setItem('android:windowLightStatusBar', 'true');
      setItem('android:windowLightNavigationBar', 'true');
      setItem('android:enforceNavigationBarContrast', 'false');
      setItem('colorAccent', '#E85D2A');
      setItem('colorControlActivated', '#E85D2A');
    }
    return modConfig;
  });
}

const SIGNING_LOAD_SNIPPET = `
def otterlySigningProps = new Properties()
def otterlySigningFile = rootProject.file("signing.properties")
if (otterlySigningFile.exists()) {
    otterlySigningFile.withInputStream { otterlySigningProps.load(it) }
}
def otterlyVersionCode = project.hasProperty("playVersionCode") ? project.property("playVersionCode").toString().toInteger() : 1
def otterlyVersionName = project.hasProperty("playVersionName") ? project.property("playVersionName").toString() : "1.0.0"
`;

const RELEASE_SIGNING_SNIPPET = `        release {
            if (otterlySigningFile.exists()) {
                storeFile file(otterlySigningProps['storeFile'])
                storePassword otterlySigningProps['storePassword']
                keyAlias otterlySigningProps['keyAlias']
                keyPassword otterlySigningProps['keyPassword']
            }
        }
`;

function withPlaySigningAndVersioning(config) {
  return withAppBuildGradle(config, (modConfig) => {
    let contents = modConfig.modResults.contents;

    if (!contents.includes('otterlySigningProps')) {
      contents = contents.replace(
        /\nandroid\s*\{/,
        `${SIGNING_LOAD_SNIPPET}\nandroid {`,
      );
    }

    contents = contents.replace(
      /versionCode\s+\d+/,
      'versionCode otterlyVersionCode',
    );
    contents = contents.replace(
      /versionName\s+"[^"]*"/,
      'versionName otterlyVersionName',
    );

    if (!contents.includes("otterlySigningProps['storeFile']")) {
      contents = contents.replace(
        /(signingConfigs\s*\{\s*\n\s*debug\s*\{[\s\S]*?\n\s*\})/,
        `$1\n${RELEASE_SIGNING_SNIPPET}`,
      );
    }

    // Wire release buildType to use release signingConfig only when signing.properties exists.
    contents = contents.replace(
      /(buildTypes\s*\{[\s\S]*?release\s*\{[\s\S]*?)signingConfig\s+signingConfigs\.debug/,
      `$1if (otterlySigningFile.exists()) {\n                signingConfig signingConfigs.release\n            }`,
    );

    modConfig.modResults.contents = contents;
    return modConfig;
  });
}

function withOtterlyGradleProperties(config) {
  return withGradleProperties(config, (modConfig) => {
    const props = modConfig.modResults;
    const setProp = (key, value) => {
      const existing = props.find((item) => item.type === 'property' && item.key === key);
      if (existing) existing.value = value;
      else props.push({ type: 'property', key, value });
    };
    setProp('android.suppressUnsupportedCompileSdk', '37');
    setProp('newArchEnabled', 'true');
    setProp('hermesEnabled', 'true');
    return modConfig;
  });
}

function withOtterlySettingsGradle(config) {
  return withSettingsGradle(config, (modConfig) => {
    let contents = modConfig.modResults.contents;
    // Remove any previously injected block so re-running prebuild toggles cleanly.
    contents = contents.replace(
      new RegExp(`\\n?\\s*${AUTOLINKING_MARKER.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\n[^\\n]*\\n`, 'g'),
      '\n',
    );
    if (!isAndroidBillingEnabled()) {
      const excludeLine = `${AUTOLINKING_MARKER}\nexpoAutolinking.exclude = (expoAutolinking.exclude ?: []) + ['expo-iap']\n`;
      if (contents.includes('expoAutolinking.useExpoModules()')) {
        contents = contents.replace(
          'expoAutolinking.useExpoModules()',
          `${excludeLine}expoAutolinking.useExpoModules()`,
        );
      } else if (contents.includes('useExpoModules()')) {
        contents = contents.replace('useExpoModules()', `${excludeLine}useExpoModules()`);
      }
    }
    modConfig.modResults.contents = contents;
    return modConfig;
  });
}

function withOtterlyAndroid(config) {
  config = withBackupXml(config);
  config = withOtterlyManifest(config);
  config = withLightSystemBars(config);
  config = withPlaySigningAndVersioning(config);
  config = withOtterlyGradleProperties(config);
  config = withOtterlySettingsGradle(config);
  return config;
}

module.exports = createRunOncePlugin(withOtterlyAndroid, 'with-otterly-android', '1.0.0');
module.exports.isAndroidBillingEnabled = isAndroidBillingEnabled;
