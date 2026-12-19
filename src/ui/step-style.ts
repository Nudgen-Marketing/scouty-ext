// The look of a coach line in the redesigned popup and panel (2026-12-17): one icon and one hue per
// kind of plan step, and one icon per kind of timing signal. Names only: the colours behind each hue
// are mixed from the app's tokens in popup.css and overlay.css (--hue-*), never written here.
import type { PlanStep, TimingSignal } from "../insights-protocol";
import type { IconName } from "./icons";

export type Hue = "violet" | "green" | "rose" | "amber" | "teal" | "blue" | "orange";
export type LineLook = { icon: IconName; hue: Hue };

export const STEP_LOOK: Record<PlanStep["kind"], LineLook> = {
  view_profile: { icon: "userSearch", hue: "violet" },
  follow: { icon: "userPlus", hue: "green" },
  react: { icon: "heart", hue: "rose" },
  comment: { icon: "messageSquareText", hue: "amber" },
  connect: { icon: "send", hue: "teal" },
  message: { icon: "messageCircle", hue: "blue" },
  follow_up: { icon: "calendarClock", hue: "orange" },
  reply_next: { icon: "reply", hue: "blue" },
};

/** Every timing line is amber, the colour of the "Why reach out now" group; the icon says what happened. */
export const TIMING_LOOK: Record<TimingSignal["kind"], LineLook> = {
  new_role: { icon: "briefcase", hue: "amber" },
  promotion: { icon: "trendingUp", hue: "amber" },
  recent_post: { icon: "fileText", hue: "amber" },
  recent_comment: { icon: "messageSquareText", hue: "amber" },
  other: { icon: "zap", hue: "amber" },
};

/** "Toàn Nhữ" → "TN"; one word → its first letter. Letters only, so a name in any script works. */
export function initials(name: string | null | undefined): string | null {
  const words = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return null;
  const first = Array.from(words[0]!)[0] ?? "";
  const last = words.length > 1 ? (Array.from(words[words.length - 1]!)[0] ?? "") : "";
  return (first + last).toLocaleUpperCase() || null;
}
