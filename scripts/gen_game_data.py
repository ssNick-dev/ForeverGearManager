#!/usr/bin/env python3
"""Builds the app's game data from a WoWSims Forever checkout (MIT).

    python3 scripts/gen_game_data.py /path/to/wowsims/forever

Writes:
  app/public/itemdb.json      every equippable item, with stats and sources
  app/src/data/enchants.json  enchant stats by effect id
  app/src/data/talents.json   talent trees per class, with sheet effects
  app/src/data/auras.json     buffs by spell id, with sheet effects
  app/src/data/weights.json   stat weight presets per class and spec
  app/src/data/classRules.json  armor, weapon and ranged types each class can equip

Nothing here is typed in by hand: item rows come from assets/database/db.json
and spell effects from sim/core/spelldata/spells_auto_gen.go, both of which
WoWSims generates from the game files.
"""
import json
import math
import os
import re
import subprocess
import sys

SRC = sys.argv[1]
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# --------------------------------------------------------------------------
# Items
# --------------------------------------------------------------------------

STAT_KEYS = {
    0: 'strength', 1: 'agility', 2: 'stamina', 3: 'intellect',
    4: 'healingPower', 5: 'spellDamage', 6: 'arcaneDamage', 7: 'fireDamage', 8: 'frostDamage',
    9: 'holyDamage', 10: 'natureDamage', 11: 'shadowDamage', 12: 'spellPiercing', 13: 'spirit',
    14: 'attackPower', 15: 'rangedAttackPower', 16: 'feralAttackPower',
    17: 'hit', 18: 'crit', 19: 'haste', 20: 'armorPenetration', 21: 'expertise',
    22: 'defense', 23: 'block', 24: 'blockValue', 25: 'dodge', 26: 'parry',
    27: 'armor', 28: 'armor', 29: 'health', 30: 'mana', 31: 'mp5',
    32: 'arcaneResistance', 33: 'fireResistance', 34: 'frostResistance',
    35: 'natureResistance', 36: 'shadowResistance', 39: 'hp5',
}
TYPE_SLOT = {1: 'Head', 2: 'Neck', 3: 'Shoulder', 4: 'Back', 5: 'Chest', 6: 'Wrist', 7: 'Hands',
             8: 'Waist', 9: 'Legs', 10: 'Feet', 11: 'Finger', 12: 'Trinket'}
HAND_SLOT = {1: 'Main Hand', 2: 'One-Hand', 3: 'Off Hand', 4: 'Two-Hand'}
WEAPON = {1: 'Axe', 2: 'Dagger', 3: 'Fist', 4: 'Mace', 5: 'Held', 6: 'Polearm', 7: 'Shield', 8: 'Staff', 9: 'Sword'}
RANGED = {1: 'Bow', 2: 'Crossbow', 3: 'Gun', 4: 'Thrown', 5: 'Wand', 6: 'Idol', 7: 'Libram', 8: 'Totem', 9: 'Sigil'}
CLASSES = {1: 'WARRIOR', 2: 'PALADIN', 3: 'HUNTER', 4: 'ROGUE', 5: 'PRIEST', 7: 'SHAMAN', 8: 'MAGE', 9: 'WARLOCK', 11: 'DRUID'}
PROFESSIONS = {1: 'Alchemy', 2: 'Blacksmithing', 3: 'Enchanting', 4: 'Engineering', 5: 'Herbalism',
               6: 'Inscription', 8: 'Leatherworking', 9: 'Mining', 10: 'Skinning', 11: 'Tailoring'}
REP = {4: 'Neutral', 5: 'Friendly', 6: 'Honored', 7: 'Revered', 8: 'Exalted'}
FACTION = {1: 'Alliance', 2: 'Horde'}


def slot_of(item):
    kind = item.get('type')
    if kind in TYPE_SLOT:
        return TYPE_SLOT[kind]
    if kind == 13:
        if item.get('weaponType') == 7:
            return 'Shield'
        return HAND_SLOT.get(item.get('handType'))
    if kind == 14:
        return 'Relic' if item.get('rangedWeaponType', 0) >= 6 else 'Ranged'
    return None


