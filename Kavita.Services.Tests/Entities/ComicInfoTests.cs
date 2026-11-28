using Kavita.Models.Entities.Enums;
using Kavita.Models.Metadata;
using Kavita.Services.Extensions;

namespace Kavita.Services.Tests.Entities;

public class ComicInfoTests
{
    #region ConvertAgeRatingToEnum

    [Theory]
    [InlineData("G", AgeRating.G)]
    [InlineData("Everyone", AgeRating.Everyone)]
    [InlineData("Teen", AgeRating.Teen)]
    [InlineData("Adults Only 18+", AgeRating.AdultsOnly)]
    [InlineData("Early Childhood", AgeRating.EarlyChildhood)]
    [InlineData("Everyone 10+", AgeRating.Everyone10Plus)]
    [InlineData("M", AgeRating.Mature)]
    [InlineData("MA15+", AgeRating.Mature15Plus)]
    [InlineData("Mature 17+", AgeRating.Mature17Plus)]
    [InlineData("Rating Pending", AgeRating.RatingPending)]
    [InlineData("X18+", AgeRating.X18Plus)]
    [InlineData("Kids to Adults", AgeRating.KidsToAdults)]
    [InlineData("NotValid", AgeRating.Unknown)]
    [InlineData("PG", AgeRating.PG)]
    [InlineData("R18+", AgeRating.R18Plus)]
    public void ConvertAgeRatingToEnum_ShouldConvertCorrectly(string input, AgeRating expected)
    {
        Assert.Equal(expected, ComicInfo.ConvertAgeRatingToEnum(input));
    }

    [Fact]
    public void ConvertAgeRatingToEnum_ShouldCompareCaseInsensitive()
    {
        Assert.Equal(AgeRating.RatingPending, ComicInfo.ConvertAgeRatingToEnum("rating pending"));
    }
    #endregion

    #region ASIN/ISBN/GTIN

    [Theory]
    [InlineData("0-306-40615-2")] // ISBN-10
    [InlineData("978-0-306-40615-7")] // ISBN-13
    [InlineData("99921-58-10-7")]
    [InlineData("85-359-0277-5")]
    public void IsValid(string code)
    {
        // Note: ASIN's starting with "B0" are not able to be converted to ISBN
        Assert.Equal(code, ComicInfoExtensions.ParseGtin(code));
    }

    [Theory]
    [InlineData("001234567890")]
    [InlineData("9504000059437 ")]
    public void IsInvalid(string code)
    {
        Assert.Equal(string.Empty, ComicInfoExtensions.ParseGtin(code));
    }

    [Fact]
    public void CleanComicInfo_KeepsIsbn_WhenThereIsNoGtin()
    {
        // PDFs and EPUBs set Isbn directly (XMP prism:isbn, OPF identifier) and have no GTIN
        var info = new ComicInfo { Isbn = "9780691017846" };

        info.CleanComicInfo();

        Assert.Equal("9780691017846", info.Isbn);
    }

    [Fact]
    public void CleanComicInfo_TakesIsbnFromGtin_WhenGtinIsSet()
    {
        var info = new ComicInfo { Isbn = "9780691017846", GTIN = "978-0-306-40615-7" };

        info.CleanComicInfo();

        Assert.Equal("978-0-306-40615-7", info.Isbn);
    }

    [Fact]
    public void CleanComicInfo_ClearsIsbn_WhenGtinIsNotAnIsbn()
    {
        var info = new ComicInfo { Isbn = "9780691017846", GTIN = "001234567890" };

        info.CleanComicInfo();

        Assert.Equal(string.Empty, info.Isbn);
    }

    [Fact]
    public void CleanComicInfo_KeepsAGtinThatIsNotAnIsbnAsTheUpc()
    {
        var info = new ComicInfo { GTIN = "725130260130" };

        info.CleanComicInfo();

        Assert.Equal("upc:725130260130", info.Identifiers);
    }

    [Fact]
    public void CleanComicInfo_AGtinThatIsAnIsbnIsNoUpc()
    {
        var info = new ComicInfo { GTIN = "978-0-306-40615-7" };

        info.CleanComicInfo();

        Assert.Equal(string.Empty, info.Identifiers);
    }
    #endregion
}
