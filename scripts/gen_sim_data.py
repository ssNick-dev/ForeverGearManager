#!/usr/bin/env python3
"""Builds the simulator's starting settings from a WoWSims Forever checkout (MIT).

    python3 scripts/gen_sim_data.py /path/to/wowsims/forever

Writes app/src/data/simDefaults.json: what WoWSims' own site puts in a sim
request besides the character's gear, talents and buffs. Every value is read
out of the checkout, nothing is typed in here:

  encounter   the site's default fight and target
              (cmd/wowsimcli/cmd/sim_request.go, sim/core/test_utils.go)
  shared      what every player starts with (ui/sim/player/player.ts
              applySharedDefaults)
  specs       per spec: its options, other defaults and target debuffs
              (ui/specs/<class>/<spec>/presets.ts and spec.ts)
  presets     per stat weight preset: the rotation (APL) WoWSims pairs with it
              (ui/specs/<class>/<spec>/apls/*.apl.json)

Only the classes listed in SPECS are written; the app sims those alone.
"""
import json
import os
import re
import subprocess
import sys

SRC = sys.argv[1]
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# Class token -> {spec folder: Player oneof field}. The proto field names come from proto/api.proto.
SPECS = {'WARRIOR': {'dps': 'dpsWarrior', 'protection': 'protectionWarrior'}}
# Specs WoWSims' site treats as tanks (ui/app/preset_utils.ts isTankSpec).
TANK_SPECS = {'protection'}


def read(rel):
    with open(os.path.join(SRC, rel), encoding='utf-8') as fh:
        return fh.read()


def block(text, start):
    """The text of the bracket group ({ or () that opens at text[start]."""
    pairs = {'(': ')', '{': '}', '[': ']'}
    stack = []
    for i in range(start, len(text)):
        if text[i] in pairs:
            stack.append(pairs[text[i]])
        elif stack and text[i] == stack[-1]:
            stack.pop()
            if not stack:
                return text[start:i + 1]
    raise SystemExit('unbalanced block at %d' % start)


def camel(name):
    return re.sub(r'_(\w)', lambda m: m.group(1).upper(), name)


def ts_value(raw):
    """A literal from a TS object: number, boolean, string, or Enum.Member (protojson takes the member name)."""
    raw = raw.strip().rstrip(',')
    if raw in ('true', 'false'):
        return raw == 'true'
    if re.fullmatch(r'-?\d+', raw):
        return int(raw)
    if re.fullmatch(r'-?\d*\.\d+', raw):
        return float(raw)
    m = re.fullmatch(r"'([^']*)'", raw)
    if m:
        return m.group(1)
    m = re.fullmatch(r'\w+\.(\w+)', raw)
    if m:
        return m.group(1)
    raise SystemExit('cannot read TS value %r' % raw)


def ts_object(body):
    """Flat `key: literal` pairs of a TS object literal (nested objects are read with ts_object on their own)."""
    out = {}
    depth = 0
    for line in body.split('\n'):
        stripped = line.split('//')[0].strip()
        if depth == 0:
            m = re.match(r'(\w+):\s*(.+?),?$', stripped)
            if m and not m.group(2).endswith(('{', '({')):
                out[m.group(1)] = ts_value(m.group(2))
        depth += stripped.count('{') - stripped.count('}')
    return out


def named_object(text, name, opener):
    """The body of `export const <name> = <opener>{ ... }`."""
    m = re.search(r'export const %s(?::[^=]+)? = %s' % (re.escape(name), re.escape(opener)), text)
    if not m:
        raise SystemExit('%s not found' % name)
    start = text.index('{', m.end() - 1)
    return block(text, start)[1:-1]


def proto_enum(text, name):
    body = re.search(r'enum %s \{(.*?)\n\}' % name, text, re.S).group(1)
    return {k: int(v) for k, v in re.findall(r'^\s*(\w+)\s*=\s*(\d+);', body, re.M)}


# --------------------------------------------------------------------------
# Encounter: the site's default fight and target
# --------------------------------------------------------------------------

