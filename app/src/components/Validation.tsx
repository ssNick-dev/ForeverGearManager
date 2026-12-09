import { useMemo, useState } from 'react'
import { ARMORY_STATS, armoryChecks, parseArmoryJson, type ArmoryValues } from '../engine/armory'
import { exportedModifiers, summarize, validateSnapshot, type Check, type CheckGroup } from '../engine/validate'
import type { Snapshot } from '../lib/types'

const GROUPS: { id: CheckGroup; title: string; intro: string }[] = [
  {
    id: 'items',
    title: 'Items and base stats',
    intro: 'Item ratings added up against the game’s own rating totals, and class base stats against the game. Buffs and talents do not touch these, so every row must match.',
  },
  {
    id: 'formula',
    title: 'Formulas',
    intro: 'Each derived stat worked out from the attributes the game showed. A difference here is a flat talent or buff (Cruelty, Shield Specialization, Mark of the Wild armor) or a formula error.',
  },
  {
    id: 'totals',
    title: 'Totals',
    intro: 'The app’s totals (base, items and enchants, no talents or buffs) against the game. The difference is what buffs and talents added at export.',
  },
]

function format(value: number | undefined, unit: '' | '%'): string {
  if (value === undefined) return 'not exported'
  return unit === '%' ? `${value.toFixed(2)}%` : String(value)
}

function signed(value: number, unit: '' | '%'): string {
  const text = unit === '%' ? value.toFixed(2) : String(value)
  return value > 0 ? `+${text}` : text
}

function Row({ check }: { check: Check }) {
  const state = check.status === 'match' ? 'ok' : check.status === 'differs' ? 'warn' : 'bad'
  return (
    <tr>
      <td>
        <span className={`dot ${state}`} /> {check.label}
      </td>
      <td className="num">{format(check.computed, check.unit)}</td>
      <td className="num">{format(check.game, check.unit)}</td>
      <td className="num">{check.residual ? signed(check.residual, check.unit) : check.status === 'match' ? '✓' : ''}</td>
      <td className="muted small">{check.how}</td>
    </tr>
  )
}

/** Compares every number the app works out with what the game reported in the export. */
export function Validation({ snapshot }: { snapshot: Snapshot }) {
  const checks = useMemo(() => validateSnapshot(snapshot, exportedModifiers(snapshot)), [snapshot])
  const hasExtras = snapshot.talents !== undefined || snapshot.auras !== undefined
  const counts = summarize(checks)

  if (checks.length === 0) {
    return (
      <section className="panel">
        <h2>Validation</h2>
        <p className="muted">
          Validation needs a level 60 character exported from the game: base stats are only known at level 60, and
          sample data has nothing from the game to compare with.
        </p>
      </section>
    )
  }

  return (
    <div className="check">
      <section className="panel">
        <h2>Validation</h2>
        <p className="muted">
          {counts.match} of {checks.length} numbers match the game exactly.{' '}
          {hasExtras
            ? counts.differs === 0
              ? 'Talents and buffs from your export are included.'
              : `${counts.differs} differ after counting the talents and buffs in your export, so something on the character is not modelled yet.`
            : `${counts.differs} differ by talents or buffs, which this export does not include. Export again with addon 0.1.4 or later to have them counted.`}
        </p>
      </section>
      {GROUPS.map((group) => {
        const rows = checks.filter((c) => c.group === group.id)
        if (rows.length === 0) return null
        return (
          <section className="panel" key={group.id}>
            <h3>{group.title}</h3>
            <p className="muted small">{group.intro}</p>
            <table className="plain">
              <thead>
                <tr>
                  <th>Stat</th>
                  <th className="num">App</th>
                  <th className="num">Game</th>
                  <th className="num">Difference</th>
                  <th>How the app got it</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((check) => (
                  <Row key={`${check.group}.${check.label}`} check={check} />
                ))}
              </tbody>
            </table>
          </section>
        )
      })}
      <Armory snapshot={snapshot} />
    </div>
  )
}

const ARMORY_KEY = 'wim.armory.'

function readArmory(key: string): ArmoryValues {
  try {
    return JSON.parse(localStorage.getItem(ARMORY_KEY + key) ?? '{}') as ArmoryValues
  } catch {
    return {}
  }
}

/** The official Armory as a second source: the player enters what their Armory page shows. */
function Armory({ snapshot }: { snapshot: Snapshot }) {
  const key = snapshot.character.key
  const [values, setValues] = useState<ArmoryValues>(() => readArmory(key))
  const [pasteError, setPasteError] = useState<string | null>(null)
  const checks = useMemo(() => armoryChecks(snapshot, values), [snapshot, values])
  const byStat = new Map(checks.map((c) => [c.stat, c]))
  const matched = checks.filter((c) => c.status === 'match').length

  function update(next: ArmoryValues) {
    setValues(next)
    try {
      localStorage.setItem(ARMORY_KEY + key, JSON.stringify(next))
    } catch {
      // Remembering the numbers is a convenience only.
    }
  }

  function paste(text: string) {
    if (!text.trim()) return
    try {
      const found = parseArmoryJson(text)
      if (Object.keys(found).length === 0) setPasteError('No stats found in that JSON.')
      else {
        setPasteError(null)
        update({ ...values, ...found })
      }
    } catch {
      setPasteError('That is not JSON. Type the numbers in instead.')
    }
  }

  return (
    <section className="panel">
      <h3>Armory</h3>
      <p className="muted small">
        A second source that does not depend on the addon. Type in the numbers your character’s page on the official
        Armory shows. The Armory counts talents but not buffs, so the app compares its totals without buffs.
        {checks.length > 0 && ` ${matched} of ${checks.length} entered match.`}
      </p>
      <table className="plain">
        <thead>
          <tr>
            <th>Stat</th>
            <th className="num">App</th>
            <th className="num">Armory</th>
            <th className="num">Difference</th>
            <th>How the app got it</th>
          </tr>
        </thead>
        <tbody>
          {ARMORY_STATS.map(({ stat, label, unit }) => {
            const check = byStat.get(stat)
            const state = !check ? '' : check.status === 'match' ? 'ok' : 'bad'
            return (
              <tr key={stat}>
                <td>
                  <span className={`dot ${state}`} /> {label}
                </td>
                <td className="num">{check ? format(check.computed, check.unit).replace('.00%', '%') : ''}</td>
                <td className="num">
                  <input
                    className="num-input"
                    inputMode="decimal"
                    aria-label={`Armory ${label}`}
                    placeholder={unit === '%' ? '%' : ''}
                    value={values[stat] ?? ''}
                    onChange={(e) => update({ ...values, [stat]: e.target.value })}
                  />
                </td>
                <td className="num">{check ? (check.residual ? signed(check.residual, check.unit) : '✓') : ''}</td>
                <td className="muted small">{check?.how}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <p className="muted small">
        Or paste the character statistics JSON from the Blizzard profile API:{' '}
        <input className="armory-paste" aria-label="Armory statistics JSON" placeholder="{ … }" value="" onChange={(e) => paste(e.target.value)} />
        {pasteError && <span className="warn-text"> {pasteError}</span>}
      </p>
    </section>
  )
}
