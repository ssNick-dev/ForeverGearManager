// Buffs and consumables the player chooses, in place of whatever happened to
// be up when the character was exported. The catalogue (data/buffs.json) is
// generated from WoWSims Forever: its raid, party and individual buff inputs
// and its consumables database. Amounts are the spell effects in
// data/auras.json; nothing here states a number of its own.

import auraData from "../data/auras.json";
import buffData from "../data/buffs.json";
import type { AuraInfo, Snapshot } from "../lib/types";
import { resolveAuras } from "./modifiers";

export interface BuffChoice {
  /** Spell id of the buff; the key into the aura effects. */
  id: number;
  n: string;
  /** Icon name. */
  i?: string;
  /** Buffs sharing this key are ranks of one buff: only one can be up. */
  x?: string;
  /** Item id, for a consumable. */
  item?: number;
  /** Level needed to use the consumable. */
  l?: number;
}

export interface BuffGroup {
  id: string;
  label: string;
  /** Only one of the group can be up (one flask, one food). */
  single?: boolean;
  items: BuffChoice[];
}

const GROUPS = (buffData as unknown as { groups: BuffGroup[] }).groups;
const AURA_NAMES = auraData as unknown as Record<string, [string, unknown]>;

export function buffGroups(): BuffGroup[] {
  return GROUPS;
}

/** True when the buff changes a number on the character sheet, as far as the data knows. */
export function buffCounts(id: number): boolean {
  return resolveAuras([{ id }])[0].effects.length > 0;
}

/**
 * The buffs that were up at export, as a starting plan. Buffs that change
 * nothing on the sheet (tracking, mounts) are left out.
 */
export function exportedBuffIds(snapshot: Snapshot): number[] {
  return (snapshot.auras ?? []).flatMap((a) =>
    a.id !== undefined && buffCounts(a.id) ? [a.id] : [],
  );
}

/** Buffs in the plan that the catalogue does not list: world buffs and others seen on the character. */
export function uncatalogued(plan: readonly number[]): number[] {
  const known = new Set(GROUPS.flatMap((g) => g.items.map((i) => i.id)));
  return plan.filter((id) => !known.has(id) && buffCounts(id));
}

/** Switches one buff on or off, dropping what cannot be up beside it. */
export function toggleBuff(
  plan: readonly number[],
  group: BuffGroup,
  choice: BuffChoice,
): number[] {
  if (plan.includes(choice.id)) return plan.filter((id) => id !== choice.id);
  const rivals = new Set(
    group.items
      .filter(
        (other) =>
          group.single || (choice.x !== undefined && other.x === choice.x),
      )
      .map((other) => other.id),
  );
  return [...plan.filter((id) => !rivals.has(id)), choice.id];
}

export function buffName(id: number, snapshot?: Snapshot): string {
  const fromExport = snapshot?.auras?.find((a) => a.id === id)?.name;
  if (fromExport) return fromExport;
  for (const group of GROUPS) {
    const found = group.items.find((i) => i.id === id);
    if (found) return found.n;
  }
  return AURA_NAMES[String(id)]?.[0] ?? `Spell ${id}`;
}

/**
 * The snapshot with its buffs replaced by the chosen ones. Without a plan
 * the snapshot comes back as it is.
 */
export function withPlannedBuffs(
  snapshot: Snapshot,
  plan: readonly number[] | undefined,
): Snapshot {
  if (plan === undefined) return snapshot;
  const auras: AuraInfo[] = plan.map((id) => ({
    id,
    name: buffName(id, snapshot),
  }));
  return { ...snapshot, auras };
}

/** Groups of consumables that come in levelling tiers; other groups hold buffs that stack. */
const TIERED = new Set(["elixir", "food", "scroll"]);

/**
 * Lower-level buffs of a group that another buff of the same group replaces.
 * In the tiered consumable groups that is a consumable of a higher level
 * that changes exactly the same stats, never by less and somewhere by more.
 * Elsewhere only a higher rank of the very same buff counts, because
 * different buffs there can be up together. The character must be high
 * enough to use the better one.
 */
export function weakerBuffs(group: BuffGroup, level: number): Set<number> {
  const rows = group.items
    .filter((item) => (item.l ?? 0) <= level)
    .map((item) => {
      const amounts = new Map<string, number>();
      for (const [kind, stat, amount] of resolveAuras([{ id: item.id }])[0].raw ?? [])
        amounts.set(`${kind}:${stat}`, (amounts.get(`${kind}:${stat}`) ?? 0) + amount);
      return { item, amounts };
    })
    .filter((row) => row.amounts.size > 0);
  const tiered = TIERED.has(group.id);
  const weaker = new Set<number>();
  for (const a of rows) {
    const beaten = rows.some((b) => {
      if (b.item.id === a.item.id || b.amounts.size !== a.amounts.size) return false;
      if (tiered ? (b.item.l ?? 0) <= (a.item.l ?? 0) : a.item.x === undefined || b.item.x !== a.item.x)
        return false;
      let more = false;
      for (const [key, amount] of a.amounts) {
        const other = b.amounts.get(key);
        if (other === undefined || other < amount) return false;
        if (other > amount) more = true;
      }
      return more;
    });
    if (beaten) weaker.add(a.item.id);
  }
  return weaker;
}

/** Icon name of a buff in the catalogue, when the data names one. */
export function buffIcon(id: number): string | undefined {
  for (const group of GROUPS) {
    const found = group.items.find((i) => i.id === id);
    if (found?.i) return found.i;
  }
  return undefined;
}
