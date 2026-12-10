#!/usr/bin/env python3
"""Generate what the in-browser WoWSims simulation needs, from a wowsims/forever checkout.

    python3 scripts/gen_sim_data.py <wowsims/forever checkout>

Writes
  app/public/sim/simdb.json      items, enchants, consumables and spell effects in the form the
                                 simulator reads (lib.wasm carries no database of its own)
  app/src/data/simDefaults.json  the fight, rotations and options WoWSims' own site starts with,
                                 and which simulator field each buff and consumable sets

Nothing here is typed in by hand: every value is read from the checkout. The simulator itself
(app/public/sim/lib.wasm) is built from the same checkout, see scripts/build_sim.sh.
"""
import json
import os
import re
import subprocess
import sys

SRC = sys.argv[1] if len(sys.argv) > 1 else '.'
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def read(path):
    return open(os.path.join(SRC, path), encoding='utf-8').read()


def camel(name):
    parts = name.split('_')
    return parts[0] + ''.join(p[:1].upper() + p[1:] for p in parts[1:])


def message_fields(proto_text, message):
    """The JSON names of a message's own fields."""
    m = re.search(r'^message %s \{(.*?)^\}' % re.escape(message), proto_text, re.S | re.M)
    if not m:
        raise SystemExit('message %s not found' % message)
    body = re.sub(r'//[^\n]*', '', m.group(1))
    return {camel(n) for n in re.findall(r'^\s*(?:repeated\s+|optional\s+)?(?:map<[^>]+>|[\w.]+)\s+(\w+)\s*=\s*\d+', body, re.M)}


def enum_values(proto_text, enum):
    m = re.search(r'^\s*enum %s \{(.*?)\}' % re.escape(enum), proto_text, re.S | re.M)
    if not m:
        raise SystemExit('enum %s not found' % enum)
    return {name: int(v) for name, v in re.findall(r'^\s*(\w+)\s*=\s*(\d+);', re.sub(r'//[^\n]*', '', m.group(1)), re.M)}


def ts_object(text):
    """A plain TypeScript object literal as JSON: `Enum.Value` becomes "Value"."""
    text = re.sub(r'//[^\n]*', '', text)
    text = re.sub(r'\b[A-Z]\w*\.([A-Z]\w+)', r'"\1"', text)
    text = re.sub(r"'([^']*)'", r'"\1"', text)
    text = re.sub(r'([{,]\s*)(\w+)\s*:', r'\1"\2":', text)
    text = re.sub(r',(\s*[}\]])', r'\1', text)
    return json.loads(text)


def block(text, start_pattern):
    """The balanced {...} that follows start_pattern."""
    m = re.search(start_pattern, text)
    if not m:
        raise SystemExit('pattern not found: %s' % start_pattern)
    i = text.index('{', m.end() - 1)
    depth = 0
    for j in range(i, len(text)):
        if text[j] == '{':
            depth += 1
        elif text[j] == '}':
            depth -= 1
            if depth == 0:
                return text[i:j + 1]
    raise SystemExit('unbalanced block after %s' % start_pattern)


# --------------------------------------------------------------------------
# Database
# --------------------------------------------------------------------------

def build_simdb():
    db = json.load(open(os.path.join(SRC, 'assets/database/db.json'), encoding='utf-8'))
    db_proto = read('proto/db.proto')
    keep_item = message_fields(db_proto, 'SimItem')
    keep_enchant = message_fields(db_proto, 'SimEnchant')
    keep_consumable = message_fields(db_proto, 'Consumable')
    out = {
        'items': {str(i['id']): {k: v for k, v in i.items() if k in keep_item} for i in db['items']},
        'enchants': [{k: v for k, v in e.items() if k in keep_enchant} for e in db['enchants']],
        'consumables': [{k: v for k, v in c.items() if k in keep_consumable and k != 'icon'} for c in db['consumables']],
        'spellEffects': db['spellEffects'],
        'itemEffectRandPropPoints': db['itemEffectRandPropPoints'],
        'randomSuffixes': db['randomSuffixes'],
    }
    return out, db


# --------------------------------------------------------------------------
# Defaults of WoWSims' own site
# --------------------------------------------------------------------------

def build_encounter(common_proto):
    stat = enum_values(common_proto, 'Stat')
    mechanics = read('ui/sim/constants/mechanics.ts')
    level = int(re.search(r'CHARACTER_LEVEL = (\d+)', mechanics).group(1))
    boss = level + int(re.search(r'BOSS_LEVEL = CHARACTER_LEVEL \+ (\d+)', mechanics).group(1))
    encounter = ts_object(block(read('ui/sim/constants/encounter.ts'), r'ENCOUNTER_DEFAULTS = \{'))
    text = read('ui/sim/raid/encounter.ts')
    body = block(text, r'static defaultTargetProto\(\)[^{]*\{\s*(?://[^\n]*\s*)*return TargetProto\.create\(\{')
    stats_body = block(body, r'stats: Stats\.fromMap\(\{')
    stats = [0.0] * (max(stat.values()) + 1)
    for name, value in re.findall(r'\[Stat\.(\w+)\]: ([\d.]+)', stats_body):
        stats[stat[name]] = float(value)
    body = body.replace(stats_body, '{}')
    target = {}
    for key, value in re.findall(r'^\t+(\w+): ([^,\n]+),$', body, re.M):
        if key == 'stats' or key == 'targetInputs':
            continue
        if value == 'Mechanics.BOSS_LEVEL':
            target[key] = boss
        elif value in ('true', 'false'):
            target[key] = value == 'true'
        elif re.fullmatch(r"'.*'", value):
            target[key] = value[1:-1]
        elif re.fullmatch(r'[\d.]+', value):
            target[key] = float(value) if '.' in value else int(value)
        elif re.fullmatch(r'\w+\.(\w+)', value):
            target[key] = value.split('.')[1]
        else:
            raise SystemExit('unread target value %s: %s' % (key, value))
    target['stats'] = stats
    for needed in ('id', 'level', 'minBaseDamage', 'swingSpeed', 'damageSpread'):
        if needed not in target:
            raise SystemExit('default target lacks %s' % needed)
    encounter['targets'] = [target]
    return encounter


