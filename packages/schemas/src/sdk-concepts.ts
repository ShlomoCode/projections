// The concept table of the extractor SDK contract (sdk.ts): each concept every SDK shares, and each SDK's names for
// it, which tools/sdkgen writes into docs/contracts/extractors.md and extractor-sdks.test.mjs checks the SDKs declare.
import type {SdkConcept} from './sdk.js'

/** No generated-value helpers in the Python module yet. */
const notYet = {gap: 'not yet: the module has no generated-value helpers'}
const notYetShort = {gap: 'not yet'}
const scriptEntry = {gap: 'a script reads `request` and calls `result()`'}
const scriptFail = {gap: '`fail()` writes it and exits'}

/** Each shared concept and each SDK's names for it. */
export const sdkConcepts: readonly SdkConcept[] = [
  {
    concept: 'Read the request',
    cells: {typescript: ['readRequest()', 'request'], python: ['read_request()', 'request'], rust: ['Context::read'], go: ['ReadRequest']},
  },
  {
    concept: "The project's directory",
    cells: {typescript: ['Request.root'], python: ['Request.root'], rust: ['Context::root'], go: ['Request.Root']},
  },
  {
    concept: "The repository's root",
    cells: {
      typescript: ['Request.repositoryRoot'],
      python: ['Request.repository_root'],
      rust: ['Context::repository_root'],
      go: ['Request.RepositoryRoot'],
    },
  },
  {
    concept: 'The project',
    cells: {typescript: ['Request.project'], python: ['Request.project'], rust: ['Context::project'], go: ['Request.Project']},
  },
  {
    concept: "The revision's files",
    cells: {typescript: ['Request.files()'], python: ['Request.files()'], rust: ['Context::files'], go: ['Request.Files']},
  },
  {
    concept: 'The definition',
    cells: {typescript: ['Request.definition'], python: ['Request.definition'], rust: ['Context::definition'], go: ['Request.Definition']},
  },
  {
    concept: 'Its inputs',
    cells: {typescript: ['Request.inputs'], python: ['Request.inputs'], rust: ['input'], go: ['Request.Inputs', 'Request.DecodeInputs']},
  },
  {
    concept: 'Installed dependencies',
    cells: {typescript: ['Request.checkout'], python: ['Request.checkout'], rust: ['Context::checkout'], go: ['Request.Checkout']},
  },
  {
    concept: "The extractor's cache",
    cells: {
      typescript: ['Request.cacheDirectory'],
      python: ['Request.cache_directory'],
      rust: ['Context::cache_directory'],
      go: ['Request.CacheDirectory'],
    },
  },
  {
    concept: 'Trust',
    cells: {typescript: ['Request.trusted'], python: ['Request.trusted'], rust: ['Context::trusted'], go: ['Request.Trusted']},
  },
  {
    concept: 'Upstream extractions',
    cells: {typescript: ['Request.upstream'], python: ['Request.upstream'], rust: ['Context::upstream'], go: ['Request.Upstream']},
  },
  {
    concept: 'A subject anchor, a path',
    cells: {
      typescript: ['Request.subjectExists()'],
      python: ['Request.subject_exists()'],
      rust: ['Context::subject_exists'],
      go: ['Request.SubjectExists'],
    },
  },
  {
    concept: 'A subject anchor, a glob',
    cells: {
      typescript: ['Request.subjectMatches()'],
      python: ['Request.subject_matches()'],
      rust: ['Context::subject_matches'],
      go: ['Request.SubjectMatches'],
    },
  },
  {
    concept: "Report the subject's presence",
    cells: {typescript: ['extraction()'], python: ['extraction()'], rust: ['Context::finish'], go: ['Request.Finish']},
  },
  {
    concept: 'The extraction, checked and sorted',
    cells: {
      typescript: ['extraction()'],
      python: ['extraction()'],
      rust: ['extraction', 'normalize_extraction'],
      go: ['Extraction', 'Normalize'],
    },
  },
  {
    concept: 'Write it, once',
    cells: {typescript: ['result()'], python: ['result()'], rust: ['main'], go: ['Result', 'Write']},
  },
  {
    concept: 'Run the extractor process',
    cells: {typescript: scriptEntry, python: scriptEntry, rust: ['main', 'serve'], go: ['Main']},
  },
  {concept: "The protocol's version", constants: ['protocolVersion']},
  {concept: 'The default schema', constants: ['defaultSchema']},
  {
    concept: "A generated value's basis",
    cells: {typescript: ['basis()'], python: notYet, rust: ['Basis'], go: ['NewBasis']},
  },
  {
    concept: 'Its digest',
    cells: {typescript: ['basisDigest()'], python: notYetShort, rust: ['basis_digest'], go: ['BasisDigest']},
  },
  {
    concept: 'The generation store',
    cells: {typescript: ['generations()'], python: notYetShort, rust: ['Context::generations'], go: ['LoadGenerations']},
  },
  {
    concept: 'Reuse or generate a value',
    cells: {typescript: ['Generations.generate'], python: notYetShort, rust: ['Generations::generate'], go: ['Generate']},
  },
  {
    concept: 'Canonical JSON',
    cells: {typescript: ['canonicalJson()'], python: ['canonical_json()'], rust: ['canonical_json'], go: ['CanonicalJSON']},
  },
  {concept: 'The basis limits', constants: ['maxBasisParts', 'maxBasisPartBytes'], gaps: {python: 'not yet'}},
  {
    concept: 'Compose passes',
    cells: {typescript: ['Passes'], python: notYetShort, rust: ['passes::Passes'], go: ['passes.Passes']},
  },
  {
    concept: "Check an extension preserves the built-in's items",
    cells: {typescript: ['compose()'], python: notYetShort, rust: ['testing::compose'], go: ['passes.Preserve']},
  },
  {
    concept: 'Report a warning',
    cells: {typescript: ['warn()'], python: ['warn()'], rust: ['Context::warn'], go: ['Request.Warn']},
  },
  {
    concept: 'A located message',
    cells: {
      typescript: ['Diagnostic'],
      python: {gap: 'a dict with its fields, or a string for a message alone'},
      rust: ['Diagnostic'],
      go: ['Diagnostic'],
    },
  },
  {concept: 'The most warnings kept', constants: ['maxWarnings']},
  {
    concept: 'Report a failure',
    cells: {typescript: ['fail()'], python: ['fail()'], rust: ['fail'], go: ['Fail']},
  },
  {
    concept: 'The failure, as an error',
    cells: {typescript: scriptFail, python: scriptFail, rust: ['Failed'], go: ['Failed']},
  },
  {
    concept: "Estimate tokens, with the definition's estimator",
    cells: {
      typescript: ['Request.estimateTokens()'],
      python: ['Request.estimate_tokens()'],
      rust: ['Context::estimate_tokens'],
      go: ['Request.EstimateTokens'],
    },
  },
  {
    concept: 'Estimate tokens, with a named estimator',
    cells: {typescript: ['estimateTokens()'], python: ['estimate_tokens()'], rust: ['estimate_tokens'], go: ['EstimateTokens']},
  },
  {
    concept: 'The token estimator versions',
    cells: {typescript: ['TOKEN_ESTIMATORS'], python: ['TOKEN_ESTIMATORS'], rust: ['token_estimators'], go: ['TokenEstimators']},
  },
]
