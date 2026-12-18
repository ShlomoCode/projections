using System.Text.Json;
using System.Text.Json.Nodes;
using GitHubNext.Projections.Extractor;
using GitHubNext.Projections.Extractors.Dotnet;

namespace GitHubNext.Projections.Extractors.EfCore;

/// <summary>
/// The <c>efcore-schema</c> built-in, decomposed: the passes that draw an application's relational model from the
/// <c>efcore.</c> facts the .NET helper gathers, and <see cref="Defaults"/>, which compose them as the built-in does.
/// A team's convention is a pass of its own, added with <see cref="Passes{TState}.Before"/> or
/// <see cref="Passes{TState}.After"/>, or one of these replaced or left out.
/// </summary>
public static class EfCoreSchema
{
    /// <summary>The built-in's ID.</summary>
    public const string Id = "efcore-schema";

    /// <summary>The domain schema it draws.</summary>
    public const string Schema = "database/v0";

    /// <summary>The name of the pass that draws each table.</summary>
    public const string TablesPass = "tables";

    /// <summary>The name of the pass that draws each column, contained by its table.</summary>
    public const string ColumnsPass = "columns";

    /// <summary>The name of the pass that draws each primary and unique key, and the columns it covers.</summary>
    public const string KeysPass = "keys";

    /// <summary>The name of the pass that draws each index, and the columns it covers.</summary>
    public const string IndexesPass = "indexes";

    /// <summary>The name of the pass that draws each check constraint.</summary>
    public const string CheckConstraintsPass = "check-constraints";

    /// <summary>The name of the pass that draws each foreign key, a relation between two tables.</summary>
    public const string ForeignKeysPass = "foreign-keys";

    /// <summary>The name of the pass that reports what the extraction doesn't represent.</summary>
    public const string LimitationsPass = "limitations";

    /// <summary>What the extraction reads from, and so doesn't represent, in its metadata's limitations.</summary>
    public const string Limitation =
        "Relational IModel, not a live database inspection; views, sequences and provider-specific annotations are not represented.";

    /// <summary>The ID namespaces of the built-in's own items: an extension draws in a namespace of its own.</summary>
    public static IReadOnlyList<string> Reserved { get; } = ["table", "edge"];

    /// <summary>Draws each <c>efcore.table</c>: labelled <c>schema.name</c>, or its name without a schema.</summary>
    public static Pass<SchemaComposition> Tables { get; } = new(TablesPass, composition =>
    {
        foreach (var table in composition.Facts.OfKind<EfCoreTable>())
        {
            composition.Add(table.Id!, "table", table.Schema is null ? table.Name : $"{table.Schema}.{table.Name}", new JsonObject
            {
                ["name"] = table.Name,
                ["schema"] = table.Schema,
                ["comment"] = table.Comment,
            });
        }
    });

    /// <summary>Draws each <c>efcore.column</c>, and its table's <c>contains</c> link to it.</summary>
    public static Pass<SchemaComposition> Columns { get; } = new(ColumnsPass, composition =>
    {
        foreach (var column in composition.Facts.OfKind<EfCoreColumn>())
        {
            composition.Add(column.Id!, "column", column.Name, new JsonObject
            {
                // EF Core's store type is already the database's own type name.
                ["type"] = column.StoreType,
                ["databaseType"] = column.StoreType,
                ["nullable"] = column.Nullable,
                ["maxLength"] = column.MaxLength,
                ["precision"] = column.Precision,
                ["scale"] = column.Scale,
                ["unicode"] = column.Unicode,
                ["fixedLength"] = column.FixedLength,
                ["defaultValue"] = column.DefaultValue,
                ["defaultValueSql"] = column.DefaultValueSql,
                ["computedColumnSql"] = column.ComputedColumnSql,
                ["stored"] = column.Stored,
                ["collation"] = column.Collation,
                ["comment"] = column.Comment,
                ["valueGeneration"] = SchemaComposition.Strings(column.ValueGeneration),
            });
            composition.Link("contains", column.Table, column.Id!);
        }
    });

