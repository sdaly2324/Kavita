using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Kavita.API.Database;
using Kavita.API.Services;
using Kavita.Common;
using Kavita.Models.DTOs.Deletion;

namespace Kavita.Server.Helpers;

public static class DeletedFilesHelper
{
    /// <summary>
    /// For a delete with moveFiles: moves the files behind the chapters, volumes or series into the deleted folder.
    /// Returns null when they moved (go on and delete from the database), else the translated reason nothing was deleted.
    /// </summary>
    public static async Task<string?> MoveFilesToDeletedFolderAsync(this IDeletedFilesService deletedFilesService,
        IUnitOfWork unitOfWork, ILocalizationService localizationService, int userId,
        DeleteScope scope, IReadOnlyCollection<int> ids, CancellationToken ct)
    {
        var files = await unitOfWork.MangaFileRepository.GetFilesToDeleteAsync(scope, ids, ct);
        try
        {
            deletedFilesService.MoveToDeletedFolder(Configuration.DeletedFilesDirectory, [..files], DateTime.Now);
            return null;
        }
        catch (KavitaException ex)
        {
            return await localizationService.TranslateAsync(userId, ex.Message, ex.InnerException?.Message ?? string.Empty);
        }
    }
}
