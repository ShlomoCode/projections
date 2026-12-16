//! What a declaration says about itself, read from its entity: its documentation ID, qualified name, signature and
//! attributes, the facts a team's conventions are usually written in.

use crate::constants::{ATTRIBUTE_SUFFIX, PREFIX};
use serde_json::Value;

/// The assembly a declaration or assembly entity is in: `Acme.Payments` for `api:Acme.Payments:T:Acme.Payments.Client`.
pub fn assembly(declaration: &Value) -> Option<&str> {
    let rest = declaration["id"].as_str()?.strip_prefix(PREFIX)?.strip_prefix(':')?;
    Some(rest.split_once(':').map_or(rest, |(assembly, _)| assembly))
}

/// A declaration's C# documentation comment ID: `M:Acme.Payments.Client.Charge(System.Decimal)`. An assembly has none.
pub fn documentation_id(declaration: &Value) -> Option<&str> {
    let rest = declaration["id"].as_str()?.strip_prefix(PREFIX)?.strip_prefix(':')?;
    rest.split_once(':').map(|(_, id)| id)
}

/// A declaration's fully qualified name, without its kind or parameters: `Acme.Payments.Client.Charge` for
/// `M:Acme.Payments.Client.Charge(System.Decimal)`. Its namespace is a prefix of it, so `starts_with("Acme.Internal.")`
/// finds every declaration of that namespace and those nested in it.
pub fn qualified_name(declaration: &Value) -> Option<&str> {
    let (_, name) = documentation_id(declaration)?.split_once(':')?;
    Some(name.split_once('(').map_or(name, |(name, _)| name))
}

/// A declaration's signature as C# writes it: `public decimal Charge(decimal amount)`.
pub fn signature(declaration: &Value) -> Option<&str> {
    declaration["data"]["signature"].as_str()
}

/// A declaration's attributes, each as the compiler writes it: its type's full name, then its arguments, as
/// `System.ComponentModel.EditorBrowsableAttribute(System.ComponentModel.EditorBrowsableState.Never)`.
pub fn attributes(declaration: &Value) -> Vec<&str> {
    declaration["data"]["contract"]["attributes"]
        .as_array()
        .map(|attributes| attributes.iter().filter_map(Value::as_str).collect())
        .unwrap_or_default()
}

/// Whether `attribute`, as the compiler writes it, is the attribute `name`: named as C# lets you name it, with or
/// without its namespace and with or without its `Attribute` suffix. `EditorBrowsable`, `EditorBrowsableAttribute` and
/// `System.ComponentModel.EditorBrowsable` all name `System.ComponentModel.EditorBrowsableAttribute(…)`.
pub fn attribute_named(attribute: &str, name: &str) -> bool {
    let full = attribute.split_once('(').map_or(attribute, |(full, _)| full).trim();
    let (full, name) = (unsuffixed(full), unsuffixed(name.trim()));
    !name.is_empty() && (full == name || full.strip_suffix(name).is_some_and(|namespace| namespace.ends_with('.')))
}

/// `name` without its [`ATTRIBUTE_SUFFIX`], unless it is all there is.
fn unsuffixed(name: &str) -> &str {
    match name.strip_suffix(ATTRIBUTE_SUFFIX) {
        Some(rest) if !rest.is_empty() && !rest.ends_with('.') => rest,
        _ => name,
    }
}

/// The declaration's attribute `name` ([`attribute_named`]) as the compiler writes it, with its arguments, if it has
/// one.
pub fn attribute<'a>(declaration: &'a Value, name: &str) -> Option<&'a str> {
    attributes(declaration).into_iter().find(|attribute| attribute_named(attribute, name))
}

/// Whether the declaration has the attribute `name` ([`attribute_named`]).
pub fn has_attribute(declaration: &Value, name: &str) -> bool {
    attribute(declaration, name).is_some()
}