def rating_constant(name):
    text = open(os.path.join(SRC, 'sim/core/base_stats_auto_gen.go')).read()
    return float(re.search(r'const %s = ([\d.]+)' % name, text).group(1))


# PseudoStat index (proto/common.proto) -> app stat and rating per 1%.
PSEUDO_RATING = {
    12: ('hit', rating_constant('HitRatingPerHitPercent')),
    14: ('crit', rating_constant('CritRatingPerCritPercent')),
}


def build_items(db):
    zones = {z['id']: z['name'] for z in db['zones']}
    npcs = {n['id']: n for n in db['npcs']}
    factions = {f['id']: f['name'] for f in db['factions']}

    def place(zone_id):
        return zones.get(zone_id) if zone_id and zone_id > 0 else None

    def source(s):
        if 'drop' in s:
            d = s['drop']
            npc = npcs.get(d.get('npcId'))
            who = npc['name'] if npc else d.get('otherName')
            where = place(d.get('zoneId')) or (place(npc.get('zoneId')) if npc else None)
            text = ' in '.join(x for x in [who, where] if x) or 'Drop'
            if d.get('category'):
                text += ' (%s)' % d['category']
            return ['drop', text]
        if 'quest' in s:
            q = s['quest']
            text = q.get('name') or 'Quest'
            extra = [x for x in [place(q.get('zoneId')), FACTION.get(q.get('faction'))] if x]
            return ['quest', text + (' (%s)' % ', '.join(extra) if extra else '')]
        if 'soldBy' in s:
            v = s['soldBy']
            text = v.get('npcName') or 'Vendor'
            extra = [x for x in [place(v.get('zoneId')), FACTION.get(v.get('faction'))] if x]
            return ['vendor', text + (' (%s)' % ', '.join(extra) if extra else '')]
        if 'crafted' in s:
            return ['crafted', PROFESSIONS.get(s['crafted'].get('profession'), 'Crafted')]
        if 'rep' in s:
            r = s['rep']
            name = factions.get(r.get('repFactionId'), 'Reputation')
            level = REP.get(r.get('repLevel'))
            return ['rep', name + (' at %s' % level if level else '')]
        if 'pvp' in s:
            return ['pvp', 'PvP reward']
        return None

    out = []
    for item in db['items']:
        slot = slot_of(item)
        if not slot:
            continue
        scale = item['scalingOptions']['0']
        stats = {}
        for index, value in scale.get('stats', {}).items():
            key = STAT_KEYS.get(int(index))
            if key and value:
                stats[key] = round(stats.get(key, 0) + value, 2)
        # Percent bonuses the database keeps apart from the rating stats. The game
        # counts them as rating, at the rate WoWSims generates from the game files.
        for index, percent in enumerate(item.get('pseudoStats') or []):
            if percent and index in PSEUDO_RATING:
                key, per_percent = PSEUDO_RATING[index]
                stats[key] = round(stats.get(key, 0) + percent * per_percent, 2)
        # Damage per second as the game client states it: average hit over speed.
        # (The database's own unroundedDps differs slightly and is not what the client shows.)
        if 'weaponDamageMin' in scale and item.get('weaponSpeed'):
            stats['dps'] = round((scale['weaponDamageMin'] + scale['weaponDamageMax']) / 2 / item['weaponSpeed'], 4)
        row = {'id': item['id'], 'n': item['name'], 's': slot, 'q': item['quality'], 'l': scale['ilvl'], 'st': stats}
        if item.get('icon'):
            row['i'] = item['icon']
        if item.get('reqLvl'):
            row['r'] = item['reqLvl']
        if item.get('armorType'):
            row['a'] = item['armorType']
        if item.get('type') == 13 and item.get('weaponType') in WEAPON:
            row['w'] = WEAPON[item['weaponType']]
        if item.get('type') == 14 and item.get('rangedWeaponType') in RANGED:
            row['w'] = RANGED[item['rangedWeaponType']]
        if item.get('weaponSpeed'):
            row['sp'] = item['weaponSpeed']
        if 'weaponDamageMin' in scale:
            row['d'] = [scale['weaponDamageMin'], scale['weaponDamageMax']]
        if item.get('classAllowlist'):
            row['c'] = [CLASSES[c] for c in item['classAllowlist'] if c in CLASSES]
        if item.get('unique'):
            row['u'] = 1
        if item.get('setName'):
            row['set'] = item['setName']
        if item.get('phase', 1) != 1:
            row['ph'] = item['phase']
        if item.get('randomSuffixOptions'):
            row['sfx'] = 1
        if item.get('itemEffects'):
            row['fx'] = 1
        if item.get('factionRestriction'):
            row['f'] = item['factionRestriction']
        else:
            # No limit on the item itself, but every way to get it that names
            # a side names the same one (PvP rewards name none).
            sides = set()
            open_to_all = False
            for s in item.get('sources', []):
                if 'pvp' in s:
                    continue
                side = (s.get('quest') or {}).get('faction') or (s.get('soldBy') or {}).get('faction') \
                    or (s.get('rep') or {}).get('factionId')
                if side:
                    sides.add(side)
                else:
                    open_to_all = True
            if len(sides) == 1 and not open_to_all:
                row['f'] = sides.pop()
        sources = []
        for s in item.get('sources', []):
            entry = source(s)
            if entry and entry not in sources:
                sources.append(entry)
        if sources:
            row['src'] = sources[:6]
        out.append(row)
    out.sort(key=lambda r: r['id'])
    return out


