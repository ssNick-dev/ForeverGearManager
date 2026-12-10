import { useEffect, useMemo, useState } from "react";
import {
  buffCounts,
  buffGroups,
  buffName,
  exportedBuffIds,
  toggleBuff,
  uncatalogued,
  weakerBuffs,
  type BuffChoice,
  type BuffGroup,
} from "../engine/buffPlan";
import { resolveAuras } from "../engine/modifiers";
import { loadBuilder, saveBuilder } from "../lib/builderStore";
import { useSpellIconUrl } from "../lib/icons";
import { dbIconUrl } from "../lib/itemdb";
import { statShort } from "../lib/stats";
import type { Snapshot } from "../lib/types";
import { HoverTip, type Tip, type TipLine } from "./HoverTip";

function effectOf(id: number): { effects: string[]; observed: boolean } {
  const [aura] = resolveAuras([{ id }]);
  return { effects: aura.effects, observed: aura.source === "observed" };
}

const PERCENT = new Set(["crit", "hit", "dodge", "parry", "block"]);

/** What a buff gives, short enough to sit under its icon: "+25 Str". */
function shortEffects(id: number): string[] {
  // The same stat named twice (two effects of one spell) reads as one amount.
  const sums = new Map<string, { kind: string; stat: string; amount: number }>();
  for (const [kind, stat, amount] of resolveAuras([{ id }])[0].raw ?? []) {
    const known = sums.get(`${kind}:${stat}`);
    if (known) known.amount += amount;
    else sums.set(`${kind}:${stat}`, { kind, stat, amount });
  }
  return [...sums.values()].map(({ kind, stat, amount }) => {
    const name = stat === "all" ? "All" : stat.split("+").map(statShort).join("/");
    const unit = kind === "statPct" || PERCENT.has(stat) ? "%" : "";
    return `${amount < 0 ? "" : "+"}${amount}${unit} ${name}`;
  });
}

interface Entry {
  id: number;
  name: string;
  icon?: string;
  level?: number;
  /** Other consumables that give the very same buff. */
  also: string[];
  choice?: BuffChoice;
}

/** One entry per buff: several foods can give the same buff, and they show as one icon. */
function entriesOf(group: BuffGroup): Entry[] {
  const byId = new Map<number, Entry>();
  for (const choice of group.items) {
    const known = byId.get(choice.id);
    if (known) known.also.push(choice.n);
    else
      byId.set(choice.id, {
        id: choice.id,
        name: choice.n,
        icon: choice.i,
        level: choice.l,
        also: [],
        choice,
      });
  }
  return [...byId.values()];
}

function tipFor(entry: Entry, anchor: DOMRect, single: boolean): Tip {
  const { effects, observed } = effectOf(entry.id);
  const lines: TipLine[] = effects.map((text) => ({ text, tone: "effect" }));
  if (effects.length === 0)
    lines.push({ text: "No effect on the character sheet numbers known.", tone: "muted" });
  if (observed) lines.push({ text: "Measured in game.", tone: "muted" });
  if (entry.also.length > 0)
    lines.push({
      text: `Same buff from: ${entry.also.slice(0, 6).join(", ")}${entry.also.length > 6 ? ` and ${entry.also.length - 6} more` : ""}`,
      tone: "muted",
    });
  if (single) lines.push({ text: "One of these at a time.", tone: "muted" });
  return {
    anchor,
    title: entry.name,
    meta: entry.level ? `Requires level ${entry.level}` : undefined,
    lines,
  };
}

function BuffIcon({
  entry,
  on,
  hidden,
  onToggle,
  onTip,
}: {
  entry: Entry;
  on: boolean;
  hidden: boolean;
  onToggle: () => void;
  onTip: (anchor: DOMRect | null) => void;
}) {
  // Buffs whose icon the game data does not name are looked up by spell id.
  const found = useSpellIconUrl(entry.icon ? undefined : entry.id);
  const url = entry.icon ? dbIconUrl(entry.icon) : found;
  if (hidden) return null;
  const labels = shortEffects(entry.id);
  return (
    <button
      type="button"
      className={on ? "buff-cell on" : "buff-cell"}
      aria-pressed={on}
      aria-label={entry.name}
      onClick={onToggle}
      onMouseEnter={(e) => onTip(e.currentTarget.firstElementChild!.getBoundingClientRect())}
      onMouseLeave={() => onTip(null)}
      onFocus={(e) => onTip(e.currentTarget.firstElementChild!.getBoundingClientRect())}
      onBlur={() => onTip(null)}
    >
      <span className="buff-tile" style={url ? { backgroundImage: `url(${url})` } : undefined}>
        {!url && <span aria-hidden="true">?</span>}
      </span>
      <span className="buff-label">
        {labels.slice(0, 2).map((label) => (
          <span key={label}>{label}</span>
        ))}
        {labels.length > 2 && <span>+{labels.length - 2} more</span>}
      </span>
    </button>
  );
}

