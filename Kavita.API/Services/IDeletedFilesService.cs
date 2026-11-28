using System;
using System.Collections.Generic;
using Kavita.Models.DTOs.Deletion;

namespace Kavita.API.Services;

public interface IDeletedFilesService
{
    /// <summary>
    /// Moves the files into deletedRoot\&lt;library root folder name&gt;\&lt;same sub-folders&gt;, all or nothing, then removes
    /// the library folders the move emptied (never a library root). Files already gone from disk are skipped.
    /// </summary>
    /// <exception cref="Kavita.Common.KavitaException">"deleted-folder-not-set" when deletedRoot is blank; "delete-move-failed"
    /// (inner exception says why) when a file is outside its library's roots or a move fails - every file is then back in place</exception>
    IReadOnlyList<MovedFile> MoveToDeletedFolder(string deletedRoot, IReadOnlyCollection<FileToDelete> files, DateTime localNow);
}
