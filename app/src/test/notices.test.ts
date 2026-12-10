import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const root = new URL('../../../', import.meta.url)
const notices = readFileSync(new URL('THIRD_PARTY_NOTICES.md', root), 'utf8')
const pkg = JSON.parse(readFileSync(new URL('app/package.json', root), 'utf8'))

// Packages whose code or files end up in the published site need their
// licence text in the notices. Dev dependencies are build and test tools only.
const NAMES: Record<string, string> = {
  react: 'React',
  'react-dom': 'React DOM',
  '@fontsource/marcellus': 'Marcellus',
  '@fontsource-variable/open-sans': 'Open Sans',
}

describe('third-party notices', () => {
  it('cover every runtime dependency', () => {
    for (const dep of Object.keys(pkg.dependencies)) {
      expect(NAMES[dep], `add ${dep} to THIRD_PARTY_NOTICES.md and this test`).toBeDefined()
      expect(notices).toMatch(new RegExp(`^## .*${NAMES[dep]}`, 'm'))
    }
  })

  it('carry the full licence texts that require it', () => {
    expect(notices).toContain('Copyright (c) 2022 wowsims team')
    // The simulator binary carries the Go runtime and protobuf-go.
    expect(notices).toContain('Copyright 2009 The Go Authors.')
    expect(notices).toContain('Copyright (c) 2018 The Go Authors.')
    expect(notices).toContain('Copyright (c) Meta Platforms, Inc. and affiliates.')
    expect(notices.match(/SIL OPEN FONT LICENSE Version 1.1/g)?.length).toBe(2)
    expect(notices).toContain('trademarks or registered')
  })
})
