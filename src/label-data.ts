import type { ModelLabelEvidence } from "./labels";
import { readRuntimeJson } from "./runtime-loader";

export type CompiledModelLabel = ModelLabelEvidence & {
  makeId: number;
  modelId: number;
  vehicleTypeId: number;
  years: number[];
};

let _labels: CompiledModelLabel[] | undefined;

export function getModelLabels(): CompiledModelLabel[] {
  if (!_labels) _labels = readRuntimeJson<CompiledModelLabel[]>("labels.json");
  return _labels;
}

const labels: CompiledModelLabel[] = new Proxy([] as CompiledModelLabel[], {
  get(_target, prop) {
    const arr = getModelLabels();
    const value = Reflect.get(arr, prop, arr);
    return typeof value === "function" ? value.bind(arr) : value;
  },
  has(_target, prop) {
    return Reflect.has(getModelLabels(), prop);
  },
  ownKeys() {
    return Reflect.ownKeys(getModelLabels());
  },
  getOwnPropertyDescriptor(_target, prop) {
    return Reflect.getOwnPropertyDescriptor(getModelLabels(), prop);
  },
});

export default labels;
