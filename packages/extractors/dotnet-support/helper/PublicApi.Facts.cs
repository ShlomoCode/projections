using System.Text.Json;

namespace Projections.Dotnet;

/// <summary>The facts of a C# project's public API (`api.`), for the C# library.</summary>
internal static partial class PublicApi
{
    /// <summary>The `api.assembly`, `api.symbol` and `source.location` facts of the project's compilation.</summary>
    public static IEnumerable<object> Gather(string root, JsonElement options, ProjectBuild build) =>
        throw new NotSupportedException("The helper doesn't gather public API facts yet");
}
