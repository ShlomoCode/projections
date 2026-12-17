//! Sizes and names the runtime's failure reporting uses.

/// The most characters a failed process's reason keeps in a diagnostic or in the run's log line that names it: a
/// reason is one line someone reads.
pub(super) const MAX_REASON_CHARS: usize = 1000;

/// The most bytes of a failed process's stderr the run's log repeats (its start and end when it is longer), as the
/// CLI's own error report keeps.
pub(super) const LOGGED_STDERR_BYTES: usize = 64 * 1024;

/// The variable GitHub Actions sets to `true` in every job, where a line of a step's output can be a workflow command.
pub(super) const GITHUB_ACTIONS: &str = "GITHUB_ACTIONS";
