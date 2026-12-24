export * from "@base";
import { applyUpdate as base } from "@base";
import { guardedUpdate } from "@addon/tools/update-guard/update-flow.mjs";
export function applyUpdate(options) {
  return guardedUpdate(base, options);
}