    /// <summary>
    /// Draws each <c>efcore.key</c>, a <c>primary-key</c> or <c>unique-key</c>, with its table's <c>constraint</c> link
    /// to it and its <c>key-column</c> links to the columns it covers.
    /// </summary>
    public static Pass<SchemaComposition> Keys { get; } = new(KeysPass, composition =>
    {
        foreach (var key in composition.Facts.OfKind<EfCoreKey>())
        {
            composition.Add(key.Id!, key.Primary ? "primary-key" : "unique-key", key.Name, new JsonObject
            {
                ["columns"] = SchemaComposition.Strings(key.Columns),
            });
            composition.Link("constraint", key.Table, key.Id!);
            foreach (var column in key.Columns)
            {
                composition.Link("key-column", key.Id!, ColumnId(key.Table, column));
            }
        }
    });

    /// <summary>
    /// Draws each <c>efcore.index</c>, with its table's <c>index</c> link to it and its <c>index-column</c> links to the
    /// columns it covers.
    /// </summary>
    public static Pass<SchemaComposition> Indexes { get; } = new(IndexesPass, composition =>
    {
        foreach (var index in composition.Facts.OfKind<EfCoreIndex>())
        {
            composition.Add(index.Id!, "index", index.Name, new JsonObject
            {
                ["columns"] = SchemaComposition.Strings(index.Columns),
                ["unique"] = index.Unique,
                ["filter"] = index.Filter,
                ["descending"] = index.Descending is { } descending ? new JsonArray([.. descending.Select(each => JsonValue.Create(each))]) : null,
            });
            composition.Link("index", index.Table, index.Id!);
            foreach (var column in index.Columns)
            {
                composition.Link("index-column", index.Id!, ColumnId(index.Table, column));
            }
        }
    });

    /// <summary>Draws each <c>efcore.check-constraint</c>, with its table's <c>constraint</c> link to it.</summary>
    public static Pass<SchemaComposition> CheckConstraints { get; } = new(CheckConstraintsPass, composition =>
    {
        foreach (var check in composition.Facts.OfKind<EfCoreCheckConstraint>())
        {
            composition.Add(check.Id!, "check-constraint", check.Name, new JsonObject { ["sql"] = check.Sql });
            composition.Link("constraint", check.Table, check.Id!);
        }
    });

    /// <summary>Draws each <c>efcore.foreign-key</c>: a <c>relation</c> from its table to the table it refers to.</summary>
    public static Pass<SchemaComposition> ForeignKeys { get; } = new(ForeignKeysPass, composition =>
    {
        foreach (var foreignKey in composition.Facts.OfKind<EfCoreForeignKey>())
        {
            composition.Graph.Connect(new Relationship
            {
                Id = foreignKey.Id!,
                Kind = "relation",
                From = foreignKey.Table,
                To = foreignKey.PrincipalTable,
                Data = new JsonObject
                {
                    ["columns"] = SchemaComposition.Strings(foreignKey.Columns),
                    ["principalColumns"] = SchemaComposition.Strings(foreignKey.PrincipalColumns),
                    ["onDelete"] = foreignKey.OnDelete,
                    ["name"] = foreignKey.Name,
                },
                Confidence = Confidence.Authoritative,
            });
        }
    });

    /// <summary>Reports <see cref="Limitation"/>.</summary>
    public static Pass<SchemaComposition> Limitations { get; } = new(LimitationsPass, composition => composition.Limitations.Add(Limitation));

    /// <summary>The built-in's passes, in its order: what <c>efcore-schema</c> draws.</summary>
    public static Passes<SchemaComposition> Defaults { get; } =
        new(Tables, Columns, Keys, Indexes, CheckConstraints, ForeignKeys, Limitations);

