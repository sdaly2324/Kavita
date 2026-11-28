using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Kavita.API.Database;
using Kavita.Common.Extensions;
using Kavita.Models.Builders;
using Kavita.Models.Constants;
using Kavita.Models.DTOs;
using Kavita.Models.Entities;
using Kavita.Models.Entities.Enums;
using Kavita.Models.Entities.Metadata;
using Kavita.Models.Entities.User;
using Kavita.Models.Parser;
using Kavita.Services.Builders;
using Xunit;
using Xunit.Abstractions;

namespace Kavita.Database.Tests.Repositories;

public class SeriesRepositoryTests(ITestOutputHelper testOutputHelper) : AbstractDbTest(testOutputHelper)
{
    private static async Task SetupSeriesData(IUnitOfWork unitOfWork)
    {
        var library = new LibraryBuilder("GetFullSeriesByAnyName Manga", LibraryType.Manga)
            .WithFolderPath(new FolderPathBuilder(Root + "data/manga/").Build())
            .WithSeries(new SeriesBuilder("The Idaten Deities Know Only Peace")
                .WithLocalizedName("Heion Sedai no Idaten-tachi")
                .WithFormat(MangaFormat.Archive)
                .Build())
            .WithSeries(new SeriesBuilder("Hitomi-chan is Shy With Strangers")
                .WithLocalizedName("Hitomi-chan wa Hitomishiri")
                .WithFormat(MangaFormat.Archive)
                .Build())
            .Build();

        unitOfWork.LibraryRepository.Add(library);
        await unitOfWork.CommitAsync();
    }


    [Theory]
    [InlineData("The Idaten Deities Know Only Peace", MangaFormat.Archive, "", "The Idaten Deities Know Only Peace")] // Matching on series name in DB
    [InlineData("Heion Sedai no Idaten-tachi", MangaFormat.Archive, "The Idaten Deities Know Only Peace", "The Idaten Deities Know Only Peace")] // Matching on localized name in DB
    [InlineData("Heion Sedai no Idaten-tachi", MangaFormat.Pdf, "", null)]
    [InlineData("Hitomi-chan wa Hitomishiri", MangaFormat.Archive, "", "Hitomi-chan is Shy With Strangers")]
    public async Task GetFullSeriesByAnyName_Should(string seriesName, MangaFormat format, string localizedName, string? expected)
    {
        var (unitOfWork, _, _) = await CreateDatabase();
        await SetupSeriesData(unitOfWork);

        var series =
            await unitOfWork.SeriesRepository.GetFullSeriesByAnyName(seriesName, localizedName,
                2, format, false);
        if (expected == null)
        {
            Assert.Null(series);
        }
        else
        {
            Assert.NotNull(series);
            Assert.Equal(expected, series.Name);
        }
    }

    [Theory]
    // Collides with another series' Name
    [InlineData("The Idaten Deities Know Only Peace", MangaFormat.Archive, false)]
    // Collides with another series' LocalizedName
    [InlineData("Heion Sedai no Idaten-tachi", MangaFormat.Archive, false)]
    // Same name, different format - no collision
    [InlineData("The Idaten Deities Know Only Peace", MangaFormat.Pdf, true)]
    // Genuinely unique
    [InlineData("A Completely Unique Series Name", MangaFormat.Archive, true)]
    public async Task IsSeriesNameUniqueInLibraryAsync_ChecksAllNameColumns(string candidate, MangaFormat format, bool expectedUnique)
    {
        var (unitOfWork, _, _) = await CreateDatabase();
        await SetupSeriesData(unitOfWork);

        var isUnique = await unitOfWork.SeriesRepository.IsSeriesNameUniqueInLibraryAsync(
            2, format, candidate.ToNormalized(), 0);

        Assert.Equal(expectedUnique, isUnique);
    }

    [Fact]
    public async Task IsSeriesNameUniqueInLibraryAsync_ExcludesSelf()
    {
        var (unitOfWork, _, _) = await CreateDatabase();
        await SetupSeriesData(unitOfWork);

        var series = await unitOfWork.SeriesRepository.GetFullSeriesByAnyName(
            "The Idaten Deities Know Only Peace", "", 2, MangaFormat.Archive, false);
        Assert.NotNull(series);

        // A series never collides with itself
        var isUnique = await unitOfWork.SeriesRepository.IsSeriesNameUniqueInLibraryAsync(
            2, MangaFormat.Archive, series.NormalizedName, series.Id);

        Assert.True(isUnique);
    }

    // TODO: GetSeriesDtoForLibraryIdV2Async Tests (On Deck)


    #region RemoveSeriesNotInListAsync

    private static ParsedSeries ParsedKey(string folderName, MangaFormat format = MangaFormat.Archive)
    {
        return new ParsedSeries
        {
            Name = folderName,
            NormalizedName = folderName.ToNormalized(),
            Format = format
        };
    }

