using System.Diagnostics.CodeAnalysis;
using System.Reflection;
using System.Text.Json.Nodes;
using GitHubNext.Projections.Extractors.DotnetServices;
using GitHubNext.Projections.Extractors.EfCore;
using GitHubNext.Projections.Extractors.PublicApi;

#pragma warning disable PROJECTIONS0001 // Every .NET kind is experimental until its library's Defaults read it.

namespace GitHubNext.Projections.Extractor.Tests;

public class LibraryFactsTests
{
    private static string Document(string facts) => $$"""{"factsVersion": 0, "gatherer": {"name": "dotnet-helper", "version": "0.8.0"}, "facts": [{{facts}}]}""";

    private const string Services = """
        {"kind": "di.registration", "id": "registration:0", "index": 0, "service": "Fixture:Fixture.IGreeter", "lifetime": "Scoped",
         "keyed": false, "key": "unkeyed", "binding": "type", "implementation": "Fixture:Fixture.Greeter"},
        {"kind": "di.type", "id": "Fixture:Fixture.Greeter", "label": "Fixture.Greeter", "name": "Greeter", "namespace": "Fixture",
         "assembly": "Fixture", "openGeneric": false, "baseTypes": [], "interfaces": ["Fixture:Fixture.IGreeter"],
         "attributes": [{"type": "Larkspur:Larkspur.Composition.LarkspurModuleAttribute",
                         "arguments": [{"type": "System.Private.CoreLib:System.String", "value": "billing"}],
                         "named": {"Lifetime": {"type": "Larkspur:Larkspur.Lifetime", "value": "Scoped"}}}],
         "constructors": [[{"name": "clock", "position": 0, "optional": false, "key": "unkeyed", "type": "Fixture:Fixture.IClock", "collection": false}]]},
        {"kind": "source.location", "of": "Fixture:Fixture.Greeter", "path": "src/Greeter.cs", "line": 3}
        """;

    [Fact]
    public void ServiceFactsAreTypedWithTheirAttributesAsTypedConstants()
    {
        var facts = Facts.Read(Document(Services), DotnetServicesFacts.Kinds);

        var registration = Assert.Single(facts.OfKind<DiRegistration>());
        var greeter = facts.ById<DiType>(registration.Implementation!)!;
        var module = Assert.Single(greeter.Attributes);
        Assert.Equal(("System.Private.CoreLib:System.String", "billing"), (module.Arguments[0].Type, module.Arguments[0].Value!.GetValue<string>()));
        Assert.Equal("Larkspur:Larkspur.Lifetime", module.Named["Lifetime"].Type);
        Assert.Equal("Fixture:Fixture.IClock", greeter.Constructors![0][0].Type);
        Assert.Single(facts.OfKind<SourceLocation>());
    }

    [Fact]
    public void EachLibraryKeepsTheKindsOfAnotherAsTheyWereRead()
    {
        var facts = Facts.Read(Document(Services), EfCoreFacts.Kinds);

        Assert.Equal(2, facts.OfType<UnknownFact>().Count());
        Assert.True(JsonNode.DeepEquals(JsonNode.Parse(Document(Services))!["facts"], new JsonArray([.. facts.Write()])));
    }

    [Fact]
    public void TheRelationalAndEntityModelsAreLinkedById()
    {
        var facts = Facts.Read(Document("""
            {"kind": "efcore.table", "id": "table:[null,\"orders\"]", "name": "orders"},
            {"kind": "efcore.column", "id": "table:[null,\"orders\"]:column:\"Id\"", "table": "table:[null,\"orders\"]", "name": "Id",
             "storeType": "INTEGER", "nullable": false, "valueGeneration": ["OnAdd"]},
            {"kind": "efcore.entity", "id": "entity:Shop.Order", "clrType": "Shop.Order", "name": "Shop.Order", "tables": ["table:[null,\"orders\"]"]},
            {"kind": "efcore.property", "id": "property:[\"Shop.Order\",\"Id\"]", "entity": "entity:Shop.Order", "name": "Id", "clrType": "System.Int32",
             "columns": ["table:[null,\"orders\"]:column:\"Id\""]}
            """), EfCoreFacts.Kinds);

        var property = Assert.Single(facts.OfKind<EfCoreProperty>());
        var column = facts.ById<EfCoreColumn>(Assert.Single(property.Columns))!;
        Assert.Equal("orders", facts.ById<EfCoreTable>(column.Table)!.Name);
        Assert.Equal("Shop.Order", facts.ById<EfCoreEntity>(property.Entity)!.ClrType);
    }

    [Fact]
    public void ASymbolsContractIsKeptAsTheDrawnItemsDataHoldsIt()
    {
        var facts = Facts.Read(Document("""
            {"kind": "api.assembly", "id": "api:Fixture", "name": "Fixture"},
            {"kind": "api.symbol", "id": "api:Fixture:T:Fixture.Greeter", "symbol": "type", "name": "Greeter", "parent": "api:Fixture",
             "signature": "public class Fixture.Greeter", "contract": {"declaration": "class", "term": "Fixture.Greeter", "visibility": "public", "native": {"x": [1]}}}
            """), PublicApiFacts.Kinds);

        Assert.Equal([1], Assert.Single(facts.OfKind<ApiSymbol>()).Contract["native"]!["x"]!.AsArray().Select(item => item!.GetValue<int>()));
    }

    [Fact]
    public void AKindsConstraintsAreChecked()
    {
        var error = Assert.Throws<FormatException>(() => Facts.Read(
            Document("""{"kind": "efcore.table", "id": "table:x", "name": ""}"""), EfCoreFacts.Kinds));

        Assert.Equal("Fact 0, a efcore.table, isn't one: its name must have at least 1 characters, not 0", error.Message);
    }

    [Theory]
    [InlineData(typeof(DiRegistration))]
    [InlineData(typeof(EfCoreEntity))]
    [InlineData(typeof(ApiSymbol))]
    public void EveryDotnetKindIsExperimentalUntilItsLibrarysDefaultsReadIt(Type kind) =>
        Assert.NotNull(kind.GetCustomAttribute<ExperimentalAttribute>());
}
