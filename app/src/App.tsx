import { useEffect, useMemo, useState } from 'react'
import { AddonCheck } from './components/AddonCheck'
import { CLASS_ICON, GameIcon, gameIconUrl } from './components/GameIcon'
import { Crest, Icon } from './components/Icons'
import { Menu } from './components/Menu'
import { ImportDialog } from './components/ImportDialog'
import { Optimizer } from './components/Optimizer'
import { Privacy } from './components/Privacy'
import { Inventory } from './components/Inventory'
import { SetBuilder } from './components/SetBuilder'
import { Buffs } from './components/Buffs'
import { Talents } from './components/Talents'
import { Upgrades } from './components/Upgrades'
import { Validation } from './components/Validation'
import { deleteCharacter, groupByCharacter, loadSnapshots, saveSnapshots } from './lib/db'
import { ago, CLASS_COLORS } from './lib/format'
import { fullName, parseImport } from './lib/importer'
import { sampleExport } from './lib/sample'
import type { Snapshot } from './lib/types'

type Screen = 'inventory' | 'builder' | 'optimizer' | 'talents' | 'buffs' | 'upgrades' | 'validate' | 'check' | 'privacy'

// Tab icons are game icons whose names appear in the app's own game data.
const SCREENS: { id: Screen; label: string; icon?: string }[] = [
  { id: 'builder', label: 'Character' },
  { id: 'inventory', label: 'Inventory', icon: 'inv_misc_bag_11' },
  { id: 'talents', label: 'Talents', icon: 'inv_misc_book_09' },
  { id: 'buffs', label: 'Buffs', icon: 'spell_holy_wordfortitude' },
  { id: 'optimizer', label: 'Optimizer', icon: 'inv_misc_gear_01' },
  { id: 'upgrades', label: 'Upgrades', icon: 'inv_chest_plate03' },
  { id: 'validate', label: 'Validation', icon: 'inv_misc_spyglass_01' },
  { id: 'check', label: 'Addon check', icon: 'inv_misc_enggizmos_01' },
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
              {s.id === 'builder' && active && CLASS_ICON[active.character.class ?? ''] ? (
                <GameIcon name={CLASS_ICON[active.character.class ?? '']} />
              ) : (
                s.icon && <GameIcon name={s.icon} />
              )}
              {s.label}
            </button>
          ))}
        </nav>

        <div className="topbar-right">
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
              <Menu
                className="character-menu"
                closeOnPick
                label={
                  <h1 className="hero-name">
                    {active.character.name}
                    {active.character.lastName && <span className="hero-last"> {active.character.lastName}</span>}
                  </h1>
                }
              >
                {latest.map((snapshot) => (
                  <button
                    key={snapshot.character.key}
                    type="button"
                    className={snapshot.character.key === active.character.key ? 'character-option on' : 'character-option'}
                    style={{ ['--class' as string]: classColor(snapshot) }}
                    onClick={() => select(snapshot.character.key)}
                  >
                    <ClassCrest snapshot={snapshot} />
                    <span>
                      <strong>{fullName(snapshot.character)}</strong>
                      <span className="muted small">
                        {describe(snapshot)}
                        {snapshot.character.realm ? ` · ${snapshot.character.realm}` : ''}
                      </span>
                    </span>
                  </button>
                ))}
                <button type="button" className="character-option add" onClick={() => setImporting(true)}>
                  <Icon name="import" />
                  <span>Import another character</span>
                </button>
                <button type="button" className="character-option remove" onClick={() => setConfirmingRemove(true)}>
                  <span>Remove {fullName(active.character)} from this browser</span>
                </button>
              </Menu>
              <p className="hero-meta">
                <strong>{describe(active)}</strong>
                {active.character.guild && <span className="hero-guild"> &lt;{active.character.guild}&gt;</span>}
                {active.character.realm ? ` · ${active.character.realm}` : ''}
              </p>
            </div>
            {confirmingRemove && (
              <p className="hero-age hero-confirm">
                Remove {fullName(active.character)} from this browser?{' '}
                <button className="link" onClick={() => remove(active)}>
                  Remove
                </button>{' '}
                <button className="link" onClick={() => setConfirmingRemove(false)}>
                  Keep
                </button>
              </p>
            )}
            <p
              className="hero-age"
              hidden={confirmingRemove}
              title={`Gear and bags read ${ago(active.exportedAt)}. Bank read ${
                active.bankScannedAt ? ago(active.bankScannedAt) : 'not yet'
              }.`}
            >
              Updated {ago(active.exportedAt)}
              {!active.bankScannedAt && <span className="warn-text"> · bank not read yet</span>}
            </p>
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
          ) : screen === 'optimizer' ? (
            <Optimizer key={active.uid} snapshot={active} onNavigate={setScreen} />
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
  return [c.level, c.raceName, c.className].filter(Boolean).join(' ')
}

function ClassCrest({ snapshot }: { snapshot: Snapshot }) {
  return (
    <span className="class-crest" aria-hidden="true">
      {snapshot.character.name.slice(0, 1)}
      {CLASS_ICON[snapshot.character.class ?? ''] && (
        <img
          src={gameIconUrl(CLASS_ICON[snapshot.character.class ?? ''], 'large')}
          alt=""
          onError={(e) => e.currentTarget.remove()}
        />
      )}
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
