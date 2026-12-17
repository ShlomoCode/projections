// The .NET SDK's facts types (docs/contracts/facts.md): the envelope, `FactsDocument`, whose facts stay JSON objects,
// and, per library, a class for each kind it reads, deriving from the hand-written `Fact`, with the kinds a reader
// types (`SharedFacts.Kinds`). A kind whose schema says it is experimental is `[Experimental]`, so code that reads it
// says so. Written as `dotnet format` writes it, which CI's .NET job holds it to.
import {capitalized, pascal} from '../contract.mjs'
import {declarations, generatedFile, namespace, property, root, summary} from './csharp-types.mjs'

/** Words a kind's namespace is written with in C#, where capitalizing it isn't how .NET writes it. */
const spelled = new Map([['efcore', 'EfCore']])

/** A kind's class name: `efcore.entity` is `EfCoreEntity`, `source.location` `SourceLocation`. */
export const kindClass = kind =>
  kind
    .split(/[.-]/u)
    .map(word => spelled.get(word) ?? capitalized(word))
    .join('')

/** The diagnostic code an experimental kind's `[Experimental]` reports. */
const EXPERIMENTAL = 'PROJECTIONS0001'

/** The libraries' directory, beside the SDK's core. */
const sdk = 'packages/extractors/sdk-dotnet'

/**
 * Each library's classes: its directory, namespace and the class holding its kinds, and the library whose kinds its
 * reader also types (`shared`, the kinds every library reads).
 */
const libraries = {
  shared: {directory: root, namespace, holder: 'SharedFacts', description: 'The fact kinds every library reads.'},
  dotnetServices: {
    directory: `${sdk}/GitHubNext.Projections.Extractors.DotnetServices`,
    namespace: 'GitHubNext.Projections.Extractors.DotnetServices',
    holder: 'DotnetServicesFacts',
    description: 'The fact kinds the dependency injection library reads: `di.` and the shared kinds.',
    with: 'SharedFacts',
  },
  efCore: {
    directory: `${sdk}/GitHubNext.Projections.Extractors.EfCore`,
    namespace: 'GitHubNext.Projections.Extractors.EfCore',
    holder: 'EfCoreFacts',
    description: 'The fact kinds the EF Core library reads: `efcore.` and the shared kinds.',
    with: 'SharedFacts',
  },
  publicApi: {
    directory: `${sdk}/GitHubNext.Projections.Extractors.PublicApi`,
    namespace: 'GitHubNext.Projections.Extractors.PublicApi',
    holder: 'PublicApiFacts',
    description: 'The fact kinds the public API library reads: `api.` and the shared kinds.',
    with: 'SharedFacts',
  },
}

/** The library each kind's class is generated in. */
export const factLibraries = libraries

/** The checks a field's schema asks for beyond its type, by keyword: `Fact`'s helper and the value it takes. */
const checks = [
  ['minLength', 'CheckMinLength', String],
  ['maxLength', 'CheckMaxLength', String],
  ['pattern', 'CheckPattern', JSON.stringify],
  ['minimum', 'CheckMinimum', String],
  ['maximum', 'CheckMaximum', String],
]

/** The schema at `node`, its `$ref` followed (`#/$defs/id` in the kind's own document, or another's). */
function resolved(node, document, schemaAt) {
  if (!node.$ref) return node
  const [target, pointer = ''] = node.$ref.startsWith('#') ? [document, node.$ref.slice(1)] : node.$ref.split('#')
  const found = pointer
    .split('/')
    .slice(1)
    .reduce((at, part) => at?.[part], schemaAt(target))
  if (!found) throw new Error(`${document}: ${node.$ref} names nothing`)
  return {...resolved(found, target, schemaAt), ...Object.fromEntries(Object.entries(node).filter(([key]) => key !== '$ref'))}
}

/** The `Check()` of a kind's fields: a line per constraint its schema puts on a field beyond its type. */
function checkLines(schema, schemaAt) {
  const lines = []
  for (const [field, node] of Object.entries(schema.properties ?? {})) {
    if (field === 'kind' || field === 'id') continue
    const constrained = resolved(node, schema.$id, schemaAt)
    for (const [keyword, helper, literal] of checks) {
      if (constrained[keyword] !== undefined) {
        lines.push(`        ${helper}(${JSON.stringify(field)}, ${pascal(field)}, ${literal(constrained[keyword])});`)
      }
    }
  }
  return lines
}

