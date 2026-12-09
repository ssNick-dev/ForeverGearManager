import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { talentTrees } from "../engine/modifiers";
import { statLines, equippedSet } from "../engine/sets";
import {
  blockedAdd,
  blockedRemove,
  emptyPoints,
  maxPoints,
  pointsFromString,
  pointsFromTalents,
  pointsToString,
  spent,
  talentsFromPoints,
  treeTotal,
  withPlannedTalents,
  withPoint,
} from "../engine/talentPlan";
import { parseImport } from "../lib/importer";

const live = parseImport(
  readFileSync(
    new URL("./fixtures/nightelf-warrior-60-v0.1.4.txt", import.meta.url),
    "utf8",
  ),
)[0];
const BUILD = "02-0505010501-250033120301021351";
const trees = talentTrees("WARRIOR");
const find = (name: string) => {
  for (const [t, tree] of trees.entries()) {
    const i = tree.talents.findIndex((d) => d.n === name);
    if (i >= 0) return [t, i] as const;
  }
  throw new Error(name);
};

describe("talent planner", () => {
  it("gives 51 points at level 60 and none before level 10", () => {
    expect(maxPoints(60)).toBe(51);
    expect(maxPoints(10)).toBe(1);
    expect(maxPoints(5)).toBe(0);
  });

  it("round-trips the live Warrior build through points and the WoWSims string", () => {
    const points = pointsFromString("WARRIOR", BUILD);
    expect([0, 1, 2].map((t) => treeTotal(points, t))).toEqual([2, 17, 32]);
    expect(spent(points)).toBe(51);
    expect(pointsToString(points)).toBe(BUILD);
    expect(
      pointsToString(
        pointsFromTalents("WARRIOR", talentsFromPoints("WARRIOR", points)),
      ),
    ).toBe(BUILD);
  });

  it("accepts every point of the live build when added from the top down, and no more", () => {
    const target = pointsFromString("WARRIOR", BUILD);
    let points = emptyPoints(trees);
    trees.forEach((tree, t) => {
      const order = tree.talents
        .map((d, i) => [d.r, i] as const)
        .sort((a, b) => a[0] - b[0]);
      // Two passes so a prerequisite in the same row is filled before its child.
      for (let pass = 0; pass < 2; pass++) {
        for (const [, i] of order) {
          while (
            points[t][i] < target[t][i] &&
            !blockedAdd(trees, points, 60, t, i)
          )
            points = withPoint(points, t, i, 1);
        }
      }
    });
    expect(pointsToString(points)).toBe(BUILD);
    const [t, i] = find("Improved Heroic Strike");
    expect(blockedAdd(trees, points, 60, t, i)).toBe("All 51 points are spent");
  });

  it("holds a row back until the tree has five points per row above it", () => {
    let points = emptyPoints(trees);
    const [t, deep] = find("Improved Charge");
    expect(blockedAdd(trees, points, 60, t, deep)).toBe(
      "Needs 5 points in Arms above this row",
    );
    const [, first] = find("Deflection");
    for (let n = 0; n < 5; n++) points = withPoint(points, t, first, 1);
    expect(blockedAdd(trees, points, 60, t, deep)).toBeUndefined();
    points = withPoint(points, t, deep, 1);
    expect(blockedRemove(trees, points, t, first)).toBe(
      "Improved Charge needs 5 points above its row",
    );
    expect(blockedRemove(trees, points, t, deep)).toBeUndefined();
  });

  it("holds a talent back until its prerequisite is at full rank", () => {
    let points = emptyPoints(trees);
    const [t, heroic] = find("Improved Heroic Strike");
    const [, deflection] = find("Deflection");
    const [, tactical] = find("Improved Tactical Mastery");
    const [, anger] = find("Anger Management");
    for (let n = 0; n < 3; n++) points = withPoint(points, t, heroic, 1);
    for (let n = 0; n < 5; n++) points = withPoint(points, t, deflection, 1);
    for (let n = 0; n < 2; n++) points = withPoint(points, t, tactical, 1);
    expect(blockedAdd(trees, points, 60, t, anger)).toBe(
      "Needs 3 points in Improved Tactical Mastery",
    );
    points = withPoint(points, t, tactical, 1);
    expect(blockedAdd(trees, points, 60, t, anger)).toBeUndefined();
    points = withPoint(points, t, anger, 1);
    expect(blockedRemove(trees, points, t, tactical)).toBe(
      "Anger Management needs this at full rank",
    );
  });

  it("feeds a planned build into the stat totals", () => {
    const set = equippedSet(live);
    const value = (snapshot: typeof live, stat: string) =>
      statLines(set, snapshot, { buffs: false }).find((l) => l.stat === stat)!
        .value;
    const none = withPlannedTalents(live, "");
    const planned = withPlannedTalents(live, BUILD);
    // Deflection 2, Cruelty 5 and Shield Specialization 5 in the live build.
    expect(value(planned, "parry") - value(none, "parry")).toBeCloseTo(2, 5);
    expect(value(planned, "crit") - value(none, "crit")).toBeCloseTo(5, 5);
    expect(value(planned, "block") - value(none, "block")).toBeCloseTo(5, 5);
    // Anticipation is not in the live build: five ranks add 20 Defense.
    const [t, i] = find("Anticipation");
    const points = pointsFromString("WARRIOR", "");
    points[t][i] = 5;
    expect(
      value(withPlannedTalents(live, pointsToString(points)), "defense") -
        value(none, "defense"),
    ).toBe(20);
    expect(withPlannedTalents(live, undefined)).toBe(live);
  });
});