def build_enchants(db):
    """Enchant stats by the effect id that item links carry (field 3). One
    effect id can be listed for several slots; it is kept only when every
    listing gives the same stats."""
    seen = {}
    for e in db['enchants']:
        stats = {}
        for index, value in enumerate(e.get('stats', [])):
            key = STAT_KEYS.get(index)
            if key and value:
                stats[key] = round(stats.get(key, 0) + value, 2)
        seen.setdefault(e['effectId'], []).append((e['name'], stats))
    out = {}
    for effect_id, rows in sorted(seen.items()):
        if all(r[1] == rows[0][1] for r in rows):
            out[str(effect_id)] = [rows[0][0], rows[0][1]]
    return out


# --------------------------------------------------------------------------
# Spell effects
# --------------------------------------------------------------------------

CLIENT_STATS = ['strength', 'agility', 'stamina', 'intellect', 'spirit']


def effect_kind(aura, misc, misc2=0):
    """Maps one aura effect to what it does to the character sheet, or None."""
    if aura == 'A_MOD_TOTAL_STAT_PERCENTAGE' and misc2:
        # A mask in the second misc value names the stats (WoWSims
        # TotalStatPercentStats): bit 0 Strength up to bit 4 Spirit.
        if misc2 & 31 == 31:
            return 'statPct', 'all'
        names = [CLIENT_STATS[i] for i in range(5) if misc2 & (1 << i)]
        return ('statPct', '+'.join(names)) if names else None
    if aura in ('A_MOD_STAT', 'A_MOD_TOTAL_STAT_PERCENTAGE'):
        kind = 'stat' if aura == 'A_MOD_STAT' else 'statPct'
        if misc == -1:
            return kind, 'all'
        if 0 <= misc < 5:
            return kind, CLIENT_STATS[misc]
        return None
    if aura in ('A_MOD_RESISTANCE', 'A_MOD_ARMOR_NO_MODS'):
        return ('flat', 'armor') if misc & 1 else None
    if aura == 'A_MOD_SKILL':
        return ('flat', 'defense') if misc == 95 else None
    simple = {
        'A_MOD_INCREASE_HEALTH': 'health',
        'A_MOD_ATTACK_POWER': 'attackPower',
        'A_MOD_PARRY_PERCENT': 'parry',
        'A_MOD_DODGE_PERCENT': 'dodge',
        'A_MOD_BLOCK_PERCENT': 'block',
        'A_MOD_CRIT_PCT': 'crit',
        'A_MOD_WEAPON_CRIT_PERCENT': 'crit',
        'A_MOD_HIT_CHANCE': 'hit',
    }
    return ('flat', simple[aura]) if aura in simple else None


