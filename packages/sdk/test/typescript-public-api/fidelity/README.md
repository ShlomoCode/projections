# Public API fidelity: move 1 prototype (not for merge)

A prototype for
[public API fidelity](../../../../../docs/design/proposals/public-api-fidelity.md),
move 1 ("fail visible") for `typescript-public-api`. `declaration.ts` is a stage
composed after `typescript-public-api/members`, as a team's extension would be:
it records each drawn export's declaration as TypeScript's declaration emit
prints it. `harness.ts` extracts before and after trees and reports the residue:
exports whose declaration text changed while no structured field on them or
their members did.

```sh
E='{"entrypoints":{".":"src/index.ts"}}'
node harness.ts pair repros/1451/before repros/1451/after "$E"
node harness.ts show repros/1453/before "$E"
FIDELITY_SCRATCH=$PWD/../../../../../.fidelity-scratch \
  node harness.ts history <git checkout> 20 src '{"tsconfig":"tsconfig.build.json"}'
```

`repros/` holds the reproductions from issues 1451, 1452 and 1453, and a control
whose changes (formatting, comments, member order, a file move) must stay
silent. Build `packages/sdk` first (`tools build packages/sdk`).
