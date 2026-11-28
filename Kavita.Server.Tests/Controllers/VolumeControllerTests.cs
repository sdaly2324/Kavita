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
using Kavita.Models.DTOs.SignalR;
using Kavita.Models.Entities;
using Kavita.Server.Controllers;
using Kavita.Services.Builders;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using NSubstitute;
using Xunit.Abstractions;

namespace Kavita.Server.Tests.Controllers;

public class VolumeControllerTests(ITestOutputHelper outputHelper) : AbstractDbTest(outputHelper)
{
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

    private static Volume Book(string number) => new VolumeBuilder(number).WithChapter(new ChapterBuilder("1").Build()).Build();

    private static Task ReceivedSeriesDelete(ISeriesService seriesService, int seriesId) =>
        seriesService.Received(1).DeleteMultipleSeries(Arg.Is<IList<int>>(ids => ids.SequenceEqual(new[] { seriesId })),
            Arg.Any<CancellationToken>());

    [Fact]
    public async Task DeleteVolume_LastVolumeOfTheSeries_DeletesTheEmptiedSeries()
    {
        var (unitOfWork, context, _) = await CreateDatabase();
        var only = Book("1");
        var series = await AddSeries(context, only);
        var seriesService = Substitute.For<ISeriesService>();

        await CreateController(unitOfWork, seriesService).DeleteVolume(only.Id);

        await ReceivedSeriesDelete(seriesService, series.Id);
    }

    [Fact]
    public async Task DeleteVolume_OneOfTwoVolumes_KeepsTheSeries()
    {
        var (unitOfWork, context, _) = await CreateDatabase();
        var first = Book("1");
        var second = Book("2");
        await AddSeries(context, first, second);
        var seriesService = Substitute.For<ISeriesService>();

        await CreateController(unitOfWork, seriesService).DeleteVolume(second.Id);

        await seriesService.DidNotReceiveWithAnyArgs().DeleteMultipleSeries(default!, default);
        context.ChangeTracker.Clear();
        Assert.True(await context.Volume.AnyAsync(v => v.Id == first.Id));
    }

    [Fact]
    public async Task DeleteMultipleVolumes_EveryVolumeOfTheSeries_DeletesTheEmptiedSeries()
    {
        var (unitOfWork, context, _) = await CreateDatabase();
        var first = Book("1");
        var second = Book("2");
        var series = await AddSeries(context, first, second);
        var seriesService = Substitute.For<ISeriesService>();

        await CreateController(unitOfWork, seriesService).DeleteMultipleVolumes([first.Id, second.Id]);

        await ReceivedSeriesDelete(seriesService, series.Id);
    }

    [Fact]
    public async Task DeleteMultipleVolumes_SomeVolumes_KeepsTheSeries()
    {
        var (unitOfWork, context, _) = await CreateDatabase();
        var first = Book("1");
        var second = Book("2");
        var third = Book("3");
        await AddSeries(context, first, second, third);
        var seriesService = Substitute.For<ISeriesService>();

        await CreateController(unitOfWork, seriesService).DeleteMultipleVolumes([first.Id, second.Id]);

        await seriesService.DidNotReceiveWithAnyArgs().DeleteMultipleSeries(default!, default);
    }

    [Fact]
    public async Task DeleteMultipleVolumes_EmptiedSeries_SendsNoVolumeRemovedEvents()
    {
        // The series page reloads on VolumeRemoved; for a series that is about to be gone that reload 404s ("That url does
        // not exist"). The emptied series' SeriesRemoved (sent by the series delete) is the only event it should get.
        var (unitOfWork, context, _) = await CreateDatabase();
        var first = Book("1");
        var second = Book("2");
        await AddSeries(context, first, second);
        var seriesService = Substitute.For<ISeriesService>();
        var eventHub = Substitute.For<IEventHub>();

        await CreateController(unitOfWork, seriesService, eventHub).DeleteMultipleVolumes([first.Id, second.Id]);

        await eventHub.DidNotReceive().SendMessageAsync(MessageFactory.VolumeRemoved, Arg.Any<SignalRMessageDto>(),
            Arg.Any<bool>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task DeleteMultipleVolumes_SomeVolumes_SendsVolumeRemovedEvents()
    {
        var (unitOfWork, context, _) = await CreateDatabase();
        var first = Book("1");
        var second = Book("2");
        var third = Book("3");
        await AddSeries(context, first, second, third);
        var eventHub = Substitute.For<IEventHub>();

        await CreateController(unitOfWork, Substitute.For<ISeriesService>(), eventHub).DeleteMultipleVolumes([first.Id, second.Id]);

        await eventHub.Received(2).SendMessageAsync(MessageFactory.VolumeRemoved, Arg.Any<SignalRMessageDto>(),
            Arg.Any<bool>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task DeleteVolume_LastVolumeOfTheSeries_SendsNoVolumeRemovedEvent()
    {
        var (unitOfWork, context, _) = await CreateDatabase();
        var only = Book("1");
        await AddSeries(context, only);
        var eventHub = Substitute.For<IEventHub>();

        await CreateController(unitOfWork, Substitute.For<ISeriesService>(), eventHub).DeleteVolume(only.Id);

        await eventHub.DidNotReceive().SendMessageAsync(MessageFactory.VolumeRemoved, Arg.Any<SignalRMessageDto>(),
            Arg.Any<bool>(), Arg.Any<CancellationToken>());
    }

    private static VolumeController CreateController(IUnitOfWork unitOfWork, ISeriesService seriesService, IEventHub? eventHub = null)
    {
        return new VolumeController(unitOfWork, Substitute.For<ILocalizationService>(), eventHub ?? Substitute.For<IEventHub>(),
            Substitute.For<IDeletedFilesService>(), seriesService)
        {
            ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext() }
        };
    }
}