def build_encounter():
    common = read('proto/common.proto')
    stat_index = proto_enum(common, 'Stat')
    num_stats = max(stat_index.values()) + 1
    constants = read('sim/core/constants.go')
    level = int(re.search(r'CharacterLevel\s*=\s*(\d+)', constants).group(1))

    utils = read('sim/core/test_utils.go')
    fresh = block(utils, utils.index('{', utils.index('func FreshDefaultTargetConfig')))
    target = {'stats': [0.0] * num_stats}
    m = re.search(r'Level:\s*CharacterLevel\s*\+\s*(\d+)', fresh)
    target['level'] = level + int(m.group(1))
    for stat, value in re.findall(r'stats\.(\w+):\s*([\d.]+)', fresh):
        target['stats'][stat_index['Stat' + stat]] = float(value)
    for key, value in re.findall(r'^\s*(SwingSpeed|MinBaseDamage|DamageSpread):\s*([\d.]+)', fresh, re.M):
        target[key[0].lower() + key[1:]] = float(value)
    for key, value in re.findall(r'^\s*(ParryHaste|CanCrush):\s*(true|false)', fresh, re.M):
        target[key[0].lower() + key[1:]] = value == 'true'
    target['mobType'] = re.search(r'MobType:\s*proto\.MobType_(\w+)', fresh).group(1)

    cli = read('cmd/wowsimcli/cmd/sim_request.go')
    site_target = block(cli, cli.index('{', cli.index('func siteDefaultTarget')))
    m = re.search(r'target\.Id, target\.Name = (\d+), "([^"]+)"', site_target)
    target['id'], target['name'] = int(m.group(1)), m.group(2)
    for stat, value in re.findall(r'target\.Stats\[stats\.(\w+)\] = ([\d.]+)', site_target):
        target['stats'][stat_index['Stat' + stat]] = float(value)

    site_fight = block(cli, cli.index('{', cli.index('func siteDefaultEncounter')))
    encounter = {}
    for key, value in re.findall(r'^\s*(Duration|DurationVariation|ExecuteProportion_20|ExecuteProportion_35):\s*([\d.]+)', site_fight, re.M):
        encounter[camel(key[0].lower() + key[1:]).replace('_', '')] = float(value)
    encounter['targets'] = [target]
    return encounter


# --------------------------------------------------------------------------
# Shared player defaults
# --------------------------------------------------------------------------

def build_shared():
    player = read('ui/sim/player/player.ts')
    body = block(player, player.index('{', player.index('applySharedDefaults() {')))
    shared = {
        'reactionTimeMs': int(re.search(r'setReactionTime\((\d+)\)', body).group(1)),
        'reactionTimeMaxMs': int(re.search(r'setReactionTimeMax\((\d+)\)', body).group(1)),
    }
    # Tank specs: stand in front, defensives at a share of health, and a burst window for the healing model.
    tank = {
        'inFrontOfTarget': 'setInFrontOfTarget(this.playerSpec.isTankSpec)' in body,
        'hpPercentForDefensives': float(re.search(r'hpPercentForDefensives: this\.playerSpec\.isTankSpec \? ([\d.]+)', body).group(1)),
        'burstWindow': float(re.search(r'burstWindow: this\.playerSpec\.isTankSpec \? ([\d.]+)', body).group(1)),
    }
    return shared, tank


# --------------------------------------------------------------------------
# Specs and presets
# --------------------------------------------------------------------------

def spec_debuffs(spec_ts, shared_presets):
    """The `debuffs:` default of a spec.ts: an inline Debuffs.create or the class's shared preset."""
    defaults = spec_ts[spec_ts.index('defaults: {'):]
    m = re.search(r'\n\t\tdebuffs: (.+)', defaults)
    raw = m.group(1).strip()
    if raw.startswith('Debuffs.create({'):
        return ts_object(block(defaults, defaults.index('{', m.start() + len('debuffs: Debuffs.create(') + 3))[1:-1])
    name = re.fullmatch(r'\w+\.(\w+),?', raw).group(1)
    return ts_object(named_object(shared_presets, name, 'Debuffs.create('))


