const REPO = 'https://github.com/ssNick-dev/ForeverGearManager'
const ISSUES = `${REPO}/issues`
const NOTICES = './THIRD_PARTY_NOTICES.txt'

/** What the site stores and sends, and whose work it uses, in plain words. */
export function Privacy() {
  return (
    <section className="panel privacy">
      <h1>Privacy and credits</h1>
      <p className="muted small">Last updated 9 December 2026</p>

      <h2>Who we are</h2>
      <p>
        Forever Gear Manager is a free, fan-made, non-commercial tool. It has no accounts, no ads, no paid features and no donation
        prompts. It is not made, endorsed or supported by Blizzard Entertainment®, and is not affiliated with Blizzard
        Entertainment. Its source code, including the in-game addon, is public on{' '}
        <a href={REPO} target="_blank" rel="noreferrer">
          GitHub
        </a>
        .
      </p>

      <h2>What stays in your browser</h2>
      <p>
        The exports you paste, your saved sets and your settings are stored only in this browser (IndexedDB and local
        storage). There is no Forever Gear Manager server or database that receives them, and the site never asks for your Battle.net
        password or any sign-in. You can delete a character with “Remove this character”, or everything by clearing
        this site’s data in your browser.
      </p>

      <h2>Other services</h2>
      <p>
        Item icons and tooltips come from Wowhead. To show them, your browser sends item IDs, and nothing else from
        your export, to Wowhead. Wowhead’s own privacy policy applies to those requests. The site itself is hosted on
        GitHub Pages.
      </p>

      <h2>Credits and licences</h2>
      <ul>
        <li>
          Base stats, stat conversions, the item database, talent trees, buff effects and stat weights come from{' '}
          <a href="https://github.com/wowsims/forever" target="_blank" rel="noreferrer">
            WoWSims Forever
          </a>{' '}
          (MIT licence, Copyright (c) 2022 wowsims team).
        </li>
        <li>
          Item links, icons and tooltips are provided by{' '}
          <a href="https://www.wowhead.com" target="_blank" rel="noreferrer">
            Wowhead
          </a>
          , loaded from Wowhead in your browser.
        </li>
        <li>
          The addon reads talents the way the{' '}
          <a href="https://github.com/wowsims/exporter" target="_blank" rel="noreferrer">
            WowSims Exporter
          </a>{' '}
          addon does on WoW Forever.
        </li>
        <li>Fonts: Marcellus and Inter (SIL Open Font License 1.1). Built with React (MIT licence).</li>
      </ul>
      <p>
        Full licence texts:{' '}
        <a href={NOTICES} target="_blank" rel="noreferrer">
          third-party notices
        </a>
        .
      </p>

      <h2>Questions</h2>
      <p>
        For anything about this page, open an issue on{' '}
        <a href={ISSUES} target="_blank" rel="noreferrer">
          the project’s GitHub page
        </a>
        .
      </p>

      <p className="muted small">
        World of Warcraft® and Blizzard Entertainment® are trademarks or registered trademarks of Blizzard
        Entertainment, Inc. in the U.S. and/or other countries. Item names, icons and other game content belong to
        Blizzard Entertainment, Inc.
      </p>
    </section>
  )
}
