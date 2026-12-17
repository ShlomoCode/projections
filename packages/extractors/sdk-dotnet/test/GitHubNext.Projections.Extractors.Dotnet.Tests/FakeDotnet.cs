using System.Text.Json.Nodes;

namespace GitHubNext.Projections.Extractors.Dotnet.Tests;

/// <summary>
/// A repository with <c>App.csproj</c>, an installed prebuilt helper, and a fake <c>dotnet</c>: a script that records
/// each run's arguments, environment and stdin, and answers as the test configures it (what <c>nuget locals</c>,
/// <c>msbuild -version</c>, the build and the helper write, and whether they fail).
/// </summary>
internal sealed class FakeDotnet : IDisposable
{
    /// <summary>As <c>dotnet build</c> reports a Windows-only project off Windows, with the SDK's path before it.</summary>
    internal const string Netsdk1100 = "/usr/share/dotnet/sdk/8.0.100/Sdks/Microsoft.NET.Sdk/targets/Microsoft.NET.Sdk.FrameworkReferenceResolution.targets(90,5): error NETSDK1100: To build a project targeting Windows on this operating system, set the EnableWindowsTargeting property to true.";

    /// <summary>What a successful build reports.</summary>
    private const string Results = """{"Properties":{},"Items":{}}""";

    /// <summary>What a successful helper writes.</summary>
    private const string HelperOutput = """{"protocolVersion":0,"schema":"api/v0","entities":[],"relationships":[],"metadata":{}}""";

    /// <summary>Where the fake keeps its answers and records its runs.</summary>
    private readonly string fake;

    internal FakeDotnet(string name)
    {
        Root = Directory.CreateTempSubdirectory($"dotnet-support-{name}-").FullName;
        Repository = Path.Join(Root, "repository");
        Directory.CreateDirectory(Repository);
        File.WriteAllText(Path.Join(Repository, "App.csproj"), "<Project />");
        var helpers = Path.Join(Root, "collectors", "helpers", "dotnet");
        Directory.CreateDirectory(helpers);
        Helper = Path.Join(helpers, DotnetHelper.HelperAssembly);
        File.WriteAllText(Helper, "");
        fake = Path.Join(Root, "fake");
        Directory.CreateDirectory(fake);
        Executable = OperatingSystem.IsWindows() ? WindowsScript() : UnixScript();
    }

    /// <summary>The fixture's directory, which holds all of it.</summary>
    internal string Root { get; }

    /// <summary>The examined revision's root.</summary>
    internal string Repository { get; }

    /// <summary>The installed prebuilt helper.</summary>
    internal string Helper { get; }

    /// <summary>The fake <c>dotnet</c>, an absolute path.</summary>
    internal string Executable { get; }

    /// <summary>The variables the definition grants, which this process has.</summary>
    internal Dictionary<string, string> User { get; } = new(StringComparer.Ordinal);

    /// <summary>What <c>dotnet nuget locals</c> reports when the repository configures a folder.</summary>
    internal string? RepositoryPackages { get; set; }

    /// <summary>The version <c>dotnet msbuild -version</c> reports.</summary>
    internal string Msbuild { get; set; } = "17.11.48.46605";

    /// <summary>What a failing <c>dotnet build</c> writes to stdout.</summary>
    internal string? FailedBuild { get; set; }

    /// <summary>
    /// Whether the project is Windows-only: its build without EnableWindowsTargeting fails with NETSDK1100, and with it
    /// writes <see cref="WindowsFailure" />, if any.
    /// </summary>
    internal bool Windows { get; set; }

    /// <summary>What the build with EnableWindowsTargeting writes when it fails too.</summary>
    internal string? WindowsFailure { get; set; }

    /// <summary>What the helper writes to stderr when it fails.</summary>
    internal string? FailedHelper { get; set; }

    /// <summary>What a failed build said, errors first.</summary>
    internal StringWriter Diagnostics { get; } = new();

    /// <summary>The project's path as the build names it.</summary>
    internal string Project => Path.Join(Repository, "App.csproj");

    /// <summary>What <paramref name="contract" />'s built-in reads with <paramref name="inputs" /> (by default, App.csproj with this <c>dotnet</c>).</summary>
    internal HelperRead Collect(HelperContract contract, JsonObject? inputs = null, bool installed = true)
    {
        Configure();
        inputs ??= new JsonObject { ["project"] = "App.csproj", ["dotnet"] = Executable };
        return DotnetHelper.Read(Request(inputs, contract.Id), contract, Helper, facts: false, installed, Diagnostics);
    }

