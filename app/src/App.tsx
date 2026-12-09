import { useEffect, useMemo, useState } from 'react'
import { AddonCheck } from './components/AddonCheck'
import { ImportDialog } from './components/ImportDialog'
import { ModelInspector } from './components/ModelInspector'
import { Privacy } from './components/Privacy'
import { Inventory } from './components/Inventory'
import { SetBuilder } from './components/SetBuilder'
import { Upgrades } from './components/Upgrades'
import { Validation } from './components/Validation'
import { deleteCharacter, groupByCharacter, loadSnapshots, saveSnapshots } from './lib/db'
import { ago, CLASS_COLORS } from './lib/format'
import { parseImport } from './lib/importer'
import { sampleExport } from './lib/sample'
import type { Snapshot } from './lib/types'

type Screen = 'inventory' | 'builder' | 'upgrades' | 'validate' | 'check' | 'model' | 'privacy'

const ACTIVE_KEY = 'wim.activeCharacter'

function readActiveKey(): string | null {
  try {
    return localStorage.getItem(ACTIVE_KEY)
  } catch {
    return null
  }
}

export default function App() {
  const [snapshots, setSnapshots] = useState<Snapshot[] | null>(null)
  const [activeKey, setActiveKey] = useState<string | null>(readActiveKey)
  const [screen, setScreen] = useState<Screen>('inventory')
  const [importing, setImporting] = useState(false)
  const [storageError, setStorageError] = useState<string | null>(null)
  const [confirmingRemove, setConfirmingRemove] = useState(false)

  useEffect(() => {
    loadSnapshots()
      .then(setSnapshots)
      .catch(() => {
        setSnapshots([])
        setStorageError('This browser is blocking local storage, so imports will not be remembered after you close the tab.')
      })
  }, [])

  const characters = useMemo(() => groupByCharacter(snapshots ?? []), [snapshots])
  const latest = useMemo(() => [...characters.values()].map((list) => list[0]), [characters])
  const active = latest.find((s) => s.character.key === activeKey) ?? latest[0]

  function select(key: string) {
    setActiveKey(key)
    setConfirmingRemove(false)
    try {
      localStorage.setItem(ACTIVE_KEY, key)
    } catch {
      // Remembering the selection is a convenience only.
    }
  }

  function accept(incoming: Snapshot[]) {
    setSnapshots((current) => {
      const fresh = new Set(incoming.map((s) => s.uid))
      return [...(current ?? []).filter((s) => !fresh.has(s.uid)), ...incoming]
    })
    select(incoming[0].character.key)
    setImporting(false)
    setScreen('inventory')
    saveSnapshots(incoming).catch(() =>
      setStorageError('The import is shown but could not be saved in this browser.'),
    )
  }

  function remove(snapshot: Snapshot) {
    setConfirmingRemove(false)
    setSnapshots((current) => (current ?? []).filter((s) => s.character.key !== snapshot.character.key))
    void deleteCharacter(snapshot.character.key)
  }

  if (snapshots === null) return null

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark">WIM</span>
          <span className="brand-sub">WoW Forever gear manager</span>
        </div>

        <button className="primary wide" onClick={() => setImporting(true)}>
          Import
        </button>

        <div className="side-section">
          <div className="side-title">Characters</div>
          {latest.length === 0 && <p className="muted small">None yet.</p>}
          {latest.map((snapshot) => (
            <button
              key={snapshot.character.key}
              className={snapshot === active ? 'character on' : 'character'}
              onClick={() => select(snapshot.character.key)}
            >
              <span className="character-name" style={{ color: CLASS_COLORS[snapshot.character.class ?? ''] }}>
                {snapshot.character.name}
              </span>
              <span className="muted small">
                {[snapshot.character.level && `Level ${snapshot.character.level}`, snapshot.character.raceName, snapshot.character.className]
                  .filter(Boolean)
                  .join(' ')}
              </span>
            </button>
          ))}
        </div>

        {active && (
          <div className="side-section">
            <div className="side-title">Data age</div>
            <dl className="ages">
              <dt>Gear and bags</dt>
              <dd>{ago(active.exportedAt)}</dd>
              <dt>Bank</dt>
              <dd className={active.bankScannedAt ? '' : 'warn-text'}>
                {active.bankScannedAt ? ago(active.bankScannedAt) : 'not scanned'}
              </dd>
            </dl>
            {active.pending > 0 && (
              <p className="warn-text small">{active.pending} items were still loading. Export again in game.</p>
            )}
          </div>
        )}

        <nav className="side-section">
          <div className="side-title">Screens</div>
          <button className={screen === 'inventory' ? 'nav on' : 'nav'} onClick={() => setScreen('inventory')}>
            Inventory
          </button>
          <button className={screen === 'builder' ? 'nav on' : 'nav'} onClick={() => setScreen('builder')} disabled={!active}>
            Set builder
          </button>
          <button className={screen === 'upgrades' ? 'nav on' : 'nav'} onClick={() => setScreen('upgrades')} disabled={!active}>
            Upgrades
          </button>
          <button className={screen === 'model' ? 'nav on' : 'nav'} onClick={() => setScreen('model')} disabled={!active}>
            3D model
          </button>
          <button className="nav" disabled>
            Optimizer <span className="soon">next</span>
          </button>
          <button className={screen === 'validate' ? 'nav on' : 'nav'} onClick={() => setScreen('validate')} disabled={!active}>
            Validation
          </button>
          <button className={screen === 'check' ? 'nav on' : 'nav'} onClick={() => setScreen('check')} disabled={!active}>
            Addon check
          </button>
        </nav>

        <div className="side-foot">
          {active &&
            (confirmingRemove ? (
              <span className="small">
                Remove {active.character.name} from this browser?{' '}
                <button className="link" onClick={() => remove(active)}>
                  Remove
                </button>{' '}
                <button className="link" onClick={() => setConfirmingRemove(false)}>
                  Keep
                </button>
              </span>
            ) : (
              <button className="link" onClick={() => setConfirmingRemove(true)}>
                Remove this character
              </button>
            ))}
          <p className="muted small">Your data stays in this browser.</p>
          <p className="muted small">
            Character data from the Blizzard API. Not endorsed by or affiliated with Blizzard Entertainment.{' '}
            <button className="link" onClick={() => setScreen('privacy')}>
              Privacy
            </button>
          </p>
        </div>
      </aside>

      <main className="main">
        {storageError && <p className="banner">{storageError}</p>}
        {screen === 'privacy' ? (
          <Privacy />
        ) : !active ? (
          <Welcome onImport={() => setImporting(true)} onSample={() => accept(parseImport(sampleExport()))} />
        ) : screen === 'validate' ? (
          <Validation snapshot={active} />
        ) : screen === 'upgrades' ? (
          <Upgrades key={active.uid} snapshot={active} />
        ) : screen === 'model' ? (
          <ModelInspector key={active.uid} snapshot={active} />
        ) : screen === 'check' ? (
          <AddonCheck snapshot={active} />
        ) : screen === 'builder' ? (
          <SetBuilder key={active.uid} snapshot={active} />
        ) : (
          <Inventory key={active.uid} snapshot={active} />
        )}
      </main>

      {importing && <ImportDialog onImport={accept} onClose={() => setImporting(false)} />}
    </div>
  )
}

function Welcome({ onImport, onSample }: { onImport: () => void; onSample: () => void }) {
  return (
    <section className="panel welcome">
      <h1>All your gear in one place</h1>
      <p>Bring in a character from WoW Forever to see everything it owns, equipped, in bags and in the bank.</p>
      <ol className="steps">
        <li>
          <a href="./ForeverGearExport.zip">Download the addon</a>, unzip it into <code>Interface/AddOns</code> and
          restart the game.
        </li>
        <li>Open your bank once so the addon can record it.</li>
        <li>
          Type <code>/fge</code>, press Ctrl+C, and paste the text here.
        </li>
      </ol>
      <div className="welcome-actions">
        <button className="primary" onClick={onImport}>
          Import a character
        </button>
        <button className="secondary" onClick={onSample}>
          Look around with sample data
        </button>
      </div>
    </section>
  )
}
