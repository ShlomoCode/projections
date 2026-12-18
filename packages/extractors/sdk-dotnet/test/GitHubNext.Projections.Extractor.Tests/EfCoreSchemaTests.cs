using System.Text.Json;
using System.Text.Json.Nodes;
using GitHubNext.Projections.Extractor.Testing;
using GitHubNext.Projections.Extractors.EfCore;

namespace GitHubNext.Projections.Extractor.Tests;

public class EfCoreSchemaTests
{
    private const string Customers = "table:[null,\"customers\"]";
    private const string Orders = "table:[\"sales\",\"orders\"]";

    /// <summary>Two tables, each kind of relational fact once, as the helper gathers them.</summary>
    private static readonly string Gathered = $$"""
        {"factsVersion": 0, "gatherer": {"name": "dotnet-helper", "version": "test"}, "facts": [
          {"kind": "efcore.table", "id": {{Json(Customers)}}, "name": "customers"},
          {"kind": "efcore.table", "id": {{Json(Orders)}}, "name": "orders", "schema": "sales", "comment": "Placed orders"},
          {"kind": "efcore.column", "id": {{Json(Customers + ":column:\"Id\"")}}, "table": {{Json(Customers)}}, "name": "Id",
           "storeType": "INTEGER", "nullable": false, "valueGeneration": ["OnAdd"]},
          {"kind": "efcore.column", "id": {{Json(Orders + ":column:\"Id\"")}}, "table": {{Json(Orders)}}, "name": "Id",
           "storeType": "INTEGER", "nullable": false, "valueGeneration": ["OnAdd"]},
          {"kind": "efcore.column", "id": {{Json(Orders + ":column:\"CustomerId\"")}}, "table": {{Json(Orders)}}, "name": "CustomerId",
           "storeType": "INTEGER", "nullable": false, "valueGeneration": ["Never"]},
          {"kind": "efcore.column", "id": {{Json(Orders + ":column:\"Total\"")}}, "table": {{Json(Orders)}}, "name": "Total",
           "storeType": "decimal(18,2)", "nullable": true, "precision": 18, "scale": 2, "defaultValue": "0", "comment": "",
           "valueGeneration": ["Never"]},
          {"kind": "efcore.key", "id": {{Json(Customers + ":key:\"PK_customers\"")}}, "table": {{Json(Customers)}}, "name": "PK_customers",
           "primary": true, "columns": ["Id"]},
          {"kind": "efcore.key", "id": {{Json(Orders + ":key:\"PK_orders\"")}}, "table": {{Json(Orders)}}, "name": "PK_orders",
           "primary": true, "columns": ["Id"]},
          {"kind": "efcore.index", "id": {{Json(Orders + ":index:\"IX_orders_CustomerId_Total\"")}}, "table": {{Json(Orders)}},
           "name": "IX_orders_CustomerId_Total", "columns": ["CustomerId", "Total"], "unique": false, "descending": [false, true]},
          {"kind": "efcore.check-constraint", "id": {{Json(Orders + ":check:\"CK_orders_total\"")}}, "table": {{Json(Orders)}},
           "name": "CK_orders_total", "sql": "Total >= 0"},
          {"kind": "efcore.foreign-key", "id": {{Json(Orders + ":foreign-key:\"FK_orders_customers_CustomerId\"")}}, "table": {{Json(Orders)}},
           "name": "FK_orders_customers_CustomerId", "principalTable": {{Json(Customers)}}, "columns": ["CustomerId"],
           "principalColumns": ["Id"], "onDelete": "Cascade"}
        ]}
        """;

    private static string Json(string text) => JsonSerializer.Serialize(text);

    private static Facts Read() => Facts.Read(Gathered, EfCoreFacts.Kinds);

    private static JsonObject Item(Extraction extraction, string id) =>
        JsonSerializer.SerializeToNode<object>(
            (object?)extraction.Entities.SingleOrDefault(entity => entity.Id == id)
            ?? extraction.Relationships.Single(relationship => relationship.Id == id))!.AsObject();

