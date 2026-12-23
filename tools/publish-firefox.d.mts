import type { Archive, PublishResult } from "./publish-lib.mjs";

export const FIREFOX_ADDON_ID: string;
export function amoToken(options: { issuer: string; secret: string; now?: number }): string;
export function publishFirefox(options: {
  fetch: typeof globalThis.fetch;
  issuer: string;
  secret: string;
  addonId?: string;
  version: string;
  readArchive: (kind: string) => Promise<Archive>;
  dryRun?: boolean;
  sleep?: (ms: number) => Promise<unknown>;
  log?: (line: string) => void;
}): Promise<PublishResult>;
