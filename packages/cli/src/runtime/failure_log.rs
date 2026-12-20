//! A failed extraction's whole error, outside CI: a file of the CLI's own in the per-user cache's `logs/`, which the
//! failure names as where the whole error is (`.decisions/0034`). In CI, the run's log holds it.

use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
    time::SystemTime,
};

use serde_json::Value;

use super::constants::{
    CI, ERROR_LOG_VARIABLE, GITHUB_ACTIONS, HOME_VARIABLES, KEPT_LOGS, LOG_NAME_ATTEMPTS, LOG_RETENTION, LOGS_DIRECTORY, NOT_CI,
    NOTHING_ON_STDERR,
};

/// Whether the CLI runs in CI, as `variable` says: in a GitHub Actions job ([`GITHUB_ACTIONS`], or the variables the
/// run's log is linked with, [`super::shared::run_log`]), or with [`CI`] set to anything but a value that says it isn't.
pub(super) fn in_ci(variable: impl Fn(&str) -> Option<String>) -> bool {
    let actions = variable(GITHUB_ACTIONS).is_some_and(|value| value == "true");
    let ci = variable(CI).is_some_and(|value| !NOT_CI.contains(&value.trim().to_ascii_lowercase().as_str()));
    actions || ci || super::shared::run_log(&variable).is_some()
}

/// The cache's directory of logs under `base`, private to its owner, with old logs removed ([`prune`]); `None` when it
/// can't be made.
pub(super) fn logs(base: &Path) -> Option<PathBuf> {
    let directory = base.join(LOGS_DIRECTORY);
    crate::cache::private_directory(&directory).ok()?;
    prune(&directory, SystemTime::now());
    Some(directory)
}

/// Removes the logs in `directory` older than [`LOG_RETENTION`] at `now`, and all but the latest [`KEPT_LOGS`] less one,
/// for the log about to be made.
fn prune(directory: &Path, now: SystemTime) {
    let Ok(entries) = fs::read_dir(directory) else {
        return;
    };
    let mut logs: Vec<(SystemTime, PathBuf)> = entries
        .flatten()
        .filter(|entry| entry.path().extension().is_some_and(|extension| extension == "log"))
        .filter_map(|entry| Some((entry.metadata().ok()?.modified().ok()?, entry.path())))
        .collect();
    logs.sort();
    let excess = logs.len().saturating_sub(KEPT_LOGS - 1);
    for (index, (modified, path)) in logs.iter().enumerate() {
        let expired = now.duration_since(*modified).is_ok_and(|age| age > LOG_RETENTION);
        if index < excess || expired {
            let _ = fs::remove_file(path);
        }
    }
}

/// A new, empty file for the whole error of an extraction of `definition` by `extractor` (a built-in's ID, or a custom
/// extractor's program), in the logs under `base` ([`logs`]): named by when it started, the projection and the
/// extractor (`2026-12-20T10-49-59Z-api-typescript-public-api.log`), readable and writable only by its owner. Made
/// before the extractor runs, so what a built-in cuts from a tool's output can name it ([`ERROR_LOG_VARIABLE`]). `None`
/// in CI, whose run's log holds the whole error, or when the cache can't hold it: the failure then names the run's log.
fn create(base: Option<PathBuf>, definition: &Value, extractor: &str) -> Option<PathBuf> {
    if in_ci(|name| std::env::var(name).ok()) {
        return None;
    }
    create_in(&logs(&base?)?, definition, extractor)
}

/// The log [`create`] made for a run, removed when the run ends unless [`Pending::record`] wrote its failure there.
pub(super) struct Pending(Option<PathBuf>);

impl Pending {
    /// [`create`]'s log for a run of `definition`'s extractor, `argv`, pending the run's end.
    pub(super) fn create(base: Option<PathBuf>, definition: &Value, argv: &[String]) -> Self {
        Self(create(base, definition, &extractor_name(definition, argv)))
    }

    /// Tells a built-in extractor (not `custom`) where the log is, in its `environment`, when it may be told
    /// ([`variable`]).
    pub(super) fn tell(&self, custom: bool, environment: &mut std::collections::BTreeMap<String, String>) {
        if let Some((name, value)) = self.0.as_deref().filter(|_| !custom).and_then(variable) {
            environment.insert(name, value);
        }
    }

