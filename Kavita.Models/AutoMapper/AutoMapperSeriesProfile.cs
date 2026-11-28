using System;
using System.Linq;
using AutoMapper;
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
            // special) counts its specials instead. The one definition: GetRecentlyUpdatedSeriesAsync reads it from here.
            .ForMember(dest => dest.BookCount,
                opt => opt.MapFrom(src =>
                    src.Volumes.SelectMany(v => v.Chapters).Any(c => !c.IsSpecial)
                        ? src.Volumes.SelectMany(v => v.Chapters).Count(c => !c.IsSpecial)
                        : src.Volumes.SelectMany(v => v.Chapters).Count()))
            // A series that is one omnibus file shows how many books it holds; a series of several books shows
            // BookCount instead and leaves the omnibus badge to the book's own card.
            .ForMember(dest => dest.OmnibusCount,
                opt => opt.MapFrom(src =>
                    src.Volumes.SelectMany(v => v.Chapters).Count() == 1
                        ? src.Volumes.SelectMany(v => v.Chapters).Sum(c => c.OmnibusCount)
                        : 0));
    }
}