SPELL_RE = re.compile(r'^\t\{ID: (\d+), Name: "((?:[^"\\]|\\.)*)"(.*)$')
EFFECT_RE = re.compile(r'^\t\t\t\{ID: \d+, SpellID: (\d+),(.*)$')


def number(text, name, default=0.0):
    m = re.search(r'\b%s: (-?[\d.]+)' % name, text)
    return float(m.group(1)) if m else default


def value_at_60(rest):
    """The amount a level 60 caster gives (WoWSims Effect.AverageAt): base
    points plus the per-level gain up to the spell's level cap, rounded down."""
    base = number(rest, 'BasePoints')
    ppl = number(rest, 'PPL')
    if not ppl:
        return base
    cap = number(rest, 'MaxLevel')
    level = min(60, cap) if cap else 60
    return float(math.floor(base + ppl * max(0, level - number(rest, 'BaseLevel'))))


def parse_spells(path):
    spells = {}
    curves = {}
    in_curves = False
    current = None
    with open(path, encoding='utf-8') as fh:
        for line in fh:
            if line.startswith('var generatedCurves'):
                in_curves = True
                continue
            if in_curves:
                m = re.match(r'^\t(\d+):\s*\{(.*)\},\s*$', line)
                if m:
                    curves[int(m.group(1))] = [
                        [float(x) for x in part.split(',') if x.strip()]
                        for part in re.findall(r'\{([^{}]*)\}', m.group(2))
                    ]
                elif line.startswith('}'):
                    in_curves = False
                continue
            m = SPELL_RE.match(line)
            if m:
                rest = m.group(3)
                rank = re.search(r'Rank: "([^"]*)"', rest)
                sub = re.search(r'EquipSubclass: (\d+)', rest)
                cls = re.search(r'EquipClass: (\d+)', rest)
                attr0 = re.search(r'Attr: \[17\]uint32\{0: (0x[0-9a-f]+)', rest)
                current = {
                    'name': m.group(2).replace('\\"', '"'),
                    'rank': rank.group(1) if rank else None,
                    'equipClass': int(cls.group(1)) if cls else None,
                    'equipSubclass': int(sub.group(1)) if sub else None,
                    # SPELL_ATTR0_PASSIVE: always on once learned.
                    'passive': bool(attr0 and int(attr0.group(1), 16) & 0x40),
                    'effects': [],
                }
                spells[int(m.group(1))] = current
                continue
            m = EFFECT_RE.match(line)
            if m and current is not None and int(m.group(1)) in spells:
                rest = m.group(2)
                aura = re.search(r'Aura: dbcenums\.(\w+)', rest)
                kind = re.search(r'Type: dbcenums\.(\w+)', rest)
                spells[int(m.group(1))]['effects'].append({
                    'type': kind.group(1) if kind else None,
                    'aura': aura.group(1) if aura else None,
                    'base': number(rest, 'BasePoints'),
                    'value': value_at_60(rest),
                    'misc': int(number(rest, 'Misc')),
                    'misc2': int(number(rest, 'Misc2')),
                })
    return spells, curves


def build_auras(spells):
    out = {}
    for spell_id, spell in spells.items():
        effects = []
        for e in spell['effects']:
            if e['type'] not in ('E_APPLY_AURA', 'E_APPLY_AREA_AURA_PARTY', 'E_APPLY_AREA_AURA_RAID') or not e['aura']:
                continue
            kind = effect_kind(e['aura'], e['misc'], e['misc2'])
            if not kind or not e['value']:
                continue
            effects.append([kind[0], kind[1], e['value']])
        if effects:
            name = spell['name'] + (' (%s)' % spell['rank'] if spell['rank'] else '')
            out[str(spell_id)] = [name, effects]
    return out


