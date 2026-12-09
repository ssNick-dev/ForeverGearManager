import { useRef, useState } from 'react'
import { ImportError, parseImport } from '../lib/importer'
import type { Snapshot } from '../lib/types'

interface Props {
  onImport: (snapshots: Snapshot[]) => void
  onClose: () => void
}

export function ImportDialog({ onImport, onClose }: Props) {
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)

  function run(source: string) {
    try {
      onImport(parseImport(source))
    } catch (e) {
      setError(e instanceof ImportError ? e.message : 'Import failed for an unexpected reason.')
    }
  }

  async function readFile(file: File | undefined) {
    if (file) run(await file.text())
  }

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="import-title">
        <header className="dialog-head">
          <h2 id="import-title">Import a character</h2>
          <button className="ghost" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </header>

        <ol className="steps">
          <li>
            Install the <a href="./ForeverGearExport.zip">Forever Gear Export addon</a> if you have not yet.
          </li>
          <li>Open your bank, and keep it open.</li>
          <li>
            Type <code>/fge</code> in chat and press Ctrl+C in the window that opens.
          </li>
          <li>Paste below.</li>
        </ol>

        <textarea
          className={dragging ? 'paste dragging' : 'paste'}
          placeholder="WIM1:{…}"
          value={text}
          autoFocus
          spellCheck={false}
          onChange={(e) => {
            setText(e.target.value)
            setError(null)
          }}
          onDragOver={(e) => {
            e.preventDefault()
            setDragging(true)
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault()
            setDragging(false)
            void readFile(e.dataTransfer.files[0])
          }}
        />

        {error && <p className="error">{error}</p>}

        <footer className="dialog-foot">
          <span className="muted">
            Or drop in the saved file <code>ForeverGearExport.lua</code>.{' '}
            <button className="link" onClick={() => fileInput.current?.click()}>
              Choose file
            </button>
          </span>
          <input
            ref={fileInput}
            type="file"
            accept=".lua,.txt"
            hidden
            onChange={(e) => void readFile(e.target.files?.[0])}
          />
          <button className="primary" disabled={!text.trim()} onClick={() => run(text)}>
            Import
          </button>
        </footer>
      </div>
    </div>
  )
}
