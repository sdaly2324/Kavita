using System;
using System.Linq;
using AutoMapper;
using Kavita.Common.Extensions;
using Kavita.Models.DTOs;
using Kavita.Models.Entities;
using Kavita.Models.Entities.Interfaces;

namespace Kavita.Models.AutoMapper;

/// <summary>
/// This is a way to attach progress at the DB level via a JOIN. Critical for healthy response time.
/// </summary>
public class AutoMapperSeriesProfile : Profile
{
    public AutoMapperSeriesProfile()
    {
        int userId = 0; // Placeholder, will be replaced at runtime
        // The genres our [MISSING] / [COMING] stub files carry (kavita-metadata-audit's make_stub_* tools)
        var missingGenre = "Missing".ToNormalized();
        var comingGenre = "Coming".ToNormalized();

        CreateMap<Series, SeriesDto>()
            .IncludeBase<IHasCoverImageFile, IHasCoverImageDto>()
            .ForMember(dest => dest.LibraryName,
                opt => opt.MapFrom(src => src.Library.Name))
            .ForMember(dest => dest.PagesRead,
                opt => opt.MapFrom(src =>
                    src.Progress
                        .Where(p => p.AppUserId == userId)
                        .Sum(p => (int?)p.PagesRead) ?? 0))
            .ForMember(dest => dest.LatestReadDate,
                opt => opt.MapFrom(src =>
                    src.Progress
                        .Where(p => p.AppUserId == userId)
                        .Max(p => (DateTime?)p.LastModified) ?? DateTime.MinValue))
            .ForMember(dest => dest.TotalReads,
                opt => opt.MapFrom(src =>
                    src.Progress
                        .Where(p => p.AppUserId == userId)
                        .Min(p => (int?)p.TotalReads) ?? 0))
            .ForMember(dest => dest.UserRating,
                opt => opt.MapFrom(src =>
                    src.Ratings
                        .Where(r => r.AppUserId == userId)
                        .Select(r => (float?)r.Rating)
                        .FirstOrDefault() ?? 0f))
            .ForMember(dest => dest.HasUserRated,
                opt => opt.MapFrom(src =>
                    src.Ratings
                        .Any(r => r.AppUserId == userId && r.HasBeenRated)))
            // The regular chapters are the books; a series with none (a lone unnumbered book is stored as a
            // special) counts its specials instead. An omnibus counts as the books inside it (its OmnibusCount).
            // The one definition: GetRecentlyUpdatedSeriesAsync reads it from here.
            .ForMember(dest => dest.BookCount,
                opt => opt.MapFrom(src =>
                    src.Volumes.SelectMany(v => v.Chapters).Any(c => !c.IsSpecial)
                        ? src.Volumes.SelectMany(v => v.Chapters).Where(c => !c.IsSpecial)
                            .Sum(c => c.OmnibusCount > 0 ? c.OmnibusCount : 1)
                        : src.Volumes.SelectMany(v => v.Chapters)
                            .Sum(c => c.OmnibusCount > 0 ? c.OmnibusCount : 1)))
            // Stub books, counted by their own genre; specials too, since an unnumbered stub is stored as one.
            // Already inside BookCount, which keeps counting every book (Sean, 2026-11-28).
            .ForMember(dest => dest.MissingCount,
                opt => opt.MapFrom(src => src.Volumes.SelectMany(v => v.Chapters)
                    .Count(c => c.Genres.Any(g => g.NormalizedTitle == missingGenre))))
            .ForMember(dest => dest.ComingCount,
                opt => opt.MapFrom(src => src.Volumes.SelectMany(v => v.Chapters)
                    .Count(c => c.Genres.Any(g => g.NormalizedTitle == comingGenre))));
    }
}