def build_talents(spells, curves, icons):
    out = {}
    trees_dir = os.path.join(SRC, 'ui/sim/talents/trees')
    for file in sorted(os.listdir(trees_dir)):
        if not file.endswith('.json'):
            continue
        with open(os.path.join(trees_dir, file), encoding='utf-8') as fh:
            trees = json.load(fh)
        class_out = []
        for tree in trees:
            talents = []
            for t in tree['talents']:
                row = {'n': t['fancyName'], 'r': t['location']['rowIdx'], 'c': t['location']['colIdx'],
                       'm': t['maxPoints'], 'id': t['spellId']}
                if t.get('prereqLocation'):
                    # The talent that must be at full rank first, as [row, column].
                    row['p'] = [t['prereqLocation']['rowIdx'], t['prereqLocation']['colIdx']]
                if t['spellId'] in icons:
                    row['i'] = icons[t['spellId']]
                if t.get('definitionId'):
                    # TraitDefinition id: what the game's C_Traits calls report for the talent.
                    row['d'] = t['definitionId']
                spell = spells.get(t['spellId'])
                fx = []
                if spell and spell['passive']:
                    curve = curves.get(t['spellId'], [])
                    for position, e in enumerate(spell['effects']):
                        if e['type'] != 'E_APPLY_AURA' or not e['aura']:
                            continue
                        kind = effect_kind(e['aura'], e['misc'], e['misc2'])
                        if not kind:
                            continue
                        values = curve[position] if position < len(curve) else [e['base']] * t['maxPoints']
                        if not any(values):
                            continue
                        fx.append([kind[0], kind[1], values])
                    if fx and spell['equipClass'] is not None:
                        # The talent only counts with certain gear on: item class
                        # (2 weapon, 4 armor) and a bit mask of item subclasses.
                        row['eq'] = [spell['equipClass'], spell['equipSubclass'] or 0]
                if fx:
                    row['fx'] = fx
                talents.append(row)
            class_out.append({'name': tree['name'], 'talents': talents})
        out[file[:-5].upper()] = class_out
    return out


# --------------------------------------------------------------------------
# Buffs and consumables the player can pick
# --------------------------------------------------------------------------

BUFF_INPUT_RE = re.compile(r"export const (\w+) = (?:\{\s*\.\.\.)?make(\w+?)(Raid|Party|Individual)BuffInput\(\{(.*?)\n\t?\}\)", re.S)
CONSUMABLE_GROUPS = [(2, 'flask', 'Flasks'), (11, 'elixir', 'Elixirs'), (3, 'food', 'Food and drink'),
                     (4, 'scroll', 'Scrolls'), (7, 'other', 'Other consumables'), (None, 'other', 'Other consumables')]
# Consumable stat columns that go straight onto the sheet the way a buff does.
CONSUMABLE_FX = {0: ('stat', 'strength'), 1: ('stat', 'agility'), 2: ('stat', 'stamina'), 3: ('stat', 'intellect'),
                 13: ('stat', 'spirit'), 14: ('flat', 'attackPower'), 22: ('flat', 'defense'), 29: ('flat', 'health')}


def buff_proto_fields():
    """Field names (as JSON spells them) of each buff message in proto/buffs.proto."""
    text = open(os.path.join(SRC, 'proto/buffs.proto'), encoding='utf-8').read()
    out = {}
    for message, json_name in (('RaidBuffs', 'raidBuffs'), ('PartyBuffs', 'partyBuffs'),
                               ('IndividualBuffs', 'individualBuffs'), ('Debuffs', 'debuffs')):
        body = re.search(r'message %s \{(.*?)\n\}' % message, text, re.S).group(1)
        out[json_name] = {re.sub(r'_(\w)', lambda m: m.group(1).upper(), f)
                          for f in re.findall(r'^\s*(?:bool|int32|double)\s+(\w+)\s*=', body, re.M)}
    return out