/** A kind's class: its fields beside `kind` and `id`, which `Fact` holds with the fields this release doesn't know. */
function kindDeclaration(kind, type, schema, schemaAt, inCore) {
  const name = kindClass(kind)
  const experimental = schema.stability === 'experimental'
  const lines = [
    ...summary(
      `${type.description ?? `A \`${kind}\` fact.`}${experimental ? ' Experimental: it may change or go in any release.' : ''}`,
      '',
    ),
    ...(experimental
      ? [
          `[Experimental(${JSON.stringify(EXPERIMENTAL)}, UrlFormat = "https://github.com/githubnext/projections/blob/main/docs/contracts/facts.md#experimental-kinds")]`,
        ]
      : []),
    `public sealed class ${name} : Fact`,
    '{',
    ...summary(`The kind, \`${kind}\`.`, '    '),
    `    public const string KindName = ${JSON.stringify(kind)};`,
    '',
    ...summary(`A \`${kind}\` fact.`, '    '),
    `    public ${name}()`,
    '        : base(KindName)',
    '    {',
    '    }',
  ]
  for (const field of type.fields) {
    if (field.name === 'kind' || field.name === 'id') continue
    const property_ = pascal(field.name)
    if (['Kind', 'Id', 'Unknown', 'KindName', name].includes(property_)) {
      throw new Error(`${kind}.${field.name} would be named ${property_}, which a fact's class can't declare`)
    }
    const {type: spelledType, modifiers, attributes} = property(field, new Set())
    lines.push(
      '',
      ...summary(field.description ?? `The \`${field.name}\` field.`, '    '),
      `    [JsonPropertyName(${JSON.stringify(field.name)})]`,
      ...attributes.map(attribute => `    ${attribute}`),
      `    public ${modifiers}${spelledType} ${property_} { get; set; }`,
    )
  }
  const constraints = checkLines(schema, schemaAt)
  if (constraints.length) {
    lines.push(
      '',
      ...summary("Checks the fact's fields against the constraints of its kind's schema.", '    '),
      // Overridden from another assembly, `protected internal` is `protected`.
      `    ${inCore ? 'protected internal' : 'protected'} override void Check()`,
      '    {',
      '        base.Check();',
      ...constraints,
      '    }',
    )
  }
  lines.push('}')
  return {lines, experimental, requiresId: type.fields.some(field => field.name === 'id' && field.required)}
}

/** A library's file: its kinds' classes, and the kinds its reader types. */
function libraryFile(library, kinds, schemas, model, schemaAt) {
  const {namespace: space, holder, description, with: shared} = libraries[library]
  const declared = kinds.map(kind => ({kind, ...kindDeclaration(kind, model.types.get(kindClass(kind)), schemas(kind), schemaAt, !shared)}))
  const anyExperimental = declared.some(({experimental}) => experimental)
  const registered = declared.map(
    ({kind, requiresId}) => `.With<${kindClass(kind)}>(${kindClass(kind)}.KindName, requiresId: ${requiresId})`,
  )
  // The records a library's kinds hold (an attribute, a parameter), besides the kinds themselves.
  const names = new Set(kinds.map(kindClass))
  const records = {types: new Map([...model.types].filter(([name]) => !names.has(name)))}
  return generatedFile(space, [
    ...(records.types.size ? [...declarations(records, ''), ''] : []),
    ...declared.flatMap(({lines}) => [...lines, '']),
    ...summary(description, ''),
    `public static class ${holder}`,
    '{',
    ...summary('The kinds a reader types; it reads every other kind as an `UnknownFact`.', '    '),
    ...(anyExperimental ? [`#pragma warning disable ${EXPERIMENTAL} // The registry names experimental kinds too.`] : []),
    `    public static FactKinds Kinds { get; } = ${shared ? `${shared}.Kinds` : 'FactKinds.Empty'}`,
    ...registered.map((line, index) => `        ${line}${index === registered.length - 1 ? ';' : ''}`),
    ...(anyExperimental ? [`#pragma warning restore ${EXPERIMENTAL}`] : []),
    '}',
  ])
}

/** The envelope's file, and each library's: `models` holds each library's model of the kinds it reads. */
export function csharpFacts(envelope, models, factKinds, schemaOf, schemaAt) {
  return {
    [`${root}/Facts.cs`]: generatedFile(namespace, declarations(envelope, '')),
    ...Object.fromEntries(
      Object.entries(factKinds).map(([library, kinds]) => [
        `${libraries[library].directory}/${libraries[library].holder}.cs`,
        libraryFile(library, kinds, schemaOf, models[library], schemaAt),
      ]),
    ),
  }
}
