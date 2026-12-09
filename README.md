# Forever Gear Manager

See everything a WoW Forever character owns (equipped, bags and bank) in one
place, sort and filter it, and later build gear sets against baselines such as
minimum hit and Defense.

Status: import, the Inventory screen and a manual Set builder work. The
Set builder lets you swap owned items per slot, shows set totals against what
you have equipped, checks baselines (minimum values per stat) and saves named
sets. The optimizer that searches for the best set comes next.

Live site: https://ssnick-dev.github.io/ForeverGearManager/

## Layout

- `addon/ForeverGearExport/` is the in-game addon that produces the export.
- `app/` is the website (TypeScript, React, Vite). It has no server. Imports are
  stored in the browser's IndexedDB.
- `app/src/engine/` holds the set maths. Game numbers live only in
  `baseStats.ts` (level 60 tables and conversions) and `rules.ts`.

## Using it

1. Copy `addon/ForeverGearExport` into
   `World of Warcraft/_forever_/Interface/AddOns/` (the exact game folder name
   may differ on your install) and restart the game.
2. Open your bank once. The game only exposes bank contents while the bank
   window is open, so the addon records it then and remembers it.
3. Type `/fge`. Press Ctrl+C in the window that opens.
4. In the app, press Import and paste. You can also drop in the saved file
   `WTF/Account/<account>/SavedVariables/ForeverGearExport.lua`, which is
   written at logout or `/reload`.

The Addon check screen shows what the addon could read from the game client:
which calls exist, whether the bank was found, and whether item stats came from
the game or had to be read from tooltip text.

## Development

```
cd app
npm install
npm run dev     # local site
npm test        # runs the real addon in a Lua VM against a mock client, then imports its output
npm run build   # static site in app/dist
```

## Things not yet confirmed on the live game

The addon was written against the documented modern API and tested against a
mock client, not the live game. The first real export will confirm:

- which bank layout Forever uses (the addon tries both known layouts),
- whether the game's item-stats call returns Defense, hit and block value,
- which character sheet calls exist.

Item icons are looked up by item ID from Wowhead's tooltip service. If that
lookup is unavailable, tiles show a slot label and everything else still works.

## Credits

Level 60 base stats and stat conversion values come from
[WoWSims Forever](https://github.com/wowsims/forever) (MIT licence). See
`app/src/engine/baseStats.ts` for the exact files and commit.

## Export format

The addon emits `WIM1:` followed by JSON: `character`, `sheet` (the game's own
stat totals), `equipped`, `bags`, `bank`, `bankScannedAt`, `pending` and a
`meta` block describing the client. See `app/src/lib/importer.ts`.
