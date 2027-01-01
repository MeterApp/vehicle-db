import fs from "fs";
import path from "path";
import { validateIdentityGraph } from "./identity-types";
import { loadIdentityGraph } from "./identity-store";

const root = path.resolve(__dirname, "..");
const graph = loadIdentityGraph(path.join(root, "data/identity"));
validateIdentityGraph(graph, JSON.parse(fs.readFileSync(path.join(root, "data/compact.json"), "utf8")));

const outPath = path.join(root, "data/runtime/identity.json");
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(graph));
console.log(`Validated ${graph.identities.length} identities, ${graph.catalogLinks.length} catalog links`);
