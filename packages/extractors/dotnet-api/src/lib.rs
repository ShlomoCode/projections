//! The core of the `dotnet-public-api` built-in, public so a team composes its own API conventions on top of it rather
//! than fork it: the public API of a .NET project, read with Roslyn from a compilation that replays the exact compiler
//! arguments of the project's own build (with trust), source generators included, or imported from a snapshot. Each
//! declaration carries its signature and its contract facts (visibility, modifiers, supertypes, member types,
//! signatures, constant values and attributes).
//!
//! The .NET helper (`projections-extractor-dotnet-support`) compiles the project and writes the declarations; this
//! crate is what a team composes. The built-in is [`defaults`], a composition of named passes over an [`Api`]:
//! [`PASS_DECLARATIONS`] reads the declarations. A team's conventions are passes of its own after it: one can leave
//! declarations out of the API with everything they contain ([`Api::retain`]), from what they say about themselves
//! ([`qualified_name`], [`has_attribute`], [`attribute`]), or annotate them ([`Api::entity`]). [`main`] runs a
//! composition as an extractor.
//!
//! ```no_run
//! use projections_extractor_dotnet_api::{PASS_DECLARATIONS, Pass, defaults, qualified_name};
//!
//! fn main() -> std::process::ExitCode {
//!     // The `Acme.Internal` namespace is public only so the team's own assemblies can share it.
//!     let internal = Pass::new("internal", |api| {
//!         api.retain(|declaration| !qualified_name(declaration).is_some_and(|name| name.starts_with("Acme.Internal.")));
//!         Ok(())
//!     });
//!     projections_extractor_dotnet_api::main(defaults().after(PASS_DECLARATIONS, [internal]))
//! }
//! ```

mod constants;
mod declarations;
mod passes;

pub use constants::{ASSEMBLY, ATTRIBUTE_SUFFIX, CONTAINS, EXTRACTOR, PASS_DECLARATIONS, PREFIX, SCHEMA};
pub use declarations::{assembly, attribute, attribute_named, attributes, documentation_id, has_attribute, qualified_name, signature};
pub use passes::{Pass, Passes, defaults};

use anyhow::{Result, ensure};
use projections_extractor_dotnet_support::Contract;
use projections_extractor_sdk::{Context, extraction};
use serde_json::{Map, Value};
use std::collections::BTreeSet;
use std::process::ExitCode;

/// What the helper reads for the built-in: its public API, which [`Api::extraction`] checks.
const CONTRACT: Contract = Contract {
    id: EXTRACTOR,
    schema: SCHEMA,
    composition: false,
    validate: |_| Ok(()),
};

/// Whether a definition with `inputs` builds the project, so requires `--trust`: unless it imports a snapshot.
pub fn requires_trust(inputs: &Value) -> bool {
    projections_extractor_dotnet_support::requires_trust(inputs)
}

/// What passes share: the revision they read, and the declarations, relationships and rest of the extraction they
/// draw.
pub struct Api<'c> {
    /// The extractor's context: the revision's files and the definition's inputs.
    pub cx: &'c Context,
    /// The assemblies and declarations, by [`PASS_DECLARATIONS`]: each with its `id`, `kind`, `label`, and
    /// `data.signature` and `data.contract`. A declaration an extension adds needs a signature too.
    pub entities: Vec<Value>,
    /// The [`CONTAINS`] relationships from an assembly to its types and from a type to its members, by
    /// [`PASS_DECLARATIONS`].
    pub relationships: Vec<Value>,
    /// The rest of the extraction: its protocol version, schema and metadata (the project, `ecosystem: "dotnet"`, and
    /// any limitations), by [`PASS_DECLARATIONS`].
    pub document: Map<String, Value>,
}

impl<'c> Api<'c> {
    /// What passes start from for the revision `cx` examines: an empty API.
    pub fn new(cx: &'c Context) -> Self {
        let (_, _, document) = split(extraction(SCHEMA, vec![], vec![], None));
        Api {
            cx,
            entities: vec![],
            relationships: vec![],
            document,
        }
    }

    /// The declarations pass: the project's public API as the helper compiles it (with trust), `inputs.snapshot` as
    /// it was exported, or none for a revision without either.
    pub fn read_declarations(&mut self) -> Result<()> {
        let value = projections_extractor_dotnet_support::collect(self.cx, &CONTRACT)?;
        (self.entities, self.relationships, self.document) = split(value);
        Ok(())
    }

    /// Keeps the declarations `keep` accepts, and drops every other one with all it contains (a type's members and
    /// nested types, an assembly's types) and the relationships to and from them.
    pub fn retain(&mut self, keep: impl Fn(&Value) -> bool) {
        let mut dropped: BTreeSet<String> = self
            .entities
            .iter()
            .filter(|entity| !keep(entity))
            .filter_map(|entity| entity["id"].as_str().map(str::to_owned))
            .collect();
        loop {
            let contained: Vec<String> = self
                .relationships
                .iter()
                .filter(|relationship| relationship["kind"] == CONTAINS)
                .filter(|relationship| relationship["from"].as_str().is_some_and(|from| dropped.contains(from)))
                .filter_map(|relationship| relationship["to"].as_str().map(str::to_owned))
                .filter(|to| !dropped.contains(to))
                .collect();
            if contained.is_empty() {
                break;
            }
            dropped.extend(contained);
        }
        let kept = |id: &Value| id.as_str().is_none_or(|id| !dropped.contains(id));
        self.entities.retain(|entity| kept(&entity["id"]));
        self.relationships
            .retain(|relationship| kept(&relationship["from"]) && kept(&relationship["to"]));
    }

    /// The entity with `id`, to change.
    pub fn entity(&mut self, id: &str) -> Option<&mut Value> {
        self.entities.iter_mut().find(|entity| entity["id"] == id)
    }

    /// The metadata of the extraction, to change: an extension's own facts go under a key of its own.
    pub fn metadata(&mut self) -> &mut Value {
        self.document.entry("metadata").or_insert_with(|| Value::Object(Map::new()))
    }

    /// The extraction: every declaration, each with its signature, and the relationships between them.
    pub fn extraction(self) -> Result<Value> {
        ensure!(
            self.entities.iter().all(|entity| entity["data"]["signature"].is_string()),
            "Every .NET API node must have `data.signature`"
        );
        let mut document = self.document;
        document.insert("entities".to_owned(), Value::Array(self.entities));
        document.insert("relationships".to_owned(), Value::Array(self.relationships));
        Ok(Value::Object(document))
    }
}

/// An extraction's entities, relationships and the rest of it.
fn split(value: Value) -> (Vec<Value>, Vec<Value>, Map<String, Value>) {
    let mut document = match value {
        Value::Object(document) => document,
        _ => Map::new(),
    };
    let mut take = |key: &str| match document.remove(key) {
        Some(Value::Array(items)) => items,
        _ => vec![],
    };
    let (entities, relationships) = (take("entities"), take("relationships"));
    (entities, relationships, document)
}

/// The extraction `passes` build from the revision `cx` examines.
pub fn extract(cx: &Context, passes: Passes) -> Result<Value> {
    let mut api = Api::new(cx);
    for pass in &passes.0 {
        pass.run(&mut api)?;
    }
    api.extraction()
}

/// Runs `passes` as an extractor process: reads the request on stdin and writes the extraction on stdout (see
/// [`projections_extractor_sdk::main`]). The built-in is `main(defaults())`.
pub fn main(passes: Passes) -> ExitCode {
    projections_extractor_sdk::main(EXTRACTOR, |cx| extract(cx, passes))
}

#[cfg(test)]
mod tests;
