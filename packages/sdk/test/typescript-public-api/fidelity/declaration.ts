// PROTOTYPE (not for merge): "fail visible" for typescript-public-api. A stage after `typescript-public-api/members`
// records each drawn export's canonical declaration as the compiler prints it: the re-export hops from its entry point
// to the module declaring it, then the statements TypeScript's declaration emit writes for every declaration merged
// into its symbol. A comparison that sees this text change while no structured field changed reports "declaration
// changed" instead of nothing. See docs/design/proposals/public-api-fidelity.md.
import path from 'node:path'
import type * as TypeScript from 'typescript'
import type {Api, ApiStage, Export} from '@githubnext/projections-sdk/extractors/typescript-public-api'

/** The stage's name, in a namespace of its own. */
export const DECLARATION_STAGE = 'fidelity/declaration'
/** The data field the canonical declaration is recorded in. */
export const DECLARATION_FIELD = 'declaration'
/** What stands in for a module specifier in a printed hop: a file moving between internal modules isn't an API change. */
const ELIDED_MODULE = '<module>'

/** How the printed text is normalized before it is compared. */
export interface Normalization {
  /** Order union members by their printed text: the checker prints them in type-creation order, which is incidental. */
  readonly unions: boolean
  /** Order class, interface and type-literal members by name, keeping overloads of one name in their order. */
  readonly members: boolean
}

export const NORMALIZED: Normalization = {unions: true, members: true}
export const RAW: Normalization = {unions: false, members: false}

/** The stage: each field it writes, with the normalization that field's text gets. */
export function declarationStage(fields: Record<string, Normalization> = {[DECLARATION_FIELD]: NORMALIZED}): ApiStage {
  return {
    name: DECLARATION_STAGE,
    run(context) {
      const api = context.analysis
      const printer = new Canonical(api)
      for (const {exported, entity} of api.declarations()) {
        const recorded = Object.fromEntries(
          Object.entries(fields).map(([field, normalization]) => [field, printer.of(exported, normalization)]),
        )
        entity.data = {...entity.data, ...recorded}
      }
    },
  }
}

class Canonical {
  readonly #ts: typeof TypeScript
  readonly #api: Api
  #normalization: Normalization = NORMALIZED
  readonly #printer: TypeScript.Printer
  /** Each program's declaration-emitting twin, created once. */
  readonly #emitting = new Map<TypeScript.Program, TypeScript.Program>()
  /** Each source file's emitted declaration file, parsed. */
  readonly #emitted = new Map<string, TypeScript.SourceFile | undefined>()

  constructor(api: Api) {
    this.#api = api
    this.#ts = api.analysis.compiler
    this.#printer = this.#ts.createPrinter({removeComments: true, newLine: this.#ts.NewLineKind.LineFeed})
  }