def build_buffs(db, spells, auras):
    """The buffs WoWSims lets a player pick and the consumables in its database,
    each tied to the spell whose effects auras.json holds. Returns the catalogue
    and adds to `auras` the consumables whose own spell does not state the stats
    (food: eating triggers the buff), using the amounts in the database."""
    icons = {s['id']: s['icon'] for s in db.get('spellIcons', []) if s.get('icon')}
    item_icons = {s['id']: s['icon'] for s in db.get('itemIcons', []) if s.get('icon')}
    by_name_rank = {}
    for spell_id, spell in spells.items():
        by_name_rank.setdefault((spell['name'], spell['rank']), spell_id)

    def aura_of(spell_id):
        """A totem's spell summons the totem; the aura is the spell of the same rank without 'Totem'."""
        if str(spell_id) in auras:
            return spell_id
        spell = spells.get(spell_id)
        if spell and spell['name'].endswith(' Totem'):
            other = by_name_rank.get((spell['name'][:-6], spell['rank']))
            if other and str(other) in auras:
                return other
        return None

    scopes = {'Raid': [], 'Party': [], 'Individual': []}
    seen = set()
    proto_fields = buff_proto_fields()
    base = os.path.join(SRC, 'ui/features/settings/model')
    for file in ('buffs_debuffs_auto_gen.ts', 'buffs_debuffs.ts'):
        text = open(os.path.join(base, file), encoding='utf-8').read()
        for const, kind, scope, body in BUFF_INPUT_RE.findall(text):
            if 'showWhen' in body:
                # Shown only for some specs or for saved settings (Darkspear is not in the game).
                continue
            label = re.search(r"\n\t+label: '([^']*)'", body)
            field = re.search(r"fieldName: '(\w+)'", body)
            improved = set(re.findall(r"impId: ActionId\.fromSpellId\((\d+)\)", body))
            ranked = re.findall(r"fromSpellId\((\d+)\), label: '([^']*)'", body)
            picks = ranked or [(i, label.group(1) if label else re.sub(r'(?<=[a-z])(?=[A-Z])', ' ', const))
                               for i in re.findall(r"actionId: ActionId\.fromSpellId\((\d+)\)", body) if i not in improved]
            for rank, (spell_id, name) in enumerate(picks):
                target = aura_of(int(spell_id))
                if target is None or target in seen:
                    continue
                seen.add(target)
                row = {'id': target, 'n': name}
                if field:
                    # Where the simulator takes the buff: the proto message, its field and the value WoWSims' own
                    # input writes (ui/features/inputs/icon_inputs.ts): a ranked input writes its rank, 1 or 2; a
                    # tristate or multistate input writes 1 for the plain buff; a boolean writes true, or its value.
                    message = {'Raid': 'raidBuffs', 'Party': 'partyBuffs', 'Individual': 'individualBuffs'}[scope]
                    fixed = re.search(r"\bvalue: (\d+)", body)
                    value = (rank + 1 if kind == 'Ranked' else int(fixed.group(1)) if fixed
                             else True if kind == 'Boolean' else 1)
                    if field.group(1) not in proto_fields[message]:
                        raise SystemExit('buff field %s is not in %s' % (field.group(1), message))
                    row['s'] = [message, field.group(1), value]
                if int(spell_id) in icons:
                    row['i'] = icons[int(spell_id)]
                if len(ranked) > 1 and field:
                    # Ranks of one buff: only one can be up.
                    row['x'] = field.group(1)
                scopes[scope].append(row)

    groups = [
        {'id': 'raid', 'label': 'Raid buffs', 'items': scopes['Raid'] + scopes['Individual']},
        {'id': 'party', 'label': 'Party buffs', 'items': scopes['Party']},
    ]
    consumable_groups = {}
    for item in sorted(db['consumables'], key=lambda c: (-c.get('lvl', 0), c['name'])):
        kind = next((g for g in CONSUMABLE_GROUPS if g[0] == item.get('type')), None)
        buff_ids = [e['buffId'] for e in item.get('itemEffects', []) if 'buffId' in e]
        if not kind or len(buff_ids) != 1:
            continue
        buff = buff_ids[0]
        if str(buff) not in auras:
            fx = [[CONSUMABLE_FX[i][0], CONSUMABLE_FX[i][1], float(v)]
                  for i, v in enumerate(item.get('stats', [])) if v and i in CONSUMABLE_FX]
            if not fx:
                continue
            auras[str(buff)] = [item['name'], fx]
        row = {'id': buff, 'n': item['name'], 'item': item['id']}
        if item.get('lvl'):
            row['l'] = item['lvl']
        if item['id'] in item_icons:
            row['i'] = item_icons[item['id']]
        group = consumable_groups.setdefault(kind[1], {'id': kind[1], 'label': kind[2], 'items': []})
        # Different foods can give the same buff; list each, they resolve to one spell.
        group['items'].append(row)
    for _, key, _label in CONSUMABLE_GROUPS:
        if key in consumable_groups:
            group = consumable_groups.pop(key)
            if key in ('flask', 'food'):
                # WoWSims' ConsumesSpec holds one flask and one food.
                group['single'] = True
            groups.append(group)
    return [g for g in groups if g['items']]


