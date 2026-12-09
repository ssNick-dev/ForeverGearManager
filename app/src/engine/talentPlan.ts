// Talent planner: a build the player edits, starting from the talents the
// game exported. The rules are the game's own, as WoWSims Forever states them
// (ui/sim/talents/broken_talents.ts and ui/features/talents/model/can_set_points.ts):
// one talent point per level from 10, five points in a tree per row above a
// talent, and a prerequisite talent at full rank.

import type { Snapshot, TalentPoint } from "../lib/types";
import { locateTalent, talentTrees, type TreeDef } from "./modifiers";

/** WoWSims POINTS_PER_ROW. */
const POINTS_PER_ROW = 5;
/** WoWSims MAX_POINTS_PLAYER = CHARACTER_LEVEL - 9: the first point comes at level 10. */
const LEVELS_WITHOUT_POINTS = 9;

/** Points by tree and by talent, in the order the trees list them. */
export type TalentPoints = number[][];

export function maxPoints(level: number): number {
  return Math.max(0, level - LEVELS_WITHOUT_POINTS);
}

export function emptyPoints(trees: TreeDef[]): TalentPoints {
  return trees.map((tree) => tree.talents.map(() => 0));
}

export function treeTotal(points: TalentPoints, tree: number): number {
  return (points[tree] ?? []).reduce((sum, n) => sum + n, 0);
}

export function spent(points: TalentPoints): number {
  return points.reduce((sum, _, tree) => sum + treeTotal(points, tree), 0);
}

/** Exported talents laid onto the trees. Talents the trees do not know are dropped. */
export function pointsFromTalents(
  classToken: string | undefined,
  talents: TalentPoint[] | undefined,
): TalentPoints {
  const trees = talentTrees(classToken);
  const points = emptyPoints(trees);
  for (const t of talents ?? []) {
    const { index, def } = locateTalent(trees, t);
    const at = def ? trees[index]?.talents.indexOf(def) : -1;
    if (def && at !== undefined && at >= 0)
      points[index][at] = Math.min(t.rank, def.m);
  }
  return points;
}

export function talentsFromPoints(
  classToken: string | undefined,
  points: TalentPoints,
): TalentPoint[] {
  const out: TalentPoint[] = [];
  talentTrees(classToken).forEach((tree, treeIndex) => {
    tree.talents.forEach((def, i) => {
      const rank = points[treeIndex]?.[i] ?? 0;
      if (rank > 0) {
        out.push({
          tab: treeIndex + 1,
          tabName: tree.name,
          name: def.n,
          tier: def.r + 1,
          column: def.c + 1,
          rank,
          maxRank: def.m,
          def: def.d,
          spellId: def.id,
        });
      }
    });
  });
  return out;
}

/** WoWSims' talent string: a digit per talent, trees joined by dashes, trailing zeroes dropped. */
export function pointsToString(points: TalentPoints): string {
  return points.map((tree) => tree.join("").replace(/0+$/, "")).join("-");
}

export function pointsFromString(
  classToken: string | undefined,
  text: string,
): TalentPoints {
  const trees = talentTrees(classToken);
  const parts = text.split("-");
  return trees.map((tree, treeIndex) =>
    tree.talents.map((def, i) => {
      const digit = Number(parts[treeIndex]?.[i] ?? 0);
      return Number.isFinite(digit) ? Math.min(Math.max(0, digit), def.m) : 0;
    }),
  );
}

function pointsAbove(tree: TreeDef, treePoints: number[], row: number): number {
  return tree.talents.reduce(
    (sum, def, i) => (def.r < row ? sum + (treePoints[i] ?? 0) : sum),
    0,
  );
}

function prerequisite(tree: TreeDef, index: number): number {
  const p = tree.talents[index].p;
  return p ? tree.talents.findIndex((d) => d.r === p[0] && d.c === p[1]) : -1;
}

/** Why a point cannot be added, or undefined when it can. */
export function blockedAdd(
  trees: TreeDef[],
  points: TalentPoints,
  level: number,
  treeIndex: number,
  index: number,
): string | undefined {
  const tree = trees[treeIndex];
  const def = tree?.talents[index];
  if (!def) return "No such talent";
  const rank = points[treeIndex][index];
  if (rank >= def.m) return "Already at full rank";
  if (spent(points) >= maxPoints(level))
    return `All ${maxPoints(level)} points are spent`;
  const need = def.r * POINTS_PER_ROW;
  if (pointsAbove(tree, points[treeIndex], def.r) < need)
    return `Needs ${need} points in ${tree.name} above this row`;
  const pre = prerequisite(tree, index);
  if (pre >= 0 && points[treeIndex][pre] < tree.talents[pre].m) {
    return `Needs ${tree.talents[pre].m} ${tree.talents[pre].m === 1 ? "point" : "points"} in ${tree.talents[pre].n}`;
  }
  return undefined;
}

/** Why a point cannot be taken back, or undefined when it can. */
export function blockedRemove(
  trees: TreeDef[],
  points: TalentPoints,
  treeIndex: number,
  index: number,
): string | undefined {
  const tree = trees[treeIndex];
  const def = tree?.talents[index];
  if (!def) return "No such talent";
  const treePoints = points[treeIndex];
  if (treePoints[index] <= 0) return "No points here";
  const dependent = tree.talents.find(
    (_, i) => treePoints[i] > 0 && prerequisite(tree, i) === index,
  );
  if (dependent) return `${dependent.n} needs this at full rank`;
  const after = treePoints.map((n, i) => (i === index ? n - 1 : n));
  for (const [i, other] of tree.talents.entries()) {
    if (
      after[i] > 0 &&
      other.r > def.r &&
      pointsAbove(tree, after, other.r) < other.r * POINTS_PER_ROW
    ) {
      return `${other.n} needs ${other.r * POINTS_PER_ROW} points above its row`;
    }
  }
  return undefined;
}

export function withPoint(
  points: TalentPoints,
  treeIndex: number,
  index: number,
  change: 1 | -1,
): TalentPoints {
  return points.map((tree, t) =>
    t === treeIndex ? tree.map((n, i) => (i === index ? n + change : n)) : tree,
  );
}

/**
 * The snapshot with its talents replaced by a planned build. Without a plan,
 * or for a class with no trees, the snapshot comes back as it is.
 */
export function withPlannedTalents(
  snapshot: Snapshot,
  plan: string | undefined,
): Snapshot {
  const classToken = snapshot.character.class;
  if (plan === undefined || talentTrees(classToken).length === 0)
    return snapshot;
  return {
    ...snapshot,
    talents: talentsFromPoints(classToken, pointsFromString(classToken, plan)),
  };
}
