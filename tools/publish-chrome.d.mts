import type { Archive, PublishResult } from "./publish-lib.mjs";

export const CHROME_ITEM_ID: string;
export function publishChrome(options: {
  fetch: typeof globalThis.fetch;
  token: string;
  publisherId: string;
  itemId?: string;
  version: string;
  readArchive: (kind: string) => Promise<Archive>;
  dryRun?: boolean;
  sleep?: (ms: number) => Promise<unknown>;
  log?: (line: string) => void;
}): Promise<PublishResult>;
