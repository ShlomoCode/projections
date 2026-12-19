// Reformatted, commented, and Widget moved to another internal module.
export { Widget } from "./widgets/widget.js";

/** Statuses, reordered. */
export type Status = "draft" | "closed" | "open";

export function status(open: boolean) {
  if (!open) return "closed" as const;
  return "open" as const;
}
