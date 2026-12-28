const {
  AndroidConfig,
  withAndroidManifest,
  withDangerousMod,
  withStringsXml,
} = require('expo/config-plugins');
const { mkdirSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');

const META = 'android.app.shortcuts';

const shortcuts = (packageName) => `<?xml version="1.0" encoding="utf-8"?>
<shortcuts xmlns:android="http://schemas.android.com/apk/res/android">
  <shortcut
    android:shortcutId="show_papers"
    android:enabled="true"
    android:icon="@drawable/shortcut_papers"
    android:shortcutShortLabel="@string/shortcut_show_papers">
    <intent
      android:action="android.intent.action.VIEW"
      android:targetPackage="${packageName}"
      android:targetClass="${packageName}.MainActivity"
      android:data="vehiclevault://show-papers" />
  </shortcut>
</shortcuts>
`;

/** The page of components/Icon.tsx on the app's teal, inside the circle launchers cut out. */
const ICON = `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
  android:width="48dp" android:height="48dp"
  android:viewportWidth="48" android:viewportHeight="48">
  <path android:fillColor="#0E5C63" android:pathData="M24 0a24 24 0 1 0 0 48a24 24 0 1 0 0-48" />
  <group android:translateX="12" android:translateY="12">
    <path android:strokeColor="#FFFFFF" android:strokeWidth="1.75"
      android:strokeLineCap="round" android:strokeLineJoin="round"
      android:pathData="M14 3v5h5M7 3h7l5 5v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1M9 13h6M9 17h6" />
  </group>
</vector>
`;

/** "Show papers" on a long press of the app's icon. It opens a link, as the widget does. */
module.exports = (config) => {
  config = withStringsXml(config, (strings) => {
    strings.modResults = AndroidConfig.Strings.setStringItem(
      [{ $: { name: 'shortcut_show_papers' }, _: 'Show papers' }],
      strings.modResults,
    );
    return strings;
  });
  config = withAndroidManifest(config, (manifest) => {
    const activity = AndroidConfig.Manifest.getMainActivityOrThrow(manifest.modResults);
    const data = (activity['meta-data'] ??= []);
    if (!data.some(({ $ }) => $['android:name'] === META)) {
      data.push({ $: { 'android:name': META, 'android:resource': '@xml/shortcuts' } });
    }
    return manifest;
  });
  return withDangerousMod(config, [
    'android',
    (mod) => {
      const res = join(mod.modRequest.platformProjectRoot, 'app/src/main/res');
      for (const [folder, name, contents] of [
        ['xml', 'shortcuts.xml', shortcuts(mod.android.package)],
        ['drawable', 'shortcut_papers.xml', ICON],
      ]) {
        mkdirSync(join(res, folder), { recursive: true });
        writeFileSync(join(res, folder, name), contents);
      }
      return mod;
    },
  ]);
};
