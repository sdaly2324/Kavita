using System;
using Kavita.Models.Entities.Enums;
using Kavita.Models.Entities.Interfaces;
using System.ComponentModel.DataAnnotations;

namespace Kavita.Models.DTOs;
#nullable enable

public sealed record SeriesDto : IHasReadTimeEstimate, IHasMetadataIds, IHasCoverImageDto
{
    /// <inheritdoc cref="API.Entities.Series.Id"/>
    public int Id { get; init; }
    /// <inheritdoc cref="API.Entities.Series.Name"/>
    public string? Name { get; init; }
    /// <inheritdoc cref="API.Entities.Series.OriginalName"/>
    public string? OriginalName { get; init; }
    /// <inheritdoc cref="API.Entities.Series.LocalizedName"/>
    public string? LocalizedName { get; init; }
    /// <inheritdoc cref="API.Entities.Series.SortName"/>
    public string? SortName { get; init; }
    /// <inheritdoc cref="API.Entities.Series.Pages"/>
    public int Pages { get; init; }
    /// <inheritdoc cref="API.Entities.Series.CoverImageLocked"/>
    public bool CoverImageLocked { get; set; }

    /// <inheritdoc cref="API.Entities.Series.LastChapterAdded"/>
    public DateTime LastChapterAdded { get; set; }
    /// <inheritdoc cref="API.Entities.Series.LastChapterAddedUtc"/>
    public DateTime LastChapterAddedUtc { get; set; }


    #region Progress (applied on the fly)
    /// <summary>
    /// Rating from logged-in user
    /// </summary>
    /// <remarks>Calculated at API-time</remarks>
    public float UserRating { get; set; }
    /// <summary>
    /// If the user has set the rating or not
    /// </summary>
    /// <remarks>Calculated at API-time</remarks>
    public bool HasUserRated { get; set; }
    /// <summary>
    /// Min <see cref="ChapterDto.TotalReads"/> across the series
    /// </summary>
    /// <remarks>Calculated at API-time</remarks>
    public int TotalReads { get; set; }
    /// <summary>
    /// Sum of pages read from linked Volumes. Calculated at API-time.
    /// </summary>
    /// <remarks>Calculated at API-time</remarks>
    public int PagesRead { get; set; }
    /// <summary>
    /// DateTime representing last time the series was Read. Calculated at API-time.
    /// </summary>
    /// <remarks>Calculated at API-time</remarks>
    public DateTime LatestReadDate { get; set; }
    #endregion


    /// <inheritdoc cref="API.Entities.Series.Format"/>
    [EnumDataType(typeof(MangaFormat))]
    public MangaFormat Format { get; set; }
    /// <inheritdoc cref="API.Entities.Series.Created"/>
    public DateTime Created { get; set; }

    /// <inheritdoc cref="API.Entities.Series.SortNameLocked"/>
    public bool SortNameLocked { get; set; }
    /// <inheritdoc cref="API.Entities.Series.LocalizedNameLocked"/>
    public bool LocalizedNameLocked { get; set; }
    /// <inheritdoc cref="API.Entities.Series.NameLocked"/>
    public bool NameLocked { get; set; }
    /// <inheritdoc cref="API.Entities.Series.WordCount"/>
    public long WordCount { get; set; }
    /// <summary>
    /// How many books the series holds: its non-special chapters (one per volume for books, one per issue for
    /// comics), or its specials when it has nothing else (a lone unnumbered book is stored as a special). An omnibus
    /// counts as the books inside it, so a 3-novella omnibus plus 3 single books is 6.
    /// The count badge on every series card, so a series reads the same number wherever it is shown.
    /// </summary>
    /// <remarks>Calculated at API-time</remarks>
    public int BookCount { get; set; }
    /// <summary>
    /// How many of the series' books are "missing" placeholders: stub files tagged with the genre Missing, for a book
    /// that is published but not owned. Already inside <see cref="BookCount"/>. The red badge on a series card.
    /// </summary>
    /// <remarks>Calculated at API-time</remarks>
    public int MissingCount { get; set; }
    /// <summary>
    /// How many of the series' books are "coming" placeholders: stub files tagged with the genre Coming, for a book
    /// that is announced but not yet published. Already inside <see cref="BookCount"/>. The blue badge on a series card.
    /// </summary>
    /// <remarks>Calculated at API-time</remarks>
    public int ComingCount { get; set; }

    /// <inheritdoc cref="API.Entities.Series.LibraryId"/>
    public int LibraryId { get; set; }
    public string LibraryName { get; set; } = default!;
    /// <inheritdoc cref="IHasReadTimeEstimate.MinHoursToRead"/>
    public int MinHoursToRead { get; set; }
    /// <inheritdoc cref="IHasReadTimeEstimate.MaxHoursToRead"/>
    public int MaxHoursToRead { get; set; }
    /// <inheritdoc cref="IHasReadTimeEstimate.AvgHoursToRead"/>
    public float AvgHoursToRead { get; set; }
    /// <inheritdoc cref="API.Entities.Series.FolderPath"/>
    public string FolderPath { get; set; } = default!;
    /// <inheritdoc cref="API.Entities.Series.LowestFolderPath"/>
    public string? LowestFolderPath { get; set; }
    /// <inheritdoc cref="API.Entities.Series.LastFolderScanned"/>
    public DateTime LastFolderScanned { get; set; }

    public bool HasCoverImage { get; set; }

    #region KavitaPlus
    /// <inheritdoc cref="API.Entities.Series.DontMatch"/>
    public bool DontMatch { get; set; }
    /// <inheritdoc cref="API.Entities.Series.IsBlacklisted"/>
    public bool IsBlacklisted { get; set; }
    /// <inheritdoc cref="Kavita.Models.Entities.Series.IsStandAlone"/>
    public bool IsStandAlone { get; set; }
    /// <inheritdoc cref="Kavita.Models.Entities.Series.MetadataProviderOverride"/>
    [EnumDataType(typeof(MetadataProvider))]
    public MetadataProvider? MetadataProviderOverride { get; set; }
    #endregion

    #region Metadata
    public int AniListId { get; set; }
    public long MalId { get; set; }
    public int HardcoverId { get; set; }
    public long MetronId { get; set; }
    public string? ComicVineId { get; set; }
    public int MangaBakaId { get; set; }
    public string MangaBakaEditionId { get; set; } = string.Empty;
    public int CbrId { get; set; }

    #endregion
}
