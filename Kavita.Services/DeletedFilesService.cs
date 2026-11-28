using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Abstractions;
using System.Linq;
using Kavita.API.Services;
using Kavita.Common;
using Kavita.Models.DTOs.Deletion;
using Microsoft.Extensions.Logging;

namespace Kavita.Services;

/// <summary>
/// Moves deleted books' files into the deleted folder, keeping their library sub-folders, so a delete is recoverable by moving
/// the file back and scanning
/// </summary>
public class DeletedFilesService(IDirectoryService directoryService, ILogger<DeletedFilesService> logger) : IDeletedFilesService
{
    private sealed record PlannedMove(string From, string To, string Root);

    private IFileSystem FileSystem => directoryService.FileSystem;

    public IReadOnlyList<MovedFile> MoveToDeletedFolder(string deletedRoot, IReadOnlyCollection<FileToDelete> files, DateTime localNow)
    {
        if (string.IsNullOrWhiteSpace(deletedRoot)) throw new KavitaException("deleted-folder-not-set");

        // Every target is worked out before anything moves, so a file outside its library refuses the whole delete untouched
        List<PlannedMove> plan;
        try
        {
            plan = PlanMoves(FileSystem.Path.GetFullPath(deletedRoot), files, localNow);
        }
        catch (InvalidOperationException ex)
        {
            throw new KavitaException("delete-move-failed", ex);
        }

        var moved = new List<MovedFile>();
        try
        {
            foreach (var move in plan)
            {
                FileSystem.Directory.CreateDirectory(FileSystem.Path.GetDirectoryName(move.To)!);
                FileSystem.File.Move(move.From, move.To);
                moved.Add(new MovedFile(move.From, move.To));
            }
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            logger.LogError(ex, "Moving files to the deleted folder failed after {Count} file(s); putting them back", moved.Count);
            PutBack(moved);
            throw new KavitaException("delete-move-failed", ex);
        }

        foreach (var move in plan)
        {
            RemoveEmptiedFolders(FileSystem.Path.GetDirectoryName(move.From)!, move.Root);
        }

        return moved;
    }

    private List<PlannedMove> PlanMoves(string deletedRoot, IReadOnlyCollection<FileToDelete> files, DateTime localNow)
    {
        var plan = new List<PlannedMove>();
        var takenTargets = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var seenSources = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        foreach (var file in files)
        {
            var from = FileSystem.Path.GetFullPath(file.FilePath);
            if (!seenSources.Add(from)) continue;
            if (!FileSystem.File.Exists(from))
            {
                logger.LogWarning("{File} is already gone from disk; removing it from Kavita without moving it", from);
                continue;
            }

            var root = ContainingRoot(from, file.LibraryRoots)
                       ?? throw new InvalidOperationException($"{from} is not inside any of its library's folders");
            var rootName = FileSystem.Path.GetFileName(root);
            var target = FileSystem.Path.Combine(deletedRoot, rootName, FileSystem.Path.GetRelativePath(root, from));
            if (FileSystem.File.Exists(target) || takenTargets.Contains(target))
            {
                target = FileSystem.Path.Combine(FileSystem.Path.GetDirectoryName(target)!,
                    $"{FileSystem.Path.GetFileNameWithoutExtension(target)} (deleted {localNow:yyyy-MM-dd HHmm}){FileSystem.Path.GetExtension(target)}");
            }

            takenTargets.Add(target);
            plan.Add(new PlannedMove(from, target, root));
        }

        return plan;
    }

    /// <summary>
    /// The longest library root holding the file, as a full path without a trailing separator; null when none does
    /// </summary>
    private string? ContainingRoot(string fullFilePath, IEnumerable<string> roots)
    {
        return roots
            .Select(r => FileSystem.Path.TrimEndingDirectorySeparator(FileSystem.Path.GetFullPath(r)))
            .Where(r => fullFilePath.StartsWith(r + FileSystem.Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
            .MaxBy(r => r.Length);
    }

    private void PutBack(IEnumerable<MovedFile> moved)
    {
        foreach (var file in moved.Reverse())
        {
            try
            {
                FileSystem.File.Move(file.To, file.From);
            }
            catch (Exception ex)
            {
                logger.LogCritical(ex, "Could not put {File} back; it is at {DeletedPath}", file.From, file.To);
            }
        }
    }

    /// <summary>
    /// Cosmetic cleanup after the files moved: a folder that cannot be removed (held open by Explorer, antivirus, a scan)
    /// is left behind with a warning, never failing the delete - the files are already gone from the library
    /// </summary>
    private void RemoveEmptiedFolders(string folder, string root)
    {
        try
        {
            while (!string.Equals(FileSystem.Path.TrimEndingDirectorySeparator(folder), root, StringComparison.OrdinalIgnoreCase)
                   && FileSystem.Directory.Exists(folder)
                   && !FileSystem.Directory.EnumerateFileSystemEntries(folder).Any())
            {
                FileSystem.Directory.Delete(folder);
                folder = FileSystem.Path.GetDirectoryName(folder)!;
            }
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            logger.LogWarning(ex, "Could not remove emptied folder {Folder}; leaving it", folder);
        }
    }
}