/** Raid buffs and consumables the player counts in the character sheet. */
export function Buffs({ snapshot }: { snapshot: Snapshot }) {
  const characterKey = snapshot.character.key;
  const [chosen, setChosen] = useState<number[] | undefined>(
    () => loadBuilder(characterKey).plannedBuffs,
  );
  useEffect(() => {
    // Read again at save time: other screens keep their own fields in the same record.
    saveBuilder(characterKey, {
      ...loadBuilder(characterKey),
      plannedBuffs: chosen,
    });
  }, [characterKey, chosen]);

  const exported = useMemo(() => exportedBuffIds(snapshot), [snapshot]);
  // A plan saved earlier may hold buffs that change nothing; they are not shown or counted.
  const plan = useMemo(
    () => (chosen ?? exported).filter(buffCounts),
    [chosen, exported],
  );
  const groups = buffGroups();
  const same =
    chosen === undefined ||
    (chosen.length === exported.length &&
      chosen.every((id) => exported.includes(id)));
  // Buffs seen on the character that the list below does not have, such as world buffs.
  const extra = useMemo(
    () => uncatalogued([...new Set([...exported, ...plan])]),
    [exported, plan],
  );
  const toggleExtra = (id: number) =>
    setChosen(plan.includes(id) ? plan.filter((x) => x !== id) : [...plan, id]);

  const [query, setQuery] = useState("");
  const [showAll, setShowAll] = useState(false);
  const level = snapshot.character.level ?? 60;
  // Lower ranks and levelling consumables that a stronger buff of the same kind beats.
  const weaker = useMemo(
    () => new Map(groups.map((g) => [g.id, weakerBuffs(g, level)])),
    [groups, level],
  );
  const hiddenCount = [...weaker.values()].reduce((n, set) => n + set.size, 0);
  const [tip, setTip] = useState<Tip | null>(null);
  const text = query.trim().toLowerCase();
  const matches = (entry: Entry) =>
    !text ||
    [entry.name, ...entry.also, ...effectOf(entry.id).effects].some((t) =>
      t.toLowerCase().includes(text),
    );
  const sections: { id: string; label: string; single: boolean; entries: Entry[]; toggle: (entry: Entry) => void }[] = [
    ...(extra.length > 0
      ? [
          {
            id: "seen",
            label: "Seen on you",
            single: false,
            entries: extra.map((id) => ({ id, name: buffName(id, snapshot), also: [] })),
            toggle: (entry: Entry) => toggleExtra(entry.id),
          },
        ]
      : []),
    ...groups.map((group) => ({
      id: group.id,
      label: group.label,
      single: group.single === true,
      // A weaker buff stays in view while it is counted or was up at export.
      entries: entriesOf(group).filter(
        (e) =>
          showAll ||
          !weaker.get(group.id)?.has(e.id) ||
          plan.includes(e.id) ||
          exported.includes(e.id),
      ),
      toggle: (entry: Entry) => setChosen(toggleBuff(plan, group, entry.choice!)),
    })),
  ];

  return (
    <div className="buffs">
      <section className="panel buffs-bar">
        <h2>
          Buffs <span className="muted talent-count">{plan.length} counted</span>{" "}
          <span
            className="hint"
            title={`Click an icon to count or drop a buff; point at one to see what it gives. ${
              same
                ? snapshot.auras !== undefined
                  ? "These are the buffs that were up when you exported."
                  : "This export had no buffs."
                : "This is your own choice, counted in place of the buffs in your export."
            } Only buffs whose amounts are in the WoWSims Forever data are listed; totems and auras that work through a second spell may be missing.`}
          >
            ?
          </span>
        </h2>
        <input
          className="search"
          value={query}
          placeholder="Search by name or stat"
          aria-label="Search buffs"
          onChange={(e) => setQuery(e.target.value)}
        />
        <div className="talent-actions">
          <label className="buffs-all" title={`${hiddenCount} lower-level buffs are hidden: a higher rank or a higher-level consumable gives more of exactly the same stats.`}>
            <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />
            Show lower-level buffs
          </label>
          {snapshot.auras !== undefined && (
            <button type="button" className="secondary" disabled={same} onClick={() => setChosen(undefined)}>
              Back to buffs at export
            </button>
          )}
          <button type="button" className="secondary" disabled={plan.length === 0} onClick={() => setChosen([])}>
            Clear all
          </button>
        </div>
      </section>

      <div className="buff-sections">
        {sections.map((section) => {
          const chosenHere = section.entries.filter((e) => plan.includes(e.id)).length;
          return (
            <section className="buff-section" key={section.id}>
              <h3>
                {section.label}
                <span className="muted buff-count">{chosenHere > 0 ? chosenHere : ""}</span>
              </h3>
              <div className="buff-tiles">
                {section.entries.map((entry) => (
                  <BuffIcon
                    key={entry.id}
                    entry={entry}
                    on={plan.includes(entry.id)}
                    hidden={!matches(entry)}
                    onToggle={() => section.toggle(entry)}
                    onTip={(anchor) => setTip(anchor ? tipFor(entry, anchor, section.single) : null)}
                  />
                ))}
              </div>
            </section>
          );
        })}
      </div>
      {tip && <HoverTip tip={tip} />}
    </div>
  );
}
