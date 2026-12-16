//! The names, kinds and prefixes the built-in writes, which an extension's own items stay apart from.

/// The built-in's name, which [`crate::main`] reports its failures under, and which the helper reads for.
pub const EXTRACTOR: &str = "dotnet-public-api";

/// The schema of its extraction.
pub const SCHEMA: &str = "api/v0";

/// Compiles the project with its own build's compiler arguments and reads its public declarations, or imports
/// `inputs.snapshot`.
pub const PASS_DECLARATIONS: &str = "declarations";

/// The ID prefix of everything the built-in draws: an assembly is `api:<assembly>`, and a declaration
/// `api:<assembly>:<documentation ID>`, its C# documentation comment ID (`T:Acme.Payments.Client`,
/// `M:Acme.Payments.Client.Charge(System.Decimal)`).
pub const PREFIX: &str = "api";

/// The entity kind of an assembly, beside the declarations' `type`, `method`, `property`, `field` and `event`.
pub const ASSEMBLY: &str = "assembly";

/// The relationship kind from an assembly to its types, and from a type to its members and nested types.
pub const CONTAINS: &str = "contains";

/// The suffix C# lets an attribute's name leave out: `[EditorBrowsable]` is `EditorBrowsableAttribute`.
pub const ATTRIBUTE_SUFFIX: &str = "Attribute";
