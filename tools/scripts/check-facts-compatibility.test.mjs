import assert from 'node:assert/strict'
import test from 'node:test'
import {fileURLToPath} from 'node:url'
import {check, compareKind, compareSchemas, currentDocuments, currentSchemas, newestRelease} from './check-facts-compatibility.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))

/** The problems `after` has against `before`, as `<pointer>: <message>` lines. */
const lines = (before, after) => compareSchemas(before, after).map(({pointer, message}) => `#${pointer}: ${message}`)

const kind = (properties, extra = {}) => ({type: 'object', required: ['kind'], properties: {kind: {const: 'x.y'}, ...properties}, ...extra})

test('additions and loosening pass', () => {
  const before = kind({
    name: {type: 'string', minLength: 2, maxLength: 10, description: 'Its name.'},
    count: {type: 'integer', minimum: 1},
    mode: {enum: ['a', 'b']},
    tags: {type: 'array', items: {type: 'string'}, maxItems: 3},
  })
  const after = kind(
    {
      name: {type: 'string', minLength: 1, description: 'Its name, reworded.'},
      count: {type: 'number'},
      mode: {enum: ['a', 'b', 'c']},
      tags: {type: 'array', items: {anyOf: [{type: 'string'}, {type: 'null'}]}},
      added: {type: 'boolean'},
    },
    {stability: 'stable', description: 'New.'},
  )
  assert.deepEqual(lines(before, after), [])
  assert.deepEqual(lines(kind({}, {additionalProperties: false}), kind({})), [])
})

test('a property removed, retyped or newly required fails', () => {
  const before = kind({
    name: {type: 'string'},
    table: {$ref: 'https://example.test/facts/v0.json#/$defs/id'},
    mode: {enum: ['a', 'b', 'c']},
    note: {type: ['string', 'null']},
    old: {type: 'string'},
  })
  const after = kind(
    {
      name: {type: 'integer'},
      table: {$ref: 'https://example.test/facts/v0.json#/$defs/name'},
      mode: {enum: ['a']},
      note: {type: 'string'},
      renamed: {type: 'string'},
    },
    {required: ['kind', 'renamed']},
  )
  assert.deepEqual(lines(before, after), [
    '#/properties/renamed: newly required',
    '#/properties/name: type changed from string to integer',
    '#/properties/table: $ref changed from https://example.test/facts/v0.json#/$defs/id to https://example.test/facts/v0.json#/$defs/name',
    '#/properties/mode: enum values "b", "c" removed',
    '#/properties/note: null is no longer allowed: type string',
    '#/properties/old: property removed',
  ])
})

test('a tightened constraint fails', () => {
  const before = kind({
    name: {type: 'string', minLength: 1, pattern: '^a'},
    size: {type: 'integer', maximum: 10},
    list: {type: 'array'},
    flag: {type: 'string'},
  })
  const after = kind(
    {
      name: {type: 'string', minLength: 2, maxLength: 5, pattern: '^b'},
      size: {type: 'integer', minimum: 0, maximum: 9},
      list: {type: 'array', minItems: 1, uniqueItems: true},
      flag: {type: 'string', const: 'on'},
    },
    {additionalProperties: false},
  )
  assert.deepEqual(lines(before, after), [
    '#/properties/name: minLength raised from 1 to 2',
    '#/properties/name: maxLength added: 5',
    '#/properties/name: pattern changed from ^a to ^b',
    '#/properties/size: minimum added: 0',
    '#/properties/size: maximum lowered from 10 to 9',
    '#/properties/list: minItems added: 1',
    '#/properties/list: uniqueItems added',
    '#/properties/flag: const added: "on"',
    '#/additionalProperties: additionalProperties turned false',
  ])
  assert.deepEqual(lines({type: 'string'}, {type: 'string', pattern: 'x'}), ['#: pattern added: x'])
})

