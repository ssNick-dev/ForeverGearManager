-- A small stand-in for the WoW client, enough to run the addon in tests.
local ITEMS = {
  [16731] = { "Helm of Valor", 3, 60, 55, "INVTYPE_HEAD", 133071, 4, 4,
    stats = { RESISTANCE0_NAME = 526, ITEM_MOD_STAMINA_SHORT = 23, ITEM_MOD_STRENGTH_SHORT = 15 },
    tip = { { "Helm of Valor" }, { "Head", "Plate" }, { "526 Armor" }, { "+15 Strength" }, { "+23 Stamina" } } },
  [12602] = { "Draconian Deflector", 3, 63, 58, "INVTYPE_SHIELD", 134950, 4, 6,
    -- No stats table: forces the tooltip fallback.
    tip = { { "Draconian Deflector" }, { "Off Hand", "Shield" }, { "2153 Armor" }, { "40 Block" },
      { "+7 Stamina" }, { "Equip: Increased Defense +10." } } },
  [13446] = { "Major Healing Potion", 1, 55, 45, "", 134834, 0, 1 },
  [18348] = { 'Quel\'Serrar "the High Blade"', 4, 71, 60, "INVTYPE_WEAPONMAINHAND", 135349, 2, 7,
    stats = { ITEM_MOD_STAMINA_SHORT = 12, ITEM_MOD_DAMAGE_PER_SECOND_SHORT = 52.5 } },
}

local function link(id)
  return "|cff0070dd|Hitem:" .. id .. "::::::::60:::::|h[" .. ITEMS[id][1] .. "]|h|r"
end
local function idOf(l) return tonumber(l:match("item:(%d+)")) end

local EQUIPPED = { [1] = 16731, [16] = 18348 }
-- Laid out like WoW Forever build 71346: -1 is the keyring and readable at
-- any time, 5 is the reagent bag, and the bank is tabs from 6.
local BAGS = { [0] = { 13446, 12602 }, [-1] = { 13446 }, [5] = { 13446 }, [6] = { 16731 } }

time = os.time
UIParent = {}
SlashCmdList = {}
NUM_BAG_SLOTS = 4
NUM_BANKBAGSLOTS = 7
BANK_CONTAINER = -1
WOW_PROJECT_ID = 18
Enum = {
  BagIndex = { Backpack = 0, Keyring = -1, ReagentBag = 5, CharacterBankTab_1 = 6, CharacterBankTab_2 = 7, Characterbanktab = -2 },
  PlayerInteractionType = { Banker = 8 },
}

function GetBuildInfo() return "1.60.1", "71139", "Dec 1 2026", 16001 end
function UnitName() return "Tester" end
function UnitFullName() return "Tester", "Normal" end
function GetRealmName() return "Normal" end
function UnitClass() return "Warrior", "WARRIOR" end
function UnitRace() return "Dwarf", "Dwarf" end
function UnitLevel() return 60 end
function UnitFactionGroup() return "Alliance" end
function GetGuildInfo() return "Test Guild", "Member", 3 end
function UnitHealthMax() return 6120 end
function UnitArmor() return 5000, 6100 end
function UnitStat(_, i) return 100 + i, 110 + i, 30, -2 end
function UnitDefense() return 300, 42 end
function GetDodgeChance() return 12.3456789 end
function GetCombatRating(i) return i == 6 and 30 or 0 end
function GetCombatRatingBonus() return 3 end
function GetInventoryItemLink(_, slot) return EQUIPPED[slot] and link(EQUIPPED[slot]) end

-- Talents as the talent frame reads them: name, icon, tier, column, rank, max.
local TALENTS = {
  { { "Improved Heroic Strike", 1, 1, 0, 3 }, { "Deflection", 1, 2, 2, 5 } },
  { { "Booming Voice", 1, 2, 0, 5 }, { "Cruelty", 1, 3, 5, 5 } },
  { { "Shield Specialization", 1, 2, 5, 5 }, { "Anticipation", 2, 1, 5, 5 } },
}
local TAB_NAMES = { "Arms", "Fury", "Protection" }
function GetNumTalentTabs() return #TALENTS end
function GetNumTalents(tab) return #TALENTS[tab] end
function GetTalentTabInfo(tab) return TAB_NAMES[tab], 132292, 0 end
function GetTalentInfo(tab, i)
  local t = TALENTS[tab][i]
  return t[1], 132292, t[2], t[3], t[4], t[5]
end
-- WoW Forever's own way to read talents; the globals above are absent there
-- (tests remove them to take this path).
C_SpecializationInfo = {
  GetTalentInfo = function(query)
    local t = TALENTS[query.specializationIndex] and TALENTS[query.specializationIndex][query.talentIndex]
    if not t then return nil end
    return { name = t[1], icon = 132292, tier = t[2], column = t[3], rank = t[4], maxRank = t[5], spellID = 12320, talentID = 7 }
  end,
  GetSpecializationInfo = function(tab) return 70 + tab, TAB_NAMES[tab] end,
}
-- The trait system, as WoW Forever stores talents. Definition ids are the
-- real ones for Deflection, Cruelty and Shield Specialization. Tests switch
-- it on with MOCK_TRAITS = true.
local TRAIT_NODES = { [11] = { 135488, 2, 5 }, [12] = { 135489, 0, 3 }, [21] = { 135470, 5, 5 }, [31] = { 135507, 5, 5 } }
C_ClassTalents = { GetActiveConfigID = function() return MOCK_TRAITS and 900 or nil end }
C_Traits = {
  GetConfigInfo = function(id) return id == 900 and { treeIDs = { 1 } } or nil end,
  GetTreeNodes = function() return { 11, 12, 21, 31 } end,
  GetNodeInfo = function(_, node)
    local n = TRAIT_NODES[node]
    return { currentRank = n[2], ranksPurchased = n[2], maxRanks = n[3], activeEntry = { entryID = node * 10 } }
  end,
  GetEntryInfo = function(_, entry) return { definitionID = TRAIT_NODES[entry / 10][1] } end,
  GetDefinitionInfo = function(def) return { spellID = def + 1 } end,
}
C_Spell = { GetSpellName = function(id) return "Spell " .. id end }
local AURAS = {
  { name = "Mark of the Wild", spellId = 9885, applications = 0, points = { 385, 16 } },
  { name = "Blessing of Kings", spellId = 20217, applications = 0, points = {} },
}
C_UnitAuras = {
  GetAuraDataByIndex = function(unit, i, filter)
    if unit ~= "player" or filter ~= "HELPFUL" then return nil end
    return AURAS[i]
  end,
}

C_Item = {
  GetItemInfo = function(l)
    local it = ITEMS[idOf(l)]
    return it[1], l, it[2], it[3], it[4], "Type", "Sub", 1, it[5], it[6], 0, it[7], it[8]
  end,
  GetItemStats = function(l) return ITEMS[idOf(l)].stats end,
}
C_TooltipInfo = {
  GetHyperlink = function(l)
    local tip = ITEMS[idOf(l)].tip
    if not tip then return nil end
    local lines = {}
    for i, row in ipairs(tip) do lines[i] = { leftText = row[1], rightText = row[2] } end
    return { lines = lines }
  end,
}
C_Container = {
  GetContainerNumSlots = function(bag) return BAGS[bag] and 16 or 0 end,
  GetContainerItemInfo = function(bag, slot)
    -- Bank tabs read as empty unless the bank is open.
    if bag == 6 and not MOCK_BANK_OPEN then return nil end
    local id = BAGS[bag] and BAGS[bag][slot]
    if not id then return nil end
    return { hyperlink = link(id), stackCount = id == 13446 and 5 or 1 }
  end,
}

MOCK_FRAMES = {}
local frameMeta = { __index = function() return function() end end }
function CreateFrame()
  local frame = { scripts = {}, texts = {} }
  frame.SetScript = function(self, name, fn) self.scripts[name] = fn end
  frame.SetText = function(self, text) self.text = text end
  frame.CreateFontString = function() return CreateFrame() end
  MOCK_FRAMES[#MOCK_FRAMES + 1] = frame
  return setmetatable(frame, frameMeta)
end

function MOCK_FIRE(event, ...)
  local banker = select(1, ...) == 8
  if event == "BANKFRAME_OPENED" or (event == "PLAYER_INTERACTION_MANAGER_FRAME_SHOW" and banker) then MOCK_BANK_OPEN = true end
  if event == "BANKFRAME_CLOSED" or (event == "PLAYER_INTERACTION_MANAGER_FRAME_HIDE" and banker) then MOCK_BANK_OPEN = false end
  for _, frame in ipairs(MOCK_FRAMES) do
    if frame.scripts.OnEvent then frame.scripts.OnEvent(frame, event, ...) end
  end
end
