using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Kavita.Common.Helpers;
using Kavita.Models.DTOs.Metadata;
using Kavita.Models.DTOs.Metadata.Browse;
using Kavita.Models.Entities;

namespace Kavita.API.Repositories;

public interface ITagRepository
{
    void Attach(Tag tag);
    void Remove(Tag tag);
    Task<IList<Tag>> GetAllTagsByNameAsync(IEnumerable<string> normalizedNames, CancellationToken ct = default);
    Task<int> RemoveAllTagNoLongerAssociated(CancellationToken ct = default);
    Task<IList<TagDto>> GetAllTagDtosForLibrariesAsync(int userId, IList<int>? libraryIds = null, CancellationToken ct = default);
    Task<List<string>> GetAllTagsNotInListAsync(ICollection<string> tags, CancellationToken ct = default);
    /// <summary>
    /// Gives each existing tag the spelling the files use now (e.g. "space opera" becomes "Space Opera") when none
    /// of <paramref name="tags"/> still spells it the stored way. Does not commit.
    /// </summary>
    /// <returns>How many tags were respelled</returns>
    Task<int> RespellAsync(ICollection<string> tags, CancellationToken ct = default);
    Task<PagedList<BrowseTagDto>> GetBrowseableTag(int userId, UserParams userParams, CancellationToken ct = default);
}
