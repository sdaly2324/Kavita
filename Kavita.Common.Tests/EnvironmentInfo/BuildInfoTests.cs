using System.Text.RegularExpressions;
using Kavita.Common.EnvironmentInfo;

namespace Kavita.Common.Tests.EnvironmentInfo;

public class BuildInfoTests
{
    [Theory]
    [InlineData("0.9.1.31-sean.1+df28216c62a1b0e4f6c2e1d9b8a7c6d5e4f3a2b1", "0.9.1.31-sean.1+df28216c6")]
    [InlineData("0.9.1.31-sean.1+df28216c6", "0.9.1.31-sean.1+df28216c6")]
    [InlineData("0.9.1.31-sean.1+abc", "0.9.1.31-sean.1+abc")]
    [InlineData("0.9.1.31-sean.1", "0.9.1.31-sean.1")]
    [InlineData("1.0.0+4b7f951d133084850124ae52a87e5e98d3613f19", "1.0.0+4b7f951d1")]
    public void ShortenSourceRevision_KeepsNineCharactersOfTheCommit(string informational, string expected)
    {
        Assert.Equal(expected, BuildInfo.ShortenSourceRevision(informational));
    }

    [Theory]
    [InlineData(null, "")]
    [InlineData("", "")]
    public void ShortenSourceRevision_NoVersion_IsEmpty(string? informational, string expected)
    {
        Assert.Equal(expected, BuildInfo.ShortenSourceRevision(informational));
    }

    /// <summary>
    /// Sean's builds carry `upstream version-sean.N` (Kavita.Common.csproj InformationalVersion, Sean 2026-12-14).
    /// Fails when a rebase took upstream's new AssemblyVersion without bumping the stamp to match
    /// </summary>
    [Fact]
    public void ProductVersion_IsTheAssemblyVersionPlusTheSeanStamp()
    {
        var expected = $"^{Regex.Escape(BuildInfo.Version.ToString(4))}-sean\\.[1-9][0-9]*(\\+[0-9a-f]{{1,9}})?$";
        Assert.Matches(expected, BuildInfo.ProductVersion);
    }
}
