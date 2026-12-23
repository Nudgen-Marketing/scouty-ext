export function compareVersions(a: string, b: string): number;
export function requiredEnv(name: string): string;

export type Archive = { name: string; data: Uint8Array };
export type PublishResult = { state: "live" | "in-review" | "submitted" | "dry-run"; message: string };