    /// <summary>
    /// Regression pin for the rename-then-full-scan bug: a series whose Name (and NormalizedName)
    /// was changed but whose OriginalName still matches the on-disk folder must be retained by the
    /// scanner cleanup, not deleted.
    /// </summary>
    [Fact]
    public async Task RemoveSeriesNotInListAsync_RetainsRenamedSeries_ViaOriginalName()
    {
        var (unitOfWork, _, _) = await CreateDatabase();

        var series = new SeriesBuilder("Batman").WithFormat(MangaFormat.Archive).Build();
        var library = new LibraryBuilder("Removal Test", LibraryType.Comic)
            .WithFolderPath(new FolderPathBuilder(Root + "data/comics/").Build())
            .WithSeries(series)
            .Build();
        unitOfWork.LibraryRepository.Add(library);
        await unitOfWork.CommitAsync();

        // Simulate a UI/K+ rename: Name/NormalizedName move off the folder name, OriginalName stays.
        series.Name = "The Dark Knight";
        series.NormalizedName = "The Dark Knight".ToNormalized();
        unitOfWork.SeriesRepository.Update(series);
        await unitOfWork.CommitAsync();

        // The folder on disk still parses as "Batman"
        var seen = new List<ParsedSeries> { ParsedKey("Batman") };
        var removed = await unitOfWork.SeriesRepository.RemoveSeriesNotInListAsync(seen, library.Id);

        Assert.Empty(removed);
    }

    /// <summary>
    /// Old behavior preserved: a series whose folder no longer exists (no parsed key matches by any
    /// name) is still removed.
    /// </summary>
    [Fact]
    public async Task RemoveSeriesNotInListAsync_RemovesSeriesNoLongerOnDisk()
    {
        var (unitOfWork, _, _) = await CreateDatabase();

        var batman = new SeriesBuilder("Batman").WithFormat(MangaFormat.Archive).Build();
        var superman = new SeriesBuilder("Superman").WithFormat(MangaFormat.Archive).Build();
        var library = new LibraryBuilder("Removal Test", LibraryType.Comic)
            .WithFolderPath(new FolderPathBuilder(Root + "data/comics/").Build())
            .WithSeries(batman)
            .WithSeries(superman)
            .Build();
        unitOfWork.LibraryRepository.Add(library);
        await unitOfWork.CommitAsync();

        // Only Batman is still on disk
        var seen = new List<ParsedSeries> { ParsedKey("Batman") };
        var removed = await unitOfWork.SeriesRepository.RemoveSeriesNotInListAsync(seen, library.Id);

        Assert.Single(removed);
        Assert.Equal("Superman", removed.First().Name);
    }

    [Fact]
    public async Task RemoveSeriesNotInListAsync_RetainsSeries_ViaLocalizedName()
    {
        var (unitOfWork, _, _) = await CreateDatabase();

        var series = new SeriesBuilder("My Dress-Up Darling")
            .WithLocalizedName("Sono Bisque Doll wa Koi wo Suru")
            .WithFormat(MangaFormat.Archive)
            .Build();
        var library = new LibraryBuilder("Removal Test", LibraryType.Manga)
            .WithFolderPath(new FolderPathBuilder(Root + "data/manga/").Build())
            .WithSeries(series)
            .Build();
        unitOfWork.LibraryRepository.Add(library);
        await unitOfWork.CommitAsync();

        // Folder parses to the localized name
        var seen = new List<ParsedSeries> { ParsedKey("Sono Bisque Doll wa Koi wo Suru") };
        var removed = await unitOfWork.SeriesRepository.RemoveSeriesNotInListAsync(seen, library.Id);

        Assert.Empty(removed);
    }

    /// <summary>
    /// Format still discriminates identity: a same-named parsed key of a different format does not
    /// keep an Archive series alive.
    /// </summary>
    [Fact]
    public async Task RemoveSeriesNotInListAsync_FormatDiscriminates()
    {
        var (unitOfWork, _, _) = await CreateDatabase();

        var series = new SeriesBuilder("Batman").WithFormat(MangaFormat.Archive).Build();
        var library = new LibraryBuilder("Removal Test", LibraryType.Comic)
            .WithFolderPath(new FolderPathBuilder(Root + "data/comics/").Build())
            .WithSeries(series)
            .Build();
        unitOfWork.LibraryRepository.Add(library);
        await unitOfWork.CommitAsync();

        var seen = new List<ParsedSeries> { ParsedKey("Batman", MangaFormat.Pdf) };
        var removed = await unitOfWork.SeriesRepository.RemoveSeriesNotInListAsync(seen, library.Id);

        Assert.Single(removed);
        Assert.Equal("Batman", removed.First().Name);
    }

