import { useEffect, useMemo, useState } from 'react'
import { AddonCheck } from './components/AddonCheck'
import { Crest, Icon } from './components/Icons'
import { ImportDialog } from './components/ImportDialog'
import { Privacy } from './components/Privacy'
import { Inventory } from './components/Inventory'
import { SetBuilder } from './components/SetBuilder'
import { Talents } from './components/Talents'
import { Upgrades } from './components/Upgrades'
import { Validation } from './components/Validation'
import { deleteCharacter, groupByCharacter, loadSnapshots, saveSnapshots } from './lib/db'
import { ago, CLASS_COLORS } from './lib/format'
import { parseImport } from './lib/importer'
import { sampleExport } from './lib/sample'
import type { Snapshot } from './lib/types'

type Screen = 'inventory' | 'builder' | 'talents' | 'upgrades' | 'validate' | 'check' | 'privacy'

const SCREENS: { id: Screen; label: string; icon: 'inventory' | 'builder' | 'talents' | 'upgrades' | 'validate' | 'check'; blurb: string }[] = [
  { id: 'inventory', label: 'Inventory', icon: 'inventory', blurb: 'All the gear this character owns, worn or stored.' },
  { id: 'builder', label: 'Set builder', icon: 'builder', blurb: 'Swap gear slot by slot and see the character sheet change.' },
  { id: 'talents', label: 'Talents', icon: 'talents', blurb: 'Plan a talent build and see it change the character sheet.' },
  { id: 'upgrades', label: 'Upgrades', icon: 'upgrades', blurb: 'Better items for each slot, ranked by your stat weights.' },
  { id: 'validate', label: 'Validation', icon: 'validate', blurb: "The app's numbers checked against the game's own." },
  { id: 'check', label: 'Addon check', icon: 'check', blurb: 'What the export addon could read from the game.' },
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

  const page = active && screen !== 'privacy' ? SCREENS.find((s) => s.id === screen) ?? SCREENS[0] : null
  const others = latest.filter((s) => s !== active)

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <Crest size={42} />
          <div className="brand-text">
            <span className="brand-mark">WIM</span>
            <span className="brand-sub">Gear manager</span>
          </div>
        </div>

        {active && (
          <div className="character-card">
            <div className="character-main">
              <ClassCrest snapshot={active} />
              <div className="character-text">
                <span className="character-name" style={{ color: CLASS_COLORS[active.character.class ?? ''] }}>
                  {active.character.name}
                </span>
                <span className="character-meta">{describe(active)}</span>
              </div>
            </div>
            <dl className="ages">
              <div>
                <dt>Gear and bags</dt>
                <dd>{ago(active.exportedAt)}</dd>
              </div>
              <div>
                <dt>Bank</dt>
                <dd className={active.bankScannedAt ? '' : 'warn-text'}>
                  {active.bankScannedAt ? ago(active.bankScannedAt) : 'not scanned'}
                </dd>
              </div>
            </dl>
            {active.pending > 0 && (
              <p className="warn-text small">{active.pending} items were still loading. Export again in game.</p>
            )}
          </div>
        )}

        {others.length > 0 && (
          <div className="side-section">
            <div className="side-title">Switch character</div>
            {others.map((snapshot) => (
              <button key={snapshot.character.key} className="character" onClick={() => select(snapshot.character.key)}>
                <ClassCrest snapshot={snapshot} small />
                <span className="character-text">
                  <span className="character-name" style={{ color: CLASS_COLORS[snapshot.character.class ?? ''] }}>
                    {snapshot.character.name}
                  </span>
                  <span className="character-meta">{describe(snapshot)}</span>
                </span>
              </button>
            ))}
          </div>
        )}

        <nav className="side-section" aria-label="Screens">
          <div className="side-title">Screens</div>
          {SCREENS.map((s) => (
            <button
              key={s.id}
              className={page?.id === s.id ? 'nav on' : 'nav'}
              aria-current={page?.id === s.id ? 'page' : undefined}
              onClick={() => setScreen(s.id)}
              disabled={!active && s.id !== 'inventory'}
            >
              <Icon name={s.icon} />
              {s.label}
            </button>
          ))}
          <button className="nav" disabled>
            <Icon name="optimizer" />
            Optimizer <span className="soon">Soon</span>
          </button>
        </nav>

        <button className="primary wide import-button" onClick={() => setImporting(true)}>
          <Icon name="import" />
          Import character
        </button>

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
              <button className="link quiet" onClick={() => setConfirmingRemove(true)}>
                Remove this character
              </button>
            ))}
          <p className="muted small">Your data stays in this browser.</p>
          <p className="muted small">
            Fan-made. Not endorsed by or affiliated with Blizzard Entertainment.{' '}
            <button className="link" onClick={() => setScreen('privacy')}>
              Privacy and credits
            </button>
          </p>
        </div>
      </aside>

      <main className="main">
        {storageError && <p className="banner">{storageError}</p>}
        {page && (
          <header className="page-head">
            <div>
              <h1>{page.label}</h1>
              <p className="page-sub">{page.blurb}</p>
            </div>
          </header>
        )}
        <div className="page-body" key={`${screen}-${active?.uid ?? ''}`}>
          {screen === 'privacy' ? (
            <Privacy />
          ) : !active ? (
            <Welcome onImport={() => setImporting(true)} onSample={() => accept(parseImport(sampleExport()))} />
          ) : screen === 'validate' ? (
            <Validation snapshot={active} />
          ) : screen === 'upgrades' ? (
            <Upgrades key={active.uid} snapshot={active} />
          ) : screen === 'check' ? (
            <AddonCheck snapshot={active} />
          ) : screen === 'talents' ? (
            <Talents key={active.uid} snapshot={active} />
          ) : screen === 'builder' ? (
            <SetBuilder key={active.uid} snapshot={active} />
          ) : (
            <Inventory key={active.uid} snapshot={active} />
          )}
        </div>
      </main>

      {importing && <ImportDialog onImport={accept} onClose={() => setImporting(false)} />}
    </div>
  )
}

function describe(snapshot: Snapshot): string {
  const c = snapshot.character
  return [c.level && `Level ${c.level}`, c.raceName, c.className].filter(Boolean).join(' ')
}

function ClassCrest({ snapshot, small }: { snapshot: Snapshot; small?: boolean }) {
  const color = CLASS_COLORS[snapshot.character.class ?? ''] ?? '#d8b45a'
  return (
    <span className={small ? 'class-crest small' : 'class-crest'} style={{ ['--class' as string]: color }} aria-hidden="true">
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
