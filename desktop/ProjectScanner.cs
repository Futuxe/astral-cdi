using System.IO;

namespace Astral.Desktop;

internal sealed record ProjectEntry(string Name, string Path, string Kind);
internal sealed record ProjectScan(IReadOnlyList<ProjectEntry> Projects, bool Truncated);

internal static class ProjectScanner
{
    private const int MaxFolders = 500;
    private const int MaxProjects = 100;

    private static readonly HashSet<string> ExcludedFolders = new(StringComparer.OrdinalIgnoreCase)
    {
        ".git", ".vs", ".idea", "node_modules", "bin", "obj", ".venv", "venv",
        "vendor", "dist", "build", "target", "packages"
    };

    public static ProjectScan Scan(string folder, CancellationToken token = default)
    {
        token.ThrowIfCancellationRequested();
        var root = Path.GetFullPath(folder);
        if (!Directory.Exists(root)) throw new DirectoryNotFoundException();

        var folders = new List<string> { root };
        var truncated = false;
        foreach (var child in Directory.EnumerateDirectories(root, "*", SearchOption.TopDirectoryOnly))
        {
            token.ThrowIfCancellationRequested();
            if (folders.Count > MaxFolders)
            {
                truncated = true;
                break;
            }

            var name = Path.GetFileName(child);
            if (ExcludedFolders.Contains(name)) continue;

            try
            {
                if ((File.GetAttributes(child) & FileAttributes.ReparsePoint) != 0) continue;
            }
            catch (IOException) { continue; }
            catch (UnauthorizedAccessException) { continue; }

            folders.Add(child);
        }

        var projects = new List<ProjectEntry>();
        foreach (var candidate in folders)
        {
            token.ThrowIfCancellationRequested();
            var kind = DetectKind(candidate);
            if (kind is null) continue;
            projects.Add(new ProjectEntry(Path.GetFileName(candidate.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar)), candidate, kind));
            if (projects.Count >= MaxProjects)
            {
                truncated = true;
                break;
            }
        }

        return new ProjectScan(projects.OrderBy(p => p.Name, StringComparer.OrdinalIgnoreCase).ToArray(), truncated);
    }

    private static string? DetectKind(string folder)
    {
        try
        {
            if (HasAny(folder, "*.sln", "*.slnx", "*.csproj", "*.fsproj", "*.vbproj")) return ".NET";
            if (File.Exists(Path.Combine(folder, "package.json"))) return "Node.js";
            if (File.Exists(Path.Combine(folder, "pyproject.toml")) || File.Exists(Path.Combine(folder, "requirements.txt"))) return "Python";
            if (File.Exists(Path.Combine(folder, "Cargo.toml"))) return "Rust";
            if (File.Exists(Path.Combine(folder, "go.mod"))) return "Go";
            if (File.Exists(Path.Combine(folder, "pom.xml")) || HasAny(folder, "build.gradle", "build.gradle.kts")) return "Java";
            if (File.Exists(Path.Combine(folder, "composer.json"))) return "PHP";
            if (File.Exists(Path.Combine(folder, "CMakeLists.txt"))) return "CMake";
            if (HasAny(folder, "*.vcxproj")) return "C++";
            if (File.Exists(Path.Combine(folder, "pubspec.yaml"))) return "Dart";
            if (File.Exists(Path.Combine(folder, "index.html"))) return "Website";
            if (Directory.Exists(Path.Combine(folder, ".git"))) return "Git";
        }
        catch (IOException) { return null; }
        catch (UnauthorizedAccessException) { return null; }

        return null;
    }

    private static bool HasAny(string folder, params string[] patterns)
    {
        foreach (var pattern in patterns)
            if (Directory.EnumerateFiles(folder, pattern, SearchOption.TopDirectoryOnly).Take(1).Any()) return true;
        return false;
    }
}
