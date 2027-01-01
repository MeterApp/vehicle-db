// What is recorded, per make: `pnpm --filter @meterapp/vehicle-options run coverage [--json]`.
import { compile } from "./compile";
import { readCatalog, readSources } from "./build";

const data = compile(readSources(), readCatalog());
const makes = new Map<string, { records: number; complete: number; designs: number; offers: number; fitment: number }>();
for (const record of data.records) {
  const make = record.id.split(":")[0], row = makes.get(make) ?? { records: 0, complete: 0, designs: 0, offers: 0, fitment: 0 };
  row.records++;
  row.offers += record.offers.length;
  if (record.complete.includes("wheel")) row.complete++;
  if (record.fitment) row.fitment++;
  makes.set(make, row);
}
for (const design of data.designs) makes.get(design.id.split(":")[0])!.designs++;
if (process.argv.includes("--json")) console.log(JSON.stringify(Object.fromEntries(makes), null, 2));
else console.table(Object.fromEntries([...makes].sort((a, b) => b[1].complete - a[1].complete)));
