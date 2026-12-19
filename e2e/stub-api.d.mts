export const EXTENSION_SCOPE: string;
export type StubRequest = { method: string; path: string; headers: Record<string, string>; bytes: number; at: number; status?: number; fault?: string };
export type StubResponse = { status: number; headers: Record<string, string>; body: string | null };
export type StubCapture = {
  id: string; profileKey: string; status: "open" | "finalized" | "expired"; expected: string[]; expiresAt: number;
  sections: Map<string, { seq: number; sha256: string; blockCount: number; byteLength: number; payload: import("../src/protocol").SectionPayload }>;
  manifest?: import("../src/protocol").Manifest; finalizedAt?: number; result: import("../src/protocol").FinalizeResponse | null;
};
export type StubCoach = {
  capture: { at: number; profile: import("../src/protocol").ProfileContent | null } | null;
  run: { status: string; startedAt: number; captureAt: number } | null;
  plan: import("../src/insights-protocol").Plan | null;
};
export type StubApi = {
  state: {
    origin: string; now: () => number; minVersion: string; storeUrl: string; available: boolean; capturesLeftToday: number;
    caps: { posts: number; comments: number; reactions: number }; /** The `prompt` of every authorization request (null when absent). */ prompts: (string | null)[]; capsBySlug: Record<string, Partial<{ posts: number; comments: number; reactions: number }>>;
    appPath: (profileKey: string) => string; recentAppUrl: boolean;
    accessTtlMs: number; captureTtlMs: number; suppressed: Set<string>; requests: StubRequest[]; captures: Map<string, StubCapture>;
    finalizedByKey: Map<string, unknown>; access: Map<string, { grantId: string; expiresAt: number }>; grants: Map<string, { revoked: boolean }>;
    workspace: { id: string; name: string }; user: { name: string; email: string };
    /** Extension coach v1 (docs/FEATURES-v0.2.md): per profile key, its capture, run and plan. */
    coachByKey: Map<string, StubCoach>; analyzingMs: number; plansLeft: number;
    latency: { match: RegExp; ms: number }[];
    offer: boolean;
    feedback: { key: string; kind: "feedback" | "problem"; message: string; browser: string; screen: string | null; version: string | null }[];
  };
  coachOf(profileKey: string): import("../src/insights-protocol").CoachView | null;
  handle(request: { method: string; url: string; headers?: Record<string, string>; body?: Uint8Array }): StubResponse | "drop";
  listen(port?: number): Promise<import("node:http").Server>;
  expireAccessTokens(): void;
  revokeAll(): void;
  fail(match: RegExp, kind: "503" | "500" | "502" | "504" | "drop" | "429" | "429-long" | "401" | "disabled" | "lose-answer", times?: number): void;
  clearFaults(): void;
  /** Answers requests matching `match` (on "METHOD /path") only after `ms`, as a distant server would. */
  slow(match: RegExp, ms: number): void;
  fetch(url: string, init?: RequestInit): Promise<Response>;
};
export function createStubApi(options?: Record<string, unknown>): StubApi;
export function syntheticFit(profile: import("../src/protocol").ProfileContent | null): import("../src/insights-protocol").Fit;