test('it compares items, additionalProperties, branches and local $defs, escaping pointers', () => {
  const before = {
    type: 'object',
    properties: {
      'a/b': {type: 'array', items: {type: 'object', properties: {deep: {type: 'string'}}}},
      map: {type: 'object', additionalProperties: {type: 'string'}},
      either: {anyOf: [{type: 'string'}, {type: 'integer'}, {$ref: '#/$defs/thing'}]},
      maybe: {anyOf: [{type: 'string'}, {type: 'null'}]},
    },
    $defs: {thing: {type: 'object', properties: {id: {type: 'string'}}}, gone: {type: 'string'}},
  }
  const after = {
    type: 'object',
    properties: {
      'a/b': {type: 'array', items: {type: 'object', properties: {}}},
      map: {type: 'object', additionalProperties: {type: 'string', maxLength: 3}},
      either: {anyOf: [{type: 'integer'}, {type: 'string', minLength: 1}]},
      maybe: {type: 'string'},
    },
    $defs: {thing: {type: 'object', properties: {id: {type: 'integer'}}}},
  }
  assert.deepEqual(lines(before, after), [
    '#/properties/a~1b/items/properties/deep: property removed',
    '#/properties/map/additionalProperties: maxLength added: 3',
    '#/properties/either/anyOf/1: minLength added: 1',
    '#/properties/either/anyOf/2: branch removed: #/$defs/thing',
    '#/properties/maybe: null is no longer allowed: type string',
    '#/$defs/thing/properties/id: type changed from string to integer',
    '#/$defs/gone: definition removed',
  ])
  // A branch reordered or widened, or a single schema becoming one of several, is still additive; one narrowed is
  // compared with the new branch of its shape.
  assert.deepEqual(
    lines({anyOf: [{type: 'string'}, {type: 'null'}]}, {anyOf: [{type: 'null'}, {type: 'number'}, {type: 'string', maxLength: 9}]}),
    ['#/anyOf/2: maxLength added: 9'],
  )
  assert.deepEqual(lines({type: 'integer'}, {anyOf: [{type: 'number'}, {type: 'null'}]}), [])
  assert.deepEqual(lines({anyOf: [{type: 'string'}, {type: 'null'}]}, {anyOf: [{type: 'string'}]}), [
    '#/anyOf/1: null is no longer allowed: its branch was removed',
  ])
  assert.deepEqual(lines({anyOf: [{type: 'string'}]}, {oneOf: [{type: 'string'}]}), ['#: anyOf became oneOf'])
  assert.deepEqual(lines({type: 'array', items: {type: 'string'}}, {type: 'array', items: false}), ['#/items: now rejects every value'])
})

test('a branch is compared together with the constraints beside the alternatives, never one replacing the other', () => {
  const branches = {anyOf: [{required: ['a']}, {required: ['b']}]}
  assert.deepEqual(lines({type: 'object', ...branches}, {type: 'object', required: ['added'], ...branches}), [
    '#/anyOf/0/properties/added: newly required',
    '#/anyOf/1/properties/added: newly required',
  ])
  const branch = {anyOf: [{properties: {y: {type: 'string'}}}, {required: ['y']}]}
  assert.deepEqual(lines({properties: {x: {type: 'string'}}, ...branch}, {properties: {x: {type: 'integer'}}, ...branch}), [
    '#/anyOf/0/properties/x: type changed from string to integer',
    '#/anyOf/1/properties/x: type changed from string to integer',
  ])
})

test('a oneOf branch added or widened fails when it may overlap another, unless provably disjoint', () => {
  const overlap = 'a value both accept matches two branches, which oneOf rejects'
  assert.deepEqual(
    lines({oneOf: [{type: 'integer'}, {type: 'string'}]}, {oneOf: [{type: 'integer'}, {type: 'string'}, {type: 'number'}]}),
    [`#/oneOf/2: may overlap oneOf branch 0: ${overlap}`],
  )
  const before = {
    oneOf: [
      {type: 'integer', minimum: 10},
      {type: 'number', maximum: 5},
    ],
  }
  assert.deepEqual(
    lines(before, {
      oneOf: [
        {type: 'integer', minimum: 0},
        {type: 'number', maximum: 5},
      ],
    }),
    [`#/oneOf/0: may overlap oneOf branch 1: ${overlap}`],
  )
  // Disjoint by type, by value or by a required discriminator, an added branch is additive.
  const kinds = name => ({type: 'object', required: ['kind'], properties: {kind: {const: name}}})
  assert.deepEqual(lines({oneOf: [kinds('a')]}, {oneOf: [kinds('a'), kinds('b')]}), [])
  assert.deepEqual(lines({oneOf: [{type: 'string'}]}, {oneOf: [{type: 'string'}, {type: 'null'}]}), [])
  assert.deepEqual(lines({oneOf: [{enum: ['a', 'b']}]}, {oneOf: [{enum: ['a', 'b']}, {const: 'c'}, {type: 'integer'}]}), [])
  // An unchanged oneOf, and an added anyOf branch, are not held to exclusivity.
  assert.deepEqual(lines(before, before), [])
  assert.deepEqual(lines({anyOf: [{type: 'integer'}]}, {anyOf: [{type: 'integer'}, {type: 'number'}]}), [])
})

const host = 'https://schemas.projections.githubnext.com'
const factKind = properties => ({$id: `${host}/facts/x.y/v0.json`, type: 'object', properties})
const shared = (idLength, contractName) => ({
  [`${host}/facts/v0.json`]: {$id: `${host}/facts/v0.json`, $defs: {id: {type: 'string', minLength: idLength}}},
  [`${host}/api/v0.json`]: {$defs: {contract: {type: 'object', properties: {name: {$ref: '#/$defs/name'}}}, name: contractName}},
})

