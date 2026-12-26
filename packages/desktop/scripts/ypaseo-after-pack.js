// YPaseo fork: see YPASEO.md (packaging). Upstream's afterPack, and what differs in YPaseo.app. It
// runs before the app is signed.
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const afterPack = require("./after-pack.js").default;

const VERSION_FILE = path.join(__dirname, "../../protocol/src/ypaseo/version.ts");

function replaceIn(file, from, to) {
  const text = fs.readFileSync(file, "utf8");
  if (!text.includes(from)) throw new Error(`${file} does not contain "${from}"`);
  fs.writeFileSync(file, text.replaceAll(from, to));
}

exports.default = async function ypaseoAfterPack(context) {
  await afterPack(context);
  if (context.electronPlatformName !== "darwin") return;
  const name = context.packager.appInfo.productFilename;
  const contents = path.join(context.appOutDir, `${name}.app`, "Contents");
  // The bundled `paseo` command starts through the helper app, which is named after the product.
  replaceIn(path.join(contents, "Resources/bin/paseo"), "/Paseo Helper", `/${name} Helper`);
  const yVersion = /Y_VERSION = (\d+)/.exec(fs.readFileSync(VERSION_FILE, "utf8"))[1];
  const plist = path.join(contents, "Info.plist");
  execFileSync("/usr/bin/plutil", ["-replace", "YPaseoVersion", "-integer", yVersion, plist]);
};
