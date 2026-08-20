/**
 * skills.ts — Learned skills (Phase 5).
 *
 * A skill is a 0..100 level in a domain of practical activity. Skills are
 * not assigned professions — they grow through practice, teaching and
 * knowledge, and they decline through age and neglect. Over time the mix of
 * a person's skills is what *looks like* specialisation emerging, without
 * anyone being told to become a specialist.
 *
 * Domains are intentionally generic so later phases (medicine, navigation,
 * crafting) plug into the same machinery.
 */

export const SKILL_KEYS = [
  "gathering",
  "hunting",
  "farming",
  "building",
  "trading",
  "crafting",
  "medicine",
  "navigation",
] as const;

export type SkillKey = (typeof SKILL_KEYS)[number];

export const SKILL_LABELS: Record<SkillKey, string> = {
  gathering: "Gathering",
  hunting: "Hunting",
  farming: "Farming",
  building: "Building",
  trading: "Trading",
  crafting: "Crafting",
  medicine: "Medicine",
  navigation: "Navigation",
};

/** A person starts with every skill at 0 — nothing is assigned. */
export function zeroSkills(): Record<SkillKey, number> {
  const out = {} as Record<SkillKey, number>;
  for (const key of SKILL_KEYS) out[key] = 0;
  return out;
}

/** Raises a skill by `amount`, clamped to [0, 100]. */
export function gainSkill(
  skills: Record<SkillKey, number>,
  key: SkillKey,
  amount: number,
): void {
  skills[key] = Math.min(100, (skills[key] ?? 0) + amount);
}

/** Lowers a skill by `amount`, clamped to [0, 100]. */
export function loseSkill(
  skills: Record<SkillKey, number>,
  key: SkillKey,
  amount: number,
): void {
  skills[key] = Math.max(0, (skills[key] ?? 0) - amount);
}

/** The skill level, always a number. */
export function skillLevel(skills: Record<SkillKey, number>, key: SkillKey): number {
  return skills[key] ?? 0;
}

/** The single highest skill — a person's natural specialisation, if any. */
export function topSkill(skills: Record<SkillKey, number>): SkillKey | null {
  let best: SkillKey | null = null;
  let bestValue = 0;
  for (const key of SKILL_KEYS) {
    const v = skills[key] ?? 0;
    if (v > bestValue) {
      bestValue = v;
      best = key;
    }
  }
  return bestValue > 0 ? best : null;
}

/** Average of all skills (used by teaching success). */
export function averageSkill(skills: Record<SkillKey, number>): number {
  let sum = 0;
  for (const key of SKILL_KEYS) sum += skills[key] ?? 0;
  return sum / SKILL_KEYS.length;
}