-- Forever Gear Export
-- Collects equipped gear, bags, bank and character sheet totals and shows
-- them as one string to paste into Forever Gear Manager.
--
-- WoW Forever runs the modern API family on an old game, and which calls
-- exist is not fully documented. Every game call below is therefore wrapped:
-- a missing or failing call leaves a field out, it never breaks the export.
-- The "meta" block records what was available so problems can be diagnosed
-- from the export alone.

local ADDON_NAME, ns = ...
local VERSION = "0.1.7"
local PREFIX = "FGM1:"

ForeverGearExportDB = ForeverGearExportDB or {}

local bankOpen = false

---------------------------------------------------------------------------
-- Safe calling
---------------------------------------------------------------------------

-- A "secret" value cannot be compared or serialised by addon code.
local function plain(v)
  if type(issecretvalue) == "function" then
    local ok, secret = pcall(issecretvalue, v)
    if ok and secret then return nil end
  end
  return v
end

local function call(fn, ...)
  if type(fn) ~= "function" then return nil end
  local ok, a, b, c, d, e, f, g, h, i, j, k, l, m = pcall(fn, ...)
  if not ok then return nil end
  return plain(a), plain(b), plain(c), plain(d), plain(e), plain(f), plain(g),
    plain(h), plain(i), plain(j), plain(k), plain(l), plain(m)
end

local function field(tbl, name)
  if type(tbl) ~= "table" then return nil end
  return tbl[name]
end

local C_Item_ = C_Item or {}
local C_Container_ = C_Container or {}

---------------------------------------------------------------------------
-- Items
---------------------------------------------------------------------------

local function itemString(link)
  if type(link) ~= "string" then return nil end
  return link:match("item:[%-%d:]+")
end

local function itemId(link)
  local id = type(link) == "string" and link:match("item:(%d+)")
  return id and tonumber(id) or nil
end

local function itemStats(link)
  local stats = call(C_Item_.GetItemStats, link)
  if type(stats) ~= "table" then
    stats = call(GetItemStats, link)
  end
  if type(stats) ~= "table" then return nil end
  local out, any = {}, false
  for k, v in pairs(stats) do
    if type(k) == "string" and type(v) == "number" then
      out[k] = v
      any = true
    end
  end
  return any and out or nil
end

local function tooltipLines(link)
  local data = call(field(C_TooltipInfo, "GetHyperlink"), link)
  if type(data) ~= "table" or type(data.lines) ~= "table" then return nil end
  local lines = ns.array()
  for _, line in ipairs(data.lines) do
    local left = plain(line.leftText)
    local right = plain(line.rightText)
    if type(left) == "string" and left ~= "" then
      if type(right) == "string" and right ~= "" then
        lines[#lines + 1] = left .. "\t" .. right
      else
        lines[#lines + 1] = left
      end
    end
  end
  return #lines > 0 and lines or nil
end

local function isGear(equipLoc)
  return type(equipLoc) == "string" and equipLoc ~= ""
    and equipLoc ~= "INVTYPE_NON_EQUIP_IGNORE" and equipLoc ~= "INVTYPE_BAG"
end

-- Returns the item record and whether its data was still loading.
local function describe(link, count)
  local id = itemId(link)
  if not id then return nil, false end
  local rec = { id = id, link = itemString(link), count = count or 1 }

  local name, _, quality, ilvl, minLevel, _, _, _, equipLoc, icon, _, classID, subclassID =
    call(C_Item_.GetItemInfo or GetItemInfo, link)
  local pending = false
  if not name then
    pending = true
    call(C_Item_.RequestLoadItemDataByID, id)
    local _, _, _, loc2, icon2, class2, sub2 = call(C_Item_.GetItemInfoInstant or GetItemInfoInstant, link)
    equipLoc, icon, classID, subclassID = loc2, icon2, class2, sub2
    name = link:match("%[(.-)%]")
  end

  rec.name = name
  rec.quality = quality
  rec.ilvl = ilvl
  rec.minLevel = minLevel
  rec.equipLoc = equipLoc
  rec.icon = icon
  rec.classID = classID
  rec.subclassID = subclassID

  if isGear(equipLoc) then
    rec.stats = itemStats(link)
    rec.tip = tooltipLines(link)
  end
  return rec, pending
end

---------------------------------------------------------------------------
-- Scanning
---------------------------------------------------------------------------

local function scanEquipped()
  local items, pending = ns.array(), 0
  for slot = 1, 19 do
    local link = call(GetInventoryItemLink, "player", slot)
    if link then
      local rec, wait = describe(link, 1)
      if rec then
        rec.slot = slot
        items[#items + 1] = rec
        if wait then pending = pending + 1 end
      end
    end
  end
  return items, pending
end

local function containerLink(bag, slot)
  local info = call(C_Container_.GetContainerItemInfo, bag, slot)
  if type(info) == "table" then
    return plain(info.hyperlink), plain(info.stackCount)
  end
  -- Older API shape.
  local link = call(C_Container_.GetContainerItemLink or GetContainerItemLink, bag, slot)
  local _, count = call(GetContainerItemInfo, bag, slot)
  return link, count
end

local function numSlots(bag)
  return call(C_Container_.GetContainerNumSlots or GetContainerNumSlots, bag) or 0
end

local function scanBags(bagIds)
  local items, pending = ns.array(), 0
  for _, bag in ipairs(bagIds) do
    for slot = 1, numSlots(bag) do
      local link, count = containerLink(bag, slot)
      if link then
        local rec, wait = describe(link, count)
        if rec then
          rec.bag = bag
          rec.slot = slot
          items[#items + 1] = rec
          if wait then pending = pending + 1 end
        end
      end
    end
  end
  return items, pending
end

local function carriedBagIds()
  local ids = {}
  local last = (type(NUM_BAG_SLOTS) == "number" and NUM_BAG_SLOTS or 4)
  for bag = 0, last do ids[#ids + 1] = bag end
  local reagentBag = field(field(Enum, "BagIndex"), "ReagentBag")
  if type(reagentBag) == "number" and reagentBag > last then
    ids[#ids + 1] = reagentBag
  elseif type(NUM_REAGENTBAG_SLOTS) == "number" then
    for bag = last + 1, last + NUM_REAGENTBAG_SLOTS do ids[#ids + 1] = bag end
  end
  return ids
end

-- On WoW Forever the character bank is a set of tabs, Enum.BagIndex
-- CharacterBankTab_1 and up (containers 6 to 14 on build 71346). Container
-- -1 is the keyring there, not the bank, and 5 is the reagent bag. The
-- classic layout (container -1 plus bank bags) is used only on a client
-- that has no bank tabs.
local function bankBagIds()
  local ids, seen = {}, {}
  local function add(id)
    if type(id) == "number" and not seen[id] and numSlots(id) > 0 then
      seen[id] = true
      ids[#ids + 1] = id
    end
  end
  local bagIndex = field(Enum, "BagIndex")
  local hasTabs = false
  if type(bagIndex) == "table" then
    for name, id in pairs(bagIndex) do
      if type(name) == "string" and name:find("^CharacterBankTab_") then
        hasTabs = true
        add(id)
      end
    end
  end
  if not hasTabs then
    add(type(BANK_CONTAINER) == "number" and BANK_CONTAINER or -1)
    local first = (type(NUM_BAG_SLOTS) == "number" and NUM_BAG_SLOTS or 4) + 1
    local bankBags = type(NUM_BANKBAGSLOTS) == "number" and NUM_BANKBAGSLOTS or 7
    for bag = first, first + bankBags - 1 do add(bag) end
  end
  table.sort(ids)
  return ids
end

---------------------------------------------------------------------------
-- Character and sheet
---------------------------------------------------------------------------

local function characterKey()
  local name = call(UnitName, "player") or "Unknown"
  local realm = call(GetRealmName) or ""
  return name .. "@" .. realm
end

local function character()
  local name, realm = call(UnitFullName, "player")
  local className, classToken = call(UnitClass, "player")
  local raceName, raceToken = call(UnitRace, "player")
  return {
    key = characterKey(),
    name = name or call(UnitName, "player"),
    realm = realm or call(GetRealmName),
    class = classToken,
    className = className,
    race = raceToken,
    raceName = raceName,
    level = call(UnitLevel, "player"),
    faction = call(UnitFactionGroup, "player"),
    guild = call(GetGuildInfo, "player"),
  }
end

local STAT_NAMES = { "strength", "agility", "stamina", "intellect", "spirit" }

-- The game's own totals. The web app recomputes these from the gear and
-- reports any difference, which is how wrong formulas get caught.
local function sheet()
  local s = {}
  s.healthMax = call(UnitHealthMax, "player")
  local _, armor = call(UnitArmor, "player")
  s.armor = armor
  -- base is the attribute with no gear or buffs: the game's own per-level
  -- value for this race and class, which no game file publishes.
  local base = {}
  for i, statName in ipairs(STAT_NAMES) do
    local _, effective, posBuff, negBuff = call(UnitStat, "player", i)
    s[statName] = effective
    if effective and posBuff and negBuff then
      base[statName] = effective - posBuff - negBuff
    end
  end
  if next(base) then s.base = base end
  local defBase, defMod = call(UnitDefense, "player")
  if defBase then s.defense = defBase + (defMod or 0) end
  s.dodge = call(GetDodgeChance)
  s.parry = call(GetParryChance)
  s.block = call(GetBlockChance)
  s.blockValue = call(GetShieldBlock)
  s.hitModifier = call(GetHitModifier)
  s.crit = call(GetCritChance)
  s.expertise = call(GetExpertise)
  local apBase, apPos, apNeg = call(UnitAttackPower, "player")
  if apBase then s.attackPower = apBase + (apPos or 0) + (apNeg or 0) end

  local ratings, bonuses, any = {}, {}, false
  for i = 1, 40 do
    local rating = call(GetCombatRating, i)
    if type(rating) == "number" and rating ~= 0 then
      ratings[tostring(i)] = rating
      bonuses[tostring(i)] = call(GetCombatRatingBonus, i)
      any = true
    end
  end
  if any then
    s.ratings = ratings
    s.ratingBonuses = bonuses
  end
  return s
end

---------------------------------------------------------------------------
-- Talents and buffs
---------------------------------------------------------------------------

-- Talent tree names, where the client offers them. Optional: the app also
-- knows the trees by their order.
local function talentTabName(tab)
  if type(GetTalentTabInfo) == "function" then
    local a, b = call(GetTalentTabInfo, tab)
    -- Older clients return the name first, newer ones an id first.
    if type(a) == "string" then return a end
    if type(b) == "string" then return b end
  end
  local bySpec = field(C_SpecializationInfo, "GetSpecializationInfo") or GetSpecializationInfo
  if type(bySpec) == "function" then
    local _, name = call(bySpec, tab)
    if type(name) == "string" then return name end
  end
  return nil
end

-- WoW Forever (1.60.1) has no GetTalentInfo global. Talents are read with
-- C_SpecializationInfo.GetTalentInfo, which takes a query table naming the
-- tree and the talent's index in it, and returns a table or nil.
local function talentsBySpecialization()
  local get = field(C_SpecializationInfo, "GetTalentInfo")
  if type(get) ~= "function" then return nil end
  local out = {}
  for tab = 1, 6 do
    local tabName = talentTabName(tab)
    local found, misses = 0, 0
    for index = 1, 60 do
      local info = call(get, { specializationIndex = tab, talentIndex = index, isInspect = false, isPet = false })
      local name = type(info) == "table" and plain(info.name) or nil
      if type(name) == "string" and name ~= "" then
        found, misses = found + 1, 0
        local rank = plain(info.rank)
        out[#out + 1] = {
          tab = tab, tabName = tabName, index = index, name = name,
          tier = plain(info.tier), column = plain(info.column),
          rank = type(rank) == "number" and rank or 0, maxRank = plain(info.maxRank),
          spellId = plain(info.spellID), talentId = plain(info.talentID),
        }
      else
        misses = misses + 1
        -- A tree is a short run of indexes; a few empty ones in a row end it.
        if misses >= 3 then break end
      end
    end
    if found == 0 and tab > 1 then break end
  end
  return ns.array(out)
end

-- WoW Forever keeps talents in the trait system. Each purchased node has an
-- entry whose definition id names the talent; the app knows every talent by
-- that id, so no names or positions are needed. This is the same route the
-- WowSims Exporter addon takes on Forever.
local function talentsByTraits()
  if type(C_Traits) ~= "table" then return nil end
  local configID = call(field(C_ClassTalents, "GetActiveConfigID"))
  if type(configID) ~= "number" then
    local group = call(field(C_SpecializationInfo, "GetActiveSpecGroup")) or 1
    configID = call(field(C_SpecializationInfo, "GetCombatConfigIDForSpecGroup"), group)
  end
  if type(configID) ~= "number" then return nil end
  local config = call(C_Traits.GetConfigInfo, configID)
  local treeIDs = type(config) == "table" and config.treeIDs or nil
  if type(treeIDs) ~= "table" then return nil end
  local out = {}
  for _, treeID in ipairs(treeIDs) do
    local nodes = call(C_Traits.GetTreeNodes, treeID)
    for _, nodeID in ipairs(type(nodes) == "table" and nodes or {}) do
      local node = call(C_Traits.GetNodeInfo, configID, nodeID)
      if type(node) == "table" then
        -- currentRank also counts ranks granted without spending points.
        local rank = plain(node.currentRank) or plain(node.ranksPurchased) or 0
        local entryID = type(node.activeEntry) == "table" and plain(node.activeEntry.entryID) or nil
        if type(rank) == "number" and rank > 0 and entryID then
          local entry = call(C_Traits.GetEntryInfo, configID, entryID)
          local def = type(entry) == "table" and plain(entry.definitionID) or nil
          if type(def) == "number" then
            local rec = { def = def, rank = rank, maxRank = plain(node.maxRanks) }
            local info = call(C_Traits.GetDefinitionInfo, def)
            local spellId = type(info) == "table" and plain(info.spellID) or nil
            if type(spellId) == "number" then
              rec.spellId = spellId
              local name = call(field(C_Spell, "GetSpellName"), spellId)
              if type(name) == "string" then rec.name = name end
            end
            out[#out + 1] = rec
          end
        end
      end
    end
  end
  return ns.array(out)
end

-- Points spent in each talent. Returns nil when the client offers no way
-- to read them, so the app can tell "no talents" apart from "could not
-- read talents".
local function talents()
  local byTraits = talentsByTraits()
  if byTraits and #byTraits > 0 then return byTraits end
  if type(GetNumTalentTabs) ~= "function" or type(GetNumTalents) ~= "function"
    or type(GetTalentInfo) ~= "function" then
    local bySpec = talentsBySpecialization()
    if bySpec and #bySpec > 0 then return bySpec end
    -- An empty list from either route means "no points spent".
    return byTraits or bySpec
  end
  local out = {}
  local tabs = call(GetNumTalentTabs) or 0
  for tab = 1, tabs do
    local tabName = talentTabName(tab)
    local count = call(GetNumTalents, tab) or 0
    for index = 1, count do
      local name, _, tier, column, rank, maxRank = call(GetTalentInfo, tab, index)
      if type(name) == "string" and type(rank) == "number" then
        out[#out + 1] = {
          tab = tab, tabName = tabName, index = index, name = name,
          tier = tier, column = column, rank = rank, maxRank = maxRank,
        }
      end
    end
  end
  return ns.array(out)
end

local function auraRecord(name, spellId, stacks, points)
  if type(name) ~= "string" and type(spellId) ~= "number" then return nil end
  local rec = { name = name, id = spellId }
  if type(stacks) == "number" and stacks > 1 then rec.stacks = stacks end
  if type(points) == "table" then
    local list = {}
    for i = 1, #points do
      local value = plain(points[i])
      if type(value) == "number" then list[#list + 1] = value end
    end
    if #list > 0 then rec.points = ns.array(list) end
  end
  return rec
end

-- Buffs on the character right now, by spell id.
local function auras()
  local out = {}
  local byIndex = field(C_UnitAuras, "GetAuraDataByIndex")
  if type(byIndex) == "function" then
    for i = 1, 80 do
      local data = call(byIndex, "player", i, "HELPFUL")
      if type(data) ~= "table" then break end
      local rec = auraRecord(plain(data.name), plain(data.spellId), plain(data.applications), data.points)
      if rec then out[#out + 1] = rec end
    end
  elseif type(UnitBuff) == "function" then
    for i = 1, 80 do
      local name, _, stacks, _, _, _, _, _, _, spellId = call(UnitBuff, "player", i)
      if name == nil then break end
      local rec = auraRecord(name, spellId, stacks)
      if rec then out[#out + 1] = rec end
    end
  else
    return nil
  end
  return ns.array(out)
end

local API_CHECKS = {
  "C_Item.GetItemInfo", "C_Item.GetItemStats", "C_Item.GetItemInfoInstant",
  "C_Container.GetContainerItemInfo", "C_Container.GetContainerNumSlots",
  "C_TooltipInfo.GetHyperlink", "C_Bank.FetchPurchasedBankTabData", "C_Bank.FetchNumPurchasedBankTabs",
  "GetItemInfo", "GetItemStats", "GetInventoryItemLink", "UnitDefense",
  "GetCombatRating", "GetCombatRatingBonus", "GetHitModifier", "GetExpertise",
  "GetDodgeChance", "GetParryChance", "GetBlockChance", "GetShieldBlock",
  "UnitStat", "UnitArmor", "UnitHealthMax", "issecretvalue",
  "GetNumTalentTabs", "GetNumTalents", "GetTalentInfo", "GetTalentTabInfo",
  "C_SpecializationInfo.GetTalentInfo", "C_SpecializationInfo.GetSpecializationInfo", "GetSpecializationInfo",
  "C_SpecializationInfo.GetNumSpecializationsForClassID", "GetNumSpecializations",
  "C_ClassTalents.GetActiveConfigID", "C_Traits.GetNodeInfo", "C_Traits.GetConfigInfo", "C_Traits.GetTreeNodes",
  "C_Traits.GetEntryInfo", "C_Traits.GetDefinitionInfo", "C_SpecializationInfo.GetCombatConfigIDForSpecGroup",
  "C_UnitAuras.GetAuraDataByIndex", "UnitBuff", "UnitAura",
}

local function resolve(path)
  local node = _G
  for part in path:gmatch("[^%.]+") do
    if type(node) ~= "table" then return nil end
    node = node[part]
  end
  return node
end

local function meta(bankIds)
  local version, build, _, interface = call(GetBuildInfo)
  local api = {}
  for _, path in ipairs(API_CHECKS) do
    api[path] = type(resolve(path)) == "function"
  end
  local bagIndex = {}
  local enumBags = field(Enum, "BagIndex")
  if type(enumBags) == "table" then
    for name, id in pairs(enumBags) do
      if type(name) == "string" and type(id) == "number" then bagIndex[name] = id end
    end
  end
  local slots = {}
  for bag = -3, 20 do
    local n = numSlots(bag)
    if n > 0 then slots[tostring(bag)] = n end
  end
  return {
    gameVersion = version,
    build = build,
    interface = interface,
    projectId = type(WOW_PROJECT_ID) == "number" and WOW_PROJECT_ID or nil,
    api = api,
    bagIndex = bagIndex,
    bagSlots = slots,
    bankBagIds = ns.array(bankIds),
    bankOpen = bankOpen,
    constants = {
      NUM_BAG_SLOTS = type(NUM_BAG_SLOTS) == "number" and NUM_BAG_SLOTS or nil,
      NUM_BANKBAGSLOTS = type(NUM_BANKBAGSLOTS) == "number" and NUM_BANKBAGSLOTS or nil,
      BANK_CONTAINER = type(BANK_CONTAINER) == "number" and BANK_CONTAINER or nil,
    },
  }
end

---------------------------------------------------------------------------
-- Export
---------------------------------------------------------------------------

local function store()
  local key = characterKey()
  ForeverGearExportDB.chars = ForeverGearExportDB.chars or {}
  ForeverGearExportDB.chars[key] = ForeverGearExportDB.chars[key] or {}
  return ForeverGearExportDB.chars[key]
end

-- Bank contents are only trusted when read while the bank window is open.
-- Some container ids in the bank range hold other things on this client and
-- can be read at any time, so a scan with the bank closed proves nothing.
local function scanBank()
  if not bankOpen then return end
  local ids = bankBagIds()
  if #ids == 0 then return end
  local items, pending = scanBags(ids)
  local saved = store()
  saved.bank = items
  saved.bankScannedAt = time()
  saved.bankPending = pending
  saved.bankSeenOpen = true
end

local function buildExport()
  scanBank()
  local saved = store()
  if saved.bank and not saved.bankSeenOpen then
    -- Left by versions 0.1.1 and 0.1.2, which could record a closed bank.
    saved.bank, saved.bankScannedAt, saved.bankPending = nil, nil, nil
  end
  local equipped, pendingEquipped = scanEquipped()
  local bags, pendingBags = scanBags(carriedBagIds())
  local data = {
    v = 1,
    addon = VERSION,
    exportedAt = time(),
    character = character(),
    sheet = sheet(),
    talents = talents(),
    auras = auras(),
    equipped = equipped,
    bags = bags,
    pending = pendingEquipped + pendingBags + (saved.bank and saved.bankPending or 0),
    meta = meta(bankBagIds()),
  }
  if saved.bank then
    -- Saved variables lose the array marker across sessions, so restore it.
    data.bank = ns.array(saved.bank)
    for _, rec in ipairs(data.bank) do
      if rec.tip then ns.array(rec.tip) end
    end
    data.bankScannedAt = saved.bankScannedAt
  end
  local text = PREFIX .. ns.toJson(data)
  saved.export = text
  saved.exportedAt = data.exportedAt
  return text, data
end

ns.buildExport = buildExport

---------------------------------------------------------------------------
-- Window
---------------------------------------------------------------------------

local window

local function showWindow(text, summary)
  if not window then
    window = CreateFrame("Frame", "ForeverGearExportFrame", UIParent, "BasicFrameTemplateWithInset")
    window:SetSize(560, 360)
    window:SetPoint("CENTER")
    window:SetFrameStrata("DIALOG")
    window:SetMovable(true)
    window:EnableMouse(true)
    window:RegisterForDrag("LeftButton")
    window:SetScript("OnDragStart", window.StartMoving)
    window:SetScript("OnDragStop", window.StopMovingOrSizing)

    window.title = window:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
    window.title:SetPoint("TOP", 0, -5)
    window.title:SetText("Forever Gear Export")

    window.summary = window:CreateFontString(nil, "OVERLAY", "GameFontNormal")
    window.summary:SetPoint("TOPLEFT", 14, -32)
    window.summary:SetPoint("TOPRIGHT", -14, -32)
    window.summary:SetJustifyH("LEFT")

    local scroll = CreateFrame("ScrollFrame", nil, window, "UIPanelScrollFrameTemplate")
    scroll:SetPoint("TOPLEFT", 14, -76)
    scroll:SetPoint("BOTTOMRIGHT", -34, 14)

    local edit = CreateFrame("EditBox", nil, scroll)
    edit:SetMultiLine(true)
    edit:SetMaxLetters(0)
    edit:SetAutoFocus(false)
    edit:SetFontObject(ChatFontSmall or GameFontHighlightSmall)
    edit:SetWidth(500)
    edit:SetScript("OnEscapePressed", function() window:Hide() end)
    scroll:SetScrollChild(edit)
    window.edit = edit
  end
  window.summary:SetText(summary)
  window.edit:SetText(text)
  window:Show()
  window.edit:SetFocus()
  window.edit:HighlightText()
end

local function ageText(timestamp)
  if not timestamp then return "never scanned. Open your bank once, then run /fge again" end
  local minutes = math.floor((time() - timestamp) / 60)
  if minutes < 1 then return "scanned just now" end
  if minutes < 120 then return "scanned " .. minutes .. " min ago" end
  return "scanned " .. math.floor(minutes / 60) .. " h ago"
end

local function runExport()
  local text, data = buildExport()
  local bankCount = data.bank and #data.bank or 0
  local summary = string.format(
    "%d equipped, %d in bags, %d in bank (%s).\nPress Ctrl+C to copy, then paste into the gear manager.",
    #data.equipped, #data.bags, bankCount, ageText(data.bankScannedAt))
  if data.pending > 0 then
    summary = summary .. string.format("\n%d items were still loading. Run /fge again in a few seconds.", data.pending)
  end
  showWindow(text, summary)
end

SLASH_FOREVERGEAREXPORT1 = "/fge"
SLASH_FOREVERGEAREXPORT2 = "/gearexport"
SlashCmdList["FOREVERGEAREXPORT"] = runExport

---------------------------------------------------------------------------
-- Events
---------------------------------------------------------------------------

local events = CreateFrame("Frame")
local handlers = {}

function handlers.BANKFRAME_OPENED()
  bankOpen = true
  scanBank()
end

function handlers.BANKFRAME_CLOSED()
  bankOpen = false
end

-- Modern clients announce the banker through the interaction manager, and
-- may not fire the older bank events at all.
local function isBanker(kind)
  local types = field(Enum, "PlayerInteractionType")
  if type(types) ~= "table" then return false end
  return kind == types.Banker or kind == types.AccountBanker or kind == types.CharacterBanker
end

function handlers.PLAYER_INTERACTION_MANAGER_FRAME_SHOW(kind)
  if isBanker(kind) then
    bankOpen = true
    scanBank()
  end
end

function handlers.PLAYER_INTERACTION_MANAGER_FRAME_HIDE(kind)
  if isBanker(kind) then bankOpen = false end
end

function handlers.BAG_UPDATE_DELAYED()
  scanBank()
end

function handlers.PLAYERBANKSLOTS_CHANGED()
  scanBank()
end

-- Keep the saved copy current so the SavedVariables file can be imported
-- without opening the window first.
function handlers.PLAYER_LOGOUT()
  pcall(buildExport)
end

events:SetScript("OnEvent", function(_, event, ...)
  local handler = handlers[event]
  if handler then handler(...) end
end)

for event in pairs(handlers) do
  pcall(events.RegisterEvent, events, event)
end
