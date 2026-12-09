// A made-up character so the app can be explored before the addon is
// installed. Names are familiar level 60 items; the numbers are
// approximate and are NOT WoW Forever data.

type Row = [id: number, name: string, quality: number, ilvl: number, equipLoc: string, stats: Record<string, number>]

const S = 'ITEM_MOD_STAMINA_SHORT'
const STR = 'ITEM_MOD_STRENGTH_SHORT'
const AGI = 'ITEM_MOD_AGILITY_SHORT'
const DEF = 'ITEM_MOD_DEFENSE_SKILL_RATING_SHORT'
const HIT = 'ITEM_MOD_HIT_RATING_SHORT'
const ARM = 'RESISTANCE0_NAME'
const BV = 'ITEM_MOD_BLOCK_VALUE_SHORT'
const DPS = 'ITEM_MOD_DAMAGE_PER_SECOND_SHORT'
const CRIT = 'ITEM_MOD_CRIT_RATING_SHORT'
const DODGE = 'ITEM_MOD_DODGE_RATING_SHORT'
const AP = 'ITEM_MOD_ATTACK_POWER_SHORT'

const EQUIPPED: [slot: number, ...Row][] = [
  [1, 16731, 'Helm of Valor', 3, 60, 'INVTYPE_HEAD', { [ARM]: 526, [S]: 23, [STR]: 15, [AGI]: 9 }],
  [2, 13091, 'Medallion of Grand Marshal Morris', 3, 63, 'INVTYPE_NECK', { [S]: 11, [DEF]: 7 }],
  [3, 14552, 'Stockade Pauldrons', 4, 61, 'INVTYPE_SHOULDER', { [ARM]: 507, [S]: 20, [DEF]: 5, [DODGE]: 12 }],
  [15, 13397, 'Stoneskin Gargoyle Cape', 3, 61, 'INVTYPE_CLOAK', { [ARM]: 43, [S]: 14, [STR]: 7 }],
  [5, 16730, 'Breastplate of Valor', 3, 63, 'INVTYPE_CHEST', { [ARM]: 657, [S]: 24, [STR]: 15, [AGI]: 10 }],
  [9, 16735, 'Bracers of Valor', 3, 57, 'INVTYPE_WRIST', { [ARM]: 261, [S]: 14, [STR]: 7, [AGI]: 3 }],
  [10, 16737, 'Gauntlets of Valor', 3, 59, 'INVTYPE_HAND', { [ARM]: 386, [S]: 8, [STR]: 17, [AGI]: 3 }],
  [6, 16736, 'Belt of Valor', 3, 58, 'INVTYPE_WAIST', { [ARM]: 341, [S]: 8, [STR]: 14, [AGI]: 7 }],
  [7, 16732, 'Legplates of Valor', 3, 61, 'INVTYPE_LEGS', { [ARM]: 557, [S]: 15, [STR]: 23, [AGI]: 11 }],
  [8, 16734, 'Boots of Valor', 3, 59, 'INVTYPE_FEET', { [ARM]: 424, [S]: 20, [STR]: 8, [AGI]: 4 }],
  [11, 17713, 'Blackstone Ring', 3, 54, 'INVTYPE_FINGER', { [S]: 6, [AP]: 20, [HIT]: 10 }],
  [12, 13098, 'Painweaver Band', 3, 61, 'INVTYPE_FINGER', { [S]: 7, [AP]: 16, [CRIT]: 14 }],
  [13, 11810, 'Force of Will', 3, 60, 'INVTYPE_TRINKET', { [S]: 10, [DEF]: 7 }],
  [14, 13966, 'Mark of Tyranny', 3, 63, 'INVTYPE_TRINKET', { [ARM]: 180, [DODGE]: 12 }],
  [16, 18348, "Quel'Serrar", 4, 71, 'INVTYPE_WEAPONMAINHAND', { [S]: 12, [DPS]: 52.5 }],
  [17, 12602, 'Draconian Deflector', 3, 63, 'INVTYPE_SHIELD', { [ARM]: 2153, [BV]: 40, [S]: 7, [DEF]: 10 }],
  [18, 18323, "Satyr's Bow", 3, 63, 'INVTYPE_RANGED', { [AGI]: 7, [HIT]: 10, [DPS]: 30.1 }],
]

