import { useEffect, useMemo, useState } from 'react'
import { AddonCheck } from './components/AddonCheck'
import { Crest, Icon } from './components/Icons'
import { ImportDialog } from './components/ImportDialog'
import { Privacy } from './components/Privacy'
import { Inventory } from './components/Inventory'
import { SetBuilder } from './components/SetBuilder'
import { Buffs } from './components/Buffs'
import { Talents } from './components/Talents'
import { Upgrades } from './components/Upgrades'
import { Validation } from './components/Validation'
import { deleteCharacter, groupByCharacter, loadSnapshots, saveSnapshots } from './lib/db'
import { ago, CLASS_COLORS } from './lib/format'
import { parseImport } from './lib/importer'
import { sampleExport } from './lib/sample'
import type { Snapshot } from './lib/types'

type Screen = 'inventory' | 'builder' | 'talents' | 'buffs' | 'upgrades' | 'validate' | 'check' | 'privacy'

const SCREENS: { id: Screen; label: string }[] = [
  { id: 'builder', label: 'Character' },
  { id: 'inventory', label: 'Inventory' },
  { id: 'talents', label: 'Talents' },
  { id: 'buffs', label: 'Buffs' },
  { id: 'upgrades', label: 'Upgrades' },
  { id: 'validate', label: 'Validation' },
  { id: 'check', label: 'Addon check' },
]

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
  const [screen, setScreen] = useState<Screen>('builder')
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
    setScreen('builder')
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

  const page = active && screen !== 'privacy' ? SCREENS.find((s) => s.id === screen) ?? SCREENS[0] : null

  return (
    <div className="app">
      <header className="topbar">
        <button className="brand" onClick={() => setScreen('builder')} aria-label="Forever Gear Manager, go to Character">
          <Crest size={30} />
          <span className="brand-mark">Forever Gear Manager</span>
        </button>

        <nav className="tabs" aria-label="Screens">
          {SCREENS.map((s) => (
            <button
              key={s.id}
              className={page?.id === s.id ? 'tab on' : 'tab'}
              aria-current={page?.id === s.id ? 'page' : undefined}
              onClick={() => setScreen(s.id)}
              disabled={!active}
            >
              {s.label}
            </button>
          ))}
        </nav>

        <div className="topbar-right">
          {latest.length > 1 && active && (
            <select
              className="character-select"
              value={active.character.key}
              onChange={(e) => select(e.target.value)}
              aria-label="Character"
            >
              {latest.map((snapshot) => (
                <option key={snapshot.character.key} value={snapshot.character.key}>
                  {snapshot.character.name} · {describe(snapshot)}
                </option>
              ))}
            </select>
          )}
          <button className="primary" onClick={() => setImporting(true)}>
            <Icon name="import" />
            Import
          </button>
        </div>
      </header>

      {active && page && (
        <section className="hero" style={{ ['--class' as string]: classColor(active) }}>
          <div className="hero-inner">
            <ClassCrest snapshot={active} />
            <div className="hero-text">
              <h1 className="hero-name">{active.character.name}</h1>
              <p className="hero-meta">
                <strong>{describe(active)}</strong>
                {active.character.realm ? ` · ${active.character.realm}` : ''}
              </p>
            </div>
            <dl className="hero-facts">
              <div>
                <dt>Gear and bags read</dt>
                <dd>{ago(active.exportedAt)}</dd>
              </div>
              <div>
                <dt>Bank read</dt>
                <dd className={active.bankScannedAt ? '' : 'warn-text'}>
                  {active.bankScannedAt ? ago(active.bankScannedAt) : 'not yet'}
                </dd>
              </div>
            </dl>
          </div>
          {active.pending > 0 && (
            <p className="hero-inner warn-text small">{active.pending} items were still loading. Export again in game.</p>
          )}
        </section>
      )}

      <main className="main">
        {storageError && <p className="banner">{storageError}</p>}
        <div className="page-body" key={`${screen}-${active?.uid ?? ''}`}>
          {screen === 'privacy' ? (
            <Privacy />
          ) : !active ? (
            <Welcome onImport={() => setImporting(true)} onSample={() => accept(parseImport(sampleExport()))} />
          ) : screen === 'validate' ? (
            <Validation snapshot={active} />
          ) : screen === 'buffs' ? (
            <Buffs key={active.uid} snapshot={active} />
          ) : screen === 'talents' ? (
            <Talents key={active.uid} snapshot={active} />
          ) : screen === 'upgrades' ? (
            <Upgrades key={active.uid} snapshot={active} />
          ) : screen === 'check' ? (
            <AddonCheck snapshot={active} />
          ) : screen === 'inventory' ? (
            <Inventory key={active.uid} snapshot={active} />
          ) : (
            <SetBuilder key={active.uid} snapshot={active} onNavigate={setScreen} />
          )}
        </div>
      </main>

      <footer className="site-foot">
        <span>Your data stays in this browser.</span>
        <span>
          Fan-made. Not endorsed by or affiliated with Blizzard Entertainment.{' '}
          <button className="link" onClick={() => setScreen('privacy')}>
            Privacy and credits
          </button>
        </span>
        {active &&
          (confirmingRemove ? (
            <span>
              Remove {active.character.name} from this browser?{' '}
              <button className="link" onClick={() => remove(active)}>
                Remove
              </button>{' '}
              <button className="link" onClick={() => setConfirmingRemove(false)}>
                Keep
              </button>
            </span>
          ) : (
            <button className="link quiet" onClick={() => setConfirmingRemove(true)}>
              Remove this character
            </button>
          ))}
      </footer>

      {importing && <ImportDialog onImport={accept} onClose={() => setImporting(false)} />}
    </div>
  )
}

function classColor(snapshot: Snapshot): string {
  return CLASS_COLORS[snapshot.character.class ?? ''] ?? '#d6b26a'
}

function describe(snapshot: Snapshot): string {
  const c = snapshot.character
  return [c.level && `Level ${c.level}`, c.raceName, c.className].filter(Boolean).join(' ')
}

function ClassCrest({ snapshot }: { snapshot: Snapshot }) {
  return (
    <span className="class-crest" aria-hidden="true">
      {snapshot.character.name.slice(0, 1)}
    </span>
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
