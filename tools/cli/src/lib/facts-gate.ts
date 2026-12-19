// The facts compatibility gate's plan: every fact kind stable in the last release changes only additively
// (tools/scripts/check-facts-compatibility.mjs, docs/contracts/facts.md).
import type {Affected} from './affected.ts'
import type {GateContext, Plan} from './gates.ts'
import {npm} from './typed-gates.ts'

/** Whether a change reaches the gate: a published schema (the schemas workspace) or the gate's own files. */
const touchesFacts = (affected: Affected) =>
  affected.changed.includes('packages/schemas') || affected.unowned.some(path => path.startsWith('tools/scripts/check-facts-compatibility'))

/** `npm run check:facts`, unless the change reaches neither a schema nor the gate. */
export function factsPlan(context: GateContext): Plan {
  if (context.affected && !touchesFacts(context.affected)) return {skip: 'no facts schema or the gate changed'}
  return {commands: [npm('run', '--silent', 'check:facts')]}
}
