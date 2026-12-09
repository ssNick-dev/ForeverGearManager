import { useState } from 'react'

// Game icons are not bundled with the app. They load from Wowhead's image
// host, the same way item icons do, and simply do not show if that fails.
const IMAGE_URL = 'https://wow.zamimg.com/images/wow/icons/'

/** Icon file names for each class, as the game names them. */
export const CLASS_ICON: Record<string, string> = {
  DRUID: 'classicon_druid',
  HUNTER: 'classicon_hunter',
  MAGE: 'classicon_mage',
  PALADIN: 'classicon_paladin',
  PRIEST: 'classicon_priest',
  ROGUE: 'classicon_rogue',
  SHAMAN: 'classicon_shaman',
  WARLOCK: 'classicon_warlock',
  WARRIOR: 'classicon_warrior',
}

export function gameIconUrl(name: string, size: 'medium' | 'large' = 'medium'): string {
  return `${IMAGE_URL}${size}/${name}.jpg`
}

export function GameIcon({ name, size = 18, large }: { name: string; size?: number; large?: boolean }) {
  const [broken, setBroken] = useState(false)
  if (broken) return null
  return (
    <img
      className="game-icon"
      src={gameIconUrl(name, large ? 'large' : 'medium')}
      width={size}
      height={size}
      alt=""
      loading="lazy"
      onError={() => setBroken(true)}
    />
  )
}