    /// <summary>
    /// Runs the built-in as an extractor process, with <paramref name="passes"/> (by default <see cref="Defaults"/>):
    /// <c>return EfCoreSchema.Main(EfCoreSchema.Defaults.After(EfCoreSchema.KeysPass, conventions));</c>. It builds the
    /// project the definition names with the repository's own <c>dotnet</c>, runs the prebuilt helper on it in its own
    /// process, reads the facts the helper gathers, runs the passes over them and writes the extraction.
    /// </summary>
    /// <param name="passes">The passes to run; <see cref="Defaults"/> when null.</param>
    /// <returns>The process's exit code.</returns>
    public static int Main(Passes<SchemaComposition>? passes = null) =>
        global::GitHubNext.Projections.Extractor.Extractor.Main(request => Extract(request, passes));

    /// <summary>
    /// The extraction of the request's definition, as <see cref="Main"/> writes it: a snapshot or a revision without
    /// what the inputs name as it is, else what <paramref name="passes"/> draw from the facts the helper gathers.
    /// </summary>
    /// <param name="request">The extractor request.</param>
    /// <param name="passes">The passes to run; <see cref="Defaults"/> when null.</param>
    public static Extraction Extract(Request request, Passes<SchemaComposition>? passes = null)
    {
        ArgumentNullException.ThrowIfNull(request);
        var (helper, installed) = DotnetHelper.Locate();
        var read = DotnetHelper.Read(request, Contract, helper, facts: true, installed);
        if (read.Kind == HelperReadKind.Extraction)
        {
            return read.Value.Deserialize<Extraction>()!;
        }

        var extraction = Draw(Facts.Read(read.Value!.ToJsonString(), EfCoreFacts.Kinds), passes);
        Validate(JsonSerializer.SerializeToNode(extraction)!.AsObject());
        return extraction;
    }

    /// <summary>What the built-in reads from the helper, and the check its extraction passes.</summary>
    private static readonly HelperContract Contract = new(Id, Schema, Composition: true, Validate);

    /// <summary>Every column must have <c>data.type</c>, its store type.</summary>
    private static void Validate(JsonObject extraction)
    {
        foreach (var node in extraction["entities"]?.AsArray() ?? [])
        {
            var column = node?["kind"] is JsonValue kind && kind.GetValueKind() == JsonValueKind.String && kind.GetValue<string>() == "column";
            var typed = node?["data"]?["type"] is JsonValue type && type.GetValueKind() == JsonValueKind.String;
            if (column && !typed)
            {
                throw new InvalidOperationException("Every EF Core column must have data.type");
            }
        }
    }

    /// <summary>The extraction <paramref name="passes"/> (by default <see cref="Defaults"/>) draw from <paramref name="facts"/>.</summary>
    /// <param name="facts">The facts the helper gathered, read with <see cref="EfCoreFacts.Kinds"/>.</param>
    /// <param name="passes">The passes to run; <see cref="Defaults"/> when null.</param>
    public static Extraction Draw(Facts facts, Passes<SchemaComposition>? passes = null)
    {
        var composition = new SchemaComposition(facts);
        (passes ?? Defaults).Run(composition);
        return composition.ToExtraction();
    }

    /// <summary>The ID of the column <paramref name="name"/> of the table <paramref name="table"/>: as <c>efcore.column</c> facts name it.</summary>
    /// <param name="table">The table's ID.</param>
    /// <param name="name">The column's name.</param>
    public static string ColumnId(string table, string name) => $"{table}:column:{JsonSerializer.Serialize(name)}";

    /// <summary>
    /// The ID of a structural link: <c>edge:</c>, its kind and both ends as JSON, escaped as <see cref="JsonSerializer"/>
    /// escapes by default, as the helper's IDs are.
    /// </summary>
    /// <param name="kind">What the link is.</param>
    /// <param name="from">The ID of the entity it starts at.</param>
    /// <param name="to">The ID of the entity it ends at.</param>
    public static string LinkId(string kind, string from, string to) => $"edge:{kind}:{JsonSerializer.Serialize(new[] { from, to })}";
}
