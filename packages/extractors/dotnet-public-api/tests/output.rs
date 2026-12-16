//! dotnet-public-api's output, pinned: the extraction (or failure) and the diagnostics it writes for each fixture and
//! input, byte for byte, so a change to how it is built can prove its output unchanged. The build and the helper's
//! compilation, which run the real .NET SDK, are the native suite's.

use projections_extractor_dotnet_public_api::collect;
use projections_extractor_sdk::{Context, canonical, repository_files, testing};
use serde_json::{Value, json};
use std::fs;
use std::path::{Path, PathBuf};

fn definition(inputs: Value) -> Value {
    json!({"id": "api", "extractor": "dotnet-public-api", "renderer": "api", "inputs": inputs})
}

/// Compares `actual` with the file at `path`, byte for byte, or writes it there with `PROJECTIONS_UPDATE_GOLDEN=1`.
fn golden(path: &Path, actual: &str) {
    if std::env::var("PROJECTIONS_UPDATE_GOLDEN").as_deref() == Ok("1") {
        fs::write(path, actual).unwrap();
        return;
    }
    let expected =
        fs::read_to_string(path).unwrap_or_else(|error| panic!("{}: {error}; set PROJECTIONS_UPDATE_GOLDEN=1 to write it", path.display()));
    assert!(
        expected == actual,
        "{} differs from the output; set PROJECTIONS_UPDATE_GOLDEN=1 to accept:\n{actual}",
        path.display()
    );
}

/// Pins what collecting with `cx` writes: the extraction as `<name>.json` (or the failure as `<name>.txt`), and its
/// diagnostics as `<name>.diagnostics.txt` when it has any, with the scratch directory `root` written `<root>`.
fn check(name: &str, cx: &Context, root: &Path) {
    let goldens = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/goldens");
    fs::create_dir_all(&goldens).unwrap();
    let scrub = |text: String| text.replace(&root.to_string_lossy().into_owned(), "<root>");
    match testing::extract(cx, collect) {
        Ok(extraction) => golden(
            &goldens.join(format!("{name}.json")),
            &scrub(format!("{}\n", serde_json::to_string_pretty(&extraction).unwrap())),
        ),
        Err(error) => golden(&goldens.join(format!("{name}.txt")), &scrub(format!("{error:#}\n"))),
    }
    let diagnostics = scrub(cx.diagnostics());
    let file = goldens.join(format!("{name}.diagnostics.txt"));
    if !diagnostics.is_empty() || file.exists() {
        golden(&file, &diagnostics);
    }
}

/// A scratch directory, canonical as the context reads it.
fn scratch() -> (tempfile::TempDir, PathBuf) {
    let directory = tempfile::tempdir().unwrap();
    let root = canonical(directory.path()).unwrap();
    (directory, root)
}

/// An untrusted context importing `snapshot` (as `api.json`) from `root`.
fn snapshot(root: &Path, snapshot: &Value) -> Context {
    fs::write(root.join("api.json"), serde_json::to_string(snapshot).unwrap()).unwrap();
    testing::context(root, definition(json!({"snapshot": "api.json"}))).with_files(repository_files(root).unwrap())
}

fn fixture() -> Value {
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/api.json");
    serde_json::from_str(&fs::read_to_string(path).unwrap()).unwrap()
}

#[test]
fn imports_a_snapshot() {
    let (_directory, root) = scratch();
    check("snapshot", &snapshot(&root, &fixture()), &root);
    let mut described = fixture();
    described["metadata"] = json!({"ecosystem": "dotnet", "project": "src/Fixture/Fixture.csproj"});
    check("snapshot-metadata", &snapshot(&root, &described), &root);
    let cx = testing::context(&root, definition(json!({"snapshot": "missing.json"}))).with_files(vec![]);
    check("absent-snapshot", &cx, &root);
}

#[test]
fn refuses_a_snapshot_it_cant_read() {
    let (_directory, root) = scratch();
    let mut unsigned = fixture();
    unsigned["entities"][1]["data"] = json!({});
    check("unsigned", &snapshot(&root, &unsigned), &root);
    let mut graph = fixture();
    graph["schema"] = json!("graph/v0");
    check("other-schema", &snapshot(&root, &graph), &root);
    let mut kindless = fixture();
    kindless["relationships"][0].as_object_mut().unwrap().remove("kind");
    check("kindless", &snapshot(&root, &kindless), &root);
}

#[test]
fn checks_its_inputs_before_building() {
    let (_directory, root) = scratch();
    fs::write(root.join("App.csproj"), "<Project Sdk=\"Microsoft.NET.Sdk\" />\n").unwrap();
    let files = vec!["App.csproj".to_owned()];
    let untrusted = testing::context(&root, definition(json!({"project": "App.csproj"}))).with_files(files.clone());
    check("untrusted", &untrusted, &root);
    let unnamed = testing::trusted(&root, definition(json!({}))).with_files(files.clone());
    check("no-project", &unnamed, &root);
    let absent = testing::trusted(&root, definition(json!({"project": "src/Gone/Gone.csproj"}))).with_files(files.clone());
    check("absent-project", &absent, &root);
    let outside = testing::trusted(&root, definition(json!({"project": "App.csproj", "dotnet": "../dotnet"}))).with_files(files);
    check("outside-dotnet", &outside, &root);
}
