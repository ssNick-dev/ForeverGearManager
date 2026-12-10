import { useCallback, useState } from 'react'

// Results and choices that should outlive a change of tab. Screens are
// unmounted when another tab opens, so their state is kept here by key for
// as long as the page is open.
const store = new Map<string, unknown>()

export function useRemembered<T>(key: string, initial: T): [T, (value: T) => void] {
  const [held, setHeld] = useState<{ key: string; value: T }>(() => ({ key, value: store.has(key) ? (store.get(key) as T) : initial }))
  // A new key (another character) starts from what is remembered for it.
  const value = held.key === key ? held.value : store.has(key) ? (store.get(key) as T) : initial
  const set = useCallback(
    (next: T) => {
      store.set(key, next)
      setHeld({ key, value: next })
    },
    [key],
  )
  return [value, set]
}
