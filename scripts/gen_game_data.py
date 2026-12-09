#!/usr/bin/env python3
"""Builds the app's game data from a WoWSims Forever checkout (MIT).

    python3 scripts/gen_game_data.py /path/to/wowsims/forever

Writes:
  app/public/itemdb.json      every equippable item, with stats and sources
  app/src/data/talents.json   talent trees per class, with sheet effects
  app/src/data/auras.json     buffs by spell id, with sheet effects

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
        if 'unroundedDps' in scale:
            stats['dps'] = round(scale['unroundedDps'], 1)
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
            if e['type'] not in ('E_APPLY_AURA', 'E_APPLY_AREA_AURA_PARTY') or not e['aura']:
                continue
            kind = effect_kind(e['aura'], e['misc'], e['misc2'])
            if not kind or not e['value']:
                continue
            effects.append([kind[0], kind[1], e['value']])
        if effects:
            name = spell['name'] + (' (%s)' % spell['rank'] if spell['rank'] else '')
            out[str(spell_id)] = [name, effects]
    return out


def build_talents(spells, curves):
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


def write(path, data):
    full = os.path.join(ROOT, path)
    os.makedirs(os.path.dirname(full), exist_ok=True)
    with open(full, 'w', encoding='utf-8') as fh:
        json.dump(data, fh, separators=(',', ':'), ensure_ascii=False)
    print('%s: %d KB' % (path, os.path.getsize(full) // 1024))


def main():
    commit = subprocess.run(['git', '-C', SRC, 'rev-parse', '--short', 'HEAD'],
                            capture_output=True, text=True).stdout.strip() or 'unknown'
    with open(os.path.join(SRC, 'assets/database/db.json'), encoding='utf-8') as fh:
        db = json.load(fh)
    items = build_items(db)
    write('app/public/itemdb.json', {'source': 'wowsims/forever@' + commit, 'items': items})
    spells, curves = parse_spells(os.path.join(SRC, 'sim/core/spelldata/spells_auto_gen.go'))
    write('app/src/data/talents.json', build_talents(spells, curves))
    write('app/src/data/auras.json', build_auras(spells))
    print('%d items, %d spells read' % (len(items), len(spells)))


if __name__ == '__main__':
    main()
