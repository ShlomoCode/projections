using System.Text;
using System.Text.Json;

namespace GitHubNext.Projections.Extractor;

public sealed partial class Request
{
    /// <summary>The revision's own files the runner listed (<c>repository.files</c>), once read.</summary>
    private HashSet<string>? listedFiles;

    /// <summary>
    /// <paramref name="relative" />, a path in the project, as a repository-relative <c>/</c>-separated path: <c>..</c>
    /// may leave the project, but never the repository.
    /// </summary>
    /// <exception cref="ExtractorInputException">The path leaves the repository.</exception>
    public string RepositoryPath(string relative) => RepositoryPaths.Join(ProjectOfRevision(), relative);

    /// <summary>
    /// Where <paramref name="relative" />, a path in the project, is on disk: in the revision's directory, reached
    /// through directories alone, never a symlink, and existing unless <paramref name="allowMissing" />. Use it for a
    /// directory to run a tool in; read files with <see cref="ReadBytes" /> or <see cref="ReadText" />.
    /// </summary>
    /// <exception cref="ExtractorInputException">The path leaves the repository, traverses a symlink, or doesn't exist.</exception>
    /// <exception cref="InvalidOperationException">The request has no <c>repository.root</c>.</exception>
    public string ResolvePath(string relative, bool allowMissing = false) =>
        RepositoryPaths.Resolve(RevisionRoot(), RepositoryPath(relative), allowFinalSymlink: false, allowMissing);

    /// <summary>
    /// The bytes of <paramref name="relative" />, a file of the revision (a path in the project), at most
    /// <paramref name="maxBytes" />. It is never read through a symlink, and only when it is one of the revision's own
    /// files: within the declared scope, and listed by the runner (a file Git ignores in a checkout isn't one).
    /// </summary>
    /// <exception cref="ExtractorInputException">The path is refused, saying why.</exception>
    /// <exception cref="IOException">The file can't be read, or holds more than <paramref name="maxBytes" />.</exception>
    /// <exception cref="InvalidOperationException">The request has no <c>repository.root</c>.</exception>
    public byte[] ReadBytes(string relative, int maxBytes = RepositoryPaths.MaxReadBytes)
    {
        var normalized = Readable(relative);
        return RepositoryPaths.ReadFile(RepositoryPaths.Resolve(RevisionRoot(), normalized), maxBytes);
    }

    /// <summary>
    /// <paramref name="relative" />, a UTF-8 file of the revision (a path in the project, at most
    /// <see cref="RepositoryPaths.MaxReadBytes" />), read as <see cref="ReadBytes" /> reads it. A leading byte order
    /// mark is kept.
    /// </summary>
    /// <exception cref="ExtractorInputException">The path is refused, saying why.</exception>
    /// <exception cref="IOException">The file can't be read, is too large, or isn't UTF-8.</exception>
    /// <exception cref="InvalidOperationException">The request has no <c>repository.root</c>.</exception>
    public string ReadText(string relative)
    {
        var bytes = ReadBytes(relative);
        try
        {
            return StrictUtf8.GetString(bytes);
        }
        catch (DecoderFallbackException error)
        {
            throw new IOException($"Cannot read UTF-8 extractor input {relative}", error);
        }
    }

    /// <summary>UTF-8 that refuses invalid bytes rather than replacing them.</summary>
    private static readonly UTF8Encoding StrictUtf8 = new(encoderShouldEmitUTF8Identifier: false, throwOnInvalidBytes: true);

    // TODO(accessors): the request's shared Root and Project accessors replace these two when they land.

    /// <summary>The examined revision's root directory (<c>repository.root</c>).</summary>
    private string RevisionRoot()
    {
        var root = Repository.Root ?? throw new InvalidOperationException(Messages.NoRoot);
        if (!System.IO.Path.IsPathFullyQualified(root))
        {
            throw new InvalidOperationException($"The extractor request's repository.root must be absolute, not {root}");
        }

        return System.IO.Path.GetFullPath(root);
    }

    /// <summary>The definition's project, relative to the repository's root (<c>repository.project</c>); empty for the root.</summary>
    private string ProjectOfRevision() => Repository.Project ?? "";

    /// <summary>
    /// The repository-relative path of <paramref name="relative" /> (in the project), when it is one of the revision's
    /// files the extractor may read: within the declared scope, and in the runner's listing when it gave one.
    /// </summary>
    private string Readable(string relative)
    {
        var normalized = RepositoryPath(relative);
        if (Repository.Scope is { } scope)
        {
            var paths = scope.Select(RepositoryPaths.Normalize).ToList();
            if (!paths.Any(path => normalized == path || normalized.StartsWith(path + "/", StringComparison.Ordinal)))
            {
                throw new ExtractorInputException(
                    $"The extractor read {normalized}, outside its declared scope ({string.Join(", ", paths)}); declare it in the definition's scope",
                    relative);
            }
        }

        // TODO(files): the shared listing of the revision's files (Git's, or a walk) replaces the runner's alone here.
        if (ListedFiles() is { } listed && !listed.Contains(normalized))
        {
            throw new ExtractorInputException(
                $"{normalized} is not a file of the examined revision (it doesn't exist, or Git ignores it)", relative);
        }

        return normalized;
    }

    /// <summary>
    /// The revision's own files the runner listed (<c>repository.files</c>) with the build outputs the definition
    /// declares, repository-relative; <see langword="null" /> when the runner listed none.
    /// </summary>
    private HashSet<string>? ListedFiles()
    {
        if (listedFiles is not null || Repository.Files is not { } listing)
        {
            return listedFiles;
        }

        List<string?>? files;
        try
        {
            files = JsonSerializer.Deserialize<List<string?>>(RepositoryPaths.ReadFile(listing.File, ListingLimits.MaxListingBytes));
        }
        catch (JsonException)
        {
            files = null;
        }

        if (files is null || files.Any(file => file is null))
        {
            throw new InvalidDataException(Messages.Say(Messages.FileListNotPaths, ("file", listing.File)));
        }

        var listed = new HashSet<string>(files.Select(file => file!), StringComparer.Ordinal);
        listed.UnionWith((Repository.BuildOutputs ?? []).Select(RepositoryPaths.Normalize));
        return listedFiles = listed;
    }

    /// <summary>The bounds reading the runner's listing uses.</summary>
    private static class ListingLimits
    {
        /// <summary>The largest listing of the revision's files read: 1 GiB, far past any repository's.</summary>
        internal const int MaxListingBytes = 1024 * 1024 * 1024;
    }
}
