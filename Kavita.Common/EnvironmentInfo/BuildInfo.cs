using System;
using System.Reflection;

namespace Kavita.Common.EnvironmentInfo;

public static class BuildInfo
{
    public static readonly Version Version = Assembly.GetExecutingAssembly().GetName().Version;
    public static string AppName { get; } = "Kavita";
    /// <summary>
    /// New on every process start. Lets clients tell that the server restarted
    /// </summary>
    public static readonly Guid BootId = Guid.NewGuid();
    public static readonly DateTime StartedUtc = DateTime.UtcNow;

    /// <summary>
    /// Which build this is: Kavita.Common.csproj's InformationalVersion, `upstream version-sean.N` on Sean's fork
    /// (2026-12-14), plus the commit .NET appends, shortened. <see cref="Version"/> stays upstream's number: the
    /// migrations and the update check compare it
    /// </summary>
    public static string ProductVersion { get; } = ShortenSourceRevision(
        typeof(BuildInfo).Assembly.GetCustomAttribute<AssemblyInformationalVersionAttribute>()?.InformationalVersion);

    private const int ShortRevisionLength = 9;

    /// <summary>
    /// `0.9.1.31-sean.1+df28216c62a1...` to `0.9.1.31-sean.1+df28216c6`: the full 40-character commit does not fit
    /// a settings row
    /// </summary>
    public static string ShortenSourceRevision(string? informationalVersion)
    {
        if (string.IsNullOrEmpty(informationalVersion)) return string.Empty;
        var plus = informationalVersion.IndexOf('+');
        if (plus < 0 || informationalVersion.Length - plus - 1 <= ShortRevisionLength) return informationalVersion;
        return informationalVersion[..(plus + 1 + ShortRevisionLength)];
    }

}