    [Fact]
    public void TheDefaultsDrawTheRelationalModelAsTheHelperDoes()
    {
        var extraction = EfCoreSchema.Draw(Read());

        Assert.Equal("database/v0", extraction.Schema);
        Assert.Equal(
            [Orders, Orders + ":check:\"CK_orders_total\"", Orders + ":column:\"CustomerId\"", Orders + ":column:\"Id\"",
             Orders + ":column:\"Total\"", Orders + ":index:\"IX_orders_CustomerId_Total\"", Orders + ":key:\"PK_orders\"",
             Customers, Customers + ":column:\"Id\"", Customers + ":key:\"PK_customers\""],
            extraction.Entities.Select(entity => entity.Id));
        Assert.Equal(13, extraction.Relationships.Count);
        Assert.True(JsonNode.DeepEquals(
            JsonNode.Parse("""
                {"id": "table:[\"sales\",\"orders\"]", "kind": "table", "label": "sales.orders",
                 "data": {"name": "orders", "schema": "sales", "comment": "Placed orders"}, "evidence": [], "confidence": "authoritative"}
                """),
            Item(extraction, Orders)));
        Assert.True(JsonNode.DeepEquals(
            JsonNode.Parse("""
                {"id": "table:[\"sales\",\"orders\"]:column:\"Total\"", "kind": "column", "label": "Total",
                 "data": {"type": "decimal(18,2)", "databaseType": "decimal(18,2)", "nullable": true, "maxLength": null,
                          "precision": 18, "scale": 2, "unicode": null, "fixedLength": null, "defaultValue": "0",
                          "defaultValueSql": null, "computedColumnSql": null, "stored": null, "collation": null, "comment": "",
                          "valueGeneration": ["Never"]},
                 "evidence": [], "confidence": "authoritative"}
                """),
            Item(extraction, Orders + ":column:\"Total\"")));
        Assert.True(JsonNode.DeepEquals(
            JsonNode.Parse("""{"columns": ["CustomerId", "Total"], "unique": false, "filter": null, "descending": [false, true]}"""),
            Item(extraction, Orders + ":index:\"IX_orders_CustomerId_Total\"")["data"]));
        Assert.True(JsonNode.DeepEquals(
            JsonNode.Parse("""
                {"id": "table:[\"sales\",\"orders\"]:foreign-key:\"FK_orders_customers_CustomerId\"", "kind": "relation",
                 "from": "table:[\"sales\",\"orders\"]", "to": "table:[null,\"customers\"]",
                 "data": {"columns": ["CustomerId"], "principalColumns": ["Id"], "onDelete": "Cascade", "name": "FK_orders_customers_CustomerId"},
                 "confidence": "authoritative"}
                """),
            Item(extraction, Orders + ":foreign-key:\"FK_orders_customers_CustomerId\"")));
        Assert.Equal("unique-key", EfCoreSchema.Draw(Facts.Read(Gathered.Replace("\"primary\": true", "\"primary\": false", StringComparison.Ordinal), EfCoreFacts.Kinds))
            .Entities.Single(entity => entity.Id == Customers + ":key:\"PK_customers\"").Kind);
        Assert.Equal(
            """["Relational IModel, not a live database inspection; views, sequences and provider-specific annotations are not represented."]""",
            extraction.Metadata!["limitations"]!.ToJsonString());
    }

    [Fact]
    public void ALinkIsNamedByItsKindAndEndsAsTheHelperEscapesThem()
    {
        var extraction = EfCoreSchema.Draw(Read());
        var contains = Item(extraction, """edge:contains:["table:[\u0022sales\u0022,\u0022orders\u0022]","table:[\u0022sales\u0022,\u0022orders\u0022]:column:\u0022Total\u0022"]""");

        Assert.Equal("contains", (string)contains["kind"]!);
        Assert.True(JsonNode.DeepEquals(new JsonObject(), contains["data"]));
        Assert.Equal(
            """edge:key-column:["table:[\u0022sales\u0022,\u0022orders\u0022]:key:\u0022PK_orders\u0022","table:[\u0022sales\u0022,\u0022orders\u0022]:column:\u0022Id\u0022"]""",
            EfCoreSchema.LinkId("key-column", Orders + ":key:\"PK_orders\"", Orders + ":column:\"Id\""));
    }

    /// <summary>
    /// A house convention, the README's Extending example: every table needs a primary key, and one without it is drawn
    /// as a finding in the convention's own namespace, linked to its table, while the built-in's items stay as they were.
    /// </summary>
    [Fact]
    public void AConventionComposesOnTheDefaultsAndKeepsTheBuiltInsItems()
    {
        var conventions = new ExtensionNamespace("conventions", EfCoreSchema.Reserved);
        var keyed = new Pass<SchemaComposition>("tables-have-primary-keys", composition =>
        {
            var keyedTables = composition.Facts.OfKind<EfCoreKey>().Where(key => key.Primary).Select(key => key.Table).ToHashSet(StringComparer.Ordinal);
            foreach (var table in composition.Facts.OfKind<EfCoreTable>().Where(table => !keyedTables.Contains(table.Id!)))
            {
                var finding = composition.Graph.Draw(new Entity
                {
                    Id = conventions.Id($"no-primary-key:{table.Name}"),
                    Kind = "finding",
                    Label = $"{table.Name} has no primary key",
                });
                composition.Graph.Connect("flags", finding, table.Id!);
            }
        });
        var document = JsonNode.Parse(Gathered)!;
        var facts = document["facts"]!.AsArray();
        facts.Remove(facts.Single(fact => (string?)fact!["id"] == Customers + ":key:\"PK_customers\""));
        var unkeyed = document.ToJsonString();
        var passes = EfCoreSchema.Defaults.After(EfCoreSchema.KeysPass, keyed);

        var composition = Preservation.Compose(
            () => EfCoreSchema.Draw(Facts.Read(unkeyed, EfCoreFacts.Kinds)),
            () => EfCoreSchema.Draw(Facts.Read(unkeyed, EfCoreFacts.Kinds), passes));

        Assert.Equal(["conventions:no-primary-key:customers", "flags:conventions:no-primary-key:customers->table:[null,\"customers\"]"], composition.Added);
    }
}
