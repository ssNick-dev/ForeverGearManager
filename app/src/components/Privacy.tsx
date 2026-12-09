const ISSUES = 'https://github.com/ssNick-dev/ForeverGearManager/issues'

/** What the site stores and sends, in plain words. */
export function Privacy() {
  return (
    <section className="panel privacy">
      <h1>Privacy and data</h1>
      <p className="muted small">Last updated 9 December 2026</p>

      <h2>Who we are</h2>
      <p>
        WIM is a free, fan-made, non-commercial tool. It has no accounts, no ads, no paid features and no donation
        prompts. It is not made, endorsed or supported by Blizzard Entertainment, and is not affiliated with Blizzard.
      </p>

      <h2>What stays in your browser</h2>
      <p>
        The exports you paste, your saved sets and your settings are stored only in this browser (IndexedDB and local
        storage). There is no WIM server or database that receives them, and WIM never asks for your Battle.net
        password or any sign-in. You can delete a character with “Remove this character”, or everything by clearing
        this site’s data in your browser.
      </p>

      <h2>Other services</h2>
      <p>
        Item icons and tooltips come from Wowhead. To show them, your browser sends item IDs, and nothing else from
        your export, to Wowhead. Wowhead’s own privacy policy applies to those requests. The site itself is hosted on
        GitHub Pages.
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
        World of Warcraft and Blizzard Entertainment are trademarks or registered trademarks of Blizzard Entertainment,
        Inc. Game data and images belong to their owners.
      </p>
    </section>
  )
}