# --------------------------------------------------------------------------
# Stat weights
# --------------------------------------------------------------------------

EP_STATS = {
    'StatStrength': 'strength', 'StatAgility': 'agility', 'StatStamina': 'stamina', 'StatIntellect': 'intellect',
    'StatSpirit': 'spirit', 'StatAttackPower': 'attackPower', 'StatRangedAttackPower': 'rangedAttackPower',
    'StatHitRating': 'hit', 'StatCritRating': 'crit', 'StatHasteRating': 'haste',
    'StatArmorPenetration': 'armorPenetration', 'StatExpertiseRating': 'expertise', 'StatDefenseRating': 'defense',
    'StatBlockRating': 'block', 'StatBlockValue': 'blockValue', 'StatDodgeRating': 'dodge', 'StatParryRating': 'parry',
    'StatArmor': 'armor', 'StatHealth': 'health', 'StatMP5': 'mp5', 'StatHP5': 'hp5',
    'StatHealingPower': 'healingPower', 'StatSpellDamage': 'spellDamage', 'StatSpellPiercing': 'spellPiercing',
    'StatArcaneDamage': 'arcaneDamage', 'StatFireDamage': 'fireDamage', 'StatFrostDamage': 'frostDamage',
    'StatHolyDamage': 'holyDamage', 'StatNatureDamage': 'natureDamage', 'StatShadowDamage': 'shadowDamage',
    # Weapon damage per second, by the slot the weapon goes in.
    'PseudoStatMainHandDps': 'dps', 'PseudoStatOffHandDps': 'offHandDps', 'PseudoStatRangedDps': 'rangedDps',
}
SPEC_LABELS = {'dps': 'DPS', 'feralcat': 'Feral Cat', 'feralbear': 'Feral Bear'}


def balanced(text, start):
    """The text of the bracket group that opens at text[start]."""
    depth = 0
    for i in range(start, len(text)):
        if text[i] == '(':
            depth += 1
        elif text[i] == ')':
            depth -= 1
            if depth == 0:
                return text[start:i + 1]
    return text[start:]


def build_weights():
    """Stat weight presets exactly as WoWSims Forever publishes them per spec
    (ui/specs/<class>/<spec>/presets.ts). They are measured by its simulator."""
    out = {}
    specs_dir = os.path.join(SRC, 'ui/specs')
    for cls in sorted(os.listdir(specs_dir)):
        if not os.path.isdir(os.path.join(specs_dir, cls)):
            continue
        for spec in sorted(os.listdir(os.path.join(specs_dir, cls))):
            path = os.path.join(specs_dir, cls, spec, 'presets.ts')
            if not os.path.isfile(path):
                continue
            with open(path, encoding='utf-8') as fh:
                text = fh.read()
            for m in re.finditer(r'makePresetEpWeights\(', text):
                call = balanced(text, m.end() - 1)
                name = re.search(r"'([^']+)'", call)
                body = call
                if 'Stats.fromMap' not in call:
                    # makePresetEpWeights('Cat', DefaultEp): the map is a named constant.
                    var = re.search(r",\s*(\w+)\s*,?\s*\)$", call)
                    decl = var and re.search(r'const %s = Stats\.fromMap\(' % var.group(1), text)
                    if not decl:
                        continue
                    body = balanced(text, decl.end() - 1)
                weights = {}
                for key, value in re.findall(r'\[(?:Stat|PseudoStat)\.(\w+)\]:\s*(-?[\d.]+)', body):
                    stat = EP_STATS.get(key)
                    if stat and float(value):
                        weights.setdefault(stat, float(value))
                if name and weights:
                    out.setdefault(cls.upper(), []).append({
                        'id': '%s.%s' % (spec, re.sub(r'[^a-z0-9]+', '-', name.group(1).lower()).strip('-')),
                        'spec': SPEC_LABELS.get(spec, spec.capitalize()),
                        'label': name.group(1),
                        'weights': weights,
                    })
    return out


