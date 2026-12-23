const { withMainActivity } = require('expo/config-plugins');

const BEFORE = '  /**\n   * Returns the name of the main component';

/**
 * Android often stops the app's process but keeps its screen. A tap on the
 * widget then starts the process again and hands over the link before any
 * JavaScript is listening, so React Native drops it and the app opens on the
 * wrong screen. Making it the activity's intent lets `Linking.getInitialURL()`
 * find it once the app is ready.
 */
module.exports = (config) =>
  withMainActivity(config, (activity) => {
    const { contents } = activity.modResults;
    if (contents.includes('fun onNewIntent')) return activity;
    if (!contents.includes(BEFORE)) {
      throw new Error('withLinkOnRestart: MainActivity has changed. Update the plugin.');
    }
    activity.modResults.contents = contents
      .replace(
        'import android.os.Build\n',
        'import android.content.Intent\nimport android.os.Build\n',
      )
      .replace(
        BEFORE,
        `  // plugins/withLinkOnRestart.js
  override fun onNewIntent(intent: Intent) {
    setIntent(intent)
    super.onNewIntent(intent)
  }

${BEFORE}`,
      );
    return activity;
  });
