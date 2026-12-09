import { useState } from 'react'
import type { Snapshot } from '../lib/types'

/** What the addon found on the game client. This is the phase 0 report. */
export function AddonCheck({ snapshot }: { snapshot: Snapshot }) {
  const [copied, setCopied] = useState(false)
  // Shown for manual copying when the browser refuses clipboard access.
  const [showReport, setShowReport] = useState(false)
  const meta = snapshot.meta
  const gear = snapshot.items.filter((i) => i.slot)
  const count = (source: string) => gear.filter((i) => i.statSource === source).length
  const bankItems = snapshot.items.filter((i) => i.location === 'bank').length

  const findings: [string, string, 'ok' | 'warn' | 'bad'][] = [
    [
      'Bank contents',
      snapshot.bankScannedAt
        ? `${bankItems} items from containers ${meta?.bankBagIds?.join(', ') || 'unknown'}`
        : 'Not scanned. Open the bank in game, then export again.',
      snapshot.bankScannedAt ? (bankItems > 0 ? 'ok' : 'warn') : 'bad',
    ],
    [
      'Item stats from the game',
      `${count('game')} of ${gear.length} pieces of gear`,
      gear.length > 0 && count('game') === gear.length ? 'ok' : count('game') > 0 ? 'warn' : 'bad',
    ],
    ['Item stats from tooltip text', `${count('tooltip')} pieces`, count('tooltip') > 0 ? 'warn' : 'ok'],
    ['Gear with no stats found', `${count('none')} pieces`, count('none') > 0 ? 'warn' : 'ok'],
    [
      'Items still loading at export',
      snapshot.pending > 0 ? `${snapshot.pending}. Run /fge again and re-import.` : 'None',
      snapshot.pending > 0 ? 'warn' : 'ok',
    ],
    [
      'Character sheet totals',
      `${Object.keys(snapshot.sheet).length} values exported`,
      Object.keys(snapshot.sheet).length > 4 ? 'ok' : 'warn',
    ],
  ]

  const report = JSON.stringify(
    { addon: snapshot.addonVersion, meta, sheet: snapshot.sheet, findings: findings.map(([k, v]) => `${k}: ${v}`) },
    null,
    2,
  )

  if (!meta) {
    return (
      <section className="panel">
        <h2>Addon check</h2>
        <p className="muted">This character came from sample data, so there is nothing from the game to check.</p>
      </section>
    )
  }

  return (
    <div className="check">
      <section className="panel">
        <header className="panel-head">
          <h2>Addon check</h2>
          <button
            className="secondary"
            onClick={() => {
              navigator.clipboard.writeText(report).then(
                () => setCopied(true),
                () => setShowReport(true),
              )
            }}
          >
            {copied ? 'Copied' : 'Copy report'}
          </button>
        </header>
        <p className="muted">
          Game {meta.gameVersion ?? '?'} build {meta.build ?? '?'}, interface {meta.interface ?? '?'}, addon{' '}
          {snapshot.addonVersion ?? '?'}.
        </p>
        {showReport && <pre className="raw">{report}</pre>}
        <table className="plain">
          <tbody>
            {findings.map(([label, value, state]) => (
              <tr key={label}>
                <td>
                  <span className={`dot ${state}`} /> {label}
                </td>
                <td>{value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="panel">
        <h3>Game calls available</h3>
        <ul className="api-list">
          {Object.entries(meta.api ?? {})
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([name, present]) => (
              <li key={name}>
                <span className={`dot ${present ? 'ok' : 'bad'}`} /> <code>{name}</code>
              </li>
            ))}
        </ul>
      </section>

      <section className="panel">
        <h3>Character sheet as the game reports it</h3>
        <pre className="raw">{JSON.stringify(snapshot.sheet, null, 2)}</pre>
        <h3>Containers</h3>
        <pre className="raw">{JSON.stringify({ slots: meta.bagSlots, bagIndex: meta.bagIndex, constants: meta.constants }, null, 2)}</pre>
      </section>
    </div>
  )
}
