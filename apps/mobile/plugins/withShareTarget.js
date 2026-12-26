const { AndroidConfig, withAndroidManifest, withMainActivity } = require('expo/config-plugins');

const TYPES = ['application/pdf', 'image/*'];
const SEND = 'android.intent.action.SEND';
const ON_CREATE = '    super.onCreate(null)\n';
const ON_NEW_INTENT = '    setIntent(intent)\n    super.onNewIntent(intent)\n';
const BEFORE = '  /**\n   * Returns the name of the main component';

/**
 * Puts the app in Android's share sheet for a PDF or a photo. What is shared
 * arrives as a link, `vehiclevault://shared?uri=…`, so that it goes the way the
 * widget's link does. Android lets this activity read the file while it is open.
 * It adds to the `onNewIntent` of withLinkOnRestart, so app.json lists it before that
 * one: Expo runs the last plugin first.
 */
module.exports = (config) =>
  withMainActivity(
    withAndroidManifest(config, (manifest) => {
      const activity = AndroidConfig.Manifest.getMainActivityOrThrow(manifest.modResults);
      const filters = (activity['intent-filter'] ??= []);
      const isThere = filters.some(({ action }) =>
        action?.some(({ $ }) => $['android:name'] === SEND),
      );
      if (!isThere) {
        filters.push({
          action: [{ $: { 'android:name': SEND } }],
          category: [{ $: { 'android:name': 'android.intent.category.DEFAULT' } }],
          data: TYPES.map((type) => ({ $: { 'android:mimeType': type } })),
        });
      }
      return manifest;
    }),
    (activity) => {
      const { contents } = activity.modResults;
      if (contents.includes('fun asLink')) return activity;
      if (![ON_CREATE, ON_NEW_INTENT, BEFORE].every((part) => contents.includes(part))) {
        throw new Error('withShareTarget: MainActivity has changed. Update the plugin.');
      }
      activity.modResults.contents = contents
        .replace(
          'import android.content.Intent\n',
          'import android.content.Intent\nimport android.net.Uri\nimport android.provider.OpenableColumns\n',
        )
        .replace(
          ON_CREATE,
          `    setIntent(asLink(intent, savedInstanceState != null))\n${ON_CREATE}`,
        )
        .replace(
          ON_NEW_INTENT,
          '    val link = asLink(intent, false)\n    setIntent(link)\n    super.onNewIntent(link)\n',
        )
        .replace(
          BEFORE,
          `  // plugins/withShareTarget.js
  private fun asLink(intent: Intent, isRestored: Boolean): Intent {
    if (intent.action != Intent.ACTION_SEND) return intent
    // Reopened from the recent apps, or brought back after Android stopped it. Either
    // hands over the first file once more.
    if (isRestored || (intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) {
      return Intent(Intent.ACTION_MAIN)
    }
    @Suppress("DEPRECATION")
    val file = intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM) ?: return intent
    val name = try {
      contentResolver.query(file, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
        if (it.moveToFirst()) it.getString(0) else null
      }
    } catch (error: Exception) {
      null
    }
    val type = try {
      contentResolver.getType(file)
    } catch (error: Exception) {
      null
    }
    val link = Uri.Builder().scheme("vehiclevault").authority("shared")
      .appendQueryParameter("uri", file.toString())
      .appendQueryParameter("name", name ?: "")
      .appendQueryParameter("type", type ?: intent.type ?: "")
      .build()
    // Kept as the same intent, which is what carries the leave to read the file.
    return intent.setAction(Intent.ACTION_VIEW).setDataAndType(link, null)
  }

${BEFORE}`,
        );
      return activity;
    },
  );
