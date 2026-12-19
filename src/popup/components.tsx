// Small local components that mirror the app's patterns (src/components/ui in the app: button,
// alert, skeleton) with the same measurements and tokens. Nothing is imported from
// the app, and no component library is used: these few have no behaviour a native element lacks.
import { useId, type ButtonHTMLAttributes, type ReactNode } from "react";
import { BRAND_LOGO_WIDTH, BRAND_MARK_PATHS, BRAND_WORD_PATHS } from "../ui/brand";
import { ICONS, type IconName } from "../ui/icons";
import type { LineLook } from "../ui/step-style";
import type { ButtonVariant } from "../ui/view";

export const cn = (...parts: (string | false | null | undefined)[]): string => parts.filter(Boolean).join(" ");

/** The app's focus ring: 2 px, --ring, 2 px offset, always visible on keyboard focus. */
const FOCUS = "outline-none focus-visible:ring-2 focus-visible:ring-ring/45 focus-visible:ring-offset-2 focus-visible:ring-offset-background";
const TRANSITION = "transition-[color,background-color,border-color,box-shadow] duration-150 motion-reduce:transition-none";

export function Icon({ name, className, strokeWidth = 2 }: { name: IconName; className?: string; strokeWidth?: number }) {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth={strokeWidth}
      strokeLinecap="round" strokeLinejoin="round" className={cn("size-4 shrink-0", className)}>
      {ICONS[name].map((shape, i) => ("path" in shape ? <path key={i} d={shape.path} /> : <circle key={i} cx={shape.circle[0]} cy={shape.circle[1]} r={shape.circle[2]} />))}
    </svg>
  );
}

const VARIANTS: Record<ButtonVariant, string> = {
  // Redesign 2026-12-17: the main action in the Scouty blue, white text in both themes.
  primary: "bg-brand-600 text-white shadow-xs hover:bg-brand-700 active:bg-brand-700",
  outline: "border-border bg-background text-foreground shadow-xs hover:bg-muted active:bg-muted",
  ghost: "text-foreground hover:bg-muted active:bg-muted",
  link: "h-auto min-h-0 px-0 py-0 text-primary-strong underline-offset-4 hover:underline focus-visible:underline",
};
const SIZES = { sm: "min-h-8 gap-1.5 rounded-md px-3 py-1 text-[0.8125rem]", default: "min-h-9 gap-2 px-4 py-1.5", icon: "size-8 rounded-md" } as const;

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: keyof typeof SIZES };

/** Heights 32 and 36 px as in the app. Labels wrap to two lines instead of being cut. */
export function Button({ variant = "primary", size = "default", className, type = "button", ...props }: ButtonProps) {
  return (
    <button type={type} data-variant={variant}
      className={cn(FOCUS, TRANSITION, "inline-flex shrink-0 items-center justify-center rounded-lg border border-transparent text-center text-sm font-medium select-none disabled:pointer-events-none",
        // Disabled reads as inactive but stays legible (WCAG AA text contrast in both themes).
        "disabled:border-border disabled:bg-muted disabled:text-muted-foreground disabled:shadow-none",
        SIZES[size], VARIANTS[variant], className)}
      {...props} />
  );
}

/** The message block, a card. Errors are role="alert"; everything else is a polite live region. */
export function Alert({ tone, children }: { tone: "status" | "alert"; children: ReactNode }) {
  return (
    <div data-slot="message" role={tone === "alert" ? "alert" : "status"} aria-live={tone === "alert" ? "assertive" : "polite"}
      className="grid gap-2 rounded-xl border border-border bg-card p-4 shadow-xs">
      {children}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div data-slot="skeleton" className={cn("animate-pulse rounded-md bg-muted motion-reduce:animate-none", className)} />;
}

type ProgressProps = { value: number; max: number; valueText: string; label: string; indeterminate: boolean; reducedMotion: boolean };

/** A progressbar with the count as its value text. While a page loads it shows a shimmer, or nothing moving under reduced motion. */
export function Progress({ value, max, valueText, label, indeterminate, reducedMotion }: ProgressProps) {
  const percent = max > 0 ? Math.round((Math.min(value, max) / max) * 100) : 0;
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={indeterminate ? undefined : value} aria-valuetext={valueText}
      className="relative h-2 w-full overflow-hidden rounded-full bg-muted">
      {indeterminate
        ? (reducedMotion ? null : <div data-slot="shimmer" className="absolute inset-y-0 left-0 w-1/3 animate-shimmer rounded-full bg-primary" />)
        : <div data-slot="bar" className={cn("h-full rounded-full bg-primary", TRANSITION, "transition-[width]")} style={{ width: `${percent}%` }} />}
    </div>
  );
}

/** The Scouty logo, as the app's Logo: the mark and the outlined wordmark in the text colour. */
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox={`0 0 ${BRAND_LOGO_WIDTH} 60`} fill="currentColor" role="img" aria-label="Scouty" focusable="false" data-slot="logo" className={cn("h-8 w-auto shrink-0 text-foreground", className)}>
      <g transform="translate(2 7)">{BRAND_MARK_PATHS.map((d) => <path key={d} d={d} />)}</g>
      {BRAND_WORD_PATHS.map((d) => <path key={d} d={d} />)}
    </svg>
  );
}

/** A spinner, or under reduced motion a static label. */
export function Working({ label, reducedMotion }: { label: string; reducedMotion: boolean }) {
  if (reducedMotion) return <p data-slot="working-label" className="text-[13px] text-muted-foreground">{label}</p>;
  return <Icon name="loader" className="animate-spin text-muted-foreground" />;
}

/**
 * A coach line's icon on a pale wash of its hue (src/ui/step-style.ts). A done step gets a small check
 * at the corner, the next step a ring. Decorative: the words beside it say the same.
 */
export function IconTile({ look, done = false, next = false }: { look: LineLook; done?: boolean; next?: boolean }) {
  return (
    <span aria-hidden="true" data-slot="tile" className={cn("tile", `tile-${look.hue}`, "relative grid size-9 shrink-0 place-items-center rounded-[10px]", next && "ring-2 ring-brand-300")}>
      <Icon name={look.icon} strokeWidth={1.75} className="size-[18px]" />
      {done ? (
        <span className="absolute -right-1.5 -bottom-1.5 grid size-[17px] place-items-center rounded-full border-2 border-card bg-pill-good-fg text-white">
          <Icon name="check" strokeWidth={3.5} className="size-2.5" />
        </span>
      ) : null}
    </span>
  );
}

/**
 * The grey ground's pattern: the Scouty logo, small and repeated, behind the cards. Drawn from the
 * same path data as the header logo (src/ui/brand.ts), in the text colour at a low opacity.
 */
export function Watermark() {
  const id = `scouty-pattern-${useId().replace(/[^A-Za-z0-9_-]/g, "")}`;
  const logo = (x: number, y: number) => (
    <g transform={`translate(${x} ${y}) rotate(-12) scale(0.496)`}>
      <g transform="translate(2 7)">{BRAND_MARK_PATHS.map((d) => <path key={d} d={d} />)}</g>
      {BRAND_WORD_PATHS.map((d) => <path key={d} d={d} />)}
    </g>
  );
  return (
    <svg aria-hidden="true" focusable="false" data-slot="watermark" fill="currentColor" className="pointer-events-none absolute inset-0 -z-10 size-full text-foreground opacity-[0.11]">
      <defs>
        <pattern id={id} width="240" height="150" patternUnits="userSpaceOnUse">{logo(14, 40)}{logo(134, 115)}</pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${id})`} />
    </svg>
  );
}
