import { useEffect, useRef, useState } from 'react'
import {
  createModel,
  defaultCustomizations,
  exportedItems,
  fetchDisplays,
  fetchLook,
  findEnvs,
  getEnvOverride,
  getProxyUrl,
  getRegion,
  loadViewer,
  RACE_IDS,
  REGIONS,
  setProxyUrl,
  setRegion,
  viewerSlot,
  visibleItems,
  type ArmoryLook,
  type Region,
} from '../lib/modelViewer'
import type { Snapshot } from '../lib/types'

const SETUP_URL = 'https://github.com/ssNick-dev/ForeverGearManager/blob/main/proxy/README.md'

type Step = 'idle' | 'working' | 'shown' | 'failed'

interface Report {
  env?: string
  look?: ArmoryLook
  lookError?: string
  lookSource?: 'armory' | 'default'
  gearSource?: 'armory' | 'export'
  missing: string[]
  error?: string
}

/**
 * 3D model of the character wearing its gear, drawn by Wowhead's model viewer.
 * Self-contained: give it a snapshot and it does the rest.
 */
export function ModelInspector({ snapshot }: { snapshot: Snapshot }) {
  const [proxy, setProxy] = useState<string | null>(getProxyUrl)
  const [region, setRegionState] = useState<Region>(getRegion)
  // Only asked for when Blizzard's API cannot say (the export has no gender).
  const [manualGender, setManualGender] = useState<0 | 1 | null>(null)
  const [step, setStep] = useState<Step>('idle')
  const [report, setReport] = useState<Report>({ missing: [] })
  const [needGender, setNeedGender] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const stage = useRef<HTMLDivElement>(null)

  const { character } = snapshot

  useEffect(() => {
    if (!proxy || !stage.current) return
    let cancelled = false
    const el = stage.current
    setStep('working')
    setNeedGender(false)

    ;(async () => {
      const out: Report = { missing: [] }
      try {
        const override = getEnvOverride()
        const envs = override ? [override] : await findEnvs(proxy)
        if (!envs.length) throw new Error('Wowhead has no model data folder the proxy could find for Forever.')
        const env = envs[0]
        out.env = env

        let look: ArmoryLook | undefined
        if (character.realm && character.name) {
          try {
            look = await fetchLook(proxy, region, character.realm, character.name)
            out.look = look
          } catch (err) {
            out.lookError = (err as Error).message
          }
        } else {
          out.lookError = 'The export has no realm, so Blizzard cannot be asked.'
        }

        const raceId = look?.raceId ?? (character.race ? RACE_IDS[character.race] : undefined)
        if (!raceId) throw new Error(`Unknown race "${character.race ?? 'none'}".`)
        const gender: 0 | 1 | null = look?.gender === 'MALE' ? 0 : look?.gender === 'FEMALE' ? 1 : manualGender
        if (gender === null) {
          if (!cancelled) {
            setReport(out)
            setNeedGender(true)
            setStep('idle')
          }
          return
        }

        const fromArmory = !!look?.items.length
        out.gearSource = fromArmory ? 'armory' : 'export'
        const shown = visibleItems(fromArmory ? look!.items : exportedItems(snapshot))
        const displays = await fetchDisplays(proxy, shown.map((i) => i.itemId), region)
        const items: [number, number][] = []
        for (const item of shown) {
          const d = displays[item.itemId]
          if (d?.displayId && d.inventoryType) items.push([viewerSlot(item.slot, d.inventoryType), d.displayId])
          else out.missing.push(`${d?.name ?? `Item ${item.itemId}`} (${d?.error ?? 'no display ID'})`)
        }

        let customizations = look?.customizations ?? []
        out.lookSource = customizations.length ? 'armory' : 'default'
        if (!customizations.length) customizations = await defaultCustomizations(proxy, env, raceId, gender)

        await loadViewer(proxy, env)
        if (cancelled) return
        createModel(proxy, env, el, { raceId, gender, customizations, items })
        setReport(out)
        setStep('shown')
      } catch (err) {
        if (cancelled) return
        out.error = (err as Error).message
        setReport(out)
        setStep('failed')
      }
    })()

    return () => {
      cancelled = true
    }
  }, [proxy, region, manualGender, attempt, snapshot, character])

  if (!proxy) return <ProxySetup onSave={(url) => { setProxyUrl(url); setProxy(getProxyUrl()) }} />

  return (
    <div className="model-inspector">
      <section className="panel model-stage-panel">
        <div className="model-stage" ref={stage} />
        {step === 'working' && <div className="model-overlay muted">Loading model…</div>}
        {needGender && (
          <div className="model-overlay">
            <p>Blizzard could not tell us {character.name}’s look, and the export does not include gender.</p>
            <div className="model-actions">
              <button className="secondary" onClick={() => setManualGender(0)}>Male</button>
              <button className="secondary" onClick={() => setManualGender(1)}>Female</button>
            </div>
          </div>
        )}
        {step === 'failed' && (
          <div className="model-overlay">
            <p className="warn-text">{report.error}</p>
            <button className="secondary" onClick={() => setAttempt((n) => n + 1)}>Try again</button>
          </div>
        )}
      </section>

      <section className="panel model-info">
        <div className="panel-head">
          <h2>Model</h2>
          <span className="muted small">Drag to turn, scroll to zoom</span>
        </div>
        <dl className="model-facts">
          <dt>Look</dt>
          <dd>
            {report.lookSource === 'armory' && report.look
              ? `From Blizzard: ${report.look.raceName ?? ''} ${report.look.gender?.toLowerCase() ?? ''}`.trim()
              : report.lookSource === 'default'
                ? 'Default face and hair (Blizzard did not return customizations)'
                : '…'}
          </dd>
          <dt>Gear</dt>
          <dd>
            {report.gearSource === 'armory'
              ? 'As shown on the Armory, transmog included'
              : report.gearSource === 'export'
                ? 'From your export (transmog not known)'
                : '…'}
          </dd>
          {report.env && (
            <>
              <dt>Model data</dt>
              <dd>Wowhead “{report.env}”</dd>
            </>
          )}
        </dl>
        {report.lookError && <p className="warn-text small">Blizzard lookup: {report.lookError}</p>}
        {report.missing.length > 0 && (
          <div className="small">
            <p className="warn-text">Not shown, Wowhead had no model for:</p>
            <ul className="model-missing">{report.missing.map((m) => <li key={m}>{m}</li>)}</ul>
          </div>
        )}
        <div className="model-settings">
          <label className="small">
            Battle.net region{' '}
            <select
              value={region}
              onChange={(e) => {
                const r = e.target.value as Region
                setRegion(r)
                setRegionState(r)
              }}
            >
              {REGIONS.map((r) => <option key={r} value={r}>{r.toUpperCase()}</option>)}
            </select>
          </label>
          <button className="link small" onClick={() => { setProxyUrl(null); setProxy(getProxyUrl()) }}>
            Change proxy
          </button>
        </div>
        <p className="muted small">
          Character look and item appearances from the Blizzard API. Models by{' '}
          <a href="https://www.wowhead.com/forever" target="_blank" rel="noreferrer">Wowhead</a>. Not endorsed by or
          affiliated with Blizzard Entertainment. Provided as is.
        </p>
      </section>
    </div>
  )
}

function ProxySetup({ onSave }: { onSave: (url: string) => void }) {
  const [url, setUrl] = useState('')
  return (
    <section className="panel model-setup">
      <h2>3D model needs a one-time setup</h2>
      <p className="muted">
        The model comes from Wowhead and the character’s look from Blizzard. This site cannot reach either directly, so
        it goes through a small free Cloudflare Worker that you own. The steps are in the{' '}
        <a href={SETUP_URL} target="_blank" rel="noreferrer">setup guide</a>.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (/^https:\/\/\S+$/.test(url.trim())) onSave(url)
        }}
      >
        <input
          type="url"
          placeholder="https://wim-model-proxy.<you>.workers.dev"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
        />{' '}
        <button className="primary" type="submit">Save</button>
      </form>
    </section>
  )
}
