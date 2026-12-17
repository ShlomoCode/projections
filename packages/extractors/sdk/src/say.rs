//! The shared protocol messages ([`crate::contract::messages`]) with their `{placeholder}`s filled, so this SDK says
//! the same words as the others.

use serde_json::Value;

/// `template` with each `{name}` in `values` replaced by its value.
pub(crate) fn say(template: &str, values: &[(&str, &str)]) -> String {
    values.iter().fold(template.to_owned(), |text, (name, value)| {
        text.replace(&format!("{{{name}}}"), value)
    })
}

/// `value` as JSON, as messages quote it.
pub(crate) fn quoted(value: &Value) -> String {
    value.to_string()
}
