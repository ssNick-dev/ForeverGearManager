# Forever Gear Manager

See everything a WoW Forever character owns (equipped, bags and bank) in one
place, sort and filter it, and later build gear sets against baselines such as
minimum hit and Defense.

Status: import, Inventory, a manual Set builder, an Upgrades finder and a
Validation screen work. Totals count items, enchants, the talents in the
export and the buffs that were up at export, and reproduce the in-game sheet
exactly for the level 60 test character. Upgrades ranks every item in the
game you do not own against what you wear, for a goal you pick
(the stat weights WoWSims Forever publishes for your spec, or your own), and
says where each item comes from. The optimizer that searches for the best whole set comes next.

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

The Optimizer's simulated ranking needs WoWSims Forever's simulator compiled to
WebAssembly. `scripts/build_sim.sh [wowsims/forever checkout]` builds it into
`app/public/sim/` (not committed; needs Go, protoc and protoc-gen-go). The
deploy workflow runs it before the tests.

## Game data

`scripts/gen_game_data.py <path to a wowsims/forever checkout>` rebuilds three
files from WoWSims Forever, which generates its own data from the game files:

- `app/public/itemdb.json`: every equippable item with stats and sources,
- `app/src/data/talents.json`: talent trees per class and what each talent
  adds to the character sheet,
- `app/src/data/auras.json`: buffs by spell id and what they add,
- `app/src/data/weights.json`: the stat weight presets WoWSims measured per spec,
- `app/src/data/classRules.json`: what each class can equip.

`scripts/gen_sim_data.py <checkout>` writes `app/src/data/simDefaults.json`:
the fight, spec options, target debuffs, healing model and rotations WoWSims'
own site puts in a sim request.

No game number in the app is estimated. Each comes from those files, from
`baseStats.ts` (also WoWSims), or is a value measured on a live character and
labelled as such in the app.

Talents are read from the game's trait system by definition id (the route the
WowSims Exporter addon uses on Forever), with two fallbacks for other clients.

Item icons are looked up by item ID from Wowhead's tooltip service. If that
lookup is unavailable, tiles show a slot label and everything else still works.

## Credits and licences

- Level 60 base stats, stat conversions, the item database, talent trees,
  spell effects and stat weights come from
  [WoWSims Forever](https://github.com/wowsims/forever) (MIT licence,
  Copyright (c) 2022 wowsims team). See `app/src/engine/baseStats.ts` and
  `scripts/gen_game_data.py` for the exact files and commit.
- Item links, icons and tooltips come from [Wowhead](https://www.wowhead.com),
  loaded in the visitor's browser. Nothing from Wowhead is stored in this
  repository.
- Fonts: Marcellus and Inter (SIL Open Font License 1.1). Built with React (MIT).

Full licence texts are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md),
which is also published with the site. Add any new runtime dependency or
copied data there; `npm test` checks that every runtime dependency is listed.

Forever Gear Manager is free and fan-made, with no ads, paid features or donation requests,
and the addon's code is plain, unobfuscated Lua, as Blizzard's UI Add-On
Development Policy requires. It is not made, endorsed or supported by
Blizzard Entertainment. World of Warcraft® and Blizzard Entertainment® are
trademarks or registered trademarks of Blizzard Entertainment, Inc. in the
U.S. and/or other countries.
