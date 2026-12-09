import { describe, expect, it } from "vitest";
import {
  checkGoals,
  moveGoal,
  withRange,
  type StatGoal,
  type StatLine,
} from "../engine/sets";
import { loadBuilder } from "../lib/builderStore";

const line = (stat: string, value: number, unit: "" | "%" = ""): StatLine =>
  ({ stat, value, unit, basis: "table" }) as StatLine;
const lines = [
  line("defense", 430),
  line("hit", 7.5, "%"),
  line("stamina", 300),
];

describe("stat priorities and ranges", () => {
  it("reports a minimum not reached, a maximum passed and a row switched off", () => {
    const goals: StatGoal[] = [
      { stat: "defense", on: true, min: 440 },
      { stat: "hit", on: true, min: 6, max: 7 },
      { stat: "stamina", on: false, min: 500 },
    ];
    const [defense, hit, stamina] = checkGoals(goals, lines);
    expect([defense.met, defense.short, defense.over]).toEqual([false, 10, 0]);
    // Over the maximum still passes: the surplus is only wasted.
    expect([hit.met, hit.short, hit.over, hit.unit]).toEqual([
      true,
      0,
      0.5,
      "%",
    ]);
    expect([stamina.met, stamina.short]).toEqual([true, 0]);
  });

  it("moves a row in the priority order and stops at the ends", () => {
    const goals: StatGoal[] = [
      { stat: "a", on: true },
      { stat: "b", on: true },
      { stat: "c", on: true },
    ];
    expect(moveGoal(goals, "c", -1).map((g) => g.stat)).toEqual([
      "a",
      "c",
      "b",
    ]);
    expect(moveGoal(goals, "a", 1).map((g) => g.stat)).toEqual(["b", "a", "c"]);
    expect(moveGoal(goals, "a", -1)).toBe(goals);
    expect(moveGoal(goals, "c", 1)).toBe(goals);
  });

  it("keeps the minimum at or under the maximum", () => {
    const goal: StatGoal = { stat: "hit", on: true, min: 5, max: 8 };
    expect(withRange(goal, "min", 9)).toMatchObject({ min: 9, max: 9 });
    expect(withRange(goal, "max", 3)).toMatchObject({ min: 3, max: 3 });
    expect(withRange(goal, "max", undefined)).toMatchObject({
      min: 5,
      max: undefined,
    });
    expect(withRange(goal, "min", -4)).toMatchObject({ min: 0 });
  });

  it("reads baselines saved before priorities existed as minimums", () => {
    const store = new Map<string, string>();
    globalThis.localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    } as Storage;
    store.set(
      "wim.builder.v1.x",
      JSON.stringify({ baselines: { defense: 440, hit: 6 }, saved: [] }),
    );
    expect(loadBuilder("x").goals).toEqual([
      { stat: "defense", on: true, min: 440 },
      { stat: "hit", on: true, min: 6 },
    ]);
    store.set(
      "wim.builder.v1.x",
      JSON.stringify({
        goals: [{ stat: "hit", on: false, min: 6, max: 9 }],
        baselines: { defense: 440 },
      }),
    );
    expect(loadBuilder("x").goals).toEqual([
      { stat: "hit", on: false, min: 6, max: 9 },
    ]);
  });
});
