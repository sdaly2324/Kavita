using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Kavita.Models.DTOs.Deletion;
using Kavita.Models.Entities;

namespace Kavita.API.Repositories;

public interface IMangaFileRepository
{
    void Update(MangaFile file);
    Task<IList<MangaFile>> GetAllWithMissingExtension(CancellationToken ct = default);
    Task<MangaFile?> GetByKoreaderHash(string hash, CancellationToken ct = default);
    Task SetFileLastWriteTimesAsync(IReadOnlyDictionary<int, DateTime> writeTimesByFileId, CancellationToken ct = default);
    /// <summary>
    /// Every file under the given chapter, volume or series ids, each with its library's root folders. Distinct by path
    /// </summary>
    Task<IList<FileToDelete>> GetFilesToDeleteAsync(DeleteScope scope, IReadOnlyCollection<int> ids, CancellationToken ct = default);
}
