// A local stand-in for the Scouty app, to try the extension coach v1 (docs/FEATURES-v0.2.md) on real LinkedIn
// before the app has the new endpoints. It is the e2e stub (e2e/stub-api.mjs) on a fixed port:
// sign-in approves at once, captures are accepted and checked, and the plan (in the app's PlanView
// shape), the fit and the timing signals are made up from what was captured. Everything stays in
// this process's memory: stop it and it is gone.
//
//   npm run build:dev          (SCOUTY_API_ORIGIN defaults to http://localhost:3000)
//   npm run mock-api           (this file)
//   then load dist/chrome as an unpacked extension and sign in from its window.
import { createStubApi } from "../e2e/stub-api.mjs";

const port = Number(process.env.MOCK_API_PORT ?? 3000);
const origin = `http://localhost:${port}`;
const api = createStubApi({
  origin,
  linkedinHost: "www.linkedin.com",
  // The plan reads as "being written" for a few seconds, as the app's AI run would.
  analyzingMs: Number(process.env.MOCK_ANALYZING_MS ?? 6000),
  capturesLeftToday: 100,
});
api.state.user = { name: process.env.MOCK_USER ?? "Local Tester", email: "tester@example.invalid" };
api.state.workspace = { id: "ws_local_mock", name: "Local mock workspace" };

await api.listen(port);
console.log(`Mock Scouty API on ${origin} (extension coach v1). Ctrl+C to stop; nothing is kept.`);
globalThis.setInterval(() => {
  const last = api.state.requests.splice(0);
  for (const r of last) console.log(`${new Date(r.at).toLocaleTimeString()} ${r.method} ${r.path} → ${r.status ?? r.fault ?? "-"}`);
}, 1000);