test("a reference is followed into this repository's published schemas, each in its own revision", () => {
  const referring = factKind({id: {$ref: `${host}/facts/v0.json#/$defs/id`}, contract: {$ref: `${host}/api/v0.json#/$defs/contract`}})
  const loaders = (before, after) => ({loadBefore: url => before[url], loadAfter: url => after[url]})
  const report = found => found.map(({pointer, message}) => `#${pointer}: ${message}`)
  assert.deepEqual(report(compareKind(referring, referring, loaders(shared(1, {type: 'string'}), shared(1, {type: 'string'})))), [])
  assert.deepEqual(report(compareKind(referring, referring, loaders(shared(1, {type: 'string'}), shared(2, {type: 'integer'})))), [
    `#/properties/id: minLength raised from 1 to 2 (through $ref ${host}/facts/v0.json#/$defs/id)`,
    `#/properties/contract/properties/name: type changed from string to integer (through $ref ${host}/api/v0.json#/$defs/name)`,
  ])
  // A recursive definition is compared once per pair of references.
  const tree = {$defs: {node: {type: 'object', properties: {child: {$ref: '#/$defs/node'}, name: {type: 'string'}}}}, $ref: '#/$defs/node'}
  const deeper = structuredClone(tree)
  deeper.$defs.node.properties.name.maxLength = 9
  assert.deepEqual(lines(tree, tree), [])
  assert.deepEqual(lines(tree, deeper), [
    '#/properties/name: maxLength added: 9 (through $ref #/$defs/node)',
    '#/$defs/node/properties/name: maxLength added: 9',
  ])
})

test('removing a reference passes unless what replaces it rejects more than its target did', () => {
  const defs = {$defs: {id: {type: 'string', minLength: 1}}}
  assert.deepEqual(lines({...defs, properties: {id: {$ref: '#/$defs/id'}}}, {...defs, properties: {id: {}}}), [])
  assert.deepEqual(lines({...defs, properties: {id: {$ref: '#/$defs/id'}}}, {...defs, properties: {id: {type: 'string', minLength: 2}}}), [
    '#/properties/id: minLength raised from 1 to 2 (through $ref #/$defs/id)',
  ])
  // A reference that can't be followed only loosens when removed, and can't be compared when changed.
  assert.deepEqual(lines({properties: {id: {$ref: 'https://example.test/id'}}}, {properties: {id: {type: 'string'}}}), [
    '#/properties/id: type added: string',
  ])
  assert.deepEqual(lines({properties: {id: {$ref: 'https://example.test/id'}}}, {properties: {id: {}}}), [])
})

test('only kinds stable in the release are held, and dropping one needs a deprecation', () => {
  const stable = kind({name: {type: 'string'}})
  const experimental = {...stable, stability: 'experimental'}
  assert.deepEqual(compareKind(undefined, stable), [])
  assert.deepEqual(compareKind(experimental, undefined), [])
  assert.deepEqual(compareKind(experimental, kind({})), [])
  assert.deepEqual(compareKind(stable, undefined), [{pointer: '', message: 'stable kind removed without a deprecation'}])
  assert.deepEqual(compareKind({...stable, deprecated: true}, undefined), [])
  assert.deepEqual(compareKind(stable, experimental), [{pointer: '', message: 'stable kind turned experimental without a deprecation'}])
  assert.deepEqual(compareKind(stable, {...experimental, deprecated: true}), [])
})

test("each published kind's schema is compatible with itself made stable", () => {
  for (const [name, schema] of currentSchemas(root)) {
    const {stability, ...stable} = schema
    const load = currentDocuments(root)
    assert.deepEqual(compareKind(stable, schema.stability === undefined ? schema : stable, {loadBefore: load, loadAfter: load}), [], name)
  }
})

test('the last release is the newest stable tag, at or below the release version when one bounds it', () => {
  assert.equal(newestRelease(['v0.7.0', 'v0.10.0-rc.1', 'v0.9.1', 'v0.10.0', 'latest', 'v0.8.0']), 'v0.10.0')
  assert.equal(newestRelease(['v0.8.0', 'v0.9.0', 'v1.0.0'], '0.9.0-rc.2'), 'v0.9.0')
  assert.equal(newestRelease(['v0.7.0-rc.1'], undefined), undefined)
})

/** A Git that answers `answers` (the command's arguments, joined, to its output; `false` for a failure) and records. */
function fakeGit(answers) {
  const ran = []
  const git = (...args) => {
    const command = args.join(' ')
    ran.push(command)
    const answer = answers[command]
    return answer === undefined || answer === false ? {ok: false, output: ''} : {ok: true, output: answer}
  }
  return {git, ran}
}