    /// <summary>A request in the repository for a definition of <paramref name="extractor" /> with <paramref name="inputs" />, granting <see cref="User" />.</summary>
    internal Extractor.Request Request(JsonObject inputs, string extractor, bool trusted = true)
    {
        var definition = new JsonObject
        {
            ["id"] = "api",
            ["extractor"] = extractor,
            ["inputs"] = inputs,
            ["execution"] = new JsonObject { ["environment"] = new JsonArray([.. User.Keys.Select(name => JsonValue.Create(name))]) },
        };
        var request = new JsonObject
        {
            ["protocolVersion"] = 0,
            ["projection"] = new JsonObject { ["id"] = "api", ["definition"] = definition },
            ["repository"] = new JsonObject
            {
                ["mode"] = "materialized",
                ["root"] = Repository,
                ["revision"] = new JsonObject { ["kind"] = "commit", ["ref"] = "HEAD", ["commit"] = "0123", ["dirty"] = false },
            },
            ["capabilities"] = new JsonObject { ["trusted"] = trusted, ["network"] = false },
        };
        var environment = new Dictionary<string, string>(User);
        if (OperatingSystem.IsWindows())
        {
            // cmd.exe runs the fake.
            foreach (var name in new[] { "PATH", "SystemRoot", "ComSpec" })
            {
                if (Environment.GetEnvironmentVariable(name) is { } value)
                {
                    environment[name] = value;
                }
            }
        }

        return Extractor.Request.Read(request.ToJsonString()).WithProcessEnvironment(environment);
    }

    /// <summary>Each run's argv, the fake <c>dotnet</c> first.</summary>
    internal List<List<string>> Runs() => [.. Numbers().Select(run => (List<string>)[Executable, .. File.ReadAllLines(Path.Join(fake, $"argv.{run}"))])];

    /// <summary>Each run's environment.</summary>
    internal List<Dictionary<string, string>> Environments() =>
        [.. Numbers().Select(run => File.ReadAllLines(Path.Join(fake, $"env.{run}"))
            .Where(line => line.IndexOf('=', StringComparison.Ordinal) > 0)
            .Select(line => line.Split('=', 2))
            .GroupBy(pair => pair[0], StringComparer.Ordinal)
            .ToDictionary(group => group.Key, group => group.Last()[1], StringComparer.Ordinal))];

    /// <summary>What the helper's run (the <paramref name="run" />th, from 1) read on stdin.</summary>
    internal string Stdin(int run) => File.ReadAllText(Path.Join(fake, $"stdin.{run}"));

    public void Dispose()
    {
        Diagnostics.Dispose();
        try
        {
            Directory.Delete(Root, recursive: true);
        }
        catch (IOException)
        {
            // A temporary directory left behind is harmless.
        }
    }

    /// <summary>The numbers of the runs so far, from 1.</summary>
    private IEnumerable<int> Numbers()
    {
        var count = Path.Join(fake, "count");
        return Enumerable.Range(1, File.Exists(count) ? int.Parse(File.ReadAllText(count).Trim(), System.Globalization.CultureInfo.InvariantCulture) : 0);
    }

    /// <summary>Writes the fake's answers for the next run.</summary>
    private void Configure()
    {
        File.WriteAllText(Path.Join(fake, "results.json"), Results);
        Answer("msbuild", $"MSBuild version {Msbuild}\n{Msbuild}\n");
        Answer("nuget", RepositoryPackages is null ? null : $"global-packages: {RepositoryPackages}/\n");
        Answer("helper", FailedHelper is null ? HelperOutput : "", FailedHelper, FailedHelper is null ? 0 : 1);
        if (Windows)
        {
            Answer("build", $"{Netsdk1100} [{Project}]\n", code: 1);
            Answer("build-windows", WindowsFailure, code: WindowsFailure is null ? 0 : 1);
        }
        else
        {
            Answer("build", FailedBuild, code: FailedBuild is null ? 0 : 1);
            Answer("build-windows", null);
        }
    }

