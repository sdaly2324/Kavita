using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Kavita.API.Database;
using Kavita.API.Services;

namespace Kavita.Server.Helpers;

public static class EmptiedSeriesHelper
{
    /// <summary>
    /// After volumes or chapters were deleted: deletes the series among seriesIds left with no volumes, the same way a series
    /// delete does (cleanup + SeriesRemoved events). Without it an emptied series stays as a bookless card until the next scan.
    /// </summary>
    public static async Task DeleteEmptiedSeriesAsync(this ISeriesService seriesService, IUnitOfWork unitOfWork,
        IReadOnlyCollection<int> seriesIds, CancellationToken ct)
    {
        var emptied = await unitOfWork.SeriesRepository.GetSeriesIdsWithoutVolumesAsync(seriesIds, ct);
        if (emptied.Count > 0) await seriesService.DeleteMultipleSeries(emptied, ct);
    }
}
