using System.Text.Json;
using System.Text.Json.Nodes;

namespace GitHubNext.Projections.Extractor.Testing;

/// <summary>
/// The extension conformance harness: an extension builds on its built-in rather than changing what it finds. It runs
/// the built-in once and the extension twice, each a fresh extraction of the same input, and fails unless the extension
/// keeps the built-in's schema, draws a well-formed extraction (one the SDK would write, every relationship's endpoints
/// drawn), draws the same one when run again, and keeps every built-in item unchanged: its kind, label, data, evidence,
/// confidence, previous IDs and endpoints. Each run's extraction is taken as JSON when it returns, so items the runs
/// share can't change it afterwards. Items compare as JSON, so the order of their fields doesn't matter and the order
/// of the items doesn't either.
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

        // Each result is kept as JSON before the next run, so items they share can't change what was drawn.
        var before = Snapshot(builtIn());
        var extended = Snapshot(extend());
        CheckSchema(before, extended);
        return Check(before, extended, Snapshot(extend()), equivalent);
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
        var before = Snapshot(await builtIn().ConfigureAwait(false));
        var extended = Snapshot(await extend().ConfigureAwait(false));
        CheckSchema(before, extended);
        return Check(before, extended, Snapshot(await extend().ConfigureAwait(false)), equivalent);
    }

    private static Composition Check(
        JsonObject before,
        JsonObject extended,
        JsonObject again,
        Func<JsonObject, JsonObject, bool>? equivalent)
    {
        var builtIn = Normalize(before);
        var extension = Normalize(extended);
        if (!JsonNode.DeepEquals(Normalize(again), extension))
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

    private static void CheckSchema(JsonObject before, JsonObject extended)
    {
        if (!string.Equals(Text(before, "schema"), Text(extended, "schema"), StringComparison.Ordinal))
        {
            throw new PreservationException(Messages.ExtensionChangedSchema);
        }
    }

    private static bool Kept(JsonObject before, JsonObject after, Func<JsonObject, JsonObject, bool>? equivalent) =>
        JsonNode.DeepEquals(before, after)
        || (equivalent is not null && equivalent(before.DeepClone().AsObject(), after.DeepClone().AsObject()));

    /// <summary>
    /// <paramref name="extraction"/> as JSON, as it was when its run returned, once it is one the SDK would write: the
    /// checks <see cref="Request.Finish"/> makes, on a copy.
    /// </summary>
    private static JsonObject Snapshot(Extraction extraction)
    {
        ArgumentNullException.ThrowIfNull(extraction);
        var json = JsonSerializer.SerializeToNode(extraction)!.AsObject();
        try
        {
            Normalization.Normalize(Read(json.DeepClone().AsObject()));
        }
        catch (ArgumentException error)
        {
            throw new PreservationException(error.Message, error);
        }

        return json;
    }

    /// <summary>The extraction <paramref name="snapshot"/>, each item list in order of ID, once it is well formed.</summary>
    private static JsonObject Normalize(JsonObject snapshot)
    {
        var json = snapshot.DeepClone().AsObject();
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