def build_specs():
    specs, presets = {}, {}
    for cls, spec_fields in SPECS.items():
        base = os.path.join('ui/specs', cls.lower())
        shared_presets = read(os.path.join(base, 'shared/presets.ts'))
        for spec, proto_field in spec_fields.items():
            presets_ts = read(os.path.join(base, spec, 'presets.ts'))
            spec_ts = read(os.path.join(base, spec, 'spec.ts'))
            maker = re.search(r'export const DefaultOptions = (\w+)\.create\(', presets_ts).group(1)
            options = named_object(presets_ts, 'DefaultOptions', maker + '.create(')
            class_options = ts_object(block(options, options.index('{', options.index('classOptions:')))[1:-1])
            other_text = named_object(presets_ts, 'OtherDefaults', '')
            other = ts_object(other_text)
            row = {
                'protoField': proto_field,
                'tank': spec in TANK_SPECS,
                'options': {'classOptions': class_options},
                'distanceFromTarget': other.get('distanceFromTarget', 0),
                'debuffs': spec_debuffs(spec_ts, shared_presets),
            }
            if 'reactionTime' in other:
                row['reactionTimeMs'] = other['reactionTime']
                row['reactionTimeMaxMs'] = other.get('reactionTimeMax', 0)
            hm = re.search(r'healingModel: HealingModel\.create\(', other_text)
            if hm:
                row['healingModel'] = ts_object(block(other_text, other_text.index('{', hm.end() - 1))[1:-1])
            specs['%s.%s' % (cls, spec)] = row

            # Rotations: makePresetAPLRotation('Name', ImportedJson) and the file each import names.
            imports = dict(re.findall(r"import (\w+) from '\./apls/([\w.]+\.apl\.json)'", presets_ts))
            rotations = {}
            for var, label, json_var in re.findall(r"export const (\w+) = PresetUtils\.makePresetAPLRotation\('([^']+)', (\w+)\)", presets_ts):
                with open(os.path.join(SRC, base, spec, 'apls', imports[json_var]), encoding='utf-8') as fh:
                    rotations[var] = (label, imports[json_var], json.load(fh))
            builds = {}
            for m in re.finditer(r'PresetUtils\.makePresetBuild\(', presets_ts):
                body = block(presets_ts, m.end() - 1)
                ep = re.search(r'epWeights: (\w+)', body)
                rot = re.search(r'rotation: (\w+)', body)
                if ep and rot:
                    builds[ep.group(1)] = rot.group(1)
            for var, name in re.findall(r"export const (\w+) = PresetUtils\.makePresetEpWeights\(\s*'([^']+)'", presets_ts):
                # The rotation WoWSims' preset build pairs with these weights. A build that names a simple rotation
                # (built into an APL by the site at run time) uses the APL preset named like the weights instead:
                # 'Pre-BiS - Fury' -> 'Fury'.
                rotation = rotations.get(builds.get(var, ''))
                if rotation is None:
                    suffix = name.split(' - ')[-1]
                    rotation = next((r for r in rotations.values() if r[0] == suffix), None)
                if rotation is None:
                    raise SystemExit('no rotation for %s %s' % (cls, name))
                preset_id = '%s.%s' % (spec, re.sub(r'[^a-z0-9]+', '-', name.lower()).strip('-'))
                presets.setdefault(cls, {})[preset_id] = {
                    'spec': spec, 'rotationName': rotation[0], 'rotationFile': rotation[1], 'rotation': rotation[2],
                }
    return specs, presets


def main():
    commit = subprocess.run(['git', '-C', SRC, 'rev-parse', '--short=7', 'HEAD'],
                            capture_output=True, text=True).stdout.strip() or 'unknown'
    shared, tank = build_shared()
    specs, presets = build_specs()
    out = {
        'source': 'wowsims/forever@' + commit,
        'encounter': build_encounter(),
        'shared': shared,
        'tank': tank,
        'specs': specs,
        'presets': presets,
    }
    path = os.path.join(ROOT, 'app/src/data/simDefaults.json')
    with open(path, 'w', encoding='utf-8') as fh:
        json.dump(out, fh, separators=(',', ':'), ensure_ascii=False)
    print('app/src/data/simDefaults.json: %d KB' % (os.path.getsize(path) // 1024))


if __name__ == '__main__':
    main()
