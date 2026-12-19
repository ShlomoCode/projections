// `$ref` resolution for the facts compatibility gate. A kind's schema refers to schemas this repository publishes
// (`facts/v0.json#/$defs/id`, `api/v0.json#/$defs/contract`) and to its own `$defs`; the comparator follows each
// reference into the schema it names, in the same revision as the schema that refers to it, so a change to a shared
// definition is compared as a change to every kind that uses it.

/** Where this repository's schemas are published; each one's file is at the same path under `schemaDirectory`. */
export const schemaHost = 'https://schemas.projections.githubnext.com/'
export const schemaDirectory = 'packages/schemas/schemas'

/** The repository path of a published schema's URL (`facts/v0.json`), or undefined for one published elsewhere. */
export function schemaPath(url) {
  return url.startsWith(schemaHost) ? `${schemaDirectory}/${url.slice(schemaHost.length)}` : undefined
}

/** Keywords whose value is a map of schemas, by name: a name there is a property's or a definition's, not a keyword. */
const schemaMaps = new Set(['properties', '$defs', 'definitions', 'patternProperties', 'dependentSchemas'])
/** Keywords whose value is a schema, or a list of schemas. */
const schemaValued = new Set([
  'items',
  'prefixItems',
  'additionalProperties',
  'unevaluatedProperties',
  'unevaluatedItems',
  'propertyNames',
  'contains',
  'anyOf',
  'oneOf',
  'allOf',
  'not',
  'if',
  'then',
  'else',
])

/**
 * What a keyword's value is: `map` (schemas by name), `schema` (a schema or a list of them) or `data`, JSON that holds
 * no schema (`const`, `enum`, `default`, `examples`, `required`, a bound, a keyword the gate doesn't know), where a
 * `$ref` is a literal, never a reference.
 */
export function keywordRole(key) {
  if (schemaMaps.has(key)) return 'map'
  if (schemaValued.has(key)) return 'schema'
  return 'data'
}

/** Each value of a map of schemas, or each schema in a list, made with `each`; anything else as it is. */
export function eachSchema(value, role, each) {
  if (role === 'schema') return Array.isArray(value) ? value.map(each) : each(value)
  if (role === 'map' && typeof value === 'object' && value !== null && !Array.isArray(value)) {
    return Object.fromEntries(Object.entries(value).map(([name, schema]) => [name, each(schema)]))
  }
  return value
}

/**
 * `schema` with each `$ref` made absolute against `base` (its document's `$id`), so it resolves wherever it is used. A
 * subschema's own `$id` starts a resolution scope of its own, as JSON Schema says; only schema-valued keywords are
 * followed, so a `$ref` in data stays as written.
 */
function absolute(schema, base) {
  if (typeof schema !== 'object' || schema === null || Array.isArray(schema)) return schema
  const scope = typeof schema.$id === 'string' ? new URL(schema.$id, base).href : base
  return Object.fromEntries(
    Object.entries(schema).map(([key, value]) => {
      if (key === '$ref' && typeof value === 'string') return [key, new URL(value, scope).href]
      return [key, eachSchema(value, keywordRole(key), child => absolute(child, scope))]
    }),
  )
}

/**
 * The value at a JSON pointer's fragment (`/$defs/id`, percent-encoded, decoded before it is split) in `document`, or
 * undefined, as for a named fragment (`#text`, an `$anchor`), which the gate doesn't resolve.
 */
function pointed(document, fragment) {
  let pointer
  try {
    pointer = decodeURIComponent(fragment)
  } catch {
    return undefined
  }
  if (pointer && !pointer.startsWith('/')) return undefined
  const names = pointer ? pointer.split('/').slice(1) : []
  return names.reduce((value, name) => {
    const key = name.replaceAll('~1', '/').replaceAll('~0', '~')
    return typeof value === 'object' && value !== null && Object.hasOwn(value, key) ? value[key] : undefined
  }, document)
}

/**
 * A function resolving a `$ref` to the schema it names, or undefined when it can't: in `root` (a kind's schema, which
 * a `#…` reference or its own `$id` names) or in a document `load` gives for an absolute URL (undefined for none).
 * `root` should be `rooted(root)`, so its references are absolute too.
 */
export function resolver(root, load = () => undefined) {
  const documents = new Map()
  const document = url => {
    if (url === '' || url === root?.$id) return root
    if (!documents.has(url)) {
      const loaded = load(url)
      documents.set(url, loaded === undefined ? undefined : absolute(loaded, url))
    }
    return documents.get(url)
  }
  return reference => {
    const hash = reference.indexOf('#')
    const url = hash < 0 ? reference : reference.slice(0, hash)
    const found = document(url)
    return found === undefined ? undefined : pointed(found, hash < 0 ? '' : reference.slice(hash + 1))
  }
}

/** A kind's schema with its references absolute against its `$id`, when it has one. */
export const rooted = schema => (typeof schema === 'object' && schema?.$id ? absolute(schema, schema.$id) : schema)
