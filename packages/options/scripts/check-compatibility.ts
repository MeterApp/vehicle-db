// What a release published stays: consumers store design, look and offer keys beside their pictures and saved choices.
// Compares src/data.ts with the one at a git ref. An error published by mistake is withdrawn in retired.json, with why.
import { execFileSync } from "child_process";
import fs from "fs";
import path from "path";
import { lookKey } from "../src/keys";
import type { OptionsData } from "../src/types";

/** Every key a consumer may have stored. */
export function publishedKeys(data: OptionsData): Set<string> {
  const keys = new Set(data.designs.map((design) => design.id));
  for (const record of data.records) for (const offer of record.offers) {
    keys.add(offer.id);
    if (offer.designId) keys.add(lookKey(offer.designId, offer.kind === "wheel" ? offer.finish : offer.color));
  }
  return keys;
}
export function missingKeys(before: OptionsData, after: OptionsData, retired: ReadonlySet<string> = new Set()): string[] {
  const now = publishedKeys(after);
  return [...publishedKeys(before)].filter((key) => !now.has(key) && !retired.has(key)).sort();
}
/** The data inside a generated src/data.ts. */
export function parseGenerated(text: string): OptionsData {
  const found = /JSON\.parse\((".*")\);$/m.exec(text);
  if (!found) throw new Error("not a generated data file");
  return JSON.parse(JSON.parse(found[1]));
}

if (require.main === module) {
  const ref = process.argv[2], file = "packages/options/src/data.ts", root = path.resolve(__dirname, "../../..");
  if (!ref || ref.startsWith("-")) throw new Error("Usage: check-compatibility.ts <git-ref>");
  let before: string | undefined;
  execFileSync("git", ["rev-parse", "--verify", `${ref}^{commit}`], { cwd: root, stdio: "ignore" });
  if (execFileSync("git", ["ls-tree", "--name-only", ref, "--", file], { cwd: root }).toString().trim()) {
    before = execFileSync("git", ["show", `${ref}:${file}`], { cwd: root, maxBuffer: 64 * 1024 * 1024 }).toString();
  }
  if (!before) console.log(`${ref} has no option data: nothing to compare`);
  else {
    const { retired } = JSON.parse(fs.readFileSync(path.join(__dirname, "../retired.json"), "utf8")) as { retired: { key: string; reason: string }[] };
    if (retired.some(({ key, reason }) => !key || !reason)) throw new Error("Every entry of retired.json needs a key and a reason");
    const missing = missingKeys(parseGenerated(before), parseGenerated(fs.readFileSync(path.join(root, file), "utf8")), new Set(retired.map(({ key }) => key)));
    if (missing.length) {
      console.error(`${missing.length} published keys are gone since ${ref}:\n  ${missing.join("\n  ")}\nKeep them, or list each in retired.json with the reason.`);
      process.exitCode = 1;
    } else console.log(`Every key published at ${ref} is still there`);
  }
}
