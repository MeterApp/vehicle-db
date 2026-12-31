// Opens the pages a make's records cite and lists every size, name and trim those pages do not print:
//
//   pnpm --filter @meterapp/vehicle-options run check:sources <make> [<make> …] [--cache <dir>]
//
// The second reader of a batch: it runs before the pull request, not in CI, because press sites come and go. One request
// at a time per site. A page it cannot read (a PDF, a page built in the browser, a refusal) is listed, never passed.
import { createHash } from "crypto";
import fs from "fs";
import path from "path";
import { readSources } from "./build";
import { caliperGaps, pageText, wheelGaps } from "./source-text";

const AGENT = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0 Safari/537.36";
const args = process.argv.slice(2), at = args.indexOf("--cache");
const cache = at >= 0 ? path.resolve(args[at + 1]) : undefined;
const wanted = args.filter((arg, i) => !arg.startsWith("--") && (at < 0 || i !== at + 1));

async function read(url: string): Promise<string | null> {
  const kept = cache && path.join(cache, `${createHash("sha256").update(url).digest("hex").slice(0, 24)}.txt`);
  if (kept && fs.existsSync(kept)) return fs.readFileSync(kept, "utf8");
  try {
    const response = await fetch(url, { headers: { "user-agent": AGENT, accept: "text/html,*/*" }, signal: AbortSignal.timeout(20_000) });
    if (!response.ok || /pdf|octet-stream/.test(response.headers.get("content-type") ?? "")) return null;
    const text = pageText(await response.text());
    if (text.length < 1_500) return null;
    if (kept) { fs.mkdirSync(cache!, { recursive: true }); fs.writeFileSync(kept, text); }
    return text;
  } catch { return null; }
}

async function main() {
  const files = readSources().filter(({ source, file }) => source.vehicles.length && (!wanted.length || wanted.includes(file.replace(".json", ""))));
  const urls = [...new Set(files.flatMap(({ source }) => Object.values(source.evidence).map((item) => item.url)))];
  const hosts = new Map<string, string[]>();
  for (const url of urls) hosts.set(new URL(url).host, [...(hosts.get(new URL(url).host) ?? []), url]);
  const pages = new Map<string, string | null>();
  await Promise.all([...hosts.values()].map(async (list) => { for (const url of list) pages.set(url, await read(url)); }));

  let offers = 0, proven = 0, unread = 0;
  for (const { source } of files) for (const record of source.vehicles) {
    const lines: string[] = [];
    const judge = (what: string, cited: string[], gapsIn: (text: string) => string[]) => {
      offers++;
      const texts = cited.map((id) => pages.get(source.evidence[id]?.url) ?? null), text = texts.filter(Boolean).join(" ");
      const gaps = text ? gapsIn(text) : [];
      if (text && !gaps.length) proven++;
      else if (texts.includes(null)) { unread++; lines.push(`  ? ${what}: ${text ? `not on the pages that opened: ${gaps.join("; ")}` : "no page could be read"}`); }
      else lines.push(`  x ${what}: ${gaps.join("; ")}`);
    };
    for (const wheel of record.wheels ?? []) judge(`${wheel.diameter}" ${wheel.design ?? "wheel"}${wheel.finish ? ` ${wheel.finish}` : ""}`, wheel.evidence, (text) => wheelGaps(text, wheel, wheel.design && source.designs[wheel.design]?.name));
    for (const caliper of record.calipers ?? []) judge(`${caliper.color} caliper`, caliper.evidence, (text) => caliperGaps(text, caliper));
    if (lines.length) console.log(`${record.id}\n${lines.join("\n")}`);
  }
  console.log(`${offers} offers: ${proven} proven on their pages, ${unread} with a page that could not be read, ${offers - proven - unread} not proven`);
  if (offers - proven - unread) process.exitCode = 2;
}
void main();
