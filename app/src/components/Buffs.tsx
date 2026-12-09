import { useEffect, useMemo, useState } from "react";
import {
  buffCounts,
  buffGroups,
  buffName,
  exportedBuffIds,
  toggleBuff,
  uncatalogued,
  type BuffChoice,
  type BuffGroup,
} from "../engine/buffPlan";
import { resolveAuras } from "../engine/modifiers";
import { loadBuilder, saveBuilder } from "../lib/builderStore";
import { dbIconUrl } from "../lib/itemdb";
import type { Snapshot } from "../lib/types";

/** Groups longer than this get a search box and start with only the highest level entries. */
const LONG_GROUP = 16;

function effectText(id: number): { text: string; observed: boolean } {
  const [aura] = resolveAuras([{ id }]);
  return {
    text:
      aura.effects.length > 0
        ? aura.effects.join(", ")
        : "no effect on the character sheet numbers known",
    observed: aura.source === "observed",
  };
}

function BuffButton({
  name,
  id,
  icon,
  level,
  on,
  onToggle,
}: {
  name: string;
  id: number;
  icon?: string;
  level?: number;
  on: boolean;
  onToggle: () => void;
}) {
  const effect = effectText(id);
  return (
    <button
      type="button"
      className={on ? "buff on" : "buff"}
      aria-pressed={on}
      onClick={onToggle}
    >
      <span
        className="buff-icon"
        style={
          icon ? { backgroundImage: `url(${dbIconUrl(icon)})` } : undefined
        }
        aria-hidden="true"
      />
      <span className="buff-text">
        <span className="buff-name">
          {name}
          {level ? <span className="buff-level"> level {level}</span> : null}
        </span>
        <span className="buff-effect">
          {effect.text}
          {effect.observed ? " (measured in game)" : ""}
        </span>
      </span>
    </button>
  );
}

function Group({
  group,
  plan,
  onToggle,
}: {
  group: BuffGroup;
  plan: number[];
  onToggle: (choice: BuffChoice) => void;
}) {
  const [query, setQuery] = useState("");
  const [all, setAll] = useState(false);
  const long = group.items.length > LONG_GROUP;
  const chosen = group.items.filter(
    (i, n, list) =>
      plan.includes(i.id) && list.findIndex((o) => o.id === i.id) === n,
  ).length;
  const text = query.trim().toLowerCase();
  const matching = group.items.filter(
    (i) =>
      !text ||
      i.n.toLowerCase().includes(text) ||
      effectText(i.id).text.toLowerCase().includes(text),
  );
  // The list comes sorted by level, highest first. Chosen entries always show.
  const shown =
    !long || all || text
      ? matching
      : matching.filter((i, n) => n < LONG_GROUP || plan.includes(i.id));
  return (
    <section className="panel buff-group">
      <div className="buff-group-head">
        <h3>
          {group.label}{" "}
          <span className="muted buff-count">
            {chosen > 0 ? `${chosen} chosen` : "none"}
            {group.single ? " · one at a time" : ""}
          </span>
        </h3>
        {long && (
          <input
            value={query}
            placeholder="Search by name or stat"
            aria-label={`Search ${group.label}`}
            onChange={(e) => setQuery(e.target.value)}
          />
        )}
      </div>
      <div className="buff-list">
        {shown.map((choice) => (
          <BuffButton
            key={`${choice.id}.${choice.item ?? choice.n}`}
            name={choice.n}
            id={choice.id}
            icon={choice.i}
            level={choice.l}
            on={plan.includes(choice.id)}
            onToggle={() => onToggle(choice)}
          />
        ))}
      </div>
      {shown.length === 0 && <p className="muted small">Nothing matches.</p>}
      {long && !text && matching.length > shown.length && (
        <button type="button" className="link" onClick={() => setAll(true)}>
          Show all {matching.length}
        </button>
      )}
    </section>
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

  return (
    <div className="buffs">
      <section className="panel">
        <div className="talent-head">
          <div>
            <h2>
              Buffs{" "}
              <span className="muted talent-count">{plan.length} counted</span>
            </h2>
            <p className="muted small">
              {same
                ? snapshot.auras !== undefined
                  ? "These are the buffs that were up when you exported."
                  : "This export had no buffs. Pick the ones you want counted."
                : "Your own choice of buffs. The Character screen counts these in place of the ones in your export."}{" "}
              Only buffs whose amounts are in the WoWSims Forever data are
              listed; totems and auras that work through a second spell may be
              missing.
            </p>
          </div>
          <div className="talent-actions">
            {snapshot.auras !== undefined && (
              <button
                type="button"
                disabled={same}
                onClick={() => setChosen(undefined)}
              >
                Back to buffs at export
              </button>
            )}
            <button
              type="button"
              disabled={plan.length === 0}
              onClick={() => setChosen([])}
            >
              Clear all
            </button>
          </div>
        </div>
      </section>

      {extra.length > 0 && (
        <section className="panel buff-group">
          <div className="buff-group-head">
            <h3>
              Seen on your character{" "}
              <span className="muted buff-count">
                world buffs and others not in the lists below
              </span>
            </h3>
          </div>
          <div className="buff-list">
            {extra.map((id) => (
              <BuffButton
                key={id}
                name={buffName(id, snapshot)}
                id={id}
                on={plan.includes(id)}
                onToggle={() => toggleExtra(id)}
              />
            ))}
          </div>
        </section>
      )}

      {groups.map((group) => (
        <Group
          key={group.id}
          group={group}
          plan={plan}
          onToggle={(choice) => setChosen(toggleBuff(plan, group, choice))}
        />
      ))}
    </div>
  );
}