    /// `error`, the run's, with its whole error written to the log ([`record`]), kept, for an extraction of `id`.
    pub(super) fn record(&mut self, id: &str, error: anyhow::Error) -> anyhow::Error {
        match self.0.take() {
            Some(log) => record(&log, id, error),
            None => error,
        }
    }
}

impl Drop for Pending {
    fn drop(&mut self) {
        if let Some(log) = self.0.take() {
            discard(&log);
        }
    }
}

/// What names `definition`'s extractor in the file of a failure's whole error: a built-in's ID, else the file name of
/// the program its command runs (`argv`'s first, `node` or `python3`), never the path it runs from.
fn extractor_name(definition: &Value, argv: &[String]) -> String {
    if let Some(builtin) = definition["extractor"].as_str() {
        return builtin.to_owned();
    }
    argv.first()
        .and_then(|program| Path::new(program).file_name())
        .map_or_else(|| "extractor".to_owned(), |name| name.to_string_lossy().into_owned())
}

/// [`create`] in the logs directory `directory`.
fn create_in(directory: &Path, definition: &Value, extractor: &str) -> Option<PathBuf> {
    let started = super::utc_now().replace(':', "-");
    let id = named(definition["id"].as_str().unwrap_or("extraction"));
    let stem = format!("{started}-{id}-{}", named(extractor));
    (1..=LOG_NAME_ATTEMPTS).find_map(|attempt| {
        let path = match attempt {
            1 => directory.join(format!("{stem}.log")),
            _ => directory.join(format!("{stem}-{attempt}.log")),
        };
        private_file(&path).ok().map(|_| path)
    })
}

/// `text` as part of a file name: its letters, digits, `-` and `.`, with `_` for anything else.
fn named(text: &str) -> String {
    text.chars()
        .map(|character| {
            if character.is_ascii_alphanumeric() || matches!(character, '-' | '.') {
                character
            } else {
                '_'
            }
        })
        .collect()
}

/// A new file at `path`, never one that is there, readable and writable only by its owner.
fn private_file(path: &Path) -> std::io::Result<fs::File> {
    let mut options = fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    options.open(path)
}

/// `error` with its failed extractor's whole error written to `log`, made by [`create`], which its failure then names:
/// how the run's log says the failure ([`super::detail`]), then all the extractor wrote to stderr as the runner kept it,
/// with the credentials of its URLs removed, as the run's log has them. When the error is no extractor's failure, `log`
/// is removed; when it can't be written, too, and the failure names the run's log, as it does without a file.
fn record(log: &Path, id: &str, mut error: anyhow::Error) -> anyhow::Error {
    let text = match error.downcast_ref::<super::ProcessFailure>() {
        Some(failure) => logged(id, &error, failure),
        None => {
            discard(log);
            return error;
        }
    };
    let written = fs::OpenOptions::new()
        .write(true)
        .truncate(true)
        .open(log)
        .and_then(|mut file| file.write_all(text.as_bytes()));
    match (written, error.downcast_mut::<super::ProcessFailure>()) {
        (Ok(()), Some(failure)) => failure.log = Some(log.to_path_buf()),
        _ => discard(log),
    }
    error
}

/// What [`record`] writes of `error`, `failure`'s, an extraction of `id`.
fn logged(id: &str, error: &anyhow::Error, failure: &super::ProcessFailure) -> String {
    let stderr = projections_extractor_sdk::redaction::without_credentials(&failure.stderr()).into_owned();
    let stderr = if stderr.trim().is_empty() {
        NOTHING_ON_STDERR.to_owned()
    } else {
        stderr
    };
    format!("projections: {id} failed: {}\n\n{}\n", super::detail(error), stderr.trim_end())
}

/// Removes the file of the whole error of the failed extractor in `error`, when it has one: for a failure that is never
/// shown.
pub(super) fn forget(error: &anyhow::Error) {
    if let Some(log) = error
        .chain()
        .filter_map(|cause| cause.downcast_ref::<super::ProcessFailure>())
        .find_map(|failure| failure.log.as_deref())
    {
        discard(log);
    }
}

/// Removes `log`, made by [`create`] for an extraction that didn't fail.
fn discard(log: &Path) {
    let _ = fs::remove_file(log);
}

/// `path` as a failure names it: from `~` under the home directory (`~/Library/Caches/projections/logs/….log`), else
/// whole.
pub(super) fn shown(path: &Path) -> String {
    shown_from(path, home().as_deref())
}