    [Fact]
    public async Task RemoveSeriesNotInListAsync_RetainsSeries_ViaExistingSeriesId()
    {
        var (unitOfWork, _, _) = await CreateDatabase();

        var series = new SeriesBuilder("Spice and Wolf").WithFormat(MangaFormat.Archive).Build();
        var library = new LibraryBuilder("Removal Test", LibraryType.Manga)
            .WithFolderPath(new FolderPathBuilder(Root + "data/manga/").Build())
            .WithSeries(series)
            .Build();
        unitOfWork.LibraryRepository.Add(library);
        await unitOfWork.CommitAsync();

        var key = ParsedKey("Ookami to Koushinryou");
        key.ExistingSeriesId = series.Id;
        var removed = await unitOfWork.SeriesRepository.RemoveSeriesNotInListAsync([key], library.Id);

        Assert.Empty(removed);
    }

    #endregion

    #region Folder lookups

    private static Series SeriesInFolder(string name, string? folderPath, string? lowestFolderPath)
    {
        var series = new SeriesBuilder(name).WithFormat(MangaFormat.Archive).Build();
        series.FolderPath = folderPath;
        series.LowestFolderPath = lowestFolderPath;
        return series;
    }

    private static async Task<Library> AddLibrary(IUnitOfWork unitOfWork, string root, params Series[] series)
    {
        var builder = new LibraryBuilder("Folder Lookups", LibraryType.Manga)
            .WithFolderPath(new FolderPathBuilder(root).Build());
        foreach (var s in series)
        {
            builder.WithSeries(s);
        }

        var library = builder.Build();
        unitOfWork.LibraryRepository.Add(library);
        await unitOfWork.CommitAsync();
        return library;
    }

    [Fact]
    public async Task GetFolderPathMapAsync_KeysFolderPathAndLowestFolderPath()
    {
        var (unitOfWork, _, _) = await CreateDatabase();
        var library = await AddLibrary(unitOfWork, Root,
            SeriesInFolder("Accel World", Root + "Accel World", Root + "Accel World"),
            SeriesInFolder("Higurashi Arc 1", Root + "Higurashi", Root + "Higurashi/Arc 1"),
            SeriesInFolder("Higurashi Arc 2", Root + "Higurashi", Root + "Higurashi/Arc 2"),
            SeriesInFolder("No Folder", null, null));

        var map = await unitOfWork.SeriesRepository.GetFolderPathMapAsync(library.Id);

        Assert.Equal([Root + "Accel World", Root + "Higurashi", Root + "Higurashi/Arc 1", Root + "Higurashi/Arc 2"], map.Keys.Order());
        Assert.Single(map[Root + "Accel World"]);
        Assert.Equal(["Higurashi Arc 1", "Higurashi Arc 2"], map[Root + "Higurashi"].Select(s => s.SeriesName).Order());
    }


    [Fact]
    public async Task GetFolderPathMapAsync_IgnoresLowestFolderPathOutsideLibrary()
    {
        var (unitOfWork, _, _) = await CreateDatabase();
        var library = await AddLibrary(unitOfWork, "M:/",
            SeriesInFolder("Higurashi Arc 1", "M:/Higurashi When They Cry", "M:"));

        var map = await unitOfWork.SeriesRepository.GetFolderPathMapAsync(library.Id);

        Assert.Equal(["M:/Higurashi When They Cry"], map.Keys);
    }

    [Fact]
    public async Task GetSeriesThatContainsLowestFolderPathAsync_FileInOwnFolder()
    {
        var (unitOfWork, _, _) = await CreateDatabase();
        var library = await AddLibrary(unitOfWork, Root,
            SeriesInFolder("Accel World", Root + "Accel World", Root + "Accel World"),
            SeriesInFolder("Accel World Dural", Root + "Accel World  Dural - Magisa Garden", Root + "Accel World  Dural - Magisa Garden"));

        var series = await unitOfWork.SeriesRepository.GetSeriesThatContainsLowestFolderPathAsync(library.Id, Root + "Accel World/Accel World v01.cbz");

        Assert.Equal(["Accel World"], series.Select(s => s.Name));
    }

    [Fact]
    public async Task GetSeriesThatContainsLowestFolderPathAsync_SiblingPrefix()
    {
        var (unitOfWork, _, _) = await CreateDatabase();
        var library = await AddLibrary(unitOfWork, Root,
            SeriesInFolder("Accel World", Root + "Accel World", Root + "Accel World"),
            SeriesInFolder("Accel World Dural", Root + "Accel World  Dural - Magisa Garden", Root + "Accel World  Dural - Magisa Garden"));

        var series = await unitOfWork.SeriesRepository.GetSeriesThatContainsLowestFolderPathAsync(library.Id,
            Root + "Accel World  Dural - Magisa Garden/Accel World Dural v01.cbz");

        Assert.Equal(["Accel World Dural"], series.Select(s => s.Name));
    }

