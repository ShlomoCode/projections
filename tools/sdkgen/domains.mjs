// The kinds each domain schema refines, and where the record their `data` holds is, for the model to name.
import {pascal as pascalWords} from './contract.mjs'
import {schemaBase} from './model.mjs'

/**
 * Each kind a domain schema refines, with the record its `data` holds: `database/v0`'s `column` entity holds
 * `ColumnData` (`type`, `databaseType`, …). Kinds that share a refinement (`foreign-key`, `relation`) share its record.
 */
export function domainKinds(schemas, document) {
  const id = `${schemaBase}${document}`
  const schema = schemas.get(id)
  if (!schema) throw new Error(`No published schema has the $id ${id}`)
  const refinement = schema.$defs?.refinement?.properties ?? {}
  const named = []
  const kinds = []
  for (const collection of ['entities', 'relationships']) {
    const items = refinement[collection]?.items
    if (!items) continue
    const conditionals = items.allOf ?? (items.if ? [items] : [])
    conditionals.forEach((conditional, index) => {
      const kind = conditional.if?.properties?.kind
      const values = kind?.enum ?? (kind?.const === undefined ? undefined : [kind.const])
      const data = conditional.then?.properties?.data
      if (!values || !data) return
      const pointer = items.allOf ? `/allOf/${index}` : ''
      const name = `${pascalWords(values[0])}Data`
      named.push({name, at: `${document}#/$defs/refinement/properties/${collection}/items${pointer}/then/properties/data`})
      kinds.push({collection, kinds: values, data: name})
    })
  }
  return {named, kinds}
}