  of(exported: Export, normalization: Normalization): string {
    this.#normalization = normalization
    const ts = this.#ts
    const {checker, symbol, entry} = exported
    const entrySource = this.#api.analysis.project.sources.find(item => path.resolve(item.source.fileName) === entry.file)?.source
    const hops = entrySource ? (this.#route(checker, entrySource, exported.name, new Set()) ?? ['/* route not found */']) : []
    const declarations = (symbol?.declarations ?? []).toSorted(
      (a, b) => a.getSourceFile().fileName.localeCompare(b.getSourceFile().fileName) || a.pos - b.pos,
    )
    const statements: string[] = []
    const seen = new Set<TypeScript.Node>()
    for (const declaration of declarations) {
      const {file, nodes} = this.#emittedFor(declaration)
      for (const node of nodes) {
        if (seen.has(node)) continue
        seen.add(node)
        statements.push(this.#print(node, file!))
      }
    }
    if (!statements.length) statements.push(`/* no emitted declaration: ${ts.SyntaxKind[declarations[0]?.kind ?? 0]} */`)
    return [...hops, ...statements].join('\n')
  }

  /** The re-export hops from `source` to the module declaring `name`, each printed and narrowed to that one name. */
  #route(
    checker: TypeScript.TypeChecker,
    source: TypeScript.SourceFile | TypeScript.ModuleBlock,
    name: string,
    seen: Set<TypeScript.Node>,
  ): string[] | undefined {
    const ts = this.#ts
    if (seen.has(source)) return undefined
    seen.add(source)
    const statements = source.statements
    // A local declaration or a local `export { local as name }` wins over every star export.
    for (const statement of statements) {
      if (ts.isExportDeclaration(statement) && statement.exportClause && ts.isNamedExports(statement.exportClause)) {
        for (const specifier of statement.exportClause.elements) {
          if (specifier.name.text !== name) continue
          const hop = this.#hop(statement, specifier)
          const imported = (specifier.propertyName ?? specifier.name).text
          if (statement.moduleSpecifier) {
            const rest = this.#follow(checker, statement.moduleSpecifier, imported, seen)
            return [hop, ...(rest ?? [])]
          }
          const via = this.#importOf(statements, imported)
          if (!via) return [hop]
          const rest = via.module ? this.#follow(checker, via.module, via.imported, seen) : []
          return [hop, via.hop, ...(rest ?? [])]
        }
      }
      if (ts.isExportDeclaration(statement) && statement.exportClause && ts.isNamespaceExport(statement.exportClause)) {
        if (statement.exportClause.name.text === name)
          return [this.#printNode(this.#withElidedModule(statement), statement.getSourceFile())]
      }
      if (this.#declares(statement, name)) return []
    }
    for (const statement of statements) {
      if (!ts.isExportDeclaration(statement) || statement.exportClause || !statement.moduleSpecifier) continue
      const target = checker.getSymbolAtLocation(statement.moduleSpecifier)
      if (!target || !checker.getExportsOfModule(target).some(item => item.name === name)) continue
      const rest = this.#follow(checker, statement.moduleSpecifier, name, seen)
      return [this.#printNode(this.#withElidedModule(statement), statement.getSourceFile()), ...(rest ?? [])]
    }
    return undefined
  }

  #follow(
    checker: TypeScript.TypeChecker,
    specifier: TypeScript.Expression,
    name: string,
    seen: Set<TypeScript.Node>,
  ): string[] | undefined {
    const target = checker.getSymbolAtLocation(specifier)
    const declaration = target?.valueDeclaration ?? target?.declarations?.[0]
    if (!declaration) return undefined
    if (this.#ts.isSourceFile(declaration)) return this.#route(checker, declaration, name, seen)
    if (this.#ts.isModuleDeclaration(declaration) && declaration.body && this.#ts.isModuleBlock(declaration.body)) {
      return this.#route(checker, declaration.body, name, seen)
    }
    return undefined
  }

  /** The import bringing `local` into a module, printed and narrowed, with the module and name it imports. */
  #importOf(
    statements: readonly TypeScript.Statement[],
    local: string,
  ): {hop: string; module?: TypeScript.Expression; imported: string} | undefined {
    const ts = this.#ts
    for (const statement of statements) {
      if (!ts.isImportDeclaration(statement) || !statement.importClause) continue
      const clause = statement.importClause
      const elided = ts.factory.createStringLiteral(ELIDED_MODULE)
      const narrowed = (next: TypeScript.ImportClause) =>
        this.#printNode(
          ts.factory.updateImportDeclaration(statement, statement.modifiers, next, elided, statement.attributes),
          statement.getSourceFile(),
        )
      if (clause.name?.text === local) {
        return {
          hop: narrowed(ts.factory.updateImportClause(clause, clause.isTypeOnly, clause.name, undefined)),
          module: statement.moduleSpecifier,
          imported: 'default',
        }
      }
      const bindings = clause.namedBindings
      if (bindings && ts.isNamespaceImport(bindings) && bindings.name.text === local) {
        return {hop: narrowed(ts.factory.updateImportClause(clause, clause.isTypeOnly, undefined, bindings)), imported: local}
      }
      if (bindings && ts.isNamedImports(bindings)) {
        const element = bindings.elements.find(item => item.name.text === local)
        if (element) {
          const only = ts.factory.updateNamedImports(bindings, [element])
          return {
            hop: narrowed(ts.factory.updateImportClause(clause, clause.isTypeOnly, undefined, only)),
            module: statement.moduleSpecifier,
            imported: (element.propertyName ?? element.name).text,
          }
        }
      }
    }
    return undefined
  }

  #hop(statement: TypeScript.ExportDeclaration, specifier: TypeScript.ExportSpecifier): string {
    const ts = this.#ts
    const only = ts.factory.updateNamedExports(statement.exportClause as TypeScript.NamedExports, [specifier])
    return this.#printNode(
      ts.factory.updateExportDeclaration(
        statement,
        statement.modifiers,
        statement.isTypeOnly,
        only,
        statement.moduleSpecifier && ts.factory.createStringLiteral(ELIDED_MODULE),
        statement.attributes,
      ),
      statement.getSourceFile(),
    )
  }

