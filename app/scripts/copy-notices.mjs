// Publishes the repository's third-party notices with the website, so the
// licence texts travel with the bundled fonts, React and WoWSims data.
import { copyFileSync } from 'node:fs'

copyFileSync(new URL('../../THIRD_PARTY_NOTICES.md', import.meta.url), new URL('../dist/THIRD_PARTY_NOTICES.txt', import.meta.url))
