// The engine's and the default comparator's JavaScript builds (`artifacts/*.factory.js`): binaryen's wasm2js compiles
// each WebAssembly module to an ES module that imports `env` and exports the instance's members, which this turns into
// one function expression, `(function (env) { … return exports })`, that a page without WebAssembly runs as a classic
// script (a page whose policy forbids `eval` can still add script elements), and minifies.
import {spawnSync} from 'node:child_process'
import {readFileSync, writeFileSync, mkdtempSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createRequire} from 'node:module'

const require = createRequire(import.meta.url)
const header = "import * as env from 'env';"
const instance = 'var retasmFunc = asmFunc('
const memorySize = `function __wasm_memory_size() {
  return buffer.byteLength >> 16;
 }`
const memoryGrowth = 'var newBuffer = new ArrayBuffer(newPages << 16);'
// 64 MiB, in pages: the most a growth reserves beyond what the module asked for.
const maxReservedPages = 1024
// One page short of 2 GiB: wasm2js addresses memory with signed integers, so growing past it has to keep failing.
const maxPages = 32767

/**
 * wasm2js's module with a memory that grows into reserved room. WebAssembly's `memory.grow` extends a memory in place,
 * and Rust's allocator calls it for as little as one page, but wasm2js copies the whole memory into a new buffer each
 * time. Reserving as much again as the memory holds makes the copies few; `memory.size` still counts the pages asked for.
 */
function reserveMemory(module) {
  for (const part of [memorySize, memoryGrowth]) {
    if (module.split(part).length !== 2) throw new Error('wasm2js output changed shape: expected its memory size and growth')
  }
  return module
    .replace(
      memorySize,
      `var memoryPages = buffer.byteLength >> 16;
 function __wasm_memory_size() {
  return memoryPages;
 }`,
    )
    .replace(
      memoryGrowth,
      `if (newPages <= buffer.byteLength >> 16) {
    memoryPages = newPages;
    return oldPages;
   }
   var reservedPages = Math.min(newPages + Math.min(oldPages, ${maxReservedPages}), ${maxPages});
   var newBuffer = new ArrayBuffer(Math.max(newPages, reservedPages) << 16);
   memoryPages = newPages;`,
    )
}

/** wasm2js's ES module as a factory expression: its `asmFunc`, called with `env` by the function that wraps it. */
export function factorySource(compiled) {
  const module = reserveMemory(compiled)
  const start = module.indexOf(header)
  const end = module.indexOf(instance)
  if (start < 0 || end < start) throw new Error('wasm2js output changed shape: expected its env import and its asmFunc instance')
  return `(function (env) {\n${module.slice(start + header.length, end)}\nreturn asmFunc({env: env})\n})`
}

/** Compiles `wasm` to a minified factory expression at `out`. */
export async function buildFactory(wasm, out) {
  const directory = mkdtempSync(join(tmpdir(), 'projections-wasm2js-'))
  try {
    const compiled = join(directory, 'module.mjs')
    const features = ['--enable-bulk-memory', '--enable-nontrapping-float-to-int', '--enable-sign-ext', '--enable-mutable-globals']
    const result = spawnSync(process.execPath, [require.resolve('binaryen/bin/wasm2js'), wasm, '-O2', ...features, '-o', compiled], {
      stdio: 'inherit',
    })
    if (result.error) throw result.error
    if (result.status !== 0) throw new Error(`wasm2js failed on ${wasm}`)
    const {transform} = await import('esbuild')
    // A bare expression is dead code to the minifier, so it minifies the factory as a declaration's value.
    const {code} = await transform(`var factory = ${factorySource(readFileSync(compiled, 'utf8'))}`, {minify: true, loader: 'js'})
    const declared = /^var factory=(.*);\n$/su.exec(code)
    if (!declared) throw new Error('esbuild output changed shape: expected one declaration of the factory')
    writeFileSync(out, declared[1])
  } finally {
    rmSync(directory, {recursive: true, force: true})
  }
}
