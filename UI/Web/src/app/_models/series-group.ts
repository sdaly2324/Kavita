import {LibraryType} from "./library/library";
import {MangaFormat} from "./manga-format";

export interface SeriesGroup {
    seriesId: number;
    seriesName: string;
    localizedSeriesName: string;
    created: string;
    title: string;
    libraryId: number;
    libraryType: LibraryType;
    volumeId: number;
    chapterId: number;
    format: MangaFormat;
    id: number;  // This is UI only, sent from backend but has no relation to any entity
    /**
     * Books added recently (last 12 days). Not shown; the badge uses bookCount.
     */
    count: number;
    /**
     * How many books the whole series holds, the same number every series card shows.
     */
    bookCount: number;
    /**
     * How many of the series' books are Missing stubs, the same red badge every series card shows.
     */
    missingCount: number;
    /**
     * How many of the series' books are Coming stubs, the same blue badge every series card shows.
     */
    comingCount: number;
}