    [Fact]
    public async Task GetSeriesThatContainsLowestFolderPathAsync_SiblingFolderWithNoSeries_MatchesNothing()
    {
        var (unitOfWork, _, _) = await CreateDatabase();
        var library = await AddLibrary(unitOfWork, Root, SeriesInFolder("Spice and Wolf", Root + "Spice and Wolf", Root + "Spice and Wolf"));

        var series = await unitOfWork.SeriesRepository.GetSeriesThatContainsLowestFolderPathAsync(library.Id,
            Root + "Spice and Wolf Extras/Spice and Wolf Extras v01.cbz");

        Assert.Empty(series);
    }

    [Fact]
    public async Task GetSeriesThatContainsLowestFolderPathAsync_UnderscoreIsLiteral()
    {
        var (unitOfWork, _, _) = await CreateDatabase();
        var library = await AddLibrary(unitOfWork, Root, SeriesInFolder("Foo Bar", Root + "Foo_Bar", Root + "Foo_Bar"));

        var series = await unitOfWork.SeriesRepository.GetSeriesThatContainsLowestFolderPathAsync(library.Id, Root + "FooXBar/FooXBar v01.cbz");

        Assert.Empty(series);
    }

    [Fact]
    public async Task GetSeriesThatContainsLowestFolderPathAsync_CaseMatters()
    {
        var (unitOfWork, _, _) = await CreateDatabase();
        var library = await AddLibrary(unitOfWork, "/manga/", SeriesInFolder("Real", "/manga/Real", "/manga/Real"));

        var series = await unitOfWork.SeriesRepository.GetSeriesThatContainsLowestFolderPathAsync(library.Id, "/manga/REAL/REAL v01.cbz");

        Assert.Empty(series);
    }

    [Fact]
    public async Task GetSeriesThatContainsLowestFolderPathAsync_DeepestMatchWins()
    {
        var (unitOfWork, _, _) = await CreateDatabase();
        var library = await AddLibrary(unitOfWork, Root,
            SeriesInFolder("Higurashi", Root + "Higurashi", Root + "Higurashi"),
            SeriesInFolder("Higurashi Arc 1", Root + "Higurashi", Root + "Higurashi/Arc 1"));

        var series = await unitOfWork.SeriesRepository.GetSeriesThatContainsLowestFolderPathAsync(library.Id, Root + "Higurashi/Arc 1/Vol. 1");

        Assert.Equal(["Higurashi Arc 1"], series.Select(s => s.Name));
    }

    [Fact]
    public async Task GetSeriesThatContainsLowestFolderPathAsync_SharedFolder_ReturnsAll()
    {
        var (unitOfWork, _, _) = await CreateDatabase();
        var library = await AddLibrary(unitOfWork, Root,
            SeriesInFolder("Twilight Princess", Root + "The Legend of Zelda", Root + "The Legend of Zelda"),
            SeriesInFolder("Ocarina of Time", Root + "The Legend of Zelda", Root + "The Legend of Zelda"));

        var series = await unitOfWork.SeriesRepository.GetSeriesThatContainsLowestFolderPathAsync(library.Id, Root + "The Legend of Zelda/new.cbz");

        Assert.Equal(2, series.Count);
    }

    [Fact]
    public async Task GetSeriesThatContainsLowestFolderPathAsync_FolderInTwoLibraries_OnlyThatLibrary()
    {
        var (unitOfWork, _, _) = await CreateDatabase();
        await AddLibrary(unitOfWork, Root, SeriesInFolder("Zombie Tales", Root + "Comics", Root + "Comics/Zombie Tales"));
        var comics = await AddLibrary(unitOfWork, Root + "Comics",
            SeriesInFolder("Zombie Tales", Root + "Comics/Zombie Tales", Root + "Comics/Zombie Tales"));

        var series = await unitOfWork.SeriesRepository.GetSeriesThatContainsLowestFolderPathAsync(comics.Id, Root + "Comics/Zombie Tales");

        Assert.Equal(comics.Id, Assert.Single(series).LibraryId);
    }

    [Fact]
    public async Task GetSeriesByFolderPathAsync_MatchesFolderPathOrLowestFolderPath()
    {
        var (unitOfWork, _, _) = await CreateDatabase();
        var library = await AddLibrary(unitOfWork, Root,
            SeriesInFolder("Higurashi Arc 1", Root + "Higurashi", Root + "Higurashi/Arc 1"));

        Assert.Single(await unitOfWork.SeriesRepository.GetSeriesByFolderPathAsync(library.Id, Root + "Higurashi"));
        Assert.Single(await unitOfWork.SeriesRepository.GetSeriesByFolderPathAsync(library.Id, Root + "Higurashi/Arc 1"));
        Assert.Empty(await unitOfWork.SeriesRepository.GetSeriesByFolderPathAsync(library.Id, Root + "Higurashi/Arc 2"));
    }

