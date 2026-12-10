import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  buffGroups,
  exportedBuffIds,
  toggleBuff,
  uncatalogued,
  weakerBuffs,
  withPlannedBuffs,
} from "../engine/buffPlan";
import { resolveAuras } from "../engine/modifiers";
import { equippedSet, statLines } from "../engine/sets";
import { parseImport } from "../lib/importer";

const live = parseImport(
  readFileSync(
    new URL("./fixtures/nightelf-warrior-60-v0.1.4.txt", import.meta.url),
    "utf8",
  ),
)[0];
const groups = buffGroups();
const group = (id: string) => groups.find((g) => g.id === id)!;
const pick = (groupId: string, name: string) =>
  group(groupId).items.find((i) => i.n === name)!;
const value = (plan: number[], stat: string) =>
  statLines(equippedSet(live), withPlannedBuffs(live, plan), {
    talents: false,
  }).find((l) => l.stat === stat)!.value;

describe("buff catalogue", () => {
  it("lists only buffs whose effect on the sheet is known", () => {
    for (const g of groups) {
      expect(g.items.length, g.id).toBeGreaterThan(0);
      for (const choice of g.items) {
        const [resolved] = resolveAuras([{ id: choice.id }]);
        expect(resolved.effects.length, `${g.id} ${choice.n}`).toBeGreaterThan(
          0,
        );
      }
    }
    expect(groups.map((g) => g.id)).toEqual([
      "raid",
      "party",
      "flask",
      "elixir",
      "food",
      "scroll",
      "other",
    ]);
  });

  it("carries the buffs the live character had, with the amounts the game showed", () => {
    // Validated against the live sheet in modifiers.test.ts: Mark of the Wild and Power Word: Fortitude.
    expect(pick("raid", "Mark of the Wild").id).toBe(9885);
    expect(pick("raid", "Power Word: Fortitude").id).toBe(10938);
    expect(exportedBuffIds(live)).toContain(9885);
    // Find Minerals was up too, and changes nothing on the sheet: it is not tracked.
    expect(live.auras?.some((x) => x.id === 2580)).toBe(true);
    expect(exportedBuffIds(live)).not.toContain(2580);
    expect(uncatalogued([2580, 460939])).toEqual([460939]);
    // Might of Stormwind is a world buff the catalogue does not have; it stays pickable from the export.
    expect(uncatalogued(exportedBuffIds(live))).toContain(460939);
  });
});

describe("choosing buffs", () => {
  it("keeps one flask, one food and one rank of a buff", () => {
    const [a, b] = group("flask").items;
    expect(
      toggleBuff(toggleBuff([], group("flask"), a), group("flask"), b),
    ).toEqual([b.id]);
    const [f1, f2] = group("food").items.filter(
      (x, i, all) => all.findIndex((y) => y.id === x.id) === i,
    );
    expect(toggleBuff([f1.id], group("food"), f2)).toEqual([f2.id]);
    const ranks = group("raid").items.filter(
      (i) => i.x === "greaterBlessingOfMight",
    );
    expect(ranks.length).toBe(2);
    expect(toggleBuff([ranks[0].id, 9885], group("raid"), ranks[1])).toEqual([
      9885,
      ranks[1].id,
    ]);
    const elixirs = group("elixir").items;
    expect(toggleBuff([elixirs[0].id], group("elixir"), elixirs[1])).toEqual([
      elixirs[0].id,
      elixirs[1].id,
    ]);
    expect(toggleBuff([elixirs[0].id], group("elixir"), elixirs[0])).toEqual(
      [],
    );
  });

  it("feeds the chosen buffs into the stat totals", () => {
    const titans = pick("flask", "Flask of the Titans");
    expect(value([titans.id], "health") - value([], "health")).toBe(1200);
    // Fortitude: 70 Stamina, at the 15 health per Stamina validated against the live sheet.
    expect(value([10938], "stamina") - value([], "stamina")).toBe(70);
    expect(value([10938], "health") - value([], "health")).toBe(1050);
    const devotion = pick("party", "Devotion Aura");
    expect(value([devotion.id], "armor") - value([], "armor")).toBe(735);
    expect(withPlannedBuffs(live, undefined)).toBe(live);
  });
});

describe("weaker buffs", () => {
  it("hides lower ranks but keeps the best and buffs with other stats", () => {
    const scrolls = weakerBuffs(group("scroll"), 60);
    expect(scrolls.has(pick("scroll", "Scroll of Strength III").id)).toBe(true);
    expect(scrolls.has(pick("scroll", "Scroll of Strength IV").id)).toBe(false);
    const elixirs = weakerBuffs(group("elixir"), 60);
    // Mongoose adds crit as well, so it does not replace Greater Agility.
    expect(elixirs.has(pick("elixir", "Elixir of Greater Agility").id)).toBe(false);
    expect(elixirs.has(pick("elixir", "Elixir of Lesser Agility").id)).toBe(true);
  });
  it("keeps a lower rank when the character cannot use the better one yet", () => {
    const scrolls = weakerBuffs(group("scroll"), 40);
    expect(scrolls.has(pick("scroll", "Scroll of Strength III").id)).toBe(false);
  });
});
