using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization;

namespace GitHubNext.Projections.Extractor;

/// <summary>
/// A fact a gatherer collected (docs/contracts/facts.md): its kind, its ID when other facts refer to it, and the
/// kind's fields. Each kind a library reads is a class deriving from this one; a kind it doesn't read is an
/// <see cref="UnknownFact"/>. Fields a kind's class doesn't know are kept in <see cref="Unknown"/>, so facts read and
/// written back are unchanged.
/// </summary>
public abstract class Fact
{
    /// <summary>A fact of <paramref name="kind"/>.</summary>
    protected Fact(string kind) => Kind = kind;

    /// <summary>The fact's kind, namespaced by the library that reads it (<c>efcore.entity</c>).</summary>
    [JsonPropertyName("kind")]
    [JsonPropertyOrder(-2)]
    public string Kind { get; }

    /// <summary>The fact's ID, when other facts refer to it.</summary>
    [JsonPropertyName("id")]
    [JsonPropertyOrder(-1)]
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? Id { get; set; }

    /// <summary>Fields this release doesn't know, kept so that what is read is written back unchanged.</summary>
    [JsonExtensionData]
    public Dictionary<string, JsonElement>? Unknown { get; set; }
}

/// <summary>A fact of a kind the reader doesn't type: its kind and ID, and the whole object as it was read.</summary>
public sealed class UnknownFact : Fact
{
    /// <summary>A fact of <paramref name="kind"/>, read as <paramref name="raw"/>.</summary>
    public UnknownFact(string kind, JsonObject raw)
        : base(kind)
    {
        Raw = raw;
        Id = raw["id"] is JsonValue id && id.TryGetValue<string>(out var text) ? text : null;
    }

    /// <summary>The fact as it was read, which is what is written back.</summary>
    [JsonIgnore]
    public JsonObject Raw { get; }
}