    [Fact]
    public async Task GetSeriesByFolderPathAsync_SharedPublisherFolder_ReturnsAll()
    {
        var (unitOfWork, _, _) = await CreateDatabase();
        var library = await AddLibrary(unitOfWork, Root,
            SeriesInFolder("Easy Menu", Root + "Other/Cooking", Root + "Other/Cooking/Easy Menu"),
            SeriesInFolder("Salt Fat Acid Heat", Root + "Other/Cooking", Root + "Other/Cooking/Salt Fat Acid Heat"));

        var series = await unitOfWork.SeriesRepository.GetSeriesByFolderPathAsync(library.Id, Root + "Other/Cooking");

        Assert.Equal(2, series.Count);
    }

    #endregion

    #region HasAnySeriesForUserAsync

    [Fact]
    public async Task HasAnySeriesForUser_AgeRestrictedOnly_ReturnsFalse()
    {
        var (unitOfWork, context, _) = await CreateDatabase();
        var library = new LibraryBuilder("Manga")
            .WithSeries(new SeriesBuilder("Mature Series")
                .WithMetadata(new SeriesMetadataBuilder().WithAgeRating(AgeRating.Mature).Build())
                .Build())
            .Build();
        var user = new AppUserBuilder("eva", "eva@example.com").Build();
        user.AgeRestriction = AgeRating.Teen;
        user.Libraries.Add(library);
        context.Users.Add(user);
        await context.SaveChangesAsync();

        Assert.False(await unitOfWork.SeriesRepository.HasAnySeriesForUserAsync(user.Id));

        library.Series.Add(new SeriesBuilder("Teen Series")
            .WithMetadata(new SeriesMetadataBuilder().WithAgeRating(AgeRating.Teen).Build())
            .Build());
        await context.SaveChangesAsync();

        Assert.True(await unitOfWork.SeriesRepository.HasAnySeriesForUserAsync(user.Id));
    }

    [Fact]
    public async Task HasAnySeriesForUser_NoLibraryAccess_ReturnsFalse()
    {
        var (unitOfWork, context, _) = await CreateDatabase();
        var hidden = new LibraryBuilder("Hidden").WithSeries(new SeriesBuilder("Hidden Series").Build()).Build();
        var granted = new LibraryBuilder("Granted").Build();
        var user = new AppUserBuilder("mila", "mila@example.com").Build();
        user.Libraries.Add(granted);
        context.Library.Add(hidden);
        context.Users.Add(user);
        await context.SaveChangesAsync();

        Assert.False(await unitOfWork.SeriesRepository.HasAnySeriesForUserAsync(user.Id));

        granted.Series.Add(new SeriesBuilder("Granted Series").Build());
        await context.SaveChangesAsync();

        Assert.True(await unitOfWork.SeriesRepository.HasAnySeriesForUserAsync(user.Id));
    }

    #endregion

    #region BookCount

    private static Volume VolumeOfBooks(string volumeNumber, int books, bool isSpecial = false)
    {
        var volume = new VolumeBuilder(volumeNumber).Build();
        for (var i = 1; i <= books; i++)
        {
            volume.Chapters.Add(new ChapterBuilder(isSpecial ? ParserConstants.DefaultChapter : i.ToString())
                .WithIsSpecial(isSpecial)
                .Build());
        }
        return volume;
    }

    /// <summary>
    /// A library with the given series, readable by a new user. Returns that user's id.
    /// </summary>
    private static async Task<int> AddReadableLibrary(IUnitOfWork unitOfWork, DataContext context, params Series[] series)
    {
        var builder = new LibraryBuilder("Book Count", LibraryType.Book)
            .WithIncludeInDashboard(true)
            .WithFolderPath(new FolderPathBuilder(Root + "data/books/").Build());
        foreach (var s in series)
        {
            builder.WithSeries(s);
        }
        var library = builder.Build();
        unitOfWork.LibraryRepository.Add(library);
        await unitOfWork.CommitAsync();

        var user = new AppUserBuilder("reader", "reader@example.com").WithLibrary(library).Build();
        context.AppUser.Add(user);
        await context.SaveChangesAsync();
        return user.Id;
    }

    private async Task<SeriesDto> SeriesDtoOf(Series series)
    {
        var (unitOfWork, context, _) = await CreateDatabase();
        var userId = await AddReadableLibrary(unitOfWork, context, series);

        return Assert.Single(await unitOfWork.SeriesRepository.GetSeriesDtoForIdsAsync([series.Id], userId));
    }

    private async Task<int> BookCountOf(Series series) => (await SeriesDtoOf(series)).BookCount;

