import { useEffect, useMemo, useState } from "react";
import {
  describeEffect,
  resolveTalents,
  talentTrees,
  type TalentDef,
} from "../engine/modifiers";
import { equippedSet, itemsByUid } from "../engine/sets";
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
  withPoint,
  type TalentPoints,
} from "../engine/talentPlan";
import { loadBuilder, saveBuilder } from "../lib/builderStore";
import { dbIconUrl } from "../lib/itemdb";
import { GameIcon } from "./GameIcon";
import type { Snapshot } from "../lib/types";
import { HoverTip, type TipLine } from "./HoverTip";

const COLUMNS = 4;

function sheetEffect(def: TalentDef, rank: number): string {
  if (!def.fx)
    return "Changes abilities only; it does not move the character sheet numbers.";
  const at = Math.max(rank, 1);
  const text = def.fx
    .map(([kind, stat, values]) =>
      describeEffect(kind, stat, values[at - 1] ?? 0),
    )
    .join(", ");
  return `${rank === 0 ? "At rank 1" : `At rank ${rank}`}: ${text}`;
}

/** A talent build the player can edit, starting from the talents the game exported. */
export function Talents({ snapshot }: { snapshot: Snapshot }) {
  const classToken = snapshot.character.class;
  const trees = useMemo(() => talentTrees(classToken), [classToken]);
  const characterKey = snapshot.character.key;
  const [plan, setPlan] = useState<string | undefined>(
    () => loadBuilder(characterKey).plannedTalents,
  );
  const [focus, setFocus] = useState<[number, number] | null>(null);
  const [pasted, setPasted] = useState("");
  /** Where the pointed-at talent's icon is; its tooltip opens beside it. */
  const [tipAt, setTipAt] = useState<DOMRect | null>(null);
  /** Why the last click did nothing. */
  const [refused, setRefused] = useState<string | undefined>();

  useEffect(() => {
    // Read again at save time: the Set builder keeps its own fields in the same record.
    saveBuilder(characterKey, {
      ...loadBuilder(characterKey),
      plannedTalents: plan,
    });
  }, [characterKey, plan]);

  const imported = useMemo(
    () => pointsFromTalents(classToken, snapshot.talents),
    [classToken, snapshot.talents],
  );
  const points: TalentPoints = useMemo(
    () =>
      plan !== undefined
        ? pointsFromString(classToken, plan)
        : snapshot.talents
          ? imported
          : emptyPoints(trees),
    [plan, classToken, snapshot.talents, imported, trees],
  );
  // An export without a level is planned at the level cap.
  const level = snapshot.character.level ?? 60;
  const limit = maxPoints(level);
  const used = spent(points);
  const importedText = pointsToString(imported);
  const isImported =
    snapshot.talents !== undefined && pointsToString(points) === importedText;

  const sheet = useMemo(() => {
    const byUid = itemsByUid(snapshot.items);
    const set = equippedSet(snapshot);
    const mainHand = set.mainHand ? byUid.get(set.mainHand) : undefined;
    const offHand = set.offHand ? byUid.get(set.offHand) : undefined;
    return resolveTalents(classToken, talentsFromPoints(classToken, points), {
      mainHand,
      shield: offHand?.slot === "Shield" && mainHand?.slot !== "Two-Hand",
    }).filter((t) => t.effects.length > 0);
  }, [snapshot, classToken, points]);

  if (trees.length === 0) {
    return (
      <section className="panel">
        <h2>Talents</h2>
        <p className="muted">
          There are no talent trees for this class in the app yet.
        </p>
      </section>
    );
  }

  const change = (tree: number, index: number, by: 1 | -1) => {
    const blocked =
      by === 1
        ? blockedAdd(trees, points, level, tree, index)
        : blockedRemove(trees, points, tree, index);
    setFocus([tree, index]);
    setRefused(blocked);
    if (!blocked) setPlan(pointsToString(withPoint(points, tree, index, by)));
  };
  const focused = focus ? trees[focus[0]].talents[focus[1]] : undefined;
  const focusedRank = focus ? points[focus[0]][focus[1]] : 0;
  const focusedBlock = focus
    ? blockedAdd(trees, points, level, focus[0], focus[1])
    : undefined;

  return (
    <div className="talents">
      <section className="panel">
        <div className="talent-head">
          <div>
            <h2>
              {trees.map((_, t) => `${treeTotal(points, t)}`).join(" / ")}
              <span className="muted talent-count">
                {used} of {limit} points spent
              </span>
            </h2>
            <p className="muted small">
              {isImported
                ? "From your last export"
                : "Planned build, counted on the Character tab"}{" "}
              <span
                className="hint"
                title="Click a talent to add a point. Right-click or use the minus to take one back."
              >
                ?
              </span>
            </p>
          </div>
          <div className="talent-actions">
            {snapshot.talents !== undefined && (
              <button
                type="button"
                disabled={isImported}
                onClick={() => setPlan(undefined)}
              >
                Back to exported talents
              </button>
            )}
            <button
              type="button"
              disabled={used === 0}
              onClick={() => setPlan("")}
            >
              Clear all
            </button>
          </div>
        </div>
      </section>

      <div className="talent-trees">
        {trees.map((tree, t) => {
          const rows = Math.max(...tree.talents.map((d) => d.r)) + 1;
          return (
            <section className="panel talent-tree" key={tree.name}>
              <h3>
                <span className="talent-tree-name">
                  <GameIcon name={tree.talents.reduce((a, b) => (b.r > a.r ? b : a)).i ?? ""} size={20} />
                  {tree.name}
                </span>{" "}
                <span className="muted">{treeTotal(points, t)}</span>
              </h3>
              <div
                className="talent-grid"
                style={{
                  gridTemplateRows: `repeat(${rows}, var(--icon))`,
                  gridTemplateColumns: `repeat(${COLUMNS}, var(--icon))`,
                }}
              >
                {tree.talents.map((def, i) => {
                  const rank = points[t][i];
                  const blocked = blockedAdd(trees, points, level, t, i);
                  const state =
                    rank >= def.m
                      ? "full"
                      : rank > 0
                        ? "some"
                        : blocked
                          ? "locked"
                          : "open";
                  return (
                    <div
                      className={`talent ${state}`}
                      key={def.id}
                      style={{ gridRow: def.r + 1, gridColumn: def.c + 1 }}
                    >
                      <button
                        type="button"
                        className="talent-icon"
                        aria-label={`${def.n}, rank ${rank} of ${def.m}`}
                        style={
                          def.i
                            ? { backgroundImage: `url(${dbIconUrl(def.i)})` }
                            : undefined
                        }
                        onClick={() => change(t, i, 1)}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          change(t, i, -1);
                        }}
                        onMouseEnter={(e) => {
                          if (focus?.[0] !== t || focus?.[1] !== i)
                            setRefused(undefined);
                          setFocus([t, i]);
                          setTipAt(e.currentTarget.getBoundingClientRect());
                        }}
                        onMouseLeave={() => setTipAt(null)}
                        onFocus={() => setFocus([t, i])}
                      />
                      <span className="talent-rank">
                        {rank}/{def.m}
                      </span>
                      {rank > 0 && (
                        <button
                          type="button"
                          className="talent-minus"
                          aria-label={`Take a point out of ${def.n}`}
                          onClick={() => change(t, i, -1)}
                        >
                          −
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>

      {tipAt && focused && focus && (
        <HoverTip
          tip={{
            anchor: tipAt,
            title: focused.n,
            meta: `Rank ${focusedRank} of ${focused.m}`,
            lines: [
              { text: sheetEffect(focused, focusedRank), tone: focused.fx ? "effect" : "muted" },
              ...(focused.p
                ? [
                    {
                      text: `Needs ${trees[focus[0]].talents.find((d) => d.r === focused.p![0] && d.c === focused.p![1])?.n} at full rank.`,
                      tone: "muted",
                    } as TipLine,
                  ]
                : []),
              ...(refused
                ? [{ text: `${refused}.`, tone: "warn" } as TipLine]
                : focusedBlock && focusedRank < focused.m
                  ? [{ text: `${focusedBlock}.`, tone: "warn" } as TipLine]
                  : []),
              { text: "Click to add a point, right-click to take one back.", tone: "muted" },
            ],
          }}
        />
      )}
      <div className="talent-foot">
        <section className="panel">
          <h3>{focused ? focused.n : "Talent"}</h3>
          {focused && focus ? (
            <>
              <p>
                Rank {focusedRank} of {focused.m}
                {focused.p && (
                  <span className="muted">
                    {" "}
                    · needs{" "}
                    {
                      trees[focus[0]].talents.find(
                        (d) => d.r === focused.p![0] && d.c === focused.p![1],
                      )?.n
                    }{" "}
                    at full rank
                  </span>
                )}
              </p>
              <p className="muted">{sheetEffect(focused, focusedRank)}</p>
              {refused ? (
                <p className="talent-refused small">{refused}.</p>
              ) : (
                focusedBlock &&
                focusedRank < focused.m && (
                  <p className="muted small">{focusedBlock}.</p>
                )
              )}
              <p className="small">
                <a
                  href={`https://www.wowhead.com/forever/spell=${focused.id}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  What it does, on Wowhead
                </a>
              </p>
            </>
          ) : (
            <p className="muted">
              Point at a talent to see what it adds to the character sheet.
            </p>
          )}
        </section>

        <section className="panel">
          <h3>What this build adds to the character sheet</h3>
          {sheet.length === 0 ? (
            <p className="muted">
              Nothing yet. Talents that only change abilities are not listed.
            </p>
          ) : (
            <ul className="extras-list">
              {sheet.map((t) => (
                <li
                  key={`${t.tree}.${t.name}`}
                  className={t.inactive ? "off" : ""}
                >
                  <span>
                    {t.name} {t.rank}/{t.max}
                  </span>
                  <span className="muted">
                    {t.inactive ? t.inactive : t.effects.join(", ")}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p className="muted small">
            Amounts come from the WoWSims Forever spell data. Worn gear decides
            whether weapon and shield talents count.
          </p>
        </section>

        <section className="panel">
          <h3>Share or load a build</h3>
          <p className="muted small">
            This is the same talent text WoWSims and the WowSims Exporter addon
            use.
          </p>
          <input
            className="talent-string"
            readOnly
            value={pointsToString(points)}
            aria-label="Talent text for this build"
            onFocus={(e) => e.target.select()}
          />
          <div className="talent-load">
            <input
              value={pasted}
              placeholder="Paste talent text to load it"
              aria-label="Talent text to load"
              onChange={(e) => setPasted(e.target.value.trim())}
            />
            <button
              type="button"
              disabled={
                !/^[0-9-]+$/.test(pasted) ||
                spent(pointsFromString(classToken, pasted)) > limit
              }
              onClick={() => {
                setPlan(pointsToString(pointsFromString(classToken, pasted)));
                setPasted("");
              }}
            >
              Load
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
