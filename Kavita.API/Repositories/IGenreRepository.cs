using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Kavita.Common.Helpers;
using Kavita.Models.DTOs.Metadata;
using Kavita.Models.DTOs.Metadata.Browse;
using Kavita.Models.Entities;

namespace Kavita.API.Repositories;

public interface IGenreRepository
{
    void Attach(Genre genre);
    Task<IList<Genre>> GetAllGenresByNamesAsync(IEnumerable<string> normalizedNames, CancellationToken ct = default);
    Task<int> RemoveAllGenreNoLongerAssociated(CancellationToken ct = default);
    Task<IList<GenreTagDto>> GetAllGenreDtosForLibrariesAsync(int userId, IList<int>? libraryIds = null, QueryContext context = QueryContext.None, CancellationToken ct = default);
    Task<GenreTagDto?> GetRandomGenre(CancellationToken ct = default);
    Task<List<string>> GetAllGenresNotInListAsync(ICollection<string> genreNames, CancellationToken ct = default);
    /// <summary>
    /// Gives each existing genre the spelling the files use now (e.g. "fantasy" becomes "Fantasy") when none of
    /// <paramref name="genreNames"/> still spells it the stored way. Does not commit.
    /// </summary>
    /// <returns>How many genres were respelled</returns>
    Task<int> RespellAsync(ICollection<string> genreNames, CancellationToken ct = default);
    Task<PagedList<BrowseGenreDto>> GetBrowseableGenre(int userId, UserParams userParams, CancellationToken ct = default);
}