    /// <summary>What the fake writes for <paramref name="run" />: <paramref name="stdout" /> (else its default), <paramref name="stderr" /> and its exit code.</summary>
    private void Answer(string run, string? stdout, string? stderr = null, int code = 0)
    {
        void Write(string extension, string? content)
        {
            var file = Path.Join(fake, $"{run}.{extension}");
            if (content is null)
            {
                File.Delete(file);
            }
            else
            {
                File.WriteAllText(file, content);
            }
        }

        Write("out", stdout);
        Write("err", stderr);
        Write("code", code == 0 ? null : $"{code}\n");
    }

    private string UnixScript()
    {
        var script = Path.Join(Root, "dotnet");
        File.WriteAllText(script, $$"""
            #!/bin/sh
            fake='{{fake}}'
            n=0
            if [ -f "$fake/count" ]; then read n < "$fake/count"; fi
            n=$((n + 1))
            echo "$n" > "$fake/count"
            : > "$fake/argv.$n"
            for argument in "$@"; do printf '%s\n' "$argument" >> "$fake/argv.$n"; done
            /usr/bin/env > "$fake/env.$n"
            case "$1" in
              nuget|msbuild) run=$1 ;;
              build)
                run=build
                for argument in "$@"; do
                  if [ "$argument" = "-p:EnableWindowsTargeting=true" ]; then run=build-windows; fi
                done ;;
              *) run=helper; /bin/cat > "$fake/stdin.$n" ;;
            esac
            code=0
            if [ -f "$fake/$run.code" ]; then read code < "$fake/$run.code"; fi
            if [ -f "$fake/$run.out" ]; then
              /bin/cat "$fake/$run.out"
            elif [ "$run" = nuget ]; then
              printf 'global-packages: %s/\n' "$DOTNET_CLI_HOME/.nuget/packages"
            elif [ "$code" = 0 ] && [ "$run" != msbuild ] && [ "$run" != helper ]; then
              results=
              for argument in "$@"; do
                case "$argument" in -getResultOutputFile:*) results=${argument#-getResultOutputFile:} ;; esac
              done
              if [ -n "$results" ]; then
                /bin/cat "$fake/results.json" > "$results"
                echo "Build succeeded."
              else
                /bin/cat "$fake/results.json"
              fi
            fi
            if [ -f "$fake/$run.err" ]; then /bin/cat "$fake/$run.err" >&2; fi
            exit "$code"

            """);
        if (!OperatingSystem.IsWindows())
        {
            File.SetUnixFileMode(script, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute);
        }

        return script;
    }

    private string WindowsScript()
    {
        var script = Path.Join(Root, "dotnet.cmd");
        var lines = $$"""
            @echo off
            set >"{{fake}}\env.current"
            setlocal EnableExtensions EnableDelayedExpansion
            set "fake={{fake}}"
            set n=0
            if exist "%fake%\count" set /p n=<"%fake%\count"
            set /a n+=1
            >"%fake%\count" echo !n!
            move /y "%fake%\env.current" "%fake%\env.!n!" >nul
            set "run=helper"
            if "%~1"=="nuget" set "run=nuget"
            if "%~1"=="msbuild" set "run=msbuild"
            if "%~1"=="build" set "run=build"
            set "results="
            type nul >"%fake%\argv.!n!"
            :arguments
            if "%~1"=="" goto recorded
            >>"%fake%\argv.!n!" echo(%~1
            if "!run!"=="build" if "%~1"=="-p:EnableWindowsTargeting=true" set "run=build-windows"
            set "argument=%~1"
            if "!argument:~0,21!"=="-getResultOutputFile:" set "results=!argument:~21!"
            shift
            goto arguments
            :recorded
            if "!run!"=="helper" findstr "^" >"%fake%\stdin.!n!"
            set code=0
            if exist "%fake%\!run!.code" set /p code=<"%fake%\!run!.code"
            if exist "%fake%\!run!.out" (
              type "%fake%\!run!.out"
            ) else if "!run!"=="nuget" (
              echo global-packages: !DOTNET_CLI_HOME!\.nuget\packages\
            ) else if "!code!"=="0" if "!run:~0,5!"=="build" (
              if defined results (
                copy /y "%fake%\results.json" "!results!" >nul
                echo Build succeeded.
              ) else (
                type "%fake%\results.json"
              )
            )
            if exist "%fake%\!run!.err" type "%fake%\!run!.err" 1>&2
            exit /b !code!

            """;
        File.WriteAllText(script, lines.ReplaceLineEndings("\r\n"));
        return script;
    }
}
