export interface Companion { host: string; }
export const Companion = { create(host: string): Companion { return { host }; } };
export function run(x: number): string { return String(x); }
export namespace run { export const version = 1; }