/// [`shown`], with `home` the home directory.
fn shown_from(path: &Path, home: Option<&Path>) -> String {
    match home.and_then(|home| path.strip_prefix(home).ok()) {
        Some(rest) => format!("~{}{}", std::path::MAIN_SEPARATOR, rest.display()),
        None => path.display().to_string(),
    }
}

/// The home directory: the first of [`HOME_VARIABLES`] set to an absolute path.
fn home() -> Option<PathBuf> {
    HOME_VARIABLES
        .iter()
        .filter_map(std::env::var_os)
        .map(PathBuf::from)
        .find(|path| path.is_absolute())
}

/// What a built-in extractor is told of `log` ([`ERROR_LOG_VARIABLE`]): its path as a failure names it, when that is
/// under the home directory and so the same for every user of the machine (`.decisions/0032`).
fn variable(log: &Path) -> Option<(String, String)> {
    let shown = shown(log);
    shown.starts_with('~').then(|| (ERROR_LOG_VARIABLE.to_owned(), shown))
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    fn variables<'a>(set: &'a [(&'a str, &'a str)]) -> impl Fn(&str) -> Option<String> + 'a {
        move |name| set.iter().find(|(key, _)| *key == name).map(|(_, value)| (*value).to_owned())
    }

    #[test]
    fn ci_is_told_by_its_variables() {
        assert!(!super::in_ci(variables(&[])));
        assert!(super::in_ci(variables(&[("GITHUB_ACTIONS", "true")])));
        assert!(super::in_ci(variables(&[("CI", "true")])));
        assert!(super::in_ci(variables(&[("CI", "1")])));
        for not in ["", "0", "false", "FALSE"] {
            assert!(!super::in_ci(variables(&[("CI", not)])), "{not}");
        }
        let linked = [
            ("GITHUB_SERVER_URL", "https://github.com"),
            ("GITHUB_REPOSITORY", "example/shop"),
            ("GITHUB_RUN_ID", "4242"),
        ];
        assert!(super::in_ci(variables(&linked)));
    }

    #[test]
    fn a_failed_extraction_s_whole_error_is_a_private_file_named_by_when_what_and_by_what() {
        let base = tempfile::tempdir().unwrap();
        let directory = super::logs(base.path()).unwrap();
        let definition = json!({"id": "api/v1"});
        let log = super::create_in(&directory, &definition, "typescript-public-api").unwrap();
        let name = log.file_name().unwrap().to_string_lossy().into_owned();
        assert!(name.ends_with("Z-api_v1-typescript-public-api.log"), "{name}");
        assert!(name.starts_with("20") && !name.contains(':'), "{name}");
        // Another in the same second is a file of its own.
        let again = super::create_in(&directory, &definition, "typescript-public-api").unwrap();
        assert_ne!(again, log);
        assert!(again.to_string_lossy().ends_with("-2.log"), "{}", again.display());
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(std::fs::metadata(&log).unwrap().permissions().mode() & 0o777, 0o600);
            assert_eq!(std::fs::metadata(&directory).unwrap().permissions().mode() & 0o777, 0o700);
        }
        // The whole stderr, without the credentials of its URLs, after how the run's log says the failure.
        let marker = "pj-canary-failure-log";
        let lines: String = (0..60).map(|line| format!("line {line}\n")).collect();
        let failure = super::super::ProcessFailure::exited(
            "projections exited with 1",
            &format!("{lines}from https://user:{marker}@db.example.test/x\n"),
            false,
        );
        let error = super::record(&log, "api/v1", anyhow::Error::from(failure));
        let written = std::fs::read_to_string(&log).unwrap();
        assert!(written.starts_with("projections: api/v1 failed: "), "{written}");
        assert!(written.contains("line 0\n") && written.contains("line 59\n"), "{written}");
        assert!(
            written.contains("from https://db.example.test/x") && !written.contains(marker),
            "{written}"
        );
        let failure = error.downcast_ref::<super::super::ProcessFailure>().unwrap();
        assert_eq!(failure.log.as_deref(), Some(log.as_path()));
        // The CLI's own report names it too, and still says how to run the extractor yourself.
        let report = crate::diagnostics::report(&error);
        let pointer = format!(". The whole error is in {}", super::shown(&log));
        assert!(report["message"].as_str().unwrap().ends_with(&pointer), "{report}");
        assert!(report["hint"].as_str().unwrap().contains("Run it yourself"), "{report}");
        // An extractor that wrote nothing to stderr has a log that says so.
        let quiet = super::record(
            &again,
            "api/v1",
            anyhow::Error::from(super::super::ProcessFailure::exited("projections exited with 1", "", false)),
        );
        assert!(
            std::fs::read_to_string(&again)
                .unwrap()
                .ends_with("\n\nThe extractor wrote nothing to stderr.\n")
        );
        assert!(quiet.downcast_ref::<super::super::ProcessFailure>().unwrap().log.is_some());
    }

    #[test]
    fn a_log_that_can_t_be_written_leaves_the_failure_naming_the_run_s_log() {
        let base = tempfile::tempdir().unwrap();
        let missing = base.path().join("gone").join("x.log");
        let failure = super::super::ProcessFailure::exited("projections exited with 1", "boom\n", false);
        let error = super::record(&missing, "api", anyhow::Error::from(failure));
        let failure = error.downcast_ref::<super::super::ProcessFailure>().unwrap();
        assert_eq!(failure.log, None);
        assert_eq!(
            super::super::shared::shared_reason_in(failure, None),
            "projections exited with 1. It didn't report why. An extractor that reports its failure with a summary (an SDK's `fail`) is named here by it. The whole error is in the run's log."
        );
        // A failure that isn't an extractor's removes the file made for it.
        let directory = super::logs(base.path()).unwrap();
        let log = super::create_in(&directory, &json!({"id": "api"}), "node").unwrap();
        let _ = super::record(&log, "api", anyhow::anyhow!("not a process"));
        assert!(!log.exists());
    }

    #[test]
    fn the_logs_keep_the_latest_and_none_past_their_retention() {
        let base = tempfile::tempdir().unwrap();
        let directory = base.path().join("logs");
        std::fs::create_dir(&directory).unwrap();
        let now = std::time::SystemTime::now();
        let made = |name: &str, age: std::time::Duration| {
            let path = directory.join(name);
            let file = std::fs::File::create(&path).unwrap();
            file.set_modified(now - age).unwrap();
            path
        };
        let hour = std::time::Duration::from_secs(3600);
        let recent: Vec<_> = (0..super::KEPT_LOGS + 3)
            .map(|index| made(&format!("recent-{index:02}.log"), hour * (index as u32 + 1)))
            .collect();
        let old = made("old.log", super::LOG_RETENTION + hour);
        let other = made("notes.txt", super::LOG_RETENTION + hour);
        super::prune(&directory, now);
        assert!(!old.exists() && other.exists());
        // The latest, less one for the log about to be made.
        let kept: Vec<_> = recent.iter().filter(|path| path.exists()).collect();
        assert_eq!(kept.len(), super::KEPT_LOGS - 1);
        assert!(recent[0].exists() && !recent[super::KEPT_LOGS - 1].exists());
    }

    #[test]
    fn a_log_under_the_home_directory_is_named_from_tilde_and_only_then_told_to_a_built_in() {
        let home = std::env::temp_dir().join("home");
        let log = ["Library", "Caches", "projections", "logs", "x.log"]
            .iter()
            .fold(home.clone(), |path, part| path.join(part));
        let separator = std::path::MAIN_SEPARATOR;
        assert_eq!(
            super::shown_from(&log, Some(&home)),
            format!("~{separator}Library{separator}Caches{separator}projections{separator}logs{separator}x.log")
        );
        let elsewhere = std::env::temp_dir().join("elsewhere.log");
        assert_eq!(super::shown_from(&elsewhere, Some(&home)), elsewhere.display().to_string());
        assert_eq!(super::shown_from(&log, None), log.display().to_string());
        // A built-in is told of a log only from `~`, and a custom extractor never. Never dropped, so nothing is removed.
        let pending = |path: std::path::PathBuf| std::mem::ManuallyDrop::new(super::Pending(Some(path)));
        let mut environment = std::collections::BTreeMap::new();
        pending(elsewhere.clone()).tell(false, &mut environment);
        assert!(environment.is_empty());
        if let Some(home) = super::home() {
            let under = home.join("x.log");
            pending(under.clone()).tell(true, &mut environment);
            assert!(environment.is_empty());
            pending(under).tell(false, &mut environment);
            assert_eq!(environment[super::ERROR_LOG_VARIABLE], format!("~{separator}x.log"));
        }
    }
}
