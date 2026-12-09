import { useState } from "react";
import { RULES } from "../engine/rules";
import {
  checkGoals,
  moveGoal,
  withRange,
  type GoalResult,
  type StatGoal,
  type StatLine,
} from "../engine/sets";
import { formatStat } from "../lib/format";
import { statLabel } from "../lib/stats";

function show(value: number, unit: string): string {
  return unit === "%" ? `${value.toFixed(2)}%` : formatStat(value);
}

/** Top of a row's slider: a round number comfortably above everything the row holds. Display only. */
function scaleFor(r: GoalResult): number {
  const top = Math.max(r.value, r.min ?? 0, r.max ?? 0, 1) * 1.5;
  const step = 10 ** Math.floor(Math.log10(top));
  return Math.ceil(top / (step / 2)) * (step / 2);
}

function NumberBox({
  value,
  label,
  placeholder,
  step,
  onChange,
}: {
  value: number | undefined;
  label: string;
  placeholder: string;
  step: number;
  onChange: (v: number | undefined) => void;
}) {
  return (
    <input
      className="num-input goal-num"
      type="number"
      min={0}
      step={step}
      value={value ?? ""}
      placeholder={placeholder}
      aria-label={label}
      onChange={(e) =>
        onChange(
          e.target.value === "" || Number.isNaN(Number(e.target.value))
            ? undefined
            : Number(e.target.value),
        )
      }
    />
  );
}

function Row({
  r,
  first,
  last,
  onChange,
  onMove,
  onRemove,
}: {
  r: GoalResult;
  first: boolean;
  last: boolean;
  onChange: (g: StatGoal) => void;
  onMove: (by: -1 | 1) => void;
  onRemove: () => void;
}) {
  const name = statLabel(r.stat);
  const goal: StatGoal = { stat: r.stat, on: r.on, min: r.min, max: r.max };
  const scale = scaleFor(r);
  const step = r.unit === "%" ? 0.5 : 1;
  const pct = (v: number) =>
    `${Math.max(0, Math.min(100, (v / scale) * 100))}%`;
  const lo = r.min ?? 0;
  const hi = r.max ?? scale;
  const state = !r.on
    ? "off"
    : r.short > 0
      ? "short"
      : r.over > 0
        ? "over"
        : "met";
  return (
    <div className={`goal ${state}`}>
      <div className="goal-top">
        <label className="check-label goal-name">
          <input
            type="checkbox"
            checked={r.on}
            onChange={(e) => onChange({ ...goal, on: e.target.checked })}
            aria-label={`Count ${name}`}
          />
          {name}
        </label>
        <span className="goal-value">{show(r.value, r.unit)}</span>
        <span className="goal-moves">
          <button
            type="button"
            className="ghost"
            disabled={first}
            onClick={() => onMove(-1)}
            aria-label={`Move ${name} up`}
          >
            ↑
          </button>
          <button
            type="button"
            className="ghost"
            disabled={last}
            onClick={() => onMove(1)}
            aria-label={`Move ${name} down`}
          >
            ↓
          </button>
          <button
            type="button"
            className="ghost"
            onClick={onRemove}
            aria-label={`Remove ${name}`}
          >
            ✕
          </button>
        </span>
      </div>
      <div className="goal-range">
        <NumberBox
          value={r.min}
          label={`Minimum ${name}`}
          placeholder="min"
          step={step}
          onChange={(v) => onChange(withRange(goal, "min", v))}
        />
        <div className="goal-slider">
          <div className="goal-track" />
          <div
            className="goal-band"
            style={{ left: pct(lo), right: `calc(100% - ${pct(hi)})` }}
          />
          <div
            className="goal-mark"
            style={{ left: pct(r.value) }}
            title={`Now ${show(r.value, r.unit)}`}
          />
          <input
            type="range"
            min={0}
            max={scale}
            step={step}
            value={lo}
            disabled={!r.on}
            aria-label={`Minimum ${name} slider`}
            onChange={(e) =>
              onChange(
                withRange(goal, "min", Number(e.target.value) || undefined),
              )
            }
          />
          <input
            type="range"
            min={0}
            max={scale}
            step={step}
            value={hi}
            disabled={!r.on}
            aria-label={`Maximum ${name} slider`}
            // Dragged to the far right means no maximum.
            onChange={(e) =>
              onChange(
                withRange(
                  goal,
                  "max",
                  Number(e.target.value) >= scale
                    ? undefined
                    : Number(e.target.value),
                ),
              )
            }
          />
        </div>
        <NumberBox
          value={r.max}
          label={`Maximum ${name}`}
          placeholder="max"
          step={step}
          onChange={(v) => onChange(withRange(goal, "max", v))}
        />
      </div>
      {r.on && (r.min !== undefined || r.max !== undefined) && (
        <div className="goal-note small">
          {r.short > 0
            ? `${show(r.short, r.unit)} short of the minimum`
            : r.over > 0
              ? `${show(r.over, r.unit)} over the maximum, which earns nothing`
              : "Inside the range"}
        </div>
      )}
    </div>
  );
}

/**
 * Stat priorities and ranges, laid out like Destiny Item Manager's loadout
 * optimizer: a row per stat with an on/off box, its place in the order, and a
 * minimum and maximum.
 */
export function StatGoals({
  goals,
  lines,
  choices,
  onChange,
}: {
  goals: StatGoal[];
  lines: StatLine[];
  choices: string[];
  onChange: (goals: StatGoal[]) => void;
}) {
  const [newStat, setNewStat] = useState("");
  const results = checkGoals(goals, lines);
  const limited = results.filter((r) => r.on && r.min !== undefined);
  const free = choices.filter((stat) => !goals.some((g) => g.stat === stat));
  const add = (stat: string, min?: number) =>
    onChange([...goals, { stat, on: true, min }]);
  return (
    <section className="panel goals">
      <header className="panel-head">
        <h2>
          Stat priorities{" "}
          <span
            className="hint"
            title="A minimum is a limit the set must reach. A maximum is where more stops being worth anything. The order is what the optimizer will push first once every minimum is met."
          >
            ?
          </span>
        </h2>
        {limited.length > 0 && (
          <span className={limited.every((r) => r.met) ? "gain" : "loss"}>
            {limited.filter((r) => r.met).length} of {limited.length} minimums
            met
          </span>
        )}
      </header>
      {results.map((r, i) => (
        <Row
          key={r.stat}
          r={r}
          first={i === 0}
          last={i === results.length - 1}
          onChange={(g) =>
            onChange(goals.map((x) => (x.stat === g.stat ? g : x)))
          }
          onMove={(by) => onChange(moveGoal(goals, r.stat, by))}
          onRemove={() => onChange(goals.filter((x) => x.stat !== r.stat))}
        />
      ))}
      <div className="baseline-add">
        <select
          value={newStat}
          onChange={(e) => setNewStat(e.target.value)}
          aria-label="Stat to add"
        >
          <option value="">Add a stat…</option>
          {free.map((stat) => (
            <option key={stat} value={stat}>
              {statLabel(stat)}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="secondary"
          disabled={!newStat}
          onClick={() => {
            add(newStat);
            setNewStat("");
          }}
        >
          Add
        </button>
      </div>
      {!goals.some((g) => g.stat === "defense") &&
        choices.includes("defense") && (
          <button
            type="button"
            className="link small"
            onClick={() => add("defense", RULES.defenseCritImmunity.value)}
          >
            Use the raid tank Defense cap ({RULES.defenseCritImmunity.value})
          </button>
        )}
    </section>
  );
}
