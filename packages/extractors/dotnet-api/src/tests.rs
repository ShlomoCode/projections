use super::*;
use serde_json::json;

#[test]
fn an_attribute_is_named_as_csharp_lets_you_name_it() {
    let written = "System.ComponentModel.EditorBrowsableAttribute(System.ComponentModel.EditorBrowsableState.Never)";
    for name in [
        "EditorBrowsable",
        "EditorBrowsableAttribute",
        "System.ComponentModel.EditorBrowsable",
        "System.ComponentModel.EditorBrowsableAttribute",
    ] {
        assert!(attribute_named(written, name), "{name}");
    }
    for name in ["Browsable", "ComponentModel.Editor", "", "Attribute"] {
        assert!(!attribute_named(written, name), "{name}");
    }
    // An attribute named `Attribute…` keeps its name.
    assert!(attribute_named("Acme.AttributeAttribute", "Attribute"));
    assert!(attribute_named("System.ObsoleteAttribute", "Obsolete"));
}

#[test]
fn a_declaration_says_where_it_is_and_what_it_carries() {
    let declaration = json!({
        "id": "api:Acme.Payments:M:Acme.Payments.Client.Charge(System.Decimal)",
        "data": {
            "signature": "public decimal Charge(decimal amount)",
            "contract": {"attributes": ["System.ObsoleteAttribute(\"Use Pay\")"]}
        }
    });
    assert_eq!(assembly(&declaration), Some("Acme.Payments"));
    assert_eq!(documentation_id(&declaration), Some("M:Acme.Payments.Client.Charge(System.Decimal)"));
    assert_eq!(qualified_name(&declaration), Some("Acme.Payments.Client.Charge"));
    assert_eq!(signature(&declaration), Some("public decimal Charge(decimal amount)"));
    assert_eq!(attribute(&declaration, "Obsolete"), Some("System.ObsoleteAttribute(\"Use Pay\")"));
    assert!(!has_attribute(&declaration, "EditorBrowsable"));
    let assembly_entity = json!({"id": "api:Acme.Payments"});
    assert_eq!(assembly(&assembly_entity), Some("Acme.Payments"));
    assert_eq!(documentation_id(&assembly_entity), None);
    assert_eq!(qualified_name(&assembly_entity), None);
}
