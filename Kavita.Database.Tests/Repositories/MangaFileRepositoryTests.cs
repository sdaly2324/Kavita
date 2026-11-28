using System.Linq;
using System.Threading.Tasks;
using Kavita.API.Database;
using Kavita.Models.Builders;
using Kavita.Models.DTOs.Deletion;
using Kavita.Models.Entities;
using Kavita.Models.Entities.Enums;
using Kavita.Services.Builders;
using Xunit;
using Xunit.Abstractions;

namespace Kavita.Database.Tests.Repositories;

public class MangaFileRepositoryTests(ITestOutputHelper testOutputHelper) : AbstractDbTest(testOutputHelper)
{
    #region GetFilesToDeleteAsync

    private static Chapter BookChapter(string number, string filePath)
    {
        return new ChapterBuilder(number)
            .WithFile(new MangaFileBuilder(filePath, MangaFormat.Epub).Build())
            .Build();
    }

    private static Volume VolumeOf(string number, params Chapter[] chapters)
    {
        var volume = new VolumeBuilder(number).Build();
        foreach (var chapter in chapters) volume.Chapters.Add(chapter);
        return volume;
    }

    private static async Task AddLibrary(IUnitOfWork unitOfWork, string[] roots, params Series[] series)
    {
        var builder = new LibraryBuilder("Books", LibraryType.Book);
        foreach (var root in roots) builder.WithFolderPath(new FolderPathBuilder(root).Build());
        foreach (var s in series) builder.WithSeries(s);
        unitOfWork.LibraryRepository.Add(builder.Build());
        await unitOfWork.CommitAsync();
    }

    [Fact]
    public async Task GetFilesToDelete_Chapters_ReturnsOnlyThoseChaptersFiles()
    {
        var (unitOfWork, _, _) = await CreateDatabase();
        var first = BookChapter("1", "C:/lib/a/Series/Book 1.epub");
        var second = BookChapter("2", "C:/lib/a/Series/Book 2.epub");
        await AddLibrary(unitOfWork, ["C:/lib/a/"],
            new SeriesBuilder("Series").WithVolume(VolumeOf("1", first, second)).Build());

        var files = await unitOfWork.MangaFileRepository.GetFilesToDeleteAsync(DeleteScope.Chapters, [first.Id]);

        Assert.Equal(["C:/lib/a/Series/Book 1.epub"], files.Select(f => f.FilePath));
    }

    [Fact]
    public async Task GetFilesToDelete_Volumes_ReturnsEveryChapterFileInTheVolume()
    {
        var (unitOfWork, _, _) = await CreateDatabase();
        var volume = VolumeOf("1",
            BookChapter("1", "C:/lib/a/S/1.epub"),
            BookChapter("2", "C:/lib/a/S/2.epub"),
            BookChapter("3", "C:/lib/a/S/3.epub"));
        var other = VolumeOf("2", BookChapter("4", "C:/lib/a/S/4.epub"));
        await AddLibrary(unitOfWork, ["C:/lib/a/"], new SeriesBuilder("S").WithVolume(volume).WithVolume(other).Build());

        var files = await unitOfWork.MangaFileRepository.GetFilesToDeleteAsync(DeleteScope.Volumes, [volume.Id]);

        Assert.Equal(["C:/lib/a/S/1.epub", "C:/lib/a/S/2.epub", "C:/lib/a/S/3.epub"],
            files.Select(f => f.FilePath).Order());
    }

    [Fact]
    public async Task GetFilesToDelete_Series_ReturnsAllFilesOfTheSeries_NotOtherSeries()
    {
        var (unitOfWork, _, _) = await CreateDatabase();
        var wanted = new SeriesBuilder("Wanted")
            .WithVolume(VolumeOf("1", BookChapter("1", "C:/lib/a/W/1.epub")))
            .WithVolume(VolumeOf("2", BookChapter("1", "C:/lib/a/W/2.epub")))
            .Build();
        var kept = new SeriesBuilder("Kept")
            .WithVolume(VolumeOf("1", BookChapter("1", "C:/lib/a/K/1.epub")))
            .Build();
        await AddLibrary(unitOfWork, ["C:/lib/a/"], wanted, kept);

        var files = await unitOfWork.MangaFileRepository.GetFilesToDeleteAsync(DeleteScope.Series, [wanted.Id]);

        Assert.Equal(["C:/lib/a/W/1.epub", "C:/lib/a/W/2.epub"], files.Select(f => f.FilePath).Order());
    }

    [Fact]
    public async Task GetFilesToDelete_CarriesEveryLibraryRoot()
    {
        var (unitOfWork, _, _) = await CreateDatabase();
        var chapter = BookChapter("1", "C:/lib/b/S/1.epub");
        await AddLibrary(unitOfWork, ["C:/lib/a/", "C:/lib/b/"],
            new SeriesBuilder("S").WithVolume(VolumeOf("1", chapter)).Build());

        var file = Assert.Single(await unitOfWork.MangaFileRepository.GetFilesToDeleteAsync(DeleteScope.Chapters, [chapter.Id]));

        Assert.Equal(["C:/lib/a/", "C:/lib/b/"], file.LibraryRoots.Order());
    }

    [Fact]
    public async Task GetFilesToDelete_UnknownIds_Empty()
    {
        var (unitOfWork, _, _) = await CreateDatabase();
        await AddLibrary(unitOfWork, ["C:/lib/a/"],
            new SeriesBuilder("S").WithVolume(VolumeOf("1", BookChapter("1", "C:/lib/a/S/1.epub"))).Build());

        Assert.Empty(await unitOfWork.MangaFileRepository.GetFilesToDeleteAsync(DeleteScope.Series, [999]));
    }

    #endregion
}
