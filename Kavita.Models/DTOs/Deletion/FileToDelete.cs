using System.Collections.Generic;

namespace Kavita.Models.DTOs.Deletion;

/// <summary>
/// What a delete removes: chapters (books), volumes or whole series, by id
/// </summary>
public enum DeleteScope
{
    Chapters,
    Volumes,
    Series,
}

/// <summary>
/// A file behind something being deleted, with its library's root folders (to rebuild its place under the deleted folder)
/// </summary>
public sealed record FileToDelete(string FilePath, IReadOnlyList<string> LibraryRoots);

/// <summary>
/// A file moved into the deleted folder: where it was, and where it is now
/// </summary>
public sealed record MovedFile(string From, string To);