    [Fact]
    public async Task SeriesDto_BookCount_CountsOneBookPerVolume()
    {
        var series = new SeriesBuilder("The Defenders of Shannara").WithFormat(MangaFormat.Epub)
            .WithVolume(VolumeOfBooks("1", 1))
            .WithVolume(VolumeOfBooks("2", 1))
            .WithVolume(VolumeOfBooks("3", 1))
            .Build();

        Assert.Equal(3, await BookCountOf(series));
    }

    [Fact]
    public async Task SeriesDto_BookCount_CountsComicIssuesInOneVolume()
    {
        var series = new SeriesBuilder("Man-Eating Cow").WithFormat(MangaFormat.Archive)
            .WithVolume(VolumeOfBooks(ParserConstants.LooseLeafVolume, 3))
            .Build();

        Assert.Equal(3, await BookCountOf(series));
    }

    [Fact]
    public async Task SeriesDto_BookCount_SkipsSpecials()
    {
        var series = new SeriesBuilder("Kleopatra").WithFormat(MangaFormat.Epub)
            .WithVolume(VolumeOfBooks("1", 1))
            .WithVolume(VolumeOfBooks("2", 1))
            .WithVolume(VolumeOfBooks(ParserConstants.SpecialVolume, 1, isSpecial: true))
            .Build();

        Assert.Equal(2, await BookCountOf(series));
    }

    /// <summary>
    /// An omnibus counts as the books inside it (Sean, 2026-11-27): Bauchelain and Korbal Broach = the 01-03 omnibus
    /// (3 novellas) + 3 single books = 6.
    /// </summary>
    [Fact]
    public async Task SeriesDto_BookCount_CountsTheBooksInsideAnOmnibus()
    {
        var series = new SeriesBuilder("Bauchelain and Korbal Broach").WithFormat(MangaFormat.Epub)
            .WithVolume(VolumeOfBooks("1", 1))
            .WithVolume(VolumeOfBooks("4", 1))
            .WithVolume(VolumeOfBooks("5", 1))
            .WithVolume(VolumeOfBooks("6", 1))
            .Build();
        series.Volumes[0].Chapters[0].OmnibusCount = 3;

        Assert.Equal(6, await BookCountOf(series));
    }

    [Fact]
    public async Task SeriesDto_BookCount_IsTheOmnibusCountForASeriesThatIsOneOmnibus()
    {
        Assert.Equal(3, await BookCountOf(SingleBookSeries("The Sword of Shannara Trilogy", 3)));
    }

    [Fact]
    public async Task SeriesDto_BookCount_IsOneForASingleBook()
    {
        var series = new SeriesBuilder("Time Cat").WithFormat(MangaFormat.Epub)
            .WithVolume(VolumeOfBooks("1", 1))
            .Build();

        Assert.Equal(1, await BookCountOf(series));
    }

    /// <summary>
    /// The scanner stores a book with no volume number as a special in the special volume.
    /// </summary>
    [Fact]
    public async Task SeriesDto_BookCount_CountsAStandaloneBookStoredAsASpecial()
    {
        var series = new SeriesBuilder("Time Cat").WithFormat(MangaFormat.Epub)
            .WithVolume(VolumeOfBooks(ParserConstants.LooseLeafVolume, 1, isSpecial: true))
            .Build();

        Assert.Equal(1, await BookCountOf(series));
    }

    [Fact]
    public async Task SeriesDto_BookCount_CountsSpecialsWhenTheSeriesHasNothingElse()
    {
        var series = new SeriesBuilder("Unnumbered Pair").WithFormat(MangaFormat.Epub)
            .WithVolume(VolumeOfBooks(ParserConstants.LooseLeafVolume, 2, isSpecial: true))
            .Build();

        Assert.Equal(2, await BookCountOf(series));
    }

    [Fact]
    public async Task SeriesDto_BookCount_IsZeroForASeriesWithNoBooks()
    {
        var series = new SeriesBuilder("Empty").WithFormat(MangaFormat.Epub).Build();

        Assert.Equal(0, await BookCountOf(series));
    }

    /// <summary>
    /// The Recently Updated card shows the whole series' size, not how many books arrived in the last 12 days
    /// (Sean, 2026-11-27: the same series must show the same number on every card).
    /// </summary>
    [Fact]
    public async Task RecentlyUpdated_BookCount_IsWholeSeries_NotJustRecentBooks()
    {
        var (unitOfWork, context, _) = await CreateDatabase();
        var series = new SeriesBuilder("The Defenders of Shannara").WithFormat(MangaFormat.Epub)
            .WithVolume(VolumeOfBooks("1", 1))
            .WithVolume(VolumeOfBooks("2", 1))
            .WithVolume(VolumeOfBooks("3", 1))
            .Build();
        var monthAgo = DateTime.Now.AddDays(-30);
        foreach (var chapter in series.Volumes.Where(v => v.Name != "3").SelectMany(v => v.Chapters))
        {
            chapter.Created = monthAgo;
            chapter.CreatedUtc = monthAgo.ToUniversalTime();
        }
        var userId = await AddReadableLibrary(unitOfWork, context, series);

        var grouped = Assert.Single(await unitOfWork.SeriesRepository.GetRecentlyUpdatedSeriesAsync(userId, null));

        Assert.Equal(3, grouped.BookCount);
        Assert.Equal(1, grouped.Count); // still "added recently", for API clients that read it
    }

