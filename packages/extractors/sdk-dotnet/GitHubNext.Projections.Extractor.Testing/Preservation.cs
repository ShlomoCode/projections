using System.Text.Json;
using System.Text.Json.Nodes;

namespace GitHubNext.Projections.Extractor.Testing;

/// <summary>
/// The extension conformance harness: an extension builds on its built-in rather than changing what it finds. It runs
/// the built-in once and the extension twice, each a fresh extraction of the same input, and fails unless the extension
/// keeps the built-in's schema, draws a well-formed extraction (each ID once, every relationship's endpoints drawn),
/// draws the same one when run again, and keeps every built-in item unchanged: its kind, label, data, evidence,
/// confidence, previous IDs and endpoints. Items compare as JSON, so the order of their fields doesn't matter and the
/// order of the items doesn't either.
/// </summary>
public static class Preservation
{
    private const string Entities = "entities";
    private const string Relationships = "relationships";

    /// <summary>Checks that the extension <paramref name="extend"/> preserves the built-in <paramref name="builtIn"/>.</summary>
    /// <param name="builtIn">Runs the built-in afresh and returns its extraction.</param>
    /// <param name="extend">Runs the extension afresh and returns its extraction; called twice.</param>
    /// <param name="equivalent">
    /// For a built-in that documents a narrow exception to exact preservation: whether the extension's item (the second,
    /// as JSON) is the built-in's (the first) all the same. Without it, an item is preserved only unchanged.
    /// </param>
    /// <returns>Both extractions, normalized, and the IDs of the items the extension adds.</returns>
    /// <exception cref="PreservationException">The extension doesn't preserve the built-in.</exception>
    public static Composition Compose(
        Func<Extraction> builtIn,
        Func<Extraction> extend,
        Func<JsonObject, JsonObject, bool>? equivalent = null)
    {
        ArgumentNullException.ThrowIfNull(builtIn);
        ArgumentNullException.ThrowIfNull(extend);
        return Check(builtIn(), extend(), extend, equivalent);
    }

    /// <summary>Checks that the extension <paramref name="extend"/> preserves the built-in <paramref name="builtIn"/>.</summary>
    /// <param name="builtIn">Runs the built-in afresh and returns its extraction.</param>
    /// <param name="extend">Runs the extension afresh and returns its extraction; called twice.</param>
    /// <param name="equivalent">
    /// For a built-in that documents a narrow exception to exact preservation: whether the extension's item (the second,
    /// as JSON) is the built-in's (the first) all the same. Without it, an item is preserved only unchanged.
    /// </param>
    /// <returns>Both extractions, normalized, and the IDs of the items the extension adds.</returns>
    /// <exception cref="PreservationException">The extension doesn't preserve the built-in.</exception>
    public static async Task<Composition> ComposeAsync(
        Func<Task<Extraction>> builtIn,
        Func<Task<Extraction>> extend,
        Func<JsonObject, JsonObject, bool>? equivalent = null)
    {
        ArgumentNullException.ThrowIfNull(builtIn);
        ArgumentNullException.ThrowIfNull(extend);
        var before = await builtIn().ConfigureAwait(false);
        var extended = await extend().ConfigureAwait(false);
        CheckSchema(before, extended);
        var again = await extend().ConfigureAwait(false);
        return Check(before, extended, () => again, equivalent);
    }

    private static Composition Check(
        Extraction before,
        Extraction extended,
        Func<Extraction> again,
        Func<JsonObject, JsonObject, bool>? equivalent)
    {
        CheckSchema(before, extended);
        var builtIn = Normalize(before);
        var extension = Normalize(extended);
        if (!JsonNode.DeepEquals(Normalize(again()), extension))
        {
            throw new PreservationException(Messages.ExtensionNotDeterministic);
        }

        var existing = new HashSet<string>(StringComparer.Ordinal);
        foreach (var collection in new[] { Entities, Relationships })
        {
            var after = Items(extension, collection).ToDictionary(Id, StringComparer.Ordinal);
            foreach (var item in Items(builtIn, collection))
            {
                var id = Id(item);
                existing.Add(id);
                if (!after.TryGetValue(id, out var found))
                {
                    throw new PreservationException(Messages.Say(Messages.ExtensionLostItem, ("id", id)));
                }

                if (!Kept(item, found, equivalent))
                {
                    throw new PreservationException(Messages.Say(Messages.ExtensionChangedItem, ("id", id)));
                }
            }
        }

        List<string> added =
        [
            .. Items(extension, Entities).Concat(Items(extension, Relationships)).Select(Id).Where(id => !existing.Contains(id)),
        ];
        added.Sort(string.CompareOrdinal);
        return new Composition(Read(builtIn), Read(extension), added);
    }

    private static void CheckSchema(Extraction before, Extraction extended)
    {
        if (!string.Equals(before.Schema, extended.Schema, StringComparison.Ordinal))
        {
            throw new PreservationException(Messages.ExtensionChangedSchema);
        }
    }

    private static bool Kept(JsonObject before, JsonObject after, Func<JsonObject, JsonObject, bool>? equivalent) =>
        JsonNode.DeepEquals(before, after)
        || (equivalent is not null && equivalent(before.DeepClone().AsObject(), after.DeepClone().AsObject()));

    /// <summary>The extraction as JSON, each item list in order of ID, once it is well formed.</summary>
    private static JsonObject Normalize(Extraction extraction)
    {
        var json = JsonSerializer.SerializeToNode(extraction)!.AsObject();
        var ids = new HashSet<string>(StringComparer.Ordinal);
        foreach (var collection in new[] { Entities, Relationships })
        {
            List<JsonObject> sorted = [.. Items(json, collection).Select(item => item.DeepClone().AsObject())];
            sorted.Sort((left, right) => string.CompareOrdinal(Id(left), Id(right)));
            foreach (var item in sorted)
            {
                if (!ids.Add(Id(item)))
                {
                    throw new PreservationException(Messages.Say(Messages.DuplicateId, ("id", JsonSerializer.Serialize(Id(item)))));
                }
            }

            json[collection] = new JsonArray([.. sorted]);
        }

        var entities = Items(json, Entities).Select(Id).ToHashSet(StringComparer.Ordinal);
        foreach (var relationship in Items(json, Relationships))
        {
            if (!entities.Contains(Text(relationship, "from")) || !entities.Contains(Text(relationship, "to")))
            {
                throw new PreservationException(
                    $"The relationship {JsonSerializer.Serialize(Id(relationship))} has an endpoint the extraction doesn't draw");
            }
        }

        return json;
    }

    private static Extraction Read(JsonObject json) => json.Deserialize<Extraction>()!;

    private static IEnumerable<JsonObject> Items(JsonObject extraction, string collection) =>
        extraction[collection]?.AsArray().Select(item => item!.AsObject()) ?? [];

    private static string Id(JsonObject item) => Text(item, "id");

    private static string Text(JsonObject item, string field) => item[field]?.GetValue<string>() ?? "";
}
