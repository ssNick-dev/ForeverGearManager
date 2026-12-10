import { useEffect, type ReactNode } from 'react'

/** A sheet that opens over the page and closes with Escape, the close button or a click outside. */
export function Overlay({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    // The page behind must not scroll while the sheet is open.
    const before = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = before
    }
  }, [onClose])
  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label={title} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="overlay-sheet">
        <button type="button" className="ghost overlay-close" onClick={onClose} aria-label={`Close ${title}`}>
          ✕
        </button>
        {children}
      </div>
    </div>
  )
}
