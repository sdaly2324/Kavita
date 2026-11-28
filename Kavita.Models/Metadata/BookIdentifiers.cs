using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;

namespace Kavita.Models.Metadata;

/// <summary>
/// A book's external identifiers as one Calibre-style list: <c>amazon:B005LDTPOS,goodreads:132299490,lccn:52009760</c>.
/// </summary>
/// <remarks>
/// Only the ids are stored; the UI builds each link from its scheme when it shows it, so a site changing its URLs or a
/// new provider never needs a database change or a rescan. Every scheme a file carries is kept, known or not.
/// </remarks>
public static partial class BookIdentifiers
{
    /// <summary>
    /// Schemes that are not an id at an outside service: file-local ids, the ISBN (stored in its own field), plain links.
    /// </summary>
    private static readonly HashSet<string> NotExternalIds = ["uuid", "calibre", "isbn", "url", "uri", "guid", "http", "https"];

    [GeneratedRegex("^[a-z0-9_-]+$")]
    private static partial Regex SchemeName();

    /// <summary>
    /// <paramref name="identifiers"/> with <paramref name="scheme"/>:<paramref name="value"/> added at the end. Unchanged
    /// when the pair is blank or unusable, the scheme is not an outside id, or the list already has that scheme
    /// (the first id a file lists wins).
    /// </summary>
    public static string Add(string identifiers, string scheme, string? value)
    {
        var name = Clean(scheme).ToLowerInvariant();
        var id = Clean(value);
        if (id.StartsWith("urn:", StringComparison.OrdinalIgnoreCase)) id = id[4..];
        if (id.StartsWith(name + ":", StringComparison.OrdinalIgnoreCase)) id = id[(name.Length + 1)..].Trim();

        if (!SchemeName().IsMatch(name) || NotExternalIds.Contains(name)) return identifiers;
        if (id.Length == 0 || id.Contains(',')) return identifiers;
        if (Schemes(identifiers).Contains(name)) return identifiers;

        return string.IsNullOrEmpty(identifiers) ? $"{name}:{id}" : $"{identifiers},{name}:{id}";
    }

    private static IEnumerable<string> Schemes(string identifiers) =>
        identifiers.Split(',', StringSplitOptions.RemoveEmptyEntries).Select(pair => pair.Split(':', 2)[0]);

    /// <summary>
    /// Trimmed of spaces and the invisible direction / zero-width marks that copy-pasted ids carry.
    /// </summary>
    private static string Clean(string? text) =>
        new string((text ?? string.Empty).Where(c => !char.IsControl(c) && char.GetUnicodeCategory(c) != System.Globalization.UnicodeCategory.Format).ToArray()).Trim();
}
