---
description: "A DbContext's EF Core model as a schema (efcore-schema)"
---

# EF Core schema — `efcore-schema`

Effective EF Core model. Usually it needs only `inputs.project` (and
`inputs.context` when there are several contexts): the `DbContext` is found the
way `dotnet ef` finds it, from an `IDesignTimeDbContextFactory<T>` first, else
from the application's built but never started host, else from a parameterless
constructor. This runs application startup code (in the `Development`
environment by default, where hosts can read your user secrets), so it requires
`--trust`; an explicit factory overrides the convention. EF Core itself is the
application's own version, read by reflection. This extractor shares the .NET
helper, configuration, application adapter contract and validation described in
[.NET support](../dotnet-support/README.md).

It requires the **.NET 10 runtime** beside the repository's SDK: its program,
which composes the library's `EfCoreSchema.Defaults`, runs on it, while the
helper and the application still run on the .NET the repository selects (8 or
newer). Without it, it fails with a report that names the requirement. A
pre-exported `inputs.snapshot` needs neither.

## Extending

The built-in is a thin composition of
[`GitHubNext.Projections.Extractors.EfCore`](../sdk-dotnet/GitHubNext.Projections.Extractors.EfCore/README.md):
the .NET helper gathers the application's relational model as facts
(`efcore.table`, `efcore.column`, `efcore.key`, `efcore.index`,
`efcore.check-constraint` and `efcore.foreign-key`), and `EfCoreSchema.Defaults`
draw the extraction from them. A team's conventions are passes composed on top,
in a program of their own that calls `EfCoreSchema.Main(passes)`; that README
has an example.
