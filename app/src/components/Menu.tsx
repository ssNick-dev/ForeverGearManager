import { useEffect, useRef, type ReactNode } from 'react'

/** A button that opens a small list of options over the page, so nothing around it moves. */
export function Menu({
  label,
  children,
  className,
  closeOnPick,
}: {
  label: ReactNode
  children: ReactNode
  className?: string
  /** Close when a button inside is pressed. */
  closeOnPick?: boolean
}) {
  const ref = useRef<HTMLDetailsElement>(null)

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const el = ref.current
      if (el?.open && !el.contains(e.target as Node)) el.open = false
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && ref.current?.open) ref.current.open = false
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [])

  return (
    <details className={className ? `menu ${className}` : 'menu'} ref={ref}>
      <summary>{label}</summary>
      <div
        className="menu-pop"
        onClick={(e) => {
          if (closeOnPick && (e.target as HTMLElement).closest('button') && ref.current) ref.current.open = false
        }}
      >
        {children}
      </div>
    </details>
  )
}