const facts = 'packages/schemas/schemas/facts'
const show = (tag, kindName, schema) => ({[`show ${tag}:${facts}/${kindName}/v0.json`]: JSON.stringify(schema)})

test("it reads the kinds' schemas at the newest release reachable from HEAD and compares them with the checkout's", () => {
  const released = kind({name: {type: 'string'}, size: {type: 'integer'}})
  const {git} = fakeGit({
    'tag --merged HEAD --list v*': 'v0.8.0\nv0.9.0-rc.1\nv0.9.0',
    'rev-parse --verify --quiet v0.9.0^{commit}': 'abc',
    [`ls-tree -d --name-only v0.9.0:${facts}`]: 'a.stable\nb.experimental',
    ...show('v0.9.0', 'a.stable', released),
    ...show('v0.9.0', 'b.experimental', {...released, stability: 'experimental'}),
  })
  const current = new Map([
    ['a.stable', kind({name: {type: 'string'}})],
    ['b.experimental', kind({})],
  ])
  assert.deepEqual(check(git, current, {argv: [], env: {}, version: '0.9.0'}), {
    problems: [
      'a.stable: #/properties/size: property removed',
      '1 incompatible change to fact kinds stable in v0.9.0: a stable kind changes only additively, and a breaking change mints a new kind (docs/contracts/facts.md#kinds)',
    ],
    notes: [],
  })
  current.set('a.stable', released)
  assert.deepEqual(check(git, current, {argv: [], env: {}, version: '0.9.0'}).notes, [
    'Facts: the 1 kind stable in v0.9.0 changed only additively',
  ])
})

test("the release's published schemas are read at its tag, and the checkout's from its files", () => {
  const referring = factKind({id: {$ref: `${host}/facts/v0.json#/$defs/id`}})
  const {git} = fakeGit({
    'tag --merged HEAD --list v*': 'v1.0.0',
    'rev-parse --verify --quiet v1.0.0^{commit}': 'abc',
    [`ls-tree -d --name-only v1.0.0:${facts}`]: 'x.y',
    ...show('v1.0.0', 'x.y', referring),
    [`show v1.0.0:${facts}/v0.json`]: JSON.stringify(shared(1)[`${host}/facts/v0.json`]),
  })
  const load = url => shared(2)[url]
  assert.deepEqual(
    check(git, new Map([['x.y', referring]]), {argv: [], env: {}, version: '1.0.0', load}).problems[0],
    `x.y: #/properties/id: minLength raised from 1 to 2 (through $ref ${host}/facts/v0.json#/$defs/id)`,
  )
})

test('a shallow checkout fetches the last release alone, and CI fails when it cannot', () => {
  const answers = {
    'tag --merged HEAD --list v*': '',
    'rev-parse --is-shallow-repository': 'true',
    'ls-remote --tags --refs origin refs/tags/v*': 'aaa\trefs/tags/v0.8.0\nbbb\trefs/tags/v0.9.0\nccc\trefs/tags/v0.9.0-rc.1',
    'fetch --no-tags --depth=1 origin +refs/tags/v0.8.0:refs/tags/v0.8.0': '',
    'rev-parse --verify --quiet v0.8.0^{commit}': 'aaa',
  }
  const {git, ran} = fakeGit(answers)
  // The checkout is 0.8.x, so v0.9.0 is a later release than the one it follows.
  assert.deepEqual(check(git, new Map(), {argv: [], env: {CI: 'true'}, version: '0.8.1'}), {
    problems: [],
    notes: ['No fact kind was stable in v0.8.0, so none has a release to stay compatible with'],
  })
  assert.ok(ran.includes('fetch --no-tags --depth=1 origin +refs/tags/v0.8.0:refs/tags/v0.8.0'))
  const offline = fakeGit({...answers, 'ls-remote --tags --refs origin refs/tags/v*': false}).git
  assert.match(
    check(offline, new Map(), {argv: [], env: {CI: 'true'}, version: '0.8.1'}).problems.join('\n'),
    /Can't list origin's release tags/u,
  )
  assert.equal(check(offline, new Map(), {argv: [], env: {}, version: '0.8.1'}).problems.length, 0)
  // A full history with no stable release passes, saying so.
  const fresh = fakeGit({'tag --merged HEAD --list v*': 'v0.1.0-rc.1', 'rev-parse --is-shallow-repository': 'false'}).git
  assert.match(check(fresh, new Map(), {argv: [], env: {CI: 'true'}, version: '0.1.0'}).notes.join('\n'), /No stable release is reachable/u)
})
