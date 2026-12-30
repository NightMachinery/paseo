// YPaseo fork: see YPASEO.md. Keeps the reader's voice out of Android's cloud backup. The recordings
// could also grow beyond the 25 MB an app may have there, and then nothing of it is backed up.
const fs = require("node:fs");
const path = require("node:path");
const { withAndroidManifest, withDangerousMod } = require("expo/config-plugins");

/** Folders below the app's files: src/ypaseo/speech/said-store.ts and src/dictation/recordings. */
const FOLDERS = ["ypaseo-said", "dictation-recordings"];

const excludes = FOLDERS.map((folder) => `<exclude domain="file" path="${folder}/" />`).join("\n");
const FILES = {
  // Android 12 and later. A direct move to another phone still takes everything.
  "data_extraction_rules.xml": `<?xml version="1.0" encoding="utf-8"?>
<data-extraction-rules>
<cloud-backup>
${excludes}
</cloud-backup>
</data-extraction-rules>
`,
  "backup_rules.xml": `<?xml version="1.0" encoding="utf-8"?>
<full-backup-content>
${excludes}
</full-backup-content>
`,
};

function withAndroidBackupRules(config) {
  const withFiles = withDangerousMod(config, [
    "android",
    (modConfig) => {
      const folder = path.join(modConfig.modRequest.platformProjectRoot, "app/src/main/res/xml");
      fs.mkdirSync(folder, { recursive: true });
      for (const [name, content] of Object.entries(FILES)) {
        fs.writeFileSync(path.join(folder, name), content);
      }
      return modConfig;
    },
  ]);
  return withAndroidManifest(withFiles, (modConfig) => {
    const application = modConfig.modResults.manifest.application?.[0];
    if (!application) throw new Error("Could not set backup rules without an application entry");
    application.$["android:dataExtractionRules"] = "@xml/data_extraction_rules";
    application.$["android:fullBackupContent"] = "@xml/backup_rules";
    return modConfig;
  });
}

module.exports = withAndroidBackupRules;
