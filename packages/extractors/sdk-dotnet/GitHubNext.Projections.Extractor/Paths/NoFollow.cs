using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Win32.SafeHandles;

namespace GitHubNext.Projections.Extractor;

/// <summary>
/// Opens a file for reading without following a symlink at its last component, as the Rust SDK's <c>read_file</c>
/// does: <c>O_NOFOLLOW</c> on Unix, <c>FILE_FLAG_OPEN_REPARSE_POINT</c> on Windows (which opens the link itself, so the
/// regular-file check refuses it). A file swapped for a symlink after it was inspected can't be read through.
/// </summary>
internal static partial class NoFollow
{
    private const uint GenericRead = 0x8000_0000;
    private const uint FileShareRead = 0x1;
    private const uint OpenExisting = 3;
    private const uint FileFlagOpenReparsePoint = 0x0020_0000;

    /// <summary>A handle to read <paramref name="path" />, a regular file reached without following a final symlink.</summary>
    /// <exception cref="IOException">It can't be opened, or isn't a regular file.</exception>
    internal static SafeFileHandle OpenRead(string path)
    {
        SafeFileHandle handle;
        if (OperatingSystem.IsWindows())
        {
            handle = CreateFile(path, GenericRead, FileShareRead, 0, OpenExisting, FileFlagOpenReparsePoint, 0);
            if (handle.IsInvalid)
            {
                var error = Marshal.GetLastPInvokeError();
                handle.Dispose();
                throw new IOException($"Cannot open {path}", new IOException(Marshal.GetPInvokeErrorMessage(error)));
            }
        }
        else
        {
            var (descriptor, error) = Open(path, UnixFlags());
            if (descriptor < 0)
            {
                throw new IOException($"Cannot open {path}", new IOException(Marshal.GetPInvokeErrorMessage(error)));
            }

            handle = new SafeFileHandle(descriptor, ownsHandle: true);
        }

        try
        {
            if ((File.GetAttributes(handle) & (FileAttributes.Directory | FileAttributes.ReparsePoint | FileAttributes.Device)) != 0)
            {
                throw new IOException($"Not a regular file: {path}");
            }
        }
        catch
        {
            handle.Dispose();
            throw;
        }

        return handle;
    }

    /// <summary>
    /// <c>O_RDONLY | O_NOFOLLOW | O_NONBLOCK | O_CLOEXEC</c> as this operating system and architecture number them:
    /// <c>O_NONBLOCK</c> so a FIFO swapped in doesn't block the open, and the regular-file check then refuses it.
    /// </summary>
    private static int UnixFlags()
    {
        if (OperatingSystem.IsMacOS() || OperatingSystem.IsIOS() || OperatingSystem.IsMacCatalyst())
        {
            return 0x0100 | 0x0004 | 0x0100_0000;
        }

        if (OperatingSystem.IsFreeBSD())
        {
            return 0x0100 | 0x0004 | 0x0010_0000;
        }

        // Linux: O_NOFOLLOW is 0x8000 on ARM and POWER, 0x20000 elsewhere.
        var noFollow = RuntimeInformation.ProcessArchitecture is Architecture.Arm or Architecture.Arm64 or Architecture.Armv6 or Architecture.Ppc64le
            ? 0x8000
            : 0x2_0000;
        return noFollow | 0x0800 | 0x8_0000;
    }

    /// <summary><c>open(path, flags)</c> from the C library, and <c>errno</c> when it fails.</summary>
    private static unsafe (int Descriptor, int Error) Open(string path, int flags)
    {
        var open = (delegate* unmanaged<byte*, int, int>)NativeLibrary.GetExport(CLibrary.Value, "open");
        var bytes = Encoding.UTF8.GetBytes(path + '\0');
        fixed (byte* name = bytes)
        {
            var descriptor = open(name, flags);
            return (descriptor, descriptor < 0 ? Marshal.GetLastSystemError() : 0);
        }
    }

    /// <summary>
    /// The C library, loaded by a name that resolves wherever .NET runs: glibc's <c>libc.so.6</c> (its <c>libc.so</c> is
    /// a linker script), musl's <c>libc.so</c>, or the runtime's own probing for <c>libc</c> (macOS's <c>libc.dylib</c>).
    /// </summary>
    private static readonly Lazy<nint> CLibrary = new(() =>
    {
        foreach (var name in (string[])["libc.so.6", "libc.so", "libc", "/usr/lib/libSystem.B.dylib"])
        {
            if (NativeLibrary.TryLoad(name, out var library))
            {
                return library;
            }
        }

        throw new PlatformNotSupportedException("The C library can't be loaded to open files without following symlinks");
    });

    [LibraryImport("kernel32.dll", EntryPoint = "CreateFileW", SetLastError = true, StringMarshalling = StringMarshalling.Utf16)]
    private static partial SafeFileHandle CreateFile(
        string path, uint access, uint share, nint security, uint disposition, uint flags, nint template);
}
