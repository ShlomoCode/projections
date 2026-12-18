# GitHubNext.Projections.Extractors.EfCore

The library of the `efcore-schema` built-in: an application's EF Core relational
model, drawn as a `database/v0` extraction from the
[facts](../../../../docs/contracts/facts.md) the .NET helper gathers from the
application's own EF Core (`efcore.table`, `efcore.column`, `efcore.key`,
`efcore.index`, `efcore.check-constraint` and `efcore.foreign-key`, typed in
`EfCoreFacts`).

`EfCoreSchema.Defaults` are the built-in's passes, in its order: `tables`,
`columns`, `keys`, `indexes`, `check-constraints`, `foreign-keys` and
`limitations`. Each reads the facts and draws into the composition's `Graph`;
`EfCoreSchema.Draw(facts, passes)` runs them and returns the extraction.
`EfCoreSchema.Main(passes)` is the whole extractor: it builds the project the
definition names with the repository's own `dotnet`, runs the prebuilt .NET
helper in its own process to gather the facts, runs the passes and writes the
extraction. The built-in is `EfCoreSchema.Main()` with `Defaults`
([`cmd/efcore-schema`](../cmd/efcore-schema/Program.cs)).

## Extending

A house convention is a pass of its own, composed on top of `Defaults`. This one
says every table needs a primary key, and draws a finding, in a namespace of its
own, for each table without one:

```csharp
using GitHubNext.Projections.Extractor;
using GitHubNext.Projections.Extractors.EfCore;

var conventions = new ExtensionNamespace("conventions", EfCoreSchema.Reserved);
var keyed = new Pass<SchemaComposition>("tables-have-primary-keys", composition =>
{
    var keyedTables = composition.Facts.OfKind<EfCoreKey>()
        .Where(key => key.Primary)
        .Select(key => key.Table)
        .ToHashSet(StringComparer.Ordinal);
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

return EfCoreSchema.Main(EfCoreSchema.Defaults.After(EfCoreSchema.KeysPass, keyed));
```

Built ahead of extraction by a prepare step, the program runs as a custom
extractor with the repository's .NET 10
(`"command": ["dotnet", "tools/Shop.Projections/bin/Release/net10.0/Shop.Projections.dll"]`),
with the `inputs` and `execution.environment` `efcore-schema` takes.

The built-in's items stay as `Defaults` draw them, which
`GitHubNext.Projections.Extractor.Testing`'s `Preservation.Compose` checks; the
library's tests run this example through it.
