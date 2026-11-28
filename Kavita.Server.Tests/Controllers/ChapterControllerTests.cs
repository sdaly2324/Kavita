using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Kavita.API.Database;
using Kavita.API.Services;
using Kavita.API.Services.SignalR;
using Kavita.Database;
using Kavita.Database.Tests;
using Kavita.Models.Builders;
using Kavita.Models.DTOs;
using Kavita.Models.Entities;
using Kavita.Server.Controllers;
using Kavita.Services.Builders;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using NSubstitute;
using Xunit.Abstractions;

namespace Kavita.Server.Tests.Controllers;

public class ChapterControllerTests(ITestOutputHelper outputHelper) : AbstractDbTest(outputHelper)
{
    #region DeleteChapter

    private static async Task<Series> AddSeries(DataContext context, params Volume[] volumes)
    {
        var builder = new SeriesBuilder("Kleopatra");
        foreach (var volume in volumes) builder.WithVolume(volume);
        var series = builder.Build();
        series.LibraryId = (await context.Library.FirstAsync()).Id;
        context.Series.Add(series);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        return series;
    }

    [Fact]
    public async Task DeleteChapter_OnlyBookOfOneOfTwoVolumes_KeepsTheSeriesAndTheOtherVolume()
    {
        var (unitOfWork, context, _) = await CreateDatabase();
        var book1 = new ChapterBuilder("1").Build();
        var book2 = new ChapterBuilder("1").Build();
        var volume1 = new VolumeBuilder("1").WithChapter(book1).Build();
        var volume2 = new VolumeBuilder("2").WithChapter(book2).Build();
        var series = await AddSeries(context, volume1, volume2);

        var result = await CreateController(unitOfWork).DeleteChapter(book2.Id);

        Assert.True(Assert.IsType<OkObjectResult>(result.Result).Value as bool?);
        context.ChangeTracker.Clear();
        Assert.True(await context.Series.AnyAsync(s => s.Id == series.Id));
        Assert.True(await context.Chapter.AnyAsync(c => c.Id == book1.Id));
        Assert.False(await context.Volume.AnyAsync(v => v.Id == volume2.Id));
    }

    [Fact]
    public async Task DeleteChapter_OnlyBookOfTheSeries_RemovesTheSeries()
    {
        var (unitOfWork, context, _) = await CreateDatabase();
        var book = new ChapterBuilder("1").Build();
        var series = await AddSeries(context, new VolumeBuilder("1").WithChapter(book).Build());

        await CreateController(unitOfWork).DeleteChapter(book.Id);

        context.ChangeTracker.Clear();
        Assert.False(await context.Series.AnyAsync(s => s.Id == series.Id));
    }

    [Fact]
    public async Task DeleteChapter_OneOfTwoBooksInAVolume_KeepsTheVolume()
    {
        var (unitOfWork, context, _) = await CreateDatabase();
        var book1 = new ChapterBuilder("1").Build();
        var book2 = new ChapterBuilder("2").Build();
        var volume = new VolumeBuilder("1").WithChapter(book1).WithChapter(book2).Build();
        var series = await AddSeries(context, volume);

        await CreateController(unitOfWork).DeleteChapter(book2.Id);

        context.ChangeTracker.Clear();
        Assert.True(await context.Volume.AnyAsync(v => v.Id == volume.Id));
        Assert.True(await context.Chapter.AnyAsync(c => c.Id == book1.Id));
        Assert.True(await context.Series.AnyAsync(s => s.Id == series.Id));
    }

    #endregion

    #region DeleteMultipleChapters

    [Fact]
    public async Task DeleteMultipleChapters_EveryBookOfTheSeries_DeletesTheEmptiedSeries()
    {
        var (unitOfWork, context, _) = await CreateDatabase();
        var book1 = new ChapterBuilder("1").Build();
        var book2 = new ChapterBuilder("1").Build();
        var series = await AddSeries(context,
            new VolumeBuilder("1").WithChapter(book1).Build(), new VolumeBuilder("2").WithChapter(book2).Build());
        var seriesService = Substitute.For<ISeriesService>();

        await CreateController(unitOfWork, seriesService)
            .DeleteMultipleChapters(series.Id, new DeleteChaptersDto { ChapterIds = [book1.Id, book2.Id] });

        await seriesService.Received(1).DeleteMultipleSeries(Arg.Is<IList<int>>(ids => ids.SequenceEqual(new[] { series.Id })),
            Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task DeleteMultipleChapters_SomeBooks_KeepsTheSeries()
    {
        var (unitOfWork, context, _) = await CreateDatabase();
        var book1 = new ChapterBuilder("1").Build();
        var book2 = new ChapterBuilder("1").Build();
        var series = await AddSeries(context,
            new VolumeBuilder("1").WithChapter(book1).Build(), new VolumeBuilder("2").WithChapter(book2).Build());
        var seriesService = Substitute.For<ISeriesService>();

        await CreateController(unitOfWork, seriesService)
            .DeleteMultipleChapters(series.Id, new DeleteChaptersDto { ChapterIds = [book2.Id] });

        await seriesService.DidNotReceiveWithAnyArgs().DeleteMultipleSeries(default!, default);
        context.ChangeTracker.Clear();
        Assert.True(await context.Chapter.AnyAsync(c => c.Id == book1.Id));
    }

    #endregion

    private static ChapterController CreateController(IUnitOfWork unitOfWork, ISeriesService? seriesService = null)
    {
        return new ChapterController(unitOfWork, Substitute.For<ILocalizationService>(), Substitute.For<IEventHub>(),
            Substitute.For<IEntityNamingService>(), Substitute.For<ILogger<ChapterController>>(),
            Substitute.For<IDeletedFilesService>(), seriesService ?? Substitute.For<ISeriesService>())
        {
            ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext() }
        };
    }
}