const BAGS: Row[] = [
  [12640, 'Lionheart Helm', 4, 61, 'INVTYPE_HEAD', { [ARM]: 565, [STR]: 18, [CRIT]: 28, [HIT]: 20 }],
  [11726, 'Savage Gladiator Chain', 4, 57, 'INVTYPE_CHEST', { [ARM]: 369, [S]: 13, [STR]: 13, [AGI]: 14, [CRIT]: 28 }],
  [13965, "Blackhand's Breadth", 3, 63, 'INVTYPE_TRINKET', { [CRIT]: 28 }],
  [11815, 'Hand of Justice', 3, 58, 'INVTYPE_TRINKET', { [AP]: 20 }],
  [12940, "Dal'Rend's Sacred Charge", 3, 63, 'INVTYPE_WEAPONMAINHAND', { [STR]: 4, [CRIT]: 14, [DPS]: 41.4 }],
  [12939, "Dal'Rend's Tribal Guardian", 3, 63, 'INVTYPE_WEAPONOFFHAND', { [ARM]: 100, [DEF]: 7, [DPS]: 41.4 }],
  [13340, 'Cape of the Black Baron', 3, 63, 'INVTYPE_CLOAK', { [ARM]: 45, [AGI]: 15, [AP]: 20 }],
  [19325, "Don Julio's Band", 4, 65, 'INVTYPE_FINGER', { [S]: 11, [AP]: 16, [CRIT]: 14, [HIT]: 10 }],
  [13446, 'Major Healing Potion', 1, 55, '', {}],
  [13452, 'Elixir of the Mongoose', 1, 56, '', {}],
  [14047, 'Runecloth', 1, 50, '', {}],
]

const BANK: Row[] = [
  [17068, 'Deathbringer', 4, 71, 'INVTYPE_WEAPON', { [DPS]: 55.7 }],
  [18404, 'Onyxia Tooth Pendant', 4, 71, 'INVTYPE_NECK', { [S]: 9, [AGI]: 12, [CRIT]: 14, [HIT]: 10 }],
  [16309, 'Drakefire Amulet', 4, 60, 'INVTYPE_NECK', { [S]: 10 }],
  [11684, 'Ironfoe', 4, 57, 'INVTYPE_WEAPONMAINHAND', { [DPS]: 43.5 }],
  [16733, 'Spaulders of Valor', 3, 60, 'INVTYPE_SHOULDER', { [ARM]: 470, [S]: 17, [STR]: 11, [AGI]: 9 }],
  [12587, 'Eye of Rend', 3, 63, 'INVTYPE_HEAD', { [ARM]: 143, [S]: 7, [STR]: 13, [CRIT]: 28 }],
  [15806, 'Mirah\'s Song', 3, 60, 'INVTYPE_WEAPON', { [STR]: 9, [AGI]: 9, [DPS]: 40.3 }],
  [18754, 'Fel Hardened Bracers', 3, 62, 'INVTYPE_WRIST', { [ARM]: 283, [S]: 12, [DEF]: 7 }],
  [12952, "Gyth's Skull", 3, 63, 'INVTYPE_HEAD', { [ARM]: 547, [S]: 20, [DEF]: 6 }],
  [7078, 'Essence of Fire', 2, 55, '', {}],
]

const STACKS: Record<number, number> = { 13446: 12, 13452: 4, 14047: 87, 7078: 3 }

function record([id, name, quality, ilvl, equipLoc, stats]: Row, extra: object) {
  return {
    id, name, quality, ilvl, equipLoc, minLevel: Math.min(60, ilvl - 5),
    link: `item:${id}::::::::60:::::`,
    count: STACKS[id] ?? 1,
    stats: Object.keys(stats).length ? stats : undefined,
    ...extra,
  }
}

export function sampleExport(nowSeconds = Math.floor(Date.now() / 1000)): string {
  const data = {
    v: 1,
    addon: 'sample',
    exportedAt: nowSeconds,
    bankScannedAt: nowSeconds - 3 * 3600,
    pending: 0,
    character: {
      key: 'Sample Warrior@Sample', name: 'Sample Warrior', realm: 'Sample data',
      class: 'WARRIOR', className: 'Warrior', race: 'Dwarf', raceName: 'Dwarf', level: 60, faction: 'Alliance',
    },
    sheet: {},
    equipped: EQUIPPED.map(([slot, ...row]) => record(row, { slot })),
    bags: BAGS.map((row, i) => record(row, { bag: 0, slot: i + 1 })),
    bank: BANK.map((row, i) => record(row, { bag: -1, slot: i + 1 })),
  }
  return 'WIM1:' + JSON.stringify(data)
}
