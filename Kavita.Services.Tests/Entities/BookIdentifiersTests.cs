using Kavita.Models.Metadata;

namespace Kavita.Services.Tests.Entities;

public class BookIdentifiersTests
{
    [Fact]
    public void Add_ToAnEmptyList_IsSchemeColonId()
    {
        Assert.Equal("amazon:B005LDTPOS", BookIdentifiers.Add(string.Empty, "amazon", "B005LDTPOS"));
    }

    [Fact]
    public void Add_AppendsAfterACommaInFileOrder()
    {
        Assert.Equal("amazon:B005LDTPOS,goodreads:132299490", BookIdentifiers.Add("amazon:B005LDTPOS", "goodreads", "132299490"));
    }

    [Fact]
    public void Add_LowercasesTheScheme()
    {
        Assert.Equal("barnesnoble:w/crackd-pot-trail-steven-erikson/1100275501",
            BookIdentifiers.Add(string.Empty, "BARNESNOBLE", "w/crackd-pot-trail-steven-erikson/1100275501"));
    }

    [Theory]
    [InlineData("oclc", "urn:oclc:18250803", "oclc:18250803")]
    [InlineData("lccn", "lccn:52009760", "lccn:52009760")]
    [InlineData("lccn", "LCCN:52009760", "lccn:52009760")]
    public void Add_DropsTheSchemeWhenTheValueRepeatsIt(string scheme, string value, string expected)
    {
        Assert.Equal(expected, BookIdentifiers.Add(string.Empty, scheme, value));
    }

    [Fact]
    public void Add_TrimsSpacesAndInvisibleMarks()
    {
        // Seen in the library: dc:identifier scheme "asin ‏" with value "‎ B006C3M1WY"
        Assert.Equal("asin:B006C3M1WY", BookIdentifiers.Add(string.Empty, "asin ‏", "‎ B006C3M1WY"));
    }

    [Fact]
    public void Add_KeepsTheFirstIdForAScheme()
    {
        Assert.Equal("amazon:B005LDTPOS", BookIdentifiers.Add("amazon:B005LDTPOS", "AMAZON", "0765324253"));
    }

    [Theory]
    [InlineData("uuid")]
    [InlineData("calibre")]
    [InlineData("isbn")]
    [InlineData("url")]
    [InlineData("uri")]
    [InlineData("guid")]
    [InlineData("http")]
    [InlineData("https")]
    public void Add_SkipsSchemesThatAreNotExternalIds(string scheme)
    {
        Assert.Equal("amazon:B005LDTPOS", BookIdentifiers.Add("amazon:B005LDTPOS", scheme, "a59eb6a3-eb47-4375-97ac-16642fb50096"));
    }

    [Theory]
    [InlineData("", "B005LDTPOS")]
    [InlineData("amazon", "")]
    [InlineData("amazon", "   ")]
    [InlineData("amazon", null)]
    [InlineData("urn:isbn/9780007444267", "9780007444267")]
    [InlineData("amazon", "B005LDTPOS,B00BVJG468")]
    public void Add_SkipsABlankOrUnusablePair(string scheme, string? value)
    {
        Assert.Equal(string.Empty, BookIdentifiers.Add(string.Empty, scheme, value));
    }
}
