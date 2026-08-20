/**
 * ui.tsx — Minimal shared UI primitives (buttons, panels, chips, sliders).
 *
 * Deliberately hand-rolled instead of pulling in a component library: the
 * whole client stays lean and the map chrome is small, repeated, and easy to
 * keep visually consistent by hand.
 */
import { type ButtonHTMLAttributes, type ReactNode } from "react";
import { clsx } from "clsx";

export function Btn({
  className,
  variant = "ghost",
  size = "md",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "ghost" | "primary" | "danger" | "soft";
  size?: "sm" | "md";
}) {
  return (
    <button
      className={clsx(
        "inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition-colors select-none",
        "focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 disabled:opacity-40 disabled:pointer-events-none",
        variant === "primary" &&
          "bg-accent text-ink hover:bg-accent-soft shadow-[0_0_16px_rgba(240,178,90,0.25)]",
        variant === "soft" && "bg-panel-soft text-text-hi hover:bg-white/10",
        variant === "ghost" && "text-text-mid hover:text-text-hi hover:bg-white/8",
        variant === "danger" && "text-danger hover:bg-danger/15",
        size === "sm" ? "h-7 px-2 text-xs" : "h-9 px-3 text-sm",
        className,
      )}
      {...props}
    />
  );
}

export function IconBtn({
  className,
  active,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean }) {
  return (
    <button
      className={clsx(
        "inline-flex size-9 items-center justify-center rounded-lg transition-colors",
        "focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/60",
        active ? "bg-accent/20 text-accent" : "text-text-mid hover:bg-white/8 hover:text-text-hi",
        className,
      )}
      {...props}
    />
  );
}

export function Panel({
  children,
  className,
  title,
  onClose,
}: {
  children: ReactNode;
  className?: string;
  title?: string;
  onClose?: () => void;
}) {
  return (
    <div
      className={clsx(
        "pointer-events-auto flex flex-col overflow-hidden rounded-xl border border-edge bg-panel/95 shadow-2xl shadow-black/50 backdrop-blur",
        className,
      )}
    >
      {title && (
        <div className="flex items-center justify-between border-b border-edge px-3 py-2">
          <span className="text-xs font-semibold tracking-wide text-text-mid uppercase">{title}</span>
          {onClose && (
            <button
              onClick={onClose}
              className="rounded p-0.5 text-text-low hover:bg-white/8 hover:text-text-hi"
              aria-label="Close panel"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            </button>
          )}
        </div>
      )}
      {children}
    </div>
  );
}

export function Chip({
  children,
  className,
  dot,
}: {
  children: ReactNode;
  className?: string;
  dot?: string;
}) {
  return (
    <div
      className={clsx(
        "flex items-center gap-1.5 rounded-full border border-edge bg-panel-soft/80 px-2.5 py-1 text-xs text-text-mid",
        className,
      )}
    >
      {dot && <span className="size-1.5 shrink-0 rounded-full" style={{ background: dot }} />}
      {children}
    </div>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded border border-edge bg-panel-soft px-1 py-px font-mono text-[10px] text-text-low">
      {children}
    </kbd>
  );
}

export function Divider({ className }: { className?: string }) {
  return <div className={clsx("h-px bg-edge", className)} />;
}

export function Spinner({ className }: { className?: string }) {
  return (
    <div
      className={clsx(
        "size-4 animate-spin rounded-full border-2 border-edge-strong border-t-accent",
        className,
      )}
    />
  );
}

export function SectionLabel({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={clsx("text-[10px] font-semibold tracking-widest text-text-low uppercase", className)}>
      {children}
    </div>
  );
}

export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-[10px] font-medium tracking-wide text-text-low uppercase">{label}</span>
      <span className="font-mono text-sm text-text-hi tabular-nums">{value}</span>
      {hint && <span className="text-[10px] text-text-low">{hint}</span>}
    </div>
  );
}