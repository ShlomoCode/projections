export { Widget } from "./impl.js";
export type Status = "open" | "closed" | "draft";
export function status(open: boolean) { return open ? ("open" as const) : ("closed" as const); }
