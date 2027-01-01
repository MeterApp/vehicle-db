import type { IdentityGraph } from "./identity";
import { readRuntimeJson } from "./runtime-loader";

let _graph: IdentityGraph | undefined;

export function getIdentityGraph(): IdentityGraph {
  if (!_graph) _graph = readRuntimeJson<IdentityGraph>("identity.json");
  return _graph;
}

const graph: IdentityGraph = {
  get schemaVersion() {
    return getIdentityGraph().schemaVersion;
  },
  get revision() {
    return getIdentityGraph().revision;
  },
  get identities() {
    return getIdentityGraph().identities;
  },
  get aliases() {
    return getIdentityGraph().aliases;
  },
  get makeAliases() {
    return getIdentityGraph().makeAliases;
  },
  get catalogLinks() {
    return getIdentityGraph().catalogLinks;
  },
  get evidence() {
    return getIdentityGraph().evidence;
  },
  get homologation() {
    return getIdentityGraph().homologation;
  },
  get visualCompatibility() {
    return getIdentityGraph().visualCompatibility;
  },
};

export default graph;
