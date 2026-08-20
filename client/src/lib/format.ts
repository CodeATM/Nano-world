/** format.ts — small presentation helpers for the world UI. */

export function formatNumber(n: number): string {
  return new Intl.NumberFormat("en-US").format(Math.round(n));
}

export function formatCompact(n: number): string {
  return new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(n);
}

export function formatPercent(fraction: number, digits = 0): string {
  return `${(fraction * 100).toFixed(digits)}%`;
}

/** A health/hunger/energy value in 0..1 style ranges -> 0..100 label. */
export function formatStat(value: number): string {
  return Math.round(value).toString();
}

/** day -> "Day 42 · Year 1" */
export function formatDate(day: number, year: number): string {
  return `Day ${day} · Year ${year}`;
}

/** Seconds ago as a human label for event timestamps. */
export function formatAge(createdAt: number, now: number): string {
  const s = Math.max(0, Math.floor((now - createdAt) / 1000));
  if (s < 5) return "now";
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h`;
}

export function formatDurationDays(days: number): string {
  if (days >= 365) {
    const y = days / 365;
    return `${y.toFixed(1)}y`;
  }
  if (days >= 1) return `${Math.round(days)}d`;
  const h = Math.round(days * 24);
  return `${h}h`;
}

/** Coarse region label for coords given a region size. */
export function regionLabel(x: number, y: number, size: number): string {
  return `${Math.floor(x / size)},${Math.floor(y / size)}`;
}

export function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}