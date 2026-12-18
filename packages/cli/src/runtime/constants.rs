//! Sizes and names the runtime's failure reporting uses.

/// The most characters a failed process's reason keeps in the run's log line that names it: a reason is one line
/// someone reads.
pub(super) const MAX_REASON_CHARS: usize = 1000;

/// The most characters of an extractor's summary a shared diagnostic keeps: bounded apart from its first error's
/// location and code and the reference to the run's log, which are always kept whole after it.
pub(super) const MAX_SHARED_SUMMARY_CHARS: usize = 500;

/// How many characters of a shared diagnostic's start [`super::shortened`] keeps when it cuts one: enough to say what
/// failed; the rest of what fits is its end, which holds the envelope's first error and where the run's log is.
pub(super) const SHORTENED_START_CHARS: usize = 100;

/// The most bytes of a failed process's stderr the run's log repeats (its start and end when it is longer), as the
/// CLI's own error report keeps.
pub(super) const LOGGED_STDERR_BYTES: usize = 64 * 1024;

/// The variable GitHub Actions sets to `true` in every job, where a line of a step's output can be a workflow command.
pub(super) const GITHUB_ACTIONS: &str = "GITHUB_ACTIONS";