def build_class_rules():
    """What each class can equip, from WoWSims Forever's generated
    capabilities table (ui/sim/player/classes/capabilities_auto_gen.ts)."""
    with open(os.path.join(SRC, 'ui/sim/player/classes/capabilities_auto_gen.ts'), encoding='utf-8') as fh:
        text = fh.read()

    def section(name):
        start = text.index('export const %s' % name)
        return text[start:text.index('\n};', start)]

    def rows(name):
        return re.findall(r'\[Class\.Class(\w+)\]: \[(.*)\],', section(name))

    out = {}
    armor_rank = {'Cloth': 1, 'Leather': 2, 'Mail': 3, 'Plate': 4}
    for cls, body in rows('CLASS_ARMOR_TYPES'):
        types = re.findall(r'ArmorType\.ArmorType(\w+)', body)
        out[cls.upper()] = {'armor': max(armor_rank[t] for t in types), 'weapons': {}, 'ranged': [], 'shield': False,
                            'dualWield': False}
    for cls, body in rows('CLASS_WEAPON_TYPES'):
        for kind, two in re.findall(r'weaponType: WeaponType\.WeaponType(\w+), canUseTwoHand: (true|false)', body):
            if kind == 'Shield':
                out[cls.upper()]['shield'] = True
            elif kind != 'OffHand':
                # Value: whether the class can also use the two-handed kind.
                out[cls.upper()]['weapons'][kind] = two == 'true'
    for cls, body in rows('CLASS_RANGED_WEAPON_TYPES'):
        out[cls.upper()]['ranged'] = re.findall(r'RangedWeaponType\.RangedWeaponType(\w+)', body)
    start = text.index('export const SPEC_CAN_DUAL_WIELD')
    for spec in re.findall(r'Spec\.Spec(\w+)', text[start:text.index(']);', start)]):
        for cls in out:
            if spec.upper().endswith(cls):
                out[cls]['dualWield'] = True
    return out


def write(path, data):
    full = os.path.join(ROOT, path)
    os.makedirs(os.path.dirname(full), exist_ok=True)
    with open(full, 'w', encoding='utf-8') as fh:
        json.dump(data, fh, separators=(',', ':'), ensure_ascii=False)
    print('%s: %d KB' % (path, os.path.getsize(full) // 1024))


def main():
    commit = subprocess.run(['git', '-C', SRC, 'rev-parse', '--short=7', 'HEAD'],
                            capture_output=True, text=True).stdout.strip() or 'unknown'
    with open(os.path.join(SRC, 'assets/database/db.json'), encoding='utf-8') as fh:
        db = json.load(fh)
    items = build_items(db)
    write('app/public/itemdb.json', {'source': 'wowsims/forever@' + commit, 'items': items})
    write('app/src/data/enchants.json', build_enchants(db))
    spells, curves = parse_spells(os.path.join(SRC, 'sim/core/spelldata/spells_auto_gen.go'))
    write('app/src/data/talents.json', build_talents(spells, curves, {s['id']: s['icon'] for s in db.get('spellIcons', []) if s.get('icon')}))
    auras = build_auras(spells)
    buffs = build_buffs(db, spells, auras)
    write('app/src/data/auras.json', auras)
    write('app/src/data/buffs.json', {'source': 'wowsims/forever@' + commit, 'groups': buffs})
    write('app/src/data/classRules.json', build_class_rules())
    write('app/src/data/weights.json', {'source': 'wowsims/forever@' + commit, 'classes': build_weights()})
    print('%d items, %d spells read' % (len(items), len(spells)))


if __name__ == '__main__':
    main()