def warrior_setups():
    setups = []

    prot = read('ui/specs/warrior/protection/presets.ts')
    prot_spec = read('ui/specs/warrior/protection/spec.ts')
    healing = ts_object(block(prot, r'healingModel: HealingModel\.create\(\{'))
    player_ts = read('ui/sim/player/player.ts')
    tank_hp = float(re.search(r'hpPercentForDefensives: this\.playerSpec\.isTankSpec \? ([\d.]+) : 0', player_ts).group(1))
    react = int(re.search(r'this\.setReactionTime\((\d+)\)', player_ts).group(1))
    react_max = int(re.search(r'this\.setReactionTimeMax\((\d+)\)', player_ts).group(1))
    setups.append({
        'id': 'warrior-protection',
        'label': 'Protection',
        'class': 'warrior',
        'spec': 'protectionWarrior',
        'tank': True,
        'options': ts_object(block(prot, r'DefaultOptions = ProtectionWarriorOptions\.create\(\{')),
        'rotation': json.loads(read('ui/specs/warrior/protection/apls/default.apl.json')),
        'debuffs': ts_object(block(prot_spec, r'debuffs: Debuffs\.create\(\{')),
        'player': {
            'healingModel': healing,
            'inFrontOfTarget': True,
            'distanceFromTarget': int(re.search(r'distanceFromTarget: (\d+)', prot).group(1)),
            'reactionTimeMs': react,
            'reactionTimeMaxMs': react_max,
            'cooldowns': {'hpPercentForDefensives': tank_hp},
        },
    })

    dps = read('ui/specs/warrior/dps/presets.ts')
    warrior_shared = read('ui/specs/warrior/shared/presets.ts')
    dps_debuffs = ts_object(block(warrior_shared, r'DefaultDebuffs = Debuffs\.create\(\{'))
    dps_options = ts_object(block(dps, r'DefaultOptions = WarriorOptions\.create\(\{'))
    other = ts_object(block(dps, r'export const OtherDefaults = \{'))
    for ident, label, apl in (('fury', 'Fury', 'fury'), ('fury-2h', 'Fury, two-hander', 'fury_2h'), ('arms', 'Arms', 'arms')):
        setups.append({
            'id': 'warrior-' + ident,
            'label': label,
            'class': 'warrior',
            'spec': 'dpsWarrior',
            'tank': False,
            'options': dps_options,
            'rotation': json.loads(read('ui/specs/warrior/dps/apls/%s.apl.json' % apl)),
            'debuffs': dps_debuffs,
            'player': {
                'healingModel': {},
                'inFrontOfTarget': False,
                'distanceFromTarget': other['distanceFromTarget'],
                'reactionTimeMs': other['reactionTime'],
                'reactionTimeMaxMs': other['reactionTimeMax'],
                'cooldowns': {},
            },
        })
    return setups


def main():
    simdb, db = build_simdb()
    common_proto = read('proto/common.proto')
    commit = subprocess.run(['git', '-C', SRC, 'rev-parse', '--short', 'HEAD'], capture_output=True, text=True).stdout.strip()
    source = 'wowsims/forever@' + commit
    simdb['source'] = source

    os.makedirs(os.path.join(ROOT, 'app/public/sim'), exist_ok=True)
    with open(os.path.join(ROOT, 'app/public/sim/simdb.json'), 'w', encoding='utf-8') as f:
        json.dump(simdb, f, separators=(',', ':'))

    consumable_type = {v: k for k, v in enum_values(common_proto, 'ConsumableType').items()}
    defaults = {
        'source': source,
        'apiVersion': int(re.search(r'\(current_version_number\) = (\d+)', common_proto).group(1)),
        'iterations': int(re.search(r'defaultIterations = (\d+)', read('cmd/wowsimcli/cmd/sim_request.go')).group(1)),
        'encounter': build_encounter(common_proto),
        'setups': warrior_setups(),
        'consumableTypes': {str(c['id']): consumable_type[c.get('type', 0)] for c in db['consumables']},
        'races': enum_values(common_proto, 'Race'),
        'classes': enum_values(common_proto, 'Class'),
        'professions': enum_values(common_proto, 'Profession'),
        # Positions in the stats and pseudoStats arrays of a result.
        'stats': enum_values(common_proto, 'Stat'),
        'pseudoStats': enum_values(common_proto, 'PseudoStat'),
    }
    with open(os.path.join(ROOT, 'app/src/data/simDefaults.json'), 'w', encoding='utf-8') as f:
        json.dump(defaults, f, separators=(',', ':'))
    print('simdb.json: %d items, %d enchants, %d consumables' % (len(simdb['items']), len(simdb['enchants']), len(simdb['consumables'])))
    print('simDefaults.json: %d setups' % len(defaults['setups']))


if __name__ == '__main__':
    main()
