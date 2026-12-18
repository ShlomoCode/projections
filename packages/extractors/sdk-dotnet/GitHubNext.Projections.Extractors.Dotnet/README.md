# The .NET built-ins' shared orchestration

The source in this folder is compiled into each of the .NET built-ins' libraries
(`GitHubNext.Projections.Extractors.DotnetServices`, `.EfCore` and `.PublicApi`)
with
`<Compile Include="../GitHubNext.Projections.Extractors.Dotnet/**/*.cs" LinkBase="Dotnet" />`.
It isn't a project of its own, and its types are `internal` (namespace
`GitHubNext.Projections.Extractors.Dotnet`).

It is what each built-in runs around the prebuilt .NET helper
(`Projections.Dotnet.dll`, `packages/extractors/dotnet-support/helper`): it
checks the definition's inputs, reads a snapshot or reports a revision without
the project, builds the project with the repository's own `dotnet` (its own CLI
home, the user's NuGet packages folder, MSBuild reporting what the helper
needs), retries a Windows-only project with `EnableWindowsTargeting`, runs the
helper on that `dotnet` with the extractor request on stdin, and reports a
failed build by its errors first and a failed helper by its summary first.
`DotnetHelper.Read` is the entry: it returns an extraction to emit as it is, or
what the helper wrote.

Its tests are in
[`test/GitHubNext.Projections.Extractors.Dotnet.Tests`](../test/GitHubNext.Projections.Extractors.Dotnet.Tests),
which compiles this folder in the same way.