    [Fact]
    public async Task RecentlyUpdated_BookCount_CountsAStandaloneBookStoredAsASpecial()
    {
        var (unitOfWork, context, _) = await CreateDatabase();
        var series = new SeriesBuilder("Time Cat").WithFormat(MangaFormat.Epub)
            .WithVolume(VolumeOfBooks(ParserConstants.LooseLeafVolume, 1, isSpecial: true))
            .Build();
        var userId = await AddReadableLibrary(unitOfWork, context, series);

        var grouped = Assert.Single(await unitOfWork.SeriesRepository.GetRecentlyUpdatedSeriesAsync(userId, null));

        Assert.Equal(1, grouped.BookCount);
    }

    #endregion

    #region MissingCount / ComingCount

    /// <summary>
    /// Tags the chapters of the given volumes (by index) with a genre, like a [MISSING] / [COMING] stub file is.
    /// </summary>
    private static void TagVolumes(Series series, Genre genre, params int[] volumeIndexes)
    {
        foreach (var index in volumeIndexes)
        {
            foreach (var chapter in series.Volumes[index].Chapters)
            {
                chapter.Genres.Add(genre);
            }
        }
    }

    /// <summary>
    /// A 6-book series: books 1-3 owned, 4-5 Missing stubs, 6 a Coming stub.
    /// </summary>
    private static Series SeriesWithStubs(Genre missing, Genre coming)
    {
        var builder = new SeriesBuilder("The Dresden Files").WithFormat(MangaFormat.Epub);
        for (var i = 1; i <= 6; i++)
        {
            builder.WithVolume(VolumeOfBooks(i.ToString(), 1));
        }
        var series = builder.Build();
        TagVolumes(series, missing, 3, 4);
        TagVolumes(series, coming, 5);
        return series;
    }

    [Fact]
    public async Task SeriesDto_MissingAndComingCounts_CountTheStubsByGenre()
    {
        var dto = await SeriesDtoOf(SeriesWithStubs(new GenreBuilder("Missing").Build(), new GenreBuilder("Coming").Build()));

        Assert.Equal(2, dto.MissingCount);
        Assert.Equal(1, dto.ComingCount);
    }

    /// <summary>
    /// Sean, 2026-11-28: the green count keeps counting every book, stubs included.
    /// </summary>
    [Fact]
    public async Task SeriesDto_BookCount_StillIncludesTheStubs()
    {
        var dto = await SeriesDtoOf(SeriesWithStubs(new GenreBuilder("Missing").Build(), new GenreBuilder("Coming").Build()));

        Assert.Equal(6, dto.BookCount);
    }

    [Fact]
    public async Task SeriesDto_MissingAndComingCounts_AreZeroWithoutStubs()
    {
        var series = new SeriesBuilder("Time Cat").WithFormat(MangaFormat.Epub)
            .WithVolume(VolumeOfBooks("1", 1))
            .WithVolume(VolumeOfBooks("2", 1))
            .Build();
        TagVolumes(series, new GenreBuilder("Fantasy").Build(), 0, 1);

        var dto = await SeriesDtoOf(series);

        Assert.Equal(0, dto.MissingCount);
        Assert.Equal(0, dto.ComingCount);
    }

    /// <summary>
    /// A stub with no volume number is stored as a special, like any unnumbered book.
    /// </summary>
    [Fact]
    public async Task SeriesDto_MissingCount_CountsAStubStoredAsASpecial()
    {
        var series = new SeriesBuilder("Kleopatra").WithFormat(MangaFormat.Epub)
            .WithVolume(VolumeOfBooks("1", 1))
            .WithVolume(VolumeOfBooks(ParserConstants.SpecialVolume, 1, isSpecial: true))
            .Build();
        TagVolumes(series, new GenreBuilder("Missing").Build(), 1);

        Assert.Equal(1, (await SeriesDtoOf(series)).MissingCount);
    }

    /// <summary>
    /// Kavita matches genres by their normalized title, so a stub spelling it "MISSING" still counts.
    /// </summary>
    [Fact]
    public async Task SeriesDto_MissingCount_IgnoresTheGenresSpelling()
    {
        var series = new SeriesBuilder("Time Cat").WithFormat(MangaFormat.Epub)
            .WithVolume(VolumeOfBooks("1", 1))
            .Build();
        TagVolumes(series, new GenreBuilder("MISSING").Build(), 0);

        Assert.Equal(1, (await SeriesDtoOf(series)).MissingCount);
    }

