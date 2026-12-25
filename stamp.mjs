// Marks every script and style link with a version made from the files themselves.
// Browsers keep old files for a while; a new version makes them fetch all the new
// ones together. Run `node stamp.mjs` after changing index.html, style.css or js/.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";

const at = (f) => new URL(f, import.meta.url);
const files = ["index.html", "style.css", ...readdirSync(at("js/")).filter((f) => f.endsWith(".js")).sort().map((f) => `js/${f}`)];
const LINK = /((?:from "\.\/|(?:href|src)=")[\w/]+\.(?:js|css))(?:\?v=\w+)?"/g;

export function check() {
  const plain = files.map((f) => readFileSync(at(f), "utf8").replace(/\r\n/g, "\n").replace(LINK, '$1"'));
  const version = createHash("sha256").update(plain.join("\0")).digest("hex").slice(0, 8);
  const stamped = plain.map((text) => text.replace(LINK, `$1?v=${version}"`));
  return { version, stale: files.filter((f, i) => readFileSync(at(f), "utf8").replace(/\r\n/g, "\n") !== stamped[i]), save: () => files.forEach((f, i) => writeFileSync(at(f), stamped[i])) };
}

if (process.argv[1]?.endsWith("stamp.mjs")) {
  const { version, save } = check();
  save();
  console.log(`Version ${version}`);
}
