// Small line icons for the side tabs. Drawn here so no icon set is needed.
type IconName = 'inventory' | 'builder' | 'talents' | 'buffs' | 'upgrades' | 'optimizer' | 'check' | 'validate' | 'import' | 'trash'

const PATHS: Record<IconName, string> = {
  inventory: 'M4 7h16v12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7Zm0 0 2-3h12l2 3M9 11h6',
  builder: 'M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6l7-3Zm0 5v8m-3-4h6',
  talents: 'M12 4v5m0 0-6 4v3m6-7 6 4v3M12 9v11M4 18h4M16 18h4M10 4h4',
  buffs: 'M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3M8 15h8',
  upgrades: 'M12 19V6m0 0-5 5m5-5 5 5M5 21h14',
  optimizer: 'M4 18l5-6 4 3 7-9M15 6h5v5',
  check: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm-4 9 3 3 5-6',
  validate: 'M5 4h14v16H5zM8 9h8M8 13h8M8 17h5',
  import: 'M12 4v11m0 0-4-4m4 4 4-4M5 20h14',
  trash: 'M5 7h14M10 7V5h4v2m-7 0 1 13h8l1-13',
}

export function Icon({ name }: { name: IconName }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  )
}

/** The site crest: a round gold medallion with a shield. */
export function Crest({ size = 40 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" className="crest">
      <defs>
        <linearGradient id="crest-ring" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffe9a3" />
          <stop offset="0.5" stopColor="#c8962c" />
          <stop offset="1" stopColor="#6b4a17" />
        </linearGradient>
        <radialGradient id="crest-fill" cx="0.5" cy="0.35" r="0.7">
          <stop offset="0" stopColor="#5a1a12" />
          <stop offset="1" stopColor="#1a0906" />
        </radialGradient>
      </defs>
      <circle cx="24" cy="24" r="22" fill="url(#crest-fill)" stroke="url(#crest-ring)" strokeWidth="3" />
      <circle cx="24" cy="24" r="17.5" fill="none" stroke="#c8962c" strokeOpacity="0.35" strokeWidth="1" />
      <path d="M24 12l9 3.5v6.5c0 6-4 10.5-9 13-5-2.5-9-7-9-13v-6.5L24 12Z" fill="url(#crest-ring)" />
      <path d="M24 16.5v15M19 21.5h10" stroke="#3a120c" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  )
}