    /// <summary>
    /// A stub also carries its series' real genre (folder genre); it is still one missing book, not two.
    /// </summary>
    [Fact]
    public async Task SeriesDto_MissingCount_CountsAStubWithOtherGenresOnce()
    {
        var series = new SeriesBuilder("Time Cat").WithFormat(MangaFormat.Epub)
            .WithVolume(VolumeOfBooks("1", 1))
            .WithVolume(VolumeOfBooks("2", 1))
            .Build();
        TagVolumes(series, new GenreBuilder("Fantasy").Build(), 0, 1);
        TagVolumes(series, new GenreBuilder("Missing").Build(), 1);

        Assert.Equal(1, (await SeriesDtoOf(series)).MissingCount);
    }

    [Fact]
    public async Task RecentlyUpdated_CarriesTheMissingAndComingCounts()
    {
        var (unitOfWork, context, _) = await CreateDatabase();
        var userId = await AddReadableLibrary(unitOfWork, context,
            SeriesWithStubs(new GenreBuilder("Missing").Build(), new GenreBuilder("Coming").Build()));

        var grouped = Assert.Single(await unitOfWork.SeriesRepository.GetRecentlyUpdatedSeriesAsync(userId, null));

        Assert.Equal(2, grouped.MissingCount);
        Assert.Equal(1, grouped.ComingCount);
        Assert.Equal(6, grouped.BookCount);
    }

    #endregion

    #region Omnibus

    /// <summary>
    /// A one-book series whose lone book is stored as a special, like every unnumbered EPUB.
    /// </summary>
    private static Series SingleBookSeries(string name, int omnibusCount)
    {
        var series = new SeriesBuilder(name).WithFormat(MangaFormat.Epub)
            .WithVolume(VolumeOfBooks(ParserConstants.LooseLeafVolume, 1, isSpecial: true))
            .Build();
        series.Volumes[0].Chapters[0].OmnibusCount = omnibusCount;
        return series;
    }

    [Fact]
    public async Task RecentlyUpdated_BookCount_CountsTheBooksInsideAnOmnibus()
    {
        var (unitOfWork, context, _) = await CreateDatabase();
        var userId = await AddReadableLibrary(unitOfWork, context, SingleBookSeries("The Heritage of Shannara", 4));

        var grouped = Assert.Single(await unitOfWork.SeriesRepository.GetRecentlyUpdatedSeriesAsync(userId, null));

        Assert.Equal(4, grouped.BookCount);
    }

    [Fact]
    public async Task ChapterDto_CarriesTheOmnibusFieldsAndIdentifiers()
    {
        var (unitOfWork, context, _) = await CreateDatabase();
        var series = SingleBookSeries("The Sword of Shannara Trilogy", 3);
        var chapter = series.Volumes[0].Chapters[0];
        chapter.OmnibusContents = "The Sword of Shannara; The Elfstones of Shannara; The Wishsong of Shannara";
        chapter.Identifiers = "amazon:0345453751,goodreads:15575";
        var userId = await AddReadableLibrary(unitOfWork, context, series);

        var dto = await unitOfWork.ChapterRepository.GetChapterDtoAsync(chapter.Id, userId);

        Assert.NotNull(dto);
        Assert.Equal(3, dto.OmnibusCount);
        Assert.Equal("The Sword of Shannara; The Elfstones of Shannara; The Wishsong of Shannara", dto.OmnibusContents);
        Assert.Equal("amazon:0345453751,goodreads:15575", dto.Identifiers);
    }

    #endregion

    #region GetSeriesIdsWithoutVolumesAsync

    [Fact]
    public async Task GetSeriesIdsWithoutVolumes_ReturnsOnlyTheEmptiedSeries()
    {
        var (unitOfWork, context, _) = await CreateDatabase();
        var emptied = new SeriesBuilder("Emptied").Build();
        var kept = new SeriesBuilder("Kept").WithVolume(VolumeOfBooks("1", 1)).Build();
        await AddReadableLibrary(unitOfWork, context, emptied, kept);

        var ids = await unitOfWork.SeriesRepository.GetSeriesIdsWithoutVolumesAsync([emptied.Id, kept.Id]);

        Assert.Equal([emptied.Id], ids);
    }

    [Fact]
    public async Task GetSeriesIdsWithoutVolumes_IgnoresSeriesNotAskedAbout()
    {
        var (unitOfWork, context, _) = await CreateDatabase();
        var emptyButNotAsked = new SeriesBuilder("Other").Build();
        var kept = new SeriesBuilder("Kept").WithVolume(VolumeOfBooks("1", 1)).Build();
        await AddReadableLibrary(unitOfWork, context, emptyButNotAsked, kept);

        Assert.Empty(await unitOfWork.SeriesRepository.GetSeriesIdsWithoutVolumesAsync([kept.Id]));
    }

    #endregion
}
