const BLIZZARD_PRIVACY =
  'https://www.blizzard.com/en-us/legal/a4380ee5-5c8d-4e3b-83b7-ea26d01a9918/blizzard-entertainment-online-privacy-policy'
const ISSUES = 'https://github.com/ssNick-dev/ForeverGearManager/issues'

/** Privacy policy, as Blizzard's Developer API Terms of Use (section 2.15) require. */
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
        storage). There is no WIM server or database that receives them. You can delete a character with “Remove this
        character”, or everything by clearing this site’s data in your browser.
      </p>

      <h2>Data from Blizzard</h2>
      <p>
        The 3D model screen reads a character’s public appearance (race, gender, customization choices and shown gear)
        and item appearance data from the Blizzard Developer API. To do that, the character’s name, realm and region,
        and the IDs of its items, are sent to a small proxy service (a Cloudflare Worker) that asks Blizzard on the
        site’s behalf.
      </p>
      <ul>
        <li>Character answers are cached for at most 10 minutes, and your browser is told not to store them.</li>
        <li>Item appearance data is cached for at most 7 days.</li>
        <li>Nothing is kept beyond that, well inside the 30 days Blizzard allows, and nothing is recorded about who asked.</li>
        <li>WIM never asks for, collects or stores your Battle.net password, and there is no Battle.net sign-in.</li>
      </ul>
      <p>
        Data from Blizzard is provided “as is”, without any warranty. Blizzard may change or withdraw it at any time,
        and WIM cannot guarantee it is available or accurate.
      </p>

      <h2>Other services</h2>
      <p>
        Item icons, tooltips and 3D models come from Wowhead. Your browser sends item IDs to Wowhead, directly or
        through the same proxy, to fetch them. Wowhead’s own privacy policy applies to those requests.
      </p>

      <h2>Your choices</h2>
      <ul>
        <li>
          To stop your characters being looked up, turn off “Community Sites and Apps” under Privacy in your Battle.net
          account settings.
        </li>
        <li>
          To ask for any of your data to be removed, or for anything else about this policy, open an issue at{' '}
          <a href={ISSUES} target="_blank" rel="noreferrer">
            the project’s GitHub page
          </a>
          . Since WIM keeps nothing beyond the short caches above, removal is immediate once those expire.
        </li>
      </ul>

      <h2>Children</h2>
      <p>WIM is not designed for or aimed at children under 13.</p>

      <h2>Blizzard’s policy</h2>
      <p>
        This policy follows the{' '}
        <a href={BLIZZARD_PRIVACY} target="_blank" rel="noreferrer">
          Blizzard Entertainment Online Privacy Policy
        </a>
        , which governs the data itself.
      </p>

      <p className="muted small">
        World of Warcraft and Blizzard Entertainment are trademarks or registered trademarks of Blizzard Entertainment,
        Inc. Game data and images belong to their owners.
      </p>
    </section>
  )
}
