#!/usr/bin/env python3
"""Extracts the stat constants the app relies on from a WoWSims Forever checkout (MIT).

    python3 scripts/gen_reference_constants.py /path/to/wowsims/forever

Writes app/src/test/fixtures/wowsims-constants.json. The audit test
(app/src/test/sources.test.ts) compares every engine constant with this file,
so a number typed into the engine by hand that WoWSims does not carry fails
the build. Nothing in the output is typed in here: every value is parsed out
of the named Go source file or game table.
"""
import json
import os
import re
import subprocess
import sys

SRC = sys.argv[1]
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def read(path):
    with open(os.path.join(SRC, path), encoding='utf8') as f:
        return f.read()


def block(text, start):
    """The brace-balanced body that follows `start`."""
    i = text.index(start)
    i = text.index('{', i + len(start) - 1) if not start.endswith('{') else i + len(start) - 1
    depth, j = 0, i
    while True:
        if text[j] == '{':
            depth += 1
        elif text[j] == '}':
            depth -= 1
            if depth == 0:
                return text[i + 1:j]
        j += 1


def stat_maps(body, prefix):
    out = {}
    for m in re.finditer(r'proto\.%s(\w+):\s*\{([^{}]*)\}' % prefix, body):
        row = {k[0].lower() + k[1:]: float(v) for k, v in re.findall(r'stats\.(\w+):\s*(-?[\d.]+)', m.group(2))}
        out[m.group(1)] = row
    return out


def scalar_map(body, prefix):
    return {k: float(v) for k, v in re.findall(r'proto\.%s(\w+):\s*(-?[\d.]+)' % prefix, body)}


def const(text, name):
    return float(re.search(r'\b%s\s*=\s*(-?[\d.]+)' % re.escape(name), text).group(1))


base = read('sim/core/base_stats.go')
auto = read('sim/core/base_stats_auto_gen.go')
constants = read('sim/core/constants.go')
character = read('sim/core/character.go')
sheet = read('sim/core/character_sheet.go')
racials = read('sim/core/racials.go')
target = read('sim/core/target.go')
warrior = read('sim/warrior/warrior.go')
paladin_dir = os.path.join(SRC, 'sim/paladin')

classes = stat_maps(block(base, 'var ClassBaseStats = map[proto.Class]stats.Stats{'), 'Class_Class')
extra = stat_maps(block(auto, 'var ExtraClassBaseStats = map[proto.Class]stats.Stats{'), 'Class_Class')
races = stat_maps(block(base, 'var RaceOffsets = map[proto.Race]stats.Stats{'), 'Race_Race')
crit_per_agi = scalar_map(block(auto, 'var CritPerAgiMaxLevel = map[proto.Class]float64{'), 'Class_Class')
base_dodge = scalar_map(block(base, 'var ClassBaseDodge = map[proto.Class]float64{'), 'Class_Class')

# CombatRatings.txt: the game table, one row per level.
table = read('assets/db_inputs/basestats-forever/CombatRatings.txt').splitlines()
header = table[0].split('\t')
row60 = next(r.split('\t') for r in table[1:] if r.split('\t')[0] == '60')
combat_ratings = {header[i]: float(row60[i]) for i in range(1, len(header)) if i < len(row60)}
flat = all(r.split('\t')[1:] == row60[1:] for r in table[1:61])

boss_crit = [float(x) for x in re.search(r'PhysicalCritPercent\] \+= UnitLevelFloat64\(target\.Level-CharacterLevel, ([\d., ]+)\)', target).group(1).split(',')]

ap_per_strength = {}
for cls in ('warrior', 'paladin'):
    for root, _, files in os.walk(os.path.join(SRC, 'sim', cls)):
        for name in files:
            if name.endswith('.go') and not name.endswith('_test.go'):
                m = re.search(r'AddStatDependency\(stats\.Strength, stats\.AttackPower, ([\d.]+)\)', open(os.path.join(root, name), encoding='utf8').read())
                if m:
                    ap_per_strength[cls.upper()] = float(m.group(1))