  #withElidedModule(statement: TypeScript.ExportDeclaration): TypeScript.ExportDeclaration {
    const ts = this.#ts
    return ts.factory.updateExportDeclaration(
      statement,
      statement.modifiers,
      statement.isTypeOnly,
      statement.exportClause,
      ts.factory.createStringLiteral(ELIDED_MODULE),
      statement.attributes,
    )
  }

  /** Whether a statement declares and exports `name` itself. */
  #declares(statement: TypeScript.Statement, name: string): boolean {
    const ts = this.#ts
    if (ts.isExportAssignment(statement)) return name === 'default'
    const modifiers = ts.canHaveModifiers(statement) ? ts.getModifiers(statement) : undefined
    if (!modifiers?.some(item => item.kind === ts.SyntaxKind.ExportKeyword)) return false
    if (ts.isVariableStatement(statement)) {
      return statement.declarationList.declarations.some(item => ts.isIdentifier(item.name) && item.name.text === name)
    }
    if (modifiers.some(item => item.kind === ts.SyntaxKind.DefaultKeyword)) return name === 'default'
    const declared = (statement as TypeScript.Statement & {name?: TypeScript.Node}).name
    return declared !== undefined && (ts.isIdentifier(declared) || ts.isStringLiteral(declared)) && declared.text === name
  }

  /** The statements declaration emit writes for one source declaration, found by name in its file's emitted `.d.ts`. */
  #emittedFor(declaration: TypeScript.Declaration): {file?: TypeScript.SourceFile; nodes: TypeScript.Node[]} {
    const ts = this.#ts
    const source = declaration.getSourceFile()
    const emitted = source.isDeclarationFile ? source : this.#emittedFile(source)
    if (!emitted) return {nodes: []}
    // The namespaces around the declaration, outermost first.
    const scopes: string[] = []
    let statement: TypeScript.Node = declaration
    if (ts.isVariableDeclaration(statement)) statement = statement.parent.parent
    for (let cursor = statement.parent; cursor && !ts.isSourceFile(cursor); cursor = cursor.parent) {
      if (ts.isModuleDeclaration(cursor)) scopes.unshift(cursor.name.text)
    }
    const name = this.#nameOf(declaration)
    if (name === undefined) return {nodes: []}
    let statements: readonly TypeScript.Statement[] = emitted.statements
    for (const scope of scopes) {
      const block = statements.find(
        (item): item is TypeScript.ModuleDeclaration => ts.isModuleDeclaration(item) && item.name.text === scope,
      )
      if (!block?.body || !ts.isModuleBlock(block.body)) return {nodes: []}
      statements = block.body.statements
    }
    return {file: emitted, nodes: statements.flatMap(item => this.#matching(item, declaration, name, statements))}
  }

  #nameOf(declaration: TypeScript.Node): string | undefined {
    const ts = this.#ts
    if (ts.isExportAssignment(declaration)) return 'default'
    const own = ts.getNameOfDeclaration(declaration as TypeScript.Declaration)
    if (own && (ts.isIdentifier(own) || ts.isStringLiteral(own))) return own.text
    const modifiers = ts.canHaveModifiers(declaration) ? ts.getModifiers(declaration) : undefined
    return modifiers?.some(item => item.kind === ts.SyntaxKind.DefaultKeyword) ? 'default' : undefined
  }

  /** An emitted statement standing for `declaration`: same kind and name, a variable narrowed to its own declarator. */
  #matching(
    item: TypeScript.Statement,
    declaration: TypeScript.Declaration,
    name: string,
    siblings: readonly TypeScript.Statement[],
  ): TypeScript.Node[] {
    const ts = this.#ts
    if (ts.isVariableDeclaration(declaration)) {
      if (!ts.isVariableStatement(item)) return []
      const own = item.declarationList.declarations.filter(each => ts.isIdentifier(each.name) && each.name.text === name)
      if (!own.length) return []
      if (own.length === item.declarationList.declarations.length) return [item]
      return [ts.factory.updateVariableStatement(item, item.modifiers, ts.factory.updateVariableDeclarationList(item.declarationList, own))]
    }
    if (name === 'default' && ts.isExportAssignment(declaration)) {
      if (!ts.isExportAssignment(item)) return []
      // `export default <expression>` is emitted as `declare const _default: T; export default _default;`.
      const target = ts.isIdentifier(item.expression) ? item.expression.text : undefined
      const helper = siblings.filter(
        each =>
          ts.isVariableStatement(each) && each.declarationList.declarations.some(d => ts.isIdentifier(d.name) && d.name.text === target),
      )
      return [...helper, item]
    }
    if (item.kind !== declaration.kind) return []
    return this.#nameOf(item) === name ? [item] : []
  }

  #emittedFile(source: TypeScript.SourceFile): TypeScript.SourceFile | undefined {
    const key = source.fileName
    if (this.#emitted.has(key)) return this.#emitted.get(key)
    const program = this.#api.analysis.project.programs.find(item => item.getSourceFile(key) === source)
    let text: string | undefined
    if (program) {
      const emitting = this.#emittingFor(program)
      const target = emitting.getSourceFile(key)
      if (target) {
        emitting.emit(
          target,
          (file, data) => {
            if (/\.d\.[cm]?ts$/u.test(file)) text = data
          },
          undefined,
          true,
        )
      }
    }
    const parsed = text === undefined ? undefined : this.#ts.createSourceFile(`${key}.d.ts`, text, this.#ts.ScriptTarget.Latest, true)
    this.#emitted.set(key, parsed)
    return parsed
  }

  /** A twin of `program` that emits declarations, reusing its parsed files: the project may not emit, or emit JavaScript. */
  #emittingFor(program: TypeScript.Program): TypeScript.Program {
    const existing = this.#emitting.get(program)
    if (existing) return existing
    const ts = this.#ts
    const options: TypeScript.CompilerOptions = {
      ...program.getCompilerOptions(),
      declaration: true,
      emitDeclarationOnly: true,
      noEmit: false,
      noEmitOnError: false,
      declarationMap: false,
      sourceMap: false,
      inlineSourceMap: false,
      composite: false,
      incremental: false,
      stripInternal: false,
    }
    delete options.outFile
    delete options.tsBuildInfoFile
    const emitting = ts.createProgram({
      rootNames: program.getRootFileNames(),
      options,
      projectReferences: program.getProjectReferences(),
      host: ts.createCompilerHost(options, true),
      oldProgram: program,
    })
    this.#emitting.set(program, emitting)
    return emitting
  }

  #print(node: TypeScript.Node, file: TypeScript.SourceFile): string {
    return this.#printNode(this.#normalize(node, file), file)
  }

  /** `node` printed; `file` is the one it was parsed from, whose text its literals and names are read from. */
  #printNode(node: TypeScript.Node, file: TypeScript.SourceFile): string {
    return this.#printer.printNode(this.#ts.EmitHint.Unspecified, node, file)
  }

  /** `node` with unions and members in a canonical order, as the normalization asks. */
  #normalize(node: TypeScript.Node, file: TypeScript.SourceFile): TypeScript.Node {
    const ts = this.#ts
    const {unions, members} = this.#normalization
    if (!unions && !members) return node
    const text = (item: TypeScript.Node) => this.#printNode(item, file)
    const byName = <T extends TypeScript.Node>(items: readonly T[]): T[] => {
      const name = (item: T) => {
        const own = ts.getNameOfDeclaration(item as unknown as TypeScript.Declaration)
        return own ? text(own) : ''
      }
      // Stable: overloads of one name keep their order, which overload resolution depends on.
      return items
        .map((item, index) => ({item, index, key: name(item)}))
        .toSorted((a, b) => a.key.localeCompare(b.key) || a.index - b.index)
        .map(each => each.item)
    }
    const visit = (current: TypeScript.Node): TypeScript.Node => {
      const next = ts.visitEachChild(current, visit, undefined)
      if (unions && ts.isUnionTypeNode(next)) {
        return ts.factory.updateUnionTypeNode(
          next,
          ts.factory.createNodeArray(next.types.toSorted((a, b) => text(a).localeCompare(text(b)))),
        )
      }
      if (members && ts.isClassDeclaration(next)) {
        return ts.factory.updateClassDeclaration(
          next,
          next.modifiers,
          next.name,
          next.typeParameters,
          next.heritageClauses,
          byName(next.members),
        )
      }
      if (members && ts.isInterfaceDeclaration(next)) {
        return ts.factory.updateInterfaceDeclaration(
          next,
          next.modifiers,
          next.name,
          next.typeParameters,
          next.heritageClauses,
          byName(next.members),
        )
      }
      if (members && ts.isTypeLiteralNode(next))
        return ts.factory.updateTypeLiteralNode(next, ts.factory.createNodeArray(byName(next.members)))
      return next
    }
    return visit(node)
  }
}
