const { withProjectBuildGradle } = require('expo/config-plugins');

const MARKER = '// One NDK for every module';

/**
 * expo-sqlite names no NDK version, so Gradle falls back to its own default and
 * downloads a second one (2.4 GB) next to the one React Native uses. This gives
 * every library module the project's.
 */
module.exports = (config) =>
  withProjectBuildGradle(config, (gradle) => {
    if (!gradle.modResults.contents.includes(MARKER)) {
      gradle.modResults.contents += `
${MARKER} (plugins/withSharedNdk.js).
subprojects {
  plugins.withId('com.android.library') {
    android.ndkVersion = rootProject.ext.ndkVersion
  }
}
`;
    }
    return gradle;
  });