out = {
    'source': 'https://github.com/wowsims/forever',
    'commit': subprocess.run(['git', '-C', SRC, 'rev-parse', '--short', 'HEAD'], capture_output=True, text=True).stdout.strip(),
    'files': {
        'classes': 'sim/core/base_stats.go ClassBaseStats',
        'extraClassBase': 'sim/core/base_stats_auto_gen.go ExtraClassBaseStats',
        'races': 'sim/core/base_stats.go RaceOffsets',
        'critPerAgility': 'sim/core/base_stats_auto_gen.go CritPerAgiMaxLevel',
        'baseDodge': 'sim/core/base_stats.go ClassBaseDodge (fractions)',
        'ratingPer': 'sim/core/base_stats_auto_gen.go *RatingPer*',
        'combatRatingsLevel60': 'assets/db_inputs/basestats-forever/CombatRatings.txt, level 60 row (game table)',
        'avoidancePerDefense': 'sim/core/constants.go MissDodgeParryBlockCritChancePerDefense',
        'healthPerStamina': 'sim/core/character.go HealthPerStamina',
        'armorPerAgility': 'sim/core/character.go AddStatDependency(Agility, Armor)',
        'blockValuePerStrength': 'sim/core/character.go PseudoStats.BlockValuePerStrength',
        'baseParry': 'sim/core/character_sheet.go CanParry base (fraction)',
        'baseBlock': 'sim/core/character_sheet.go CanBlock base (fraction)',
        'apPerStrength': 'sim/<class>/*.go AddStatDependency(Strength, AttackPower)',
        'racials': 'sim/core/racials.go',
        'bossCritByLevelDelta': 'sim/core/target.go default NPC crit by level above the player (0..3)',
    },
    'classes': {k.upper(): v for k, v in classes.items() if v},
    'extraClassBase': {k.upper(): v for k, v in extra.items() if v},
    'races': {k.lower(): v for k, v in races.items()},
    'critPerAgility': {k.upper(): v for k, v in crit_per_agi.items() if k != 'Unknown'},
    'baseDodge': {k.upper(): v for k, v in base_dodge.items()},
    'ratingPer': {
        'hit': const(auto, 'HitRatingPerHitPercent'),
        'crit': const(auto, 'CritRatingPerCritPercent'),
        'expertise': const(auto, 'ExpertiseRatingPerExpertisePercent'),
        'dodge': const(auto, 'DodgeRatingPerDodgePercent'),
        'parry': const(auto, 'ParryRatingPerParryPercent'),
        'block': const(auto, 'BlockRatingPerBlockPercent'),
        'defense': const(auto, 'DefenseRatingPerDefenseLevel'),
    },
    'combatRatingsLevel60': combat_ratings,
    'combatRatingsSameAtEveryLevel': flat,
    'avoidancePerDefense': const(constants, 'MissDodgeParryBlockCritChancePerDefense'),
    'healthPerStamina': const(character, 'HealthPerStamina'),
    'armorPerAgility': float(re.search(r'AddStatDependency\(stats\.Agility, stats\.Armor, ([\d.]+)\)', character).group(1)),
    'blockValuePerStrength': float(re.search(r'BlockValuePerStrength = ([\d.]+)', character).group(1)),
    'baseParry': float(re.search(r'PseudoStats\.CanParry, ([\d.]+), 0\)', sheet).group(1)),
    'baseBlock': float(re.search(r'PseudoStats\.CanBlock, ([\d.]+), 0\)', sheet).group(1)),
    'apPerStrength': ap_per_strength,
    'racials': {
        'humanSpiritMultiplier': float(re.search(r'RaceHuman:\s*character\.MultiplyStat\(stats\.Spirit, ([\d.]+)\)', racials).group(1)),
        'humanCrit': float(re.search(r'RaceHuman:.*?stats\.PhysicalCritPercent: ([\d.]+)', racials, re.S).group(1)),
        'nightElfDodge': float(re.search(r'RaceNightElf:\s*character\.PseudoStats\.BaseDodgeChance \+= ([\d.]+)', racials).group(1)),
    },
    'bossCritByLevelDelta': boss_crit,
}
path = os.path.join(ROOT, 'app/src/test/fixtures/wowsims-constants.json')
with open(path, 'w', encoding='utf8') as f:
    json.dump(out, f, indent=1, sort_keys=True)
    f.write('\n')
print('wrote', path)
