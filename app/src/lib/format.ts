/** "3 h ago" style age for a Unix-seconds timestamp. */
export function ago(seconds: number | undefined, nowMs = Date.now()): string {
  if (!seconds) return 'never'
  const minutes = Math.max(0, Math.floor((nowMs / 1000 - seconds) / 60))
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 48) return `${hours} h ago`
  return `${Math.floor(hours / 24)} days ago`
}

export function formatStat(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1)
}

export const CLASS_COLORS: Record<string, string> = {
  WARRIOR: '#c79c6e', PALADIN: '#f58cba', HUNTER: '#abd473', ROGUE: '#fff569', PRIEST: '#ffffff',
  SHAMAN: '#0070de', MAGE: '#69ccf0', WARLOCK: '#9482c9', DRUID: '#ff7d0a',
}
