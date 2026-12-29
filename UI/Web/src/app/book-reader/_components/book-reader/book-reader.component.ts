import {
  AfterViewChecked,
  AfterViewInit,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  EventEmitter,
  inject,
  Injector,
  OnDestroy,
  OnInit,
  Renderer2,
  RendererStyleFlags2,
  resource,
  SecurityContext,
  signal,
  Signal,
  viewChild,
  ViewContainerRef
} from '@angular/core';
import {DOCUMENT, NgClass, NgStyle, NgTemplateOutlet, PercentPipe} from '@angular/common';
import {ActivatedRoute, Router} from '@angular/router';
import {ToastrService} from '@openng/ngx-toastr';
import {EMPTY, firstValueFrom, forkJoin, fromEvent, merge, of, switchMap} from 'rxjs';
import {catchError, debounceTime, distinctUntilChanged, filter, take, tap} from 'rxjs/operators';
import {takeUntilDestroyed} from "@angular/core/rxjs-interop";
import {Tooltip} from 'bootstrap';
import {NgbTooltip} from '@ng-bootstrap/ng-bootstrap';
import {BookLineOverlayComponent} from "../book-line-overlay/book-line-overlay.component";
import {BookInfo} from "../../_models/book-info";
import {translate, TranslocoDirective} from "@jsverse/transloco";
import {ReadingProfile} from "../../../_models/preferences/reading-profiles";
import {ReadingProfileSessionService} from '../../../_services/reading-profile-session.service';
import {ConfirmService} from "../../../shared/confirm.service";
import {EpubReaderMenuService} from "../../../_services/epub-reader-menu.service";
import {EpubReaderSettingsService} from "../../../_services/epub-reader-settings.service";
import {ColumnLayoutClassPipe} from "../../_pipes/column-layout-class.pipe";
import {WritingStyleClassPipe} from "../../_pipes/writing-style-class.pipe";
import {ReadTimeLeftPipe} from "../../../_pipes/read-time-left.pipe";
import {PageBookmark} from "../../../_models/readers/page-bookmark";
import {EpubHighlightService} from "../../../_services/epub-highlight.service";
import {AnnotationService} from "../../../_services/annotation.service";
import {Annotation} from "../../_models/annotations/annotation";
import {NgxSliderModule} from "@angular-slider/ngx-slider";
import {ProgressBookmark} from "../../../_models/readers/progress-bookmark";
import {LayoutMeasurementService} from "../../../_services/layout-measurement.service";
import {ColorscapeService} from "../../../_services/colorscape.service";
import {environment} from "../../../../environments/environment";
import {LoadPageEvent} from "../_drawers/view-bookmarks-drawer/view-bookmark-drawer.component";
import {FontService} from "../../../_services/font.service";
import afterFrame from "afterframe";
import {KeyBindService} from "../../../_services/key-bind.service";
import {KeyBindTarget} from "../../../_models/preferences/preferences";
import {BreakpointService} from "../../../_services/breakpoint.service";
import {KavitaTitleStrategy} from "../../../_services/kavita-title.strategy";
import {EntityTitleService} from "../../../_services/entity-title.service";
import {CHAPTER_ID_DOESNT_EXIST, CHAPTER_ID_NOT_FETCHED, ReaderService} from "../../../_services/reader.service";
import {ReaderProgressService} from '../../../_services/reader-progress.service';
import {NavService} from "../../../_services/nav.service";
import {Chapter} from "../../../_models/chapter";
import {SeriesService} from "../../../_services/series.service";
import {DomSanitizer, SafeHtml} from "@angular/platform-browser";
import {BookService} from "../../_services/book.service";
import {ScrollService} from "../../../_services/scroll.service";
import {UtilityService} from "../../../shared/_services/utility.service";
import {LibraryService} from "../../../_services/library.service";
import {ThemeService} from "../../../_services/theme.service";
import {BookChapterItem} from "../../_models/book-chapter-item";
import {TocSection, tocSections} from "../../_models/toc-section";
import {LibraryType} from "../../../_models/library/library";
import {PAGING_DIRECTION} from "../../../manga-reader/_models/reader-enums";
import {BookPageLayoutMode} from "../../../_models/readers/book-page-layout-mode";
import {ReadingDirection} from "../../../_models/preferences/reading-direction";
import {WritingStyle} from "../../../_models/preferences/writing-style";
import {MangaFormat} from "../../../_models/manga-format";
import {PageStyle} from "../reader-settings/reader-settings.component";
import {BookTheme} from "../../../_models/preferences/book-theme";
import {Stack} from "../../../shared/data-structures/stack";


interface HistoryPoint {
  /**
   * Page Number
   */
  page: number;
  /**
   * XPath to scroll to
   */
  scrollPart: string;
}

type Container = {left: number, right: number, top: number, bottom: number, width: number, height: number};

/** The bottom bar's place in the chapter: page N of M, nothing for a one-page file, or the file count where it can't tell */
type ChapterPage = {kind: 'page', page: number, total: number} | {kind: 'one-page-file'} | {kind: 'unsupported'};
/** The file being read, as pages: the one on screen, how many, and which one an element is on (all 1-based) */
type LaidOutPages = {current: number, total: number, pageOf: (elem: Element) => number};
/** The bottom bar's place in the whole book: page N of M, still counting the book's pages, or not countable */
type BookPage = {kind: 'page', page: number, total: number} | {kind: 'counting'} | {kind: 'unsupported'};
/** The pages each file of the book lays out to in the current settings, in file order */
type FilePageCounts = number[] | 'counting' | 'failed';
/**
 * Where you are reading: the first character on screen (a text node of the file and the offset in it) as of your last
 * move, the layout it was read in, and the scroll the reader set when it last brought it back
 */
type ReadingPlace = {file: number, node: Text, offset: number, layoutKey: string, restoredScroll?: number};
/**
 * The bottom bar's chapter in the book's own numbering ("Ch 3/23": Chapter 3 of 23 in the book being read, or of the
 * book inside an omnibus), the title of a section outside the numbered chapters ("Prologue"), or nothing to show
 */
type TocChapter =
  {kind: 'chapter', number: number, total: number, run: number} | {kind: 'section', title: string, run: number} | {kind: 'none'};
/** Which place the bottom bar shows ("Ch page", "Bk page" or "Ch 3/23"); tapping it switches */
type PageLabelMode = 'chapter' | 'book' | 'chapter-number';
/** The page label modes in the order a tap goes through them */
const PAGE_LABEL_MODES: PageLabelMode[] = ['chapter', 'book', 'chapter-number'];

/** Stored per device: the page label mode last picked */
const PAGE_LABEL_MODE_KEY = 'kavita-book-reader-page-label-mode';
/** ms a press on the page label must last to open "Go to page" instead of switching the mode */
const LONG_PRESS_MS = 500;
/** ms to wait for a file's images while counting the book's pages: an image that never loads must not stall the count */
const IMAGE_WAIT_MS = 3000;

const TOP_OFFSET = -(50 + 10) * 1.5; // px the sticky header takes up // TODO: Do I need this or can I change it with new fixed top height

const COLUMN_GAP = 20; // px
/**
 * Styles that should be applied on the top level book-content tag
 */
const pageLevelStyles = ['margin-left', 'margin-right', 'font-size'];
/**
 * Styles that should be applied on every element within book-content tag
 */
const elementLevelStyles = ['line-height', 'font-family'];

/**
 * Minimum size to be assigned a bookmark
 */
const minImageSize = {
  height: 200,
  width: 100
};

/**
 * A slight delay before scrolling, to ensure everything has rendered correctly
 * Ex. after jumping in the ToC
 */
const SCROLL_DELAY = 10;

const KEYBIND_TARGETS = [
  {keyBindTarget: KeyBindTarget.PageLeft, description: 'prev-page'},
  {keyBindTarget: KeyBindTarget.PageRight, description: 'next-page'},
  {keyBindTarget: KeyBindTarget.GoTo, description: 'go-to'},
  {keyBindTarget: KeyBindTarget.ToggleFullScreen},
  {keyBindTarget: KeyBindTarget.ToggleMenu},
  {keyBindTarget: KeyBindTarget.OpenHelp},
  {keyBindTarget: KeyBindTarget.Escape},
  {keyBindTarget: KeyBindTarget.PreviousChapter, description: 'previous-chapter'},
  {keyBindTarget: KeyBindTarget.NextChapter, description: 'next-chapter'},
  {keyBindTarget: KeyBindTarget.FirstPage, description: 'first-page'},
  {keyBindTarget: KeyBindTarget.LastPage, description: 'last-page'},
];

@Component({
  selector: 'app-book-reader',
  templateUrl: './book-reader.component.html',
  styleUrls: ['./book-reader.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgTemplateOutlet, NgStyle, NgClass, NgbTooltip,
    BookLineOverlayComponent, TranslocoDirective, ColumnLayoutClassPipe,
    WritingStyleClassPipe, ReadTimeLeftPipe, PercentPipe, NgxSliderModule],
  providers: [EpubReaderSettingsService, LayoutMeasurementService, ReaderProgressService, ReadingProfileSessionService],
})
export class BookReaderComponent implements OnInit, AfterViewInit, OnDestroy, AfterViewChecked {

  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly seriesService = inject(SeriesService);
  private readonly readerService = inject(ReaderService);
  private readonly readerProgressService = inject(ReaderProgressService);
  private readonly profileSession = inject(ReadingProfileSessionService);
  private readonly epubHighlightService = inject(EpubHighlightService);
  private readonly renderer = inject(Renderer2);
  private readonly navService = inject(NavService);
  private readonly toastr = inject(ToastrService);
  private readonly domSanitizer = inject(DomSanitizer);
  private readonly bookService = inject(BookService);
  private readonly scrollService = inject(ScrollService);
  protected readonly utilityService = inject(UtilityService);
  private readonly libraryService = inject(LibraryService);
  private readonly themeService = inject(ThemeService);
  private readonly confirmService = inject(ConfirmService);
  private readonly cdRef = inject(ChangeDetectorRef);
  protected readonly epubMenuService = inject(EpubReaderMenuService);
  protected readonly readerSettingsService = inject(EpubReaderSettingsService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly annotationService = inject(AnnotationService);
  private readonly kavitaTitleStrategy = inject(KavitaTitleStrategy);
  private readonly document = inject(DOCUMENT);
  private readonly layoutService = inject(LayoutMeasurementService);
  private readonly colorscapeService = inject(ColorscapeService);
  private readonly fontService = inject(FontService);
  private readonly keyBindService = inject(KeyBindService);
  protected readonly breakpointService = inject(BreakpointService);
  private readonly entityTitleService = inject(EntityTitleService);
  private readonly injector = inject(Injector);

  libraryId!: number;
  seriesId!: number;
  volumeId!: number;
  chapterId!: number;
  chapter!: Chapter;
  /**
   * From the route resolver, applied once on the first load. The live profile is profileSession.profile()
   */
  private openingReadingProfile: ReadingProfile | null = null;

  /**
   * Reading List id. Defaults to -1.
   */
  readingListId: number = CHAPTER_ID_DOESNT_EXIST;

   /**
    * If this is true, no progress will be saved.
    */
  incognitoMode = signal<boolean>(false);

   /**
    * If this is true, chapters will be fetched in the order of a reading list,
    * rather than natural series order.
    */
  readingListMode: boolean = false;

  /**
   * The actual pages from the epub, used for showing on table of contents.
   * This must be here as we need access to it for scroll anchors
   */
  chapters: Array<BookChapterItem> = [];
  /**
   * The bottom bar's place in the chapter ("Ch page 2/10"), measured after every page load, page turn and scroll
   */
  chapterPage = signal<ChapterPage>({kind: 'unsupported'});
  /**
   * The file on screen as pages (the page on screen, how many), from the same measure as chapterPage
   */
  filePages = signal<{current: number, total: number} | null>(null);
  /**
   * The pages each file of the book lays out to in the current settings (see countBookPages)
   */
  filePageCounts = signal<FilePageCounts>('counting');
  /**
   * Whether the bottom bar shows "Ch page", "Bk page" or "Ch 3/23", as last picked on this device
   */
  pageLabelMode = signal<PageLabelMode>(
    PAGE_LABEL_MODES.find(mode => mode === localStorage.getItem(PAGE_LABEL_MODE_KEY)) ?? 'chapter');
  /**
   * The book's table-of-contents entries in reading order, with the chapter number each title gives
   */
  tocSectionList = signal<TocSection[]>([]);
  /**
   * Whether the book numbers its chapters: a book that doesn't ("PARSIVAL", "GAWAIN") has no "Ch 3/23" mode
   */
  hasNumberedChapters = computed(() => this.tocSectionList().some(section => section.chapterNumber !== null));
  /**
   * The mode the bottom bar shows: the one picked, but "Ch page" in a book with no numbered chapters
   */
  shownPageLabelMode = computed<PageLabelMode>(() =>
    this.pageLabelMode() === 'chapter-number' && !this.hasNumberedChapters() ? 'chapter' : this.pageLabelMode());
  /**
   * The bottom bar's chapter in the book's own numbering ("Ch 3/23"), measured with chapterPage
   */
  tocChapter = signal<TocChapter>({kind: 'none'});
  /**
   * The bottom bar's place in the whole book ("Bk page 56/432"): the pages of every earlier file, plus this file's
   */
  bookPage = computed<BookPage>(() => {
    const counts = this.filePageCounts();
    const here = this.filePages();
    if (counts === 'failed' || this.writingStyle() === WritingStyle.Vertical) return {kind: 'unsupported'};
    if (counts === 'counting' || here === null || counts.length !== this.maxPages()) return {kind: 'counting'};

    const file = this.pageNum();
    const pagesBefore = counts.slice(0, file).reduce((sum, pages) => sum + pages, 0);
    // This file's pages come from the reader's own layout, so the label agrees with the page turns
    const total = counts.reduce((sum, pages) => sum + pages, 0) - counts[file] + here.total;
    return {kind: 'page', page: pagesBefore + here.current, total};
  });
  /**
   * The book's page count: the layout it was counted for (bookLayoutKey), counts already made per layout, and a
   * generation that stops a count made stale by a newer one
   */
  private bookPageCount = {layoutKey: '', generation: 0, countsByLayout: new Map<string, number[]>()};
  /**
   * Every file of the book, fetched once per book for counting its pages
   */
  private bookFiles?: {chapterId: number, html: Promise<string[]>};
  /**
   * The page of the file to show once it has loaded (go to page into another file)
   */
  private pendingFilePage?: number;
  /**
   * Your place, kept through font, spacing, margin and window changes (keepReadingPlace)
   */
  private readingPlace?: ReadingPlace;
  private pageLabelPressTimeout?: ReturnType<typeof setTimeout>;
  private isPageLabelLongPress = false;
  /**
   * Current Page
   */
  pageNum = signal<number>(0);
  /**
   * Max Pages
   */
  maxPages = signal<number>(1);
  /**
   * This allows for exploration into different chapters
   */
  adhocPageHistory: Stack<HistoryPoint> = new Stack<HistoryPoint>();
  /**
   * A stack of the chapter ids we come across during continuous reading mode. When we traverse a boundary, we use this to avoid extra API calls.
   * @see Stack
   * TODO: See if continuousChaptersStack can be moved into reader service so we can reduce code duplication between readers (and also use ChapterInfo with it instead)
   */
  continuousChaptersStack: Stack<number> = new Stack();
  /*
   * The current page only contains an image. This is used to determine if we should show the image in the center of the screen.
   */
  isSingleImagePage = false;
  /**
   * If the word/line overlay is open
   */
  isLineOverlayOpen = signal<boolean>(false);
  /**
   * If the action bar (menu bars) is visible
   */
  actionBarVisible = signal<boolean>(true);
  /**
   * If we are loading from backend
   */
  isLoading = signal<boolean>(true);
  /**
   * Title of the book. Rendered in action bar
   */
  bookTitle = signal<string>('');
  private bookInfo = signal<BookInfo | null>(null);
  /**
   * Authors of the book. Rendered in action bar
   */
  authorText = signal<string>('');
  /**
   * The boolean that decides if the clickToPaginate overlay is visible or not.
   */
  clickToPaginateVisualOverlay = false;
  clickToPaginateVisualOverlayTimeout: any = undefined; // For animation
  clickToPaginateVisualOverlayTimeout2: any = undefined; // For kicking off animation, giving enough time to render html
  updateImageSizeTimeout: any = undefined;
  /**
   * This is the html we get from the server
   */
  page = signal<SafeHtml | undefined>(undefined);
  /**
   * Next Chapter Id. This is not guaranteed to be a valid ChapterId. Prefetched on page load (non-blocking).
   */
   nextChapterId: number = CHAPTER_ID_NOT_FETCHED;
   /**
    * Previous Chapter Id. This is not guaranteed to be a valid ChapterId. Prefetched on page load (non-blocking).
    */
   prevChapterId: number = CHAPTER_ID_NOT_FETCHED;
   /**
    * Is there a next chapter. If not, this will disable UI controls.
    */
   nextChapterDisabled: boolean = false;
   /**
    * Is there a previous chapter. If not, this will disable UI controls.
    */
   prevChapterDisabled: boolean = false;
   /**
    * Has the next chapter been prefetched. Prefetched means the backend will cache the files.
    */
   nextChapterPrefetched: boolean = false;
   /**
    * Has the previous chapter been prefetched. Prefetched means the backend will cache the files.
    */
   prevChapterPrefetched: boolean = false;
  /**
   * If the prev page allows a page change to occur.
   */
   prevPageDisabled = false;
   /**
    * If the next page allows a page change to occur.
    */
   nextPageDisabled = false;

  /**
   * Offset for drawer and rendering canvas. Fixed to 62px.
   */
  topOffset: number = 38;
  /**
   * Used for showing/hiding bottom action bar. Calculates if there is enough scroll to show it.
   * Will hide if all content in book is absolute positioned
   */
  horizontalScrollbarNeeded = false;
  scrollbarNeeded = signal<boolean>(false);

  /**
   * Used solely for fullscreen to apply a hack
   */
  darkMode = signal<boolean>(true);
  readingTimeLeftResource =  resource({
    params: () => ({
      chapterId: this.chapterId,
      seriesId: this.seriesId,
      pageNumber: this.pageNum(),
    }),
    loader: async ({params}) => {
      return firstValueFrom(this.readerService.getTimeLeftForChapter(params.seriesId, params.chapterId));
    }
  });

  imageBookmarks = signal<PageBookmark[]>([]);
  annotationToLoad = signal<number>(-1);

  /**
   * Anchors that map to the page number. When you click on one of these, we will load a given page up for the user.
   */
  pageAnchors: {[n: string]: number } = {};
  currentPageAnchor: string = '';
  /**
   * Last seen progress part path. This is not descoped.
   */
  lastSeenScrollPartPath: string = '';
  /**
   * Library Type used for rendering chapter or issue
   */
   libraryType: LibraryType = LibraryType.Book;


  /**
   * Width of the document (in non-column layout), used for column layout virtual paging
   */
  windowWidth = signal<number>(0);
  windowHeight = signal<number>(0);

  /**
   * used to track if a click is a drag or not, for opening menu
   */
  mousePosition = {
    x: 0,
    y: 0
  };

  /**
   * Used to keep track of direction user is paging, to help with virtual paging on column layout
   */
  pagingDirection: PAGING_DIRECTION = PAGING_DIRECTION.FORWARD;

  /**
   * When the user is highlighting something, then we remove pagination
   */
  hidePagination = signal<boolean>(false);

  /**
   * Used to refresh the Personal PoC
   */
  refreshPToC: EventEmitter<void> = new EventEmitter<void>();
  /**
   * Will be set to false once the initial page is injected, signalling that annotations can now process changes
   */
  firstLoad: boolean = true;

  /**
   * Injects information to help debug issues. Change the boolean to true to enable
   * NOTE: Enabling this causes ExpressionChangedAfterItHasBeenCheckedError errors on paging (scroll)
   */
  debugMode = signal<boolean>(!environment.production && false);

  /**
   * Will be set to true if this.scroll(...) is called but the actual scroll is still delayed
   * This can also be used to debug glitches or race conditions related to page scrolling
   * For instance, when we invoke a scroll action, but another scroll is scheduled to be triggered afterward
   */
  hasDelayedScroll: boolean = false;
  /**
   * A timeout for a delayed scroll event. This is used to de-dupe multiple scroll events during a delayed scroll.
   */
  delayedScrollEventTimeout: any = undefined;


  readonly bookContainerElemRef = viewChild.required<ElementRef<HTMLDivElement>>('bookContainer');
  /**
   * book-content class
   */
  readonly bookContentElemRef = viewChild.required<ElementRef<HTMLDivElement>>('readingHtml');
  readonly readingContainer = viewChild.required('readingHtml', { read: ViewContainerRef });

  readonly readingSectionElemRef = viewChild.required<ElementRef<HTMLDivElement>>('readingSection');
  readonly stickyTopElemRef = viewChild.required<ElementRef<HTMLDivElement>>('stickyTop');
  readonly reader = viewChild.required<ElementRef>('reader');



  protected readonly layoutMode = this.readerSettingsService.layoutMode;
  protected readonly pageStyles = this.readerSettingsService.pageStyles;
  protected readonly immersiveMode = this.readerSettingsService.immersiveMode;
  protected readonly readingDirection = this.readerSettingsService.readingDirection;
  protected readonly writingStyle = this.readerSettingsService.writingStyle;
  protected readonly clickToPaginate = this.readerSettingsService.clickToPaginate;

  protected columnWidth!: Signal<string>;
  protected columnHeight!: Signal<string>;
  protected verticalBookContentWidth!: Signal<string>;
  protected virtualizedPageNum!: Signal<number>;
  protected virtualizedMaxPages!: Signal<number>;
  protected bookContentPaddingBottom = computed(() => {
    const layoutMode = this.layoutMode();
    if (layoutMode !== BookPageLayoutMode.Default) return '0px';
    return '40px';
  });

  pageWidthForPagination = computed(() => {
    const layoutMode = this.layoutMode();
    const writingStyle = this.writingStyle();

    if (layoutMode === BookPageLayoutMode.Default && writingStyle === WritingStyle.Vertical && this.horizontalScrollbarNeeded) {
      return 'unset';
    }
    return '100%'
  });

  /**
   * Disables the Left most button
   */
  // Not computed: the inputs (scroll position, chapter id fields) are not signals, so a computed would never refresh
  isPrevDisabled() {
    const readingDirection = this.readingDirection();

    if (readingDirection === ReadingDirection.LeftToRight) {
      // Acting as Previous button
      return this.isPrevPageDisabled();
    }

    // Acting as a Next button
    return this.isNextPageDisabled();
  }

  isNextDisabled() {
    const readingDirection = this.readingDirection();

    if (readingDirection === ReadingDirection.LeftToRight) {
      // Acting as Next button
      return this.isNextPageDisabled();
    }
    // Acting as Previous button
    return this.isPrevPageDisabled();
  }

  shouldShowMenu = computed(() => {
    const immersiveMode = this.immersiveMode();
    const isDrawerOpen = this.epubMenuService.isDrawerOpen();
    const actionBarVisible = this.actionBarVisible();

    return actionBarVisible || !immersiveMode || isDrawerOpen;
  });

  shouldShowBottomActionBar = computed(() => {
    const layoutMode = this.layoutMode();
    const scrollbarNeeded = this.scrollbarNeeded();
    const writingStyle = this.writingStyle();
    const immersiveMode = this.immersiveMode();
    const actionBarVisible = this.actionBarVisible();
    const isDrawerOpen = this.epubMenuService.isDrawerOpen();

    const isColumnMode = layoutMode !== BookPageLayoutMode.Default;
    const isVerticalLayout = writingStyle === WritingStyle.Vertical;


    const baseCondition = (scrollbarNeeded || isColumnMode)
      && !(isVerticalLayout && !isColumnMode);

    const showForVerticalDefault = !isColumnMode && isVerticalLayout;

    const showWhenDefaultLayout = !isColumnMode && !isVerticalLayout;

    const otherCondition = !immersiveMode || isDrawerOpen || actionBarVisible;

    return (baseCondition || showForVerticalDefault || showWhenDefaultLayout) && otherCondition;
  });


  isNextPageDisabled() {
    return (this.nextPageDisabled || this.nextChapterId === CHAPTER_ID_DOESNT_EXIST) && this.isOnLastPage();
  }

  private isOnLastPage() {
    if (this.pageNum() + 1 < this.maxPages()) return false;
    if (this.layoutMode() === BookPageLayoutMode.Default) return true;

    const [currentVirtualPage, totalVirtualPages] = this.getVirtualPage();
    return currentVirtualPage === totalVirtualPages;
  }

  private isScrolledToEnd() {
    // Column layouts end on the last virtual page, which isOnLastPage already checks
    if (this.layoutMode() !== BookPageLayoutMode.Default) return true;

    const content = this.bookContentElemRef().nativeElement.getBoundingClientRect();
    const viewport = this.reader().nativeElement.getBoundingClientRect();

    // 1px: fractional layout leaves the end edge up to a pixel past the viewport at full scroll
    if (this.writingStyle() === WritingStyle.Vertical) {
      return content.left >= viewport.left - 1;
    }
    return content.bottom <= viewport.bottom + 1;
  }

  isPrevPageDisabled() {
    const condition = (this.prevPageDisabled || this.prevChapterId === CHAPTER_ID_DOESNT_EXIST) && this.pageNum() === 0;

    if (this.layoutMode() !== BookPageLayoutMode.Default) {
      const [currentVirtualPage,, ] = this.getVirtualPage();
      return condition && currentVirtualPage === 1;
    }

    return condition;
  }

  /**
   * Determines if we show >> or >
   */
  get IsNextChapter(): boolean {
    if (this.layoutMode() === BookPageLayoutMode.Default) {
      return this.pageNum() + 1 >= this.maxPages();
    }

    const [currentVirtualPage, totalVirtualPages, _] = this.getVirtualPage();
    if (this.bookContentElemRef() == null) return this.pageNum() + 1 >= this.maxPages();

    return this.pageNum() + 1 >= this.maxPages() && (currentVirtualPage === totalVirtualPages);
  }
  /**
   * Determines if we show << or <
   */
  get IsPrevChapter(): boolean {
    if (this.layoutMode() === BookPageLayoutMode.Default) {
      return this.pageNum() === 0;
    }

    const [currentVirtualPage,,] = this.getVirtualPage();
    if (this.bookContentElemRef() == null) return this.pageNum() + 1 >= this.maxPages();

    return this.pageNum() === 0 && (currentVirtualPage === 0);
  }


  pageHeightForPagination = computed(() => {
    const layoutMode = this.layoutMode();
    const immersiveMode = this.immersiveMode();

    if (layoutMode === BookPageLayoutMode.Default) {
      // Ensure Angular updates this pageHeightForPagination when these signal have an update
      if (this.isLoading()) return;
      this.windowHeight();
      this.writingStyle();

      // if the book content is less than the height of the container, override and return height of container for pagination area
      const bookContentElemRef = this.bookContentElemRef();
      const bookContainerElemRef = this.bookContainerElemRef();
      if (bookContainerElemRef?.nativeElement?.clientHeight > bookContentElemRef?.nativeElement?.clientHeight) {
        return (bookContainerElemRef?.nativeElement?.clientHeight || 0) + 'px';
      }

      return (bookContentElemRef?.nativeElement?.scrollHeight || 0) - ((this.topOffset * (immersiveMode ? 0 : 1)) * 2) + 'px';
    }

    return '100%';
  });

  constructor() {
    this.navService.hideNavBar();
    this.navService.hideSideNav();
    this.themeService.clearThemes();
    this.cdRef.markForCheck();

    this.columnWidth = computed(() => {
      const layoutMode = this.layoutMode();
      const writingStyle = this.writingStyle();

      // const windowWidth = this.windowWidth();
      // const marginLeft = this.pageStyles()['margin-left'];
      // const margin = (this.convertVwToPx(parseInt(marginLeft, 10)) * 2);
      const base = writingStyle === WritingStyle.Vertical ? this.pageHeight() : this.pageWidth();


      switch (layoutMode) {
        case BookPageLayoutMode.Default:
          return 'unset';
        case BookPageLayoutMode.Column1:
          return Math.round(base / 2) + 'px';
        case BookPageLayoutMode.Column2:
          return Math.round(base / 4) + 'px'
        default:
          return 'unset';
      }
    });

    this.columnHeight = computed(() => {
      // Note: Computed signals need to be called before if statement to ensure it's called when a dep signal is updated
      const layoutMode = this.layoutMode();
      const writingStyle = this.writingStyle();
      const windowHeight = this.windowHeight();


      if (layoutMode !== BookPageLayoutMode.Default || writingStyle === WritingStyle.Vertical) {
        // Take the height after page loads, subtract the top/bottom bar
        const height = windowHeight - (this.topOffset * 2);
        return height + 'px';
      }
      return 'unset';
    });

    this.verticalBookContentWidth = computed(() => {
      const layoutMode = this.layoutMode();
      const writingStyle = this.writingStyle();
      const verticalPageWidth = this.getVerticalPageWidth();
      const pageStyles = this.pageStyles() ?? this.readerSettingsService.getDefaultPageStyles(); // Needed in inner method (not sure if Signals handle)


      if (layoutMode !== BookPageLayoutMode.Default && writingStyle !== WritingStyle.Horizontal) {
        return `${verticalPageWidth}px`;
      }
      return '';
    });

    this.virtualizedPageNum = computed(() => {
      return this.pageNum();
    });

    this.virtualizedMaxPages = computed(() => {
      return this.maxPages();
    });

    effect(() => {
      const annotationEvent = this.annotationService.events();
      const pageNum = this.pageNum();

      if (annotationEvent == null || annotationEvent.pageNumber !== pageNum) return;
      if (this.firstLoad) return;

      if (annotationEvent.type === 'edit') return; // Let signalR propagate state (or component can)

      this.firstLoad = true;
      const scrollProgress = this.reader().nativeElement?.scrollTop || this.scrollService.scrollPosition;

      if (scrollProgress > 0) {
        this.loadPage(undefined, scrollProgress); // This will force loading exactly on the scroll
      } else {
        this.loadPage(this.lastSeenScrollPartPath);
      }
    });


    // Prefetch next/prev chapter data based on page number
    effect(() => {
      const pageNum = this.pageNum();
      const maxPages = this.maxPages();

      if (pageNum >= maxPages - 10) {
        // Tell server to cache the next chapter
        if (!this.nextChapterPrefetched && this.nextChapterId !== CHAPTER_ID_DOESNT_EXIST && this.nextChapterId !== CHAPTER_ID_NOT_FETCHED) {
          this.readerService.getChapterInfo(this.nextChapterId).pipe(catchError(err => {
            this.nextChapterDisabled = true;
            console.error(err);
            return of(null);
          })).subscribe(res => {
            this.nextChapterPrefetched = true;
          });
        }
      }

      if (pageNum <= 10) {
        if (!this.prevChapterPrefetched && this.prevChapterId !== CHAPTER_ID_DOESNT_EXIST && this.prevChapterId !== CHAPTER_ID_NOT_FETCHED) {
          this.readerService.getChapterInfo(this.prevChapterId).pipe(catchError(err => {
            this.prevChapterDisabled = true;
            console.error(err);
            return of(null);
          })).subscribe(res => {
            this.prevChapterPrefetched = true;
          });
        }
      }
    });

    this.keyBindService.registerListener(
      this.destroyRef,
      async (e) => {
        const activeElement = this.document.activeElement as HTMLElement;
        const isInputFocused = activeElement.tagName === 'INPUT'
          || activeElement.tagName === 'TEXTAREA' ||
          activeElement.contentEditable === 'true' ||
          activeElement.closest('.ql-editor'); // Quill editor class

        if (isInputFocused) {
          e.triggered = false;
          return;
        }

        switch (e.target) {
          case KeyBindTarget.PageLeft:
            this.movePage(this.readingDirection() === ReadingDirection.LeftToRight ? PAGING_DIRECTION.BACKWARDS : PAGING_DIRECTION.FORWARD);
            break;
          case KeyBindTarget.PageRight:
            this.movePage(this.readingDirection() === ReadingDirection.LeftToRight ? PAGING_DIRECTION.FORWARD : PAGING_DIRECTION.BACKWARDS);
            break;
          case KeyBindTarget.Escape: {
            const isHighlighting = window.getSelection()?.toString() != '';
            if (isHighlighting && this.isLineOverlayOpen()) return;

            this.exitReader();
            break;
          }
          case KeyBindTarget.GoTo:
            await this.goToPageInLabel();
            break;
          case KeyBindTarget.ToggleFullScreen:
            this.toggleFullscreen();
            break;
          case KeyBindTarget.ToggleMenu:
            this.actionBarVisible.update(x => !x);
            break;
          case KeyBindTarget.FirstPage:
            await this.goToPage(0);
            break;
          case KeyBindTarget.LastPage:
            await this.goToPage(this.maxPages() - 1);
            break;
          case KeyBindTarget.PreviousChapter:
            this.loadPrevChapter();
            break;
          case KeyBindTarget.NextChapter:
            this.loadNextChapter();
            break;
          case KeyBindTarget.OpenHelp:
            this.openShortcutModal();
            break;
        }
      },
      KEYBIND_TARGETS.map(k => k.keyBindTarget as KeyBindTarget),
    );

    this.keyBindService.registerListener(
      this.destroyRef,
      () => {
        this.toggleDrawer();
      },
      [KeyBindTarget.NavigateToSettings]
    );
  }

  /**
   * After the page has loaded, set up the scroll handler. The scroll handler has 2 parts. One is if there are page anchors setup (aka page anchor elements linked with the
   * table of content) then we calculate what has already been reached and grab the last reached one to save progress. If page anchors aren't setup (toc missing), then try to save progress
   * based on the last seen scroll part (xpath).
   */
  ngAfterViewInit() {

    // Hook up the observers
    this.setupObservers();


    // check scroll offset and if offset is after any of the "id" markers, save progress
    fromEvent(this.reader().nativeElement, 'scroll')
      .pipe(
        debounceTime(200),
        filter(_ => !this.isLoading()),
        tap(_ => this.handleScrollEvent()),
        takeUntilDestroyed(this.destroyRef))
      .subscribe();

    // The column layouts page by scrolling the book content, not the reader, and the reader scrolls it on its own
    // too (back to your place after a font change): keep the bottom bar's page label current through those
    fromEvent(this.bookContentElemRef().nativeElement, 'scroll')
      .pipe(
        debounceTime(100),
        takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.keepPlaceAndRefreshPageLabels());

    const mouseMove$ = fromEvent<MouseEvent>(this.bookContainerElemRef().nativeElement, 'mousemove');
    const touchMove$ = fromEvent<TouchEvent>(this.bookContainerElemRef().nativeElement, 'touchmove');

    merge(mouseMove$, touchMove$)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        distinctUntilChanged(),
        tap((e) => {
          const selection = window.getSelection();
          this.hidePagination.set(selection !== null && selection.toString().trim() !== '');
          this.cdRef.markForCheck();
        })
      )
      .subscribe();

    const mouseUp$ = fromEvent<MouseEvent>(this.bookContainerElemRef().nativeElement, 'mouseup');
    const touchEnd$ = fromEvent<TouchEvent>(this.bookContainerElemRef().nativeElement, 'touchend');

    merge(mouseUp$, touchEnd$)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        distinctUntilChanged(),
        tap(_ => this.hidePagination.set(false))
      ).subscribe();
  }

  ngAfterViewChecked() {
    this.setupNoteRefs();
  }

  private setupObservers() {
    this.layoutService.observeElement(
      this.bookContentElemRef().nativeElement,
      'bookContent'
    );

    this.layoutService.observeElement(
      this.readingSectionElemRef().nativeElement,
      'readingSection'
    );
  }

  private setupNoteRefs() {
    const anchors = this.bookContainerElemRef().nativeElement
      .querySelectorAll<HTMLAnchorElement>('a[epub\\:type="noteref"]');

    anchors.forEach(a => {
      if (a.dataset['tooltipReady']) return;
      a.dataset['tooltipReady'] = '1';

      const id = a.getAttribute('kavita-note-ref') ?? '';
      if (!id) return;

      const cssSelector = `#${CSS.escape(id.slice(1))}`;
      const target = this.bookContainerElemRef().nativeElement.querySelector(cssSelector);
      if (!target) return;

      const clone = target.cloneNode(true) as HTMLElement;
      clone.removeAttribute('id');
      clone.classList.remove('visually-hidden');
      // Epubs can have a lot of bad HTML
      clone.querySelectorAll(cssSelector).forEach(el => {
        el.removeAttribute('id');
        el.classList.remove('visually-hidden');
      });

      const safeHtml = this.domSanitizer.sanitize(SecurityContext.HTML, clone.outerHTML);
      if (!safeHtml) return;

      new Tooltip(a, {
        title: safeHtml,
        html: true,
        sanitize: false,
        placement: 'top',
        trigger: 'hover focus',
        customClass: 'book-content'
      });
    });
  }

  /**
   * Updates the TOC current page anchor, last scene path and saves progress
   */
  handleScrollEvent(bypassSave: boolean = false) {
    // If a scroll is pending (e.g. initial load), do not update/save progress based on the intermediate scroll position
    // (e.g. top of page). Delay the progress event until the pending scroll finished.
    if (this.hasDelayedScroll) {
      this.clearTimeout(this.delayedScrollEventTimeout); // clear to avoid multiple triggers
      this.delayedScrollEventTimeout = setTimeout(() => this.handleScrollEvent(bypassSave), SCROLL_DELAY);
      return;
    }

    // TODO: See if we can move this to a service for ToC
    // Highlight the current chapter we are on
    if (Object.keys(this.pageAnchors).length !== 0) {
      // get the height of the document, so we can capture markers that are halfway on the document viewport
      const verticalOffset = this.reader().nativeElement?.scrollTop || (this.scrollService.scrollPosition + (this.document.body.offsetHeight / 2));

      const alreadyReached = Object.values(this.pageAnchors).filter((i: number) => i <= verticalOffset);
      if (alreadyReached.length > 0) {
        this.currentPageAnchor = Object.keys(this.pageAnchors)[alreadyReached.length - 1];
      } else {
        this.currentPageAnchor = '';
      }

      this.cdRef.markForCheck();
    }

    // Find the element that is on screen to bookmark against
    const xpath: string | null | undefined = this.getFirstVisibleElementXPath();
    if (xpath !== null && xpath !== undefined) {
      this.lastSeenScrollPartPath = xpath; // Keep this scoped so we can appropriately handle before saving
    }

    this.keepPlaceAndRefreshPageLabels();

    if (this.lastSeenScrollPartPath !== '' && !bypassSave) {
      this.saveProgress();

      if (this.debugMode()) {
        this.logSelectedElement();
      }

    }
  }

  saveProgress() {
    if (!this.incognitoMode()) {
      let tempPageNum = this.pageNum();
      if (this.pageNum() == this.maxPages() - 1) {
        tempPageNum = this.pageNum() + 1;
      }

      this.readerProgressService.save({
        libraryId: this.libraryId,
        seriesId: this.seriesId,
        volumeId: this.volumeId,
        chapterId: this.chapterId,
        page: tempPageNum,
        bookScrollId: this.readerService.descopeBookReaderXpath(this.lastSeenScrollPartPath),
      });
    }

  }

  ngOnDestroy(): void {
    clearTimeout(this.pageLabelPressTimeout);
    this.bookPageCount.generation++; // stops a count still running
    this.clearTimeout(this.clickToPaginateVisualOverlayTimeout);
    this.clearTimeout(this.clickToPaginateVisualOverlayTimeout2);
    this.clearTimeout(this.delayedScrollEventTimeout);

    this.readerService.disableWakeLock();

    // Remove any debug viewport things
    this.document.querySelector('#test')?.remove();

    this.themeService.clearBookTheme();

    this.themeService.currentTheme$.pipe(take(1)).subscribe(theme => {
      this.themeService.setTheme(theme.name);
    });

    this.navService.showNavBar();
    this.navService.showSideNav();
    this.readerService.exitFullscreen();
  }

  async ngOnInit() {
    this.fontService.getFonts().subscribe(fonts => {
      fonts.filter(f => f.name !== FontService.DefaultEpubFont).forEach(font => {
        this.fontService.getFontFace(font, this.fontService.resolveCssFamily(font)).load().then(loadedFace => {
          (this.document as any).fonts.add(loadedFace);
        });
      });
    });

    const libraryId = this.route.snapshot.paramMap.get('libraryId');
    const seriesId = this.route.snapshot.paramMap.get('seriesId');
    const chapterId = this.route.snapshot.paramMap.get('chapterId');

    if (libraryId === null || seriesId === null || chapterId === null) {
      this.router.navigateByUrl('/home');
      return;
    }

    this.libraryId = parseInt(libraryId, 10);
    this.seriesId = parseInt(seriesId, 10);
    this.chapterId = parseInt(chapterId, 10);
    this.incognitoMode.set(this.route.snapshot.queryParamMap.get('incognitoMode') === 'true');

    // If an annotation exists, load it and
    if (this.route.snapshot.queryParamMap.has('annotation')) {
      const annotationId = parseInt(this.route.snapshot.queryParamMap.get('annotation') ?? '0', 10);
      this.annotationToLoad.set(annotationId);

      // Remove the annotation from the url
      const queryParams = { ...this.route.snapshot.queryParams };
      delete queryParams['annotation'];

      // Navigate to same route with updated query params
      await this.router.navigate([], {
        relativeTo: this.route,
        queryParams,
        replaceUrl: true // This prevents adding to browser history
      });
    }

    const readingListId = this.route.snapshot.queryParamMap.get('readingListId');
    if (readingListId != null) {
      this.readingListMode = true;
      this.readingListId = parseInt(readingListId, 10);
    }
    this.continuousChaptersStack.push(this.chapterId);
    this.cdRef.markForCheck();

    this.route.data.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(async (data) => {
      this.openingReadingProfile = data['readingProfile'];
      this.cdRef.markForCheck();

      if (this.openingReadingProfile == null) {
        this.router.navigateByUrl('/home');
        return;
      }

      await this.init(true);
    });


    const resize$ = fromEvent(window, 'resize');
    const orientationChange$ = fromEvent(window, 'orientationchange');

    merge(resize$, orientationChange$)
      .pipe(
        debounceTime(200),
        takeUntilDestroyed(this.destroyRef),
        tap(_ => this.onResize())
      )
      .subscribe();
  }

  async init(firstLoad: boolean) {
    this.nextChapterId = CHAPTER_ID_NOT_FETCHED;
    this.prevChapterId = CHAPTER_ID_NOT_FETCHED;
    this.nextChapterDisabled = false;
    this.prevChapterDisabled = false;
    this.nextChapterPrefetched = false;
    this.bookInfo.set(null);
    this.cdRef.markForCheck();

    this.loadImageBookmarks();


    this.bookService.getBookInfo(this.chapterId, true).pipe(
      catchError(() => {
        setTimeout(() => this.closeReader(), 200);
        return EMPTY;
      }),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(async (info) => {
      if (this.readingListMode && info.seriesFormat !== MangaFormat.EPUB) {
        // Redirect to the manga reader.
        const params = this.readerService.getQueryParamsObject(this.incognitoMode(), this.readingListMode, this.readingListId);
        await this.router.navigate(this.readerService.getNavigationArray(info.libraryId, info.seriesId, this.chapterId, info.seriesFormat), {queryParams: params});
        return;
      }

      const seriesChanged = !firstLoad && info.seriesId !== this.seriesId;
      this.bookInfo.set(info);
      this.seriesId = info.seriesId;
      this.libraryId = info.libraryId;
      if (!firstLoad) {
        this.replaceReaderUrl();
      }
      this.bookTitle.set(info.bookTitle);
      this.kavitaTitleStrategy.setFormattedTitle(this.bookTitle() + ' Reader');
      this.cdRef.markForCheck();

      if (firstLoad) {
        await this.readerSettingsService.initialize(this.libraryId, this.seriesId, this.openingReadingProfile!);
      } else if (seriesChanged) {
        const switched = await firstValueFrom(
          this.profileSession.switchTo$({libraryId: this.libraryId, seriesId: this.seriesId, seriesName: info.seriesName}),
          {defaultValue: null},
        );
        // A later chapter load started its own switch, that one carries on
        if (switched === null) return;
      }

      this.setupReaderSettingEffects(this.injector);

      forkJoin({
        chapter: this.seriesService.getChapter(this.chapterId),
        progress: this.readerService.getProgress(this.chapterId),
        chapters: this.bookService.getBookChapters(this.chapterId),
      }).subscribe({
        next: ({chapter, progress, chapters}) => {
          this.authorText.set(chapter.writers.map(p => p.name).join(', '));
          this.setupBookReader(chapter, progress, chapters, firstLoad);
        },
        error: () => {
          setTimeout(() => {
            this.closeReader();
          }, 200);
        }
      });
    });
  }

  private setupBookReader(chapter: Chapter, progress: ProgressBookmark, chapters: BookChapterItem[], firstLoad: boolean) {
    this.chapter = chapter;
    this.volumeId = chapter.volumeId;
    this.chapters = chapters;
    this.tocSectionList.set(tocSections(chapters));
    this.maxPages.set(chapter.pages);
    this.setPageNum(progress.pageNum);
    this.cdRef.markForCheck();

    if (progress.bookScrollId) {
      // Don't descope here as document hasn't loaded
      this.lastSeenScrollPartPath = progress.bookScrollId;
    }

    this.libraryService.getLibraryType(this.libraryId).subscribe(type => {
      this.libraryType = type;
    });

    if (this.pageNum() >= this.maxPages()) {
      const newPageNum = firstLoad ? this.maxPages() - 1 : 0;
      this.pageNum.set(newPageNum);
      this.saveProgress();
    }

    this.readerService.getNextChapter(this.seriesId, this.volumeId, this.chapterId, this.readingListId).subscribe(chapterId => {
      this.nextChapterId = chapterId;
      if (chapterId === CHAPTER_ID_DOESNT_EXIST || chapterId === this.chapterId) {
        this.nextChapterDisabled = true;
        this.nextChapterPrefetched = true;
        return;
      }
    });
    this.readerService.getPrevChapter(this.seriesId, this.volumeId, this.chapterId, this.readingListId).subscribe(chapterId => {
      this.prevChapterId = chapterId;
      if (chapterId === CHAPTER_ID_DOESNT_EXIST || chapterId === this.chapterId) {
        this.prevChapterDisabled = true;
        this.prevChapterPrefetched = true; // If there is no prev chapter, then mark it as prefetched
        return;
      }
    });

    // If there is an annotation to load, prioritize it
    if (this.annotationToLoad() > 0) {
      this.annotationService.getAnnotation(this.annotationToLoad()).subscribe((data) => {
        this.annotationToLoad.set(-1);
        this.setPageNum(data.pageNumber);
        this.loadPage(data.xPath || undefined);
        this.readerService.enableWakeLock(this.reader().nativeElement);
      });
    } else {
      // Check if user progress has part, if so load it so we scroll to it
      this.loadPage(progress.bookScrollId || undefined);
      this.readerService.enableWakeLock(this.reader().nativeElement);
    }
  }

  onResize(){
    // Update the window Height
    this.updateWidthAndHeightCalcs();
    this.updateImageSizes();

    // Refresh page styles to handle margin changes on window resize; they also bring your place back (keepReadingPlace)
    this.applyPageStyles(this.pageStyles());

    afterFrame(() => {
      this.injectImageBookmarkIndicators(true);
    });
  }

  onWheel(event: WheelEvent) {
    // This allows the user to scroll the page horizontally without holding shift
    if (this.layoutMode() !== BookPageLayoutMode.Default || this.writingStyle() !== WritingStyle.Vertical) {
      return;
    }
    if (event.deltaY !== 0) {
      event.preventDefault();
      this.scrollService.scrollToX(event.deltaY + this.reader().nativeElement.scrollLeft, this.reader().nativeElement);
    }
}

  exitReader() {
    if (this.readerService.closeRateReviewModal() || this.readerService.closeShortCutModal()) return;

    if (!this.isOnLastPage() || !this.isScrolledToEnd()) {
      this.closeReader();
      return;
    }

    this.promptRateAndReview().subscribe(() => this.closeReader());
  }

  private promptRateAndReview() {
    const info = this.bookInfo();
    if (!info) return of(false);

    return this.readerService.promptRateAndReview({
      seriesId: info.seriesId,
      volumeId: info.volumeId,
      chapterId: this.chapterId,
      seriesName: info.seriesName,
      publicationStatus: info.seriesPublicationStatus,
      readingListMode: this.readingListMode,
    });
  }

  private replaceReaderUrl() {
    this.readerService.replaceReaderUrl(this.libraryId, this.seriesId, this.chapterId, MangaFormat.EPUB,
      this.incognitoMode(), this.readingListMode, this.readingListId);
  }

  closeReader() {
    this.readerService.closeShortCutModal();
    this.readerService.closeReader(this.libraryId, this.seriesId, this.chapterId, this.readingListMode, this.readingListId);
  }

  sortElements(a: Element, b: Element) {
    const aTop = a.getBoundingClientRect().top;
      const bTop = b.getBoundingClientRect().top;
      if (aTop < bTop) {
        return -1;
      }
      if (aTop > bTop) {
        return 1;
      }

      return 0;
  }

  loadImageBookmarks() {
    this.readerService.getBookmarks(this.chapterId).subscribe(res => {
      this.imageBookmarks.set(res);
      this.injectImageBookmarkIndicators(true);
    });
  }

  loadNextChapter() {
    if (this.nextPageDisabled) { return; }
    this.isLoading.set(true);

    if (this.nextChapterId === CHAPTER_ID_NOT_FETCHED || this.nextChapterId === this.chapterId) {
      this.readerService.getNextChapter(this.seriesId, this.volumeId, this.chapterId, this.readingListId).subscribe(chapterId => {
        this.nextChapterId = chapterId;
        this.loadChapter(chapterId, 'Next');
      });
      return;
    }

    this.loadChapter(this.nextChapterId, 'Next');
  }

  loadPrevChapter() {
    if (this.prevPageDisabled) { return; }

    this.isLoading.set(true);
    this.cdRef.markForCheck();
    this.continuousChaptersStack.pop();
    const prevChapter = this.continuousChaptersStack.peek();
    if (prevChapter != this.chapterId) {
      if (prevChapter !== undefined) {
        this.chapterId = prevChapter;
        this.init(false);
        return;
      }
    }

    if (this.prevChapterPrefetched && this.prevChapterId === CHAPTER_ID_DOESNT_EXIST) {
      this.isLoading.set(false);
      this.cdRef.markForCheck();
      return;
    }

    if (this.prevChapterId === CHAPTER_ID_NOT_FETCHED || this.prevChapterId === this.chapterId && !this.prevChapterPrefetched) {
      this.readerService.getPrevChapter(this.seriesId, this.volumeId, this.chapterId, this.readingListId).subscribe(chapterId => {
        this.prevChapterId = chapterId;
        this.loadChapter(chapterId, 'Prev');
      });
    } else {
      this.loadChapter(this.prevChapterId, 'Prev');
    }
  }

  loadChapter(chapterId: number, direction: 'Next' | 'Prev') {
    if (chapterId >= 0) {
      this.chapterId = chapterId;
      this.continuousChaptersStack.push(chapterId);
      // Ensure all scroll locks are undone
      this.scrollService.unlock();

      const msg = translate(direction === 'Next' ? 'toasts.load-next-chapter' : 'toasts.load-prev-chapter', {entity: this.entityTitleService.formatChapterName(this.libraryType).toLowerCase()});
      this.toastr.info(msg, '', {timeOut: 3000});
      this.cdRef.markForCheck();
      this.init(false);
      return;
    }

    // This will only happen if no actual chapter can be found
    this.isLoading.set(false);
    const entity = this.entityTitleService.formatChapterName(this.libraryType).toLowerCase();

    if (direction === 'Prev') {
      this.prevPageDisabled = true;
      this.toastr.warning(translate('toasts.no-prev-chapter', {entity}));
      return;
    }

    // Only prompt the rate and review when on the last page (and clicking NextChapter), otherwise show the prompt
    if (!this.isOnLastPage() || !this.isScrolledToEnd()) {
      this.toastr.warning(translate('toasts.no-next-chapter', {entity}));
      return;
    }

    this.nextPageDisabled = true;
    if (this.readingListMode) {
      this.closeReader();
      return;
    }

    this.promptRateAndReview().subscribe(() => {
      this.router.navigate(['library', this.libraryId, 'series', this.seriesId]).catch(console.error);
    });
  }

  /**
   * Adds a click handler for any anchors that have 'kavita-page'. If 'kavita-page' present, changes page to kavita-page and optionally passes a part value
   * from 'kavita-part', which will cause the reader to scroll to the marker.
   */
  addLinkClickHandlers() {
    const links = this.readingSectionElemRef().nativeElement.querySelectorAll('a');
    links.forEach((link: any) => {
      link.addEventListener('click', (e: any) => {
        e.stopPropagation();

        const href = link.getAttribute('href') ?? '';
        if (href.startsWith('#')) {
          e.preventDefault();
          this.scrollTo(href);
          return;
        }

        const targetElem = e.target.closest?.('a[kavita-page]');
        if (!targetElem) return;

        if (!targetElem.attributes.hasOwnProperty('kavita-page')) { return; }
        const page = parseInt(targetElem.attributes['kavita-page'].value, 10);
        if (this.adhocPageHistory.peek()?.page !== this.pageNum()) {
          this.adhocPageHistory.push({page: this.pageNum(), scrollPart: this.readerService.scopeBookReaderXpath(this.lastSeenScrollPartPath)});
        }

        const partValue = targetElem.attributes.hasOwnProperty('kavita-part') ? targetElem.attributes['kavita-part'].value : undefined;
        if (partValue && page === this.pageNum()) {
          this.scrollTo(targetElem.attributes['kavita-part'].value);
          return;
        }

        this.jumpToPage(page, partValue);
      });
    });
  }

  moveFocus() {
    const elems = this.document.getElementsByClassName('reading-section');
    if (elems.length > 0) {
      (elems[0] as HTMLDivElement).focus();
    }
  }

  /**
   * Asks "Go to page" (or the header `headerKey`) with the prompt text `promptKey` (given totalPages) and returns the
   * number typed (1-based, kept within 1..totalPages), or null when cancelled or not a number
   */
  private async promptForPage(promptKey: string, totalPages: number, headerKey = 'go-to-page') {
    const promptConfig = {...this.confirmService.defaultPrompt};
    promptConfig.header = translate(`book-reader.${headerKey}`);
    promptConfig.content = translate(`book-reader.${promptKey}`, {totalPages});
    promptConfig.bookReader = true;

    const answer = await this.confirmService.prompt(undefined, promptConfig);
    const page = parseInt(answer?.trim() ?? '', 10);
    return Number.isNaN(page) ? null : Math.min(Math.max(page, 1), totalPages);
  }

  /**
   * "Go to" in what the page label shows: a chapter of the book ("Ch 3/23"), a book page ("Bk page"), a page of this
   * chapter ("Ch page"), or, where the label can't count (vertical writing), a file of the book. Opened by holding the
   * label, or the Go To key.
   */
  async goToPageInLabel() {
    const tocChapter = this.tocChapter();
    if (this.shownPageLabelMode() === 'chapter-number' && tocChapter.kind !== 'none') {
      await this.goToTocChapter(tocChapter.run);
      return;
    }

    const book = this.bookPage();
    if (this.shownPageLabelMode() === 'book' && book.kind !== 'unsupported') {
      if (book.kind === 'counting') return;
      const page = await this.promptForPage('go-to-book-page-prompt', book.total);
      if (page !== null) this.showBookPage(page);
      return;
    }

    const chapter = this.chapterPage();
    const here = this.filePages();
    if (chapter.kind === 'page' && here !== null) {
      const page = await this.promptForPage('go-to-chapter-page-prompt', chapter.total);
      if (page !== null) this.showFilePage(this.pageNum(), here.current - chapter.page + page);
      return;
    }

    await this.goToPage();
  }

  /**
   * "Go to chapter" among the numbered chapters of run `run` (the book, or the book inside an omnibus being read):
   * opens the chapter typed at its start, as its table-of-contents entry does
   */
  private async goToTocChapter(run: number) {
    const chapters = this.tocSectionList().filter(section => section.run === run && section.chapterNumber !== null);
    if (chapters.length === 0) return;

    const number = await this.promptForPage('go-to-toc-chapter-prompt', chapters[0].runTotal, 'go-to-chapter');
    if (number === null) return;
    // The chapter with that number, or the first one after it where the book skips a number
    const chapter = chapters.find(section => section.chapterNumber! >= number) ?? chapters[chapters.length - 1];
    this.jumpToPage(chapter.file, chapter.part === '' ? '' : `id("${chapter.part}")`);
  }

  /** Shows page `bookPage` (1-based) of the whole book: finds its file from the counted pages, then the page in it. */
  private showBookPage(bookPage: number) {
    const counts = this.filePageCounts();
    if (!Array.isArray(counts)) return;

    let pagesLeft = bookPage;
    for (let file = 0; file < counts.length; file++) {
      // This file's pages from the reader's own layout, as in bookPage()
      const pages = file === this.pageNum() ? (this.filePages()?.total ?? counts[file]) : counts[file];
      if (pagesLeft <= pages) {
        this.showFilePage(file, pagesLeft);
        return;
      }
      pagesLeft -= pages;
    }
  }

  /** Shows page `page` (1-based) of file `file`: scrolls there, or loads the file first and scrolls once it's set up. */
  private showFilePage(file: number, page: number) {
    if (file === this.pageNum()) {
      this.scrollToFilePage(page);
      return;
    }
    this.pendingFilePage = page;
    this.jumpToPage(file);
  }

  /** Scrolls the file on screen to its page `page` (1-based): a virtual page, or a screen height in the scroll layout. */
  private scrollToFilePage(page: number) {
    if (this.layoutMode() === BookPageLayoutMode.Default) {
      const reader = this.reader().nativeElement;
      const contentTop = this.bookContentElemRef().nativeElement.getBoundingClientRect().top
        - reader.getBoundingClientRect().top + reader.scrollTop;
      const target = contentTop + (page - 1) * reader.getBoundingClientRect().height;
      this.scrollService.scrollTo(target, reader, 'auto', () => this.handleScrollEvent());
      return;
    }

    this.scrollService.scrollToX((page - 1) * this.measuredPageSize(), this.bookContentElemRef().nativeElement, 'auto',
      () => this.handleScrollEvent(), {tolerance: 3, timeout: 2000});
  }

  /**
   * Tap on the page label: "Ch page" -> "Bk page" -> "Ch 3/23" -> "Ch page", skipping "Ch 3/23" in a book with no
   * numbered chapters (not after a hold, which opened "Go to")
   */
  switchPageLabelMode(event: Event) {
    event.stopPropagation();
    if (this.isPageLabelLongPress) {
      this.isPageLabelLongPress = false;
      return;
    }
    const modes = PAGE_LABEL_MODES.filter(mode => mode !== 'chapter-number' || this.hasNumberedChapters());
    const next = modes[(modes.indexOf(this.shownPageLabelMode()) + 1) % modes.length];
    this.pageLabelMode.set(next);
    localStorage.setItem(PAGE_LABEL_MODE_KEY, next);
  }

  /** A press on the page label starts: held LONG_PRESS_MS, it opens "Go to page" ("Go to chapter" in "Ch 3/23"). */
  startPageLabelPress() {
    this.isPageLabelLongPress = false;
    clearTimeout(this.pageLabelPressTimeout);
    this.pageLabelPressTimeout = setTimeout(() => {
      this.isPageLabelLongPress = true;
      void this.goToPageInLabel();
    }, LONG_PRESS_MS);
  }

  /** The press on the page label ended (lifted, cancelled, or slid off) before or after it became a hold. */
  endPageLabelPress() {
    clearTimeout(this.pageLabelPressTimeout);
  }

  /** "Go to page" in files of the book: the fallback where the page label can't count, and first/last page keys. */
  async goToPage(pageNum?: number) {
    let page = pageNum;
    if (pageNum === null || pageNum === undefined) {
      const goToPageNum = await this.promptForPage('go-to-page-prompt', this.maxPages());
      if (goToPageNum === null) { return; }

      page = goToPageNum - 1; // -1 since the UI displays with a +1
    }

    if (page === undefined || this.pageNum() === page) { return; }

    if (page > this.maxPages()) {
      page = this.maxPages();
    } else if (page < 0) {
      page = 0;
    }

    this.jumpToPage(page);
  }

  loadPage(part?: string | undefined, scrollTop?: number | undefined) {

    this.isLoading.set(true);
    this.cdRef.markForCheck();

    this.bookService.getBookPage(this.chapterId, this.pageNum()).subscribe(content => {
      this.isSingleImagePage = this.checkSingleImagePage(content); // This needs be performed before we set this.page to avoid image jumping
      this.updateSingleImagePageStyles();

      this.page.set(this.domSanitizer.bypassSecurityTrustHtml(content));

      this.scrollService.unlock();
      this.setupObservers();

      afterFrame(() => {
        this.addLinkClickHandlers();
        this.applyPageStyles(this.pageStyles());

        const imgs = this.readingSectionElemRef().nativeElement.querySelectorAll('img');
        if (imgs !== null && imgs.length > 0) {
          Promise.all(Array.from(imgs ?? [])
            .filter(img => !img.complete)
            .map(img => new Promise(resolve => { img.onload = img.onerror = resolve; })))
            .then(() => {
              this.setupPage(part, scrollTop);
              this.updateImageSizes();
              this.injectImageBookmarkIndicators();
            });
        } else {
          this.setupPage(part, scrollTop);
        }


        this.firstLoad = false;
      });
    });
  }

  /**
   * Injects the new DOM needed to provide the bookmark functionality.
   * We can't use a wrapper due to potential for styling issues.
   */
  injectImageBookmarkIndicators(forceRefresh = false) {
    if (this.readerSettingsService.getSettingsForm().bookReaderDisableBookmarkIcon().value()) return;

    const imgs = Array.from(this.readingSectionElemRef().nativeElement.querySelectorAll('img') ?? []);

    const bookmarksForPage = (this.imageBookmarks() ?? []).filter(b => b.page === this.pageNum());

    if (forceRefresh) {
      // Remove all existing bookmark overlays
      const existingOverlays = this.readingSectionElemRef().nativeElement.querySelectorAll('.bookmark-overlay');
      existingOverlays.forEach(overlay => overlay.remove());
    }

    imgs.forEach((img, index) => {
      if (img.nextElementSibling?.classList.contains('bookmark-overlay')) return;

      const xpath = this.readerService.descopeBookReaderXpath(this.readerService.getXPathTo(img));
      const matchingBookmarks = bookmarksForPage.filter(b => b.imageOffset === index);
      let hasBookmark = matchingBookmarks.length > 0;

      const container = img.parentNode;
      if (container == null) return;

      const imgRect = img.getBoundingClientRect();
      if (imgRect.height < minImageSize.height || imgRect.width < minImageSize.width) {
        return;
      }

      const parentRect = (container as HTMLElement).getBoundingClientRect();

      const relativeX = imgRect.left - parentRect.left;
      const relativeY = imgRect.top - parentRect.top;

      const icon = document.createElement('div');
      icon.className = 'bookmark-overlay ' + (hasBookmark ? 'fa-solid' : 'fa-regular') + ' fa-bookmark';
      icon.title = hasBookmark
        ? translate('manga-reader.unbookmark-page-tooltip')
        : translate('manga-reader.bookmark-page-tooltip');

      const avgColour = this.colorscapeService.getAverageColour(img);
      let backgroundColor;
      let textColor;

      if (!avgColour || this.colorscapeService.getLuminance(avgColour) > ColorscapeService.defaultLuminanceThreshold) {
        backgroundColor = 'rgba(0, 0, 0, 0.8)';
        textColor = 'white';
      } else {
        backgroundColor = 'rgba(255, 255, 255, 1)';
        textColor = 'black';
      }

      const offSetX = Math.min(32, imgRect.width * 0.05);
      const offSetY = Math.min(32, imgRect.height * 0.05);

      icon.style.cssText = `
          ${imgRect.width < 5 ? '' : 'position:  absolute;'}
          left: ${imgRect.width + relativeX - offSetX}px;
          top: ${imgRect.height + relativeY - offSetY}px;
          margin: 0;
          transform-origin: bottom right;
          padding-top: 5px;
          padding-bottom: 5px;
          z-index: 1000;
          cursor: pointer;
          border-radius: 2px;
          background: ${backgroundColor} !important;
          color: ${textColor} !important;
          font-family: var(--_fa-family) !important;
        `;


      (container as HTMLElement).style.position = 'relative';
      container.appendChild(icon);

      fromEvent(icon, 'click')
        .pipe(
          takeUntilDestroyed(this.destroyRef),
          distinctUntilChanged(),
          debounceTime(200),
          switchMap(() => hasBookmark
            ? this.readerService.unbookmark(this.seriesId, this.volumeId, this.chapterId, this.pageNum(), index)
            : this.readerService.bookmark(this.seriesId, this.volumeId, this.chapterId, this.pageNum(), index, xpath)),
          tap(() => {
            hasBookmark = !hasBookmark;
            icon.className = 'bookmark-overlay ' + (hasBookmark ? 'fa-solid' : 'fa-regular') + ' fa-bookmark';
            this.loadImageBookmarks();
          }),
        )
        .subscribe();
    });

  }

  /**
   * Updates the image properties to fit the current layout mode and screen size
   */
  updateImageSizes() {
    const isVerticalWritingStyle = this.writingStyle() === WritingStyle.Vertical;
    const height = this.windowHeight() - (this.topOffset * 2);
    let maxHeight = 'unset';
    let maxWidth = '';
    switch (this.layoutMode()) {
      case BookPageLayoutMode.Default:
        if (isVerticalWritingStyle) {
          maxHeight = `${height}px`;
        } else {
          maxWidth = `${this.getVerticalPageWidth()}px`;
        }
        break

      case BookPageLayoutMode.Column1:
        maxHeight = `${height}px`;
        maxWidth = `${this.getVerticalPageWidth()}px`;
        break
      case BookPageLayoutMode.Column2: {
        maxWidth = `${this.getVerticalPageWidth()}px`;
        if (isVerticalWritingStyle && !this.isSingleImagePage)  {
          maxHeight = `${height / 2}px`;
        } else {
          maxHeight = `${height}px`;
        }
        // Single image can take the full two columns!
        if (!this.isSingleImagePage) {
          maxWidth = `${(this.getVerticalPageWidth() / 2) - (COLUMN_GAP / 2)}px`;
        }
        break
      }
    }

    this.document.documentElement.style.setProperty('--book-reader-content-max-height', maxHeight);
    this.document.documentElement.style.setProperty('--book-reader-content-max-width', maxWidth);
  }

  updateSingleImagePageStyles() {
    if (this.isSingleImagePage && this.layoutMode() !== BookPageLayoutMode.Default) {
      // Absolute + width:auto would only get the space right of left:50%
      this.document.documentElement.style.setProperty('--book-reader-content-width', 'max-content');
      this.document.documentElement.style.setProperty('--book-reader-content-position', 'absolute');
      this.document.documentElement.style.setProperty('--book-reader-content-top', '50%');
      this.document.documentElement.style.setProperty('--book-reader-content-left', '50%');
      this.document.documentElement.style.setProperty('--book-reader-content-transform', 'translate(-50%, -50%)');
    } else {
      // will default to auto
      this.document.documentElement.style.setProperty('--book-reader-content-width', '');
      this.document.documentElement.style.setProperty('--book-reader-content-position', '');
      this.document.documentElement.style.setProperty('--book-reader-content-top', '');
      this.document.documentElement.style.setProperty('--book-reader-content-left', '');
      this.document.documentElement.style.setProperty('--book-reader-content-transform', '');
    }
  }

  checkSingleImagePage(content: string) {
    // Exclude the style element from the HTML content as it messes up innerText
    const htmlContent = content.replace(/<style>.*<\/style>/s, '');

    const parser = new DOMParser();
    const doc = parser.parseFromString(htmlContent, 'text/html');
    const html = doc.querySelector('html');

    if (html?.innerText.trim() !== '') {
      return false;
    }

    const images = doc.querySelectorAll('img, svg, image');

    return images.length === 1;
  }

  setupPage(part?: string | undefined, scrollTop?: number | undefined) {
    this.isLoading.set(false);
    this.cdRef.markForCheck();

    // Virtual Paging stuff
    this.updateWidthAndHeightCalcs();
    this.applyLayoutMode(this.layoutMode());
    // this.addEmptyPageIfRequired(); // Already called in this.applyPageStyles()

    // Find all the part ids and their top offset
    this.setupPageAnchors();


    try {
      this.scrollWithinPage(part, scrollTop);
    } catch (ex) {
      console.error(ex);
    }

    // we need to click the document before arrow keys will scroll down.
    this.reader().nativeElement.focus();
    this.isLoading.set(false);
    this.cdRef.markForCheck();

    this.annotationService.getAllAnnotations(this.chapterId).subscribe(_ => {
      this.setupAnnotationElements();
    });
  }

  private scroll(lambda: () => void) {
    if (this.hasDelayedScroll) console.warn("Another scroll operation is still pending while this scroll function is being called again");
    this.hasDelayedScroll = true;

    // `afterFrame() + setTimeout()` can likely be replaced with `requestAnimationFrame()` instead
    afterFrame(() => {
      setTimeout(() => {
        this.hasDelayedScroll = false;
        lambda();
        afterFrame(() => this.handleScrollEvent());
      }, SCROLL_DELAY)
    });
  }

  private scrollWithinPage(part?: string | undefined, scrollTop?: number) {
    if (this.pendingFilePage !== undefined) {
      const page = this.pendingFilePage;
      this.pendingFilePage = undefined;
      this.scroll(() => this.scrollToFilePage(page));
      return;
    }

    if (part !== undefined && part !== '') {
      this.scroll(() => this.scrollTo(this.readerService.scopeBookReaderXpath(part)));
      return;
    }

    if (scrollTop !== undefined && scrollTop !== 0) {
      this.scroll(() => this.scrollService.scrollTo(scrollTop, this.reader().nativeElement));
      return;
    }

    const layoutMode = this.layoutMode();
    const writingStyle = this.writingStyle();

    if (layoutMode === BookPageLayoutMode.Default) {
      if (writingStyle === WritingStyle.Vertical) {
        //console.log('Scrolling via x axis: ', this.bookContentElemRef.nativeElement.clientWidth, ' via ', this.reader.nativeElement);
        this.scroll(() => this.scrollService.scrollToX(this.bookContentElemRef().nativeElement.clientWidth, this.reader().nativeElement));
        return;
      }

      //console.log('Scrolling via x axis to 0: ', 0, ' via ', this.reader.nativeElement);
      this.scroll(() => this.scrollService.scrollTo(0, this.reader().nativeElement));
      return;
    }

    if (writingStyle === WritingStyle.Vertical) {
      if (this.pagingDirection === PAGING_DIRECTION.BACKWARDS) {
        //console.log('(Vertical) Scrolling via x axis to: ', this.bookContentElemRef.nativeElement.scrollHeight, ' via ', this.bookContentElemRef.nativeElement);
        this.scroll(() => this.scrollService.scrollTo(this.bookContentElemRef().nativeElement.scrollHeight, this.bookContentElemRef().nativeElement, 'auto'));
        return;
      }

      //console.log('(Vertical) Scrolling via x axis to 0: ', 0, ' via ', this.bookContentElemRef.nativeElement);
      this.scroll(() => this.scrollService.scrollTo(0, this.bookContentElemRef().nativeElement, 'auto'));
      return;
    }

    // We need to check if we are paging back, because we need to adjust the scroll
    if (this.pagingDirection === PAGING_DIRECTION.BACKWARDS) {
      //console.log('(Page Back) Scrolling via x axis to: ', this.bookContentElemRef.nativeElement.scrollWidth, ' via ', this.bookContentElemRef.nativeElement);
      this.scroll(() => this.scrollService.scrollToX(this.bookContentElemRef().nativeElement.scrollWidth, this.bookContentElemRef().nativeElement));
      return;
    }

    //console.log('Scrolling via x axis to 0: ', 0, ' via ', this.bookContentElemRef.nativeElement);
    this.scroll(() => this.scrollService.scrollToX(0, this.bookContentElemRef().nativeElement));
  }

  private setupAnnotationElements() {
    this.epubHighlightService.initializeHighlightElements(this.annotationService.annotations(), this.readingContainer());
    this.cdRef.markForCheck();
  }

  private addEmptyPageIfRequired(): void {
    const bookContentElem = this.bookContentElemRef().nativeElement;
    const oldEmptyGap = bookContentElem.querySelector('.kavita-empty-gap');

    if (this.layoutMode() !== BookPageLayoutMode.Column2 || this.isSingleImagePage) {
      oldEmptyGap?.remove(); // We don't need empty gap for this condition
      return;
    }

    const pageSize = this.measuredPageSize();
    if (pageSize <= 0) return;
    let [_, totalScroll] = this.getScrollOffsetAndTotalScroll();

    if (oldEmptyGap) totalScroll -= pageSize/2;
    const lastPageSize = totalScroll % pageSize;

    if (lastPageSize >= pageSize / 2 || lastPageSize === 0) {
      // The last page needs more than one column, no pages will be duplicated
      oldEmptyGap?.remove();
      return;
    }

    // Need to adjust height with the column gap to ensure we don't have too much extra page
    const columnHeight = this.pageHeight() - (COLUMN_GAP * 2);
    const emptyPage = oldEmptyGap ?? this.renderer.createElement('div');
    emptyPage.classList.add('kavita-empty-gap');

    this.renderer.setStyle(emptyPage, 'height', columnHeight + 'px');
    this.renderer.setStyle(emptyPage, 'width', this.columnWidth());
    this.renderer.appendChild(bookContentElem, emptyPage);
  }

  goBack() {
    if (!this.adhocPageHistory.isEmpty()) {
      const page = this.adhocPageHistory.pop();
      if (page !== undefined) {
        this.jumpToPage(page.page, page.scrollPart);
      }
    }
  }

  setPageNum(pageNum: number) {
    this.pageNum.set(Math.max(Math.min(pageNum, this.maxPages()), 0));
  }

  /**
   * Opens a page by jumping to it (table of contents, go-to-page, a link, a bookmark, back), not by paging: at its
   * start, or at `part`. The paging direction is reset first: scrollWithinPage() lands a backward page turn on the
   * previous file's LAST page, and a jump made after any backward turn used to open its chapter there too.
   */
  private jumpToPage(pageNum: number, part?: string) {
    this.pagingDirection = PAGING_DIRECTION.FORWARD;
    this.setPageNum(pageNum);
    this.loadPage(part);
  }

  /**
   * Given a direction, calls the next or prev page method
   * @param direction Direction to move
   */
  movePage(direction: PAGING_DIRECTION) {
    switch (direction) {
      case PAGING_DIRECTION.BACKWARDS:
        this.prevPage();
        break;
      case PAGING_DIRECTION.FORWARD:
        this.nextPage();
        break;
    }
  }

  prevPage() {
    const oldPageNum = this.pageNum();

    this.pagingDirection = PAGING_DIRECTION.BACKWARDS;
    const isColumnLayout = this.layoutMode() !== BookPageLayoutMode.Default;

    // We need to handle virtual paging before we increment the actual page
    if (isColumnLayout) {
      const [currentVirtualPage, _, pageSize] = this.getVirtualPage();

      if (currentVirtualPage > 1) {
        // Calculate the target scroll position for the previous page
        const targetScroll = (currentVirtualPage - 2) * pageSize;

        const isVertical = this.writingStyle() === WritingStyle.Vertical;

        // -2 apparently goes back 1 virtual page...
        const scrollMethod = isVertical ? 'scrollTo' : 'scrollToX';
        this.scrollService[scrollMethod](
          targetScroll,
          this.bookContentElemRef().nativeElement,
          'auto',
          () => {
            this.handleScrollEvent();
          },
          {
            tolerance: 3,
            timeout: 2000
          }
        );
        return;
      }
    }


    const newPageNum = this.pageNum() - 1;
    this.setPageNum(newPageNum);

    if (oldPageNum === 0) {
      // Move to next volume/chapter automatically
      this.loadPrevChapter();
      return;
    }

    if (oldPageNum === newPageNum) { return; }

    this.loadPage();
  }

  nextPage(event?: any) {
    if (event) {
      event.stopPropagation();
      event.preventDefault();
    }

    this.pagingDirection = PAGING_DIRECTION.FORWARD;


    // We need to handle virtual paging before we increment the actual page
    if (this.layoutMode() !== BookPageLayoutMode.Default) {
      const [currentVirtualPage, totalVirtualPages, pageSize] = this.getVirtualPage();

      if (currentVirtualPage < totalVirtualPages) {

        // Calculate the target scroll position for the next page
        const targetScroll = (currentVirtualPage * pageSize);
        const isVertical = this.writingStyle() === WritingStyle.Vertical;

        // +0 apparently goes forward 1 virtual page...
        const scrollMethod = isVertical ? 'scrollTo' : 'scrollToX';
        this.scrollService[scrollMethod](
          targetScroll,
          this.bookContentElemRef().nativeElement,
          'auto',
          () => {
            this.handleScrollEvent();
          },
          {
            tolerance: 3,
            timeout: 2000
          }
        );
        return;
      }
    }

    const oldPageNum = this.pageNum();
    if (oldPageNum + 1 === this.maxPages()) {
      // Move to next volume/chapter automatically
      this.loadNextChapter();
      return;
    }


    this.setPageNum(this.pageNum() + 1);
    if (oldPageNum === this.pageNum()) { return; }

    this.loadPage();
  }


  /**
   * This is the total space for the book content, excluding margin and the column gap (aka how big each column is)
   * @returns Total Page width (excluding margin)
   */
  pageWidth = computed(() => {
    this.windowWidth(); // Ensure re-compute when windows size changes (element clientWidth isn't a signal)

    const marginLeft = this.pageStyles()['margin-left'];
    const margin = (this.convertVwToPx(parseInt(marginLeft, 10)) * 2);
    const columnGapModifier = this.columnGapModifier();
    if (this.readingSectionElemRef() == null) return 0;

    return this.reader().nativeElement.offsetWidth - margin + (COLUMN_GAP * columnGapModifier);
  });

  columnGapModifier = computed(() => {
    switch(this.layoutMode()) {
      case BookPageLayoutMode.Default:
        return 0;
      case BookPageLayoutMode.Column1:
      case BookPageLayoutMode.Column2:
        return 1;
    }
  });

  pageHeight = computed(() => {
    const columnHeight = this.columnHeight();
    if (this.readingSectionElemRef() == null) return 0;

    const height = (parseInt(columnHeight.replace('px', ''), 10));

    return height - COLUMN_GAP;
  });


  getVerticalPageWidth = computed(() => {
    if (!(this.pageStyles() || {}).hasOwnProperty('margin-left')) return 0; // TODO: Test this, added for safety during refactor

    const margin = (this.windowWidth() * (parseInt(this.pageStyles()['margin-left'], 10) / 100)) * 2;
    const windowWidth = this.windowWidth() || document.documentElement.clientWidth;
    return windowWidth - margin;
  });

  convertVwToPx(vwValue: number) {
    const viewportWidth = Math.max(this.readingSectionElemRef()?.nativeElement?.clientWidth ?? 0, window.innerWidth || 0);
    return (vwValue * viewportWidth) / 100;
  }

  /**
   * currentVirtualPage starts at 1
   * @returns currentVirtualPage, totalVirtualPages, pageSize
   */
  getVirtualPage() {
    if (!this.bookContentElemRef() || !this.readingSectionElemRef()) return [1, 1, 0];

    const [scrollOffset, totalScroll] = this.getScrollOffsetAndTotalScroll();
    const pageSize = this.measuredPageSize();

    if (pageSize <= 0 || totalScroll <= 0) return [1, 1, pageSize];

    const totalVirtualPages = Math.max(1, Math.ceil(totalScroll / pageSize));
    const delta = totalScroll - scrollOffset;
    let currentVirtualPage = 1;

    //If first virtual page, i.e. totalScroll and delta are the same value
    if (totalScroll === delta) {
      currentVirtualPage = 1;
        // If second virtual page
    } else if (totalScroll - delta === pageSize) {
      currentVirtualPage = 2;
      // Otherwise do math to get correct page. i.e. scroll + pageHeight/pageWidth (this accounts for first page offset)
    } else {
      currentVirtualPage = Math.min(Math.max(1, Math.round((scrollOffset + pageSize) / pageSize)), totalVirtualPages);
    }

    return [currentVirtualPage, totalVirtualPages, pageSize];
  }

  /**
   * After any scroll or layout change: keeps your place (keepReadingPlace), then re-measures the bottom bar's
   * "Ch page 2/10" / "Bk page 56/432" outside the template (the DOM it reads moves between Angular's checks: NG0100),
   * and counts the book's pages again if the layout changed
   */
  private keepPlaceAndRefreshPageLabels() {
    const bookContent = this.bookContentElemRef()?.nativeElement;
    if (bookContent && this.keepReadingPlace(bookContent)) return; // it scrolled: that scroll's event lands back here
    const pages = bookContent ? this.laidOutPages(bookContent) : undefined;
    this.filePages.set(pages ? {current: pages.current, total: pages.total} : null);
    this.chapterPage.set(bookContent && pages ? this.chapterPageOf(bookContent, pages) : {kind: 'unsupported'});
    this.tocChapter.set(bookContent && pages ? this.tocChapterOf(bookContent, pages) : {kind: 'none'});
    if (bookContent) this.countBookPagesIfStale(bookContent);
  }

  /**
   * Keeps your place: a style change may only change which page you're on and how many there are, never what you're
   * reading. If the layout changed under the remembered place (font, spacing, margin, window),
   * shows the page holding its character again and returns true. Otherwise, after a move of yours, remembers the first
   * character on screen as the place. The reader's own scroll back to it is no move of yours: re-reading the place
   * from there would creep back a little with every change. Kavita used to scroll back to the first ELEMENT on screen
   * instead: a paragraph or section that began pages earlier (31 pages in Tyrant's Test, one file of ~388000 px).
   */
  private keepReadingPlace(bookContent: HTMLElement) {
    if (this.writingStyle() === WritingStyle.Vertical || this.isLoading() || this.hasDelayedScroll) return false;

    const layoutKey = this.bookLayoutKey(bookContent);
    const place = this.readingPlace;
    if (place && place.file === this.pageNum() && place.node.isConnected) {
      if (place.layoutKey !== layoutKey) {
        place.layoutKey = layoutKey;
        place.restoredScroll = this.scrollToCharacter(bookContent, place.node, place.offset);
        return true;
      }
      if (place.restoredScroll !== undefined && Math.abs(this.readingScroll(bookContent) - place.restoredScroll) <= 2) {
        return false;
      }
    }

    const first = this.firstCharacterOnScreen(bookContent);
    if (first) this.readingPlace = {file: this.pageNum(), layoutKey, ...first};
    return false;
  }

  /** How far the file on screen is scrolled: across in the column layouts, down in the scroll layout. */
  private readingScroll(bookContent: HTMLElement) {
    return this.layoutMode() === BookPageLayoutMode.Default
      ? this.reader().nativeElement.scrollTop
      : bookContent.scrollLeft;
  }

  /** The box of one character of a text node, as laid out now. */
  private characterRect(node: Text, offset: number) {
    const range = document.createRange();
    range.setStart(node, offset);
    range.setEnd(node, Math.min(offset + 1, node.length));
    return range.getBoundingClientRect();
  }

  /**
   * The first character on screen: binary searches the file's text nodes, then the characters of one, for the first
   * that starts at or after the screen's start (left edge in the column layouts, top in the scroll layout): reading
   * order is document order, so that position only grows.
   */
  private firstCharacterOnScreen(bookContent: HTMLElement): {node: Text, offset: number} | undefined {
    const isColumns = this.layoutMode() !== BookPageLayoutMode.Default;
    const screenStart = this.screenStart(bookContent);
    const isOnOrAfterScreenStart = (node: Text, offset: number) => {
      const rect = this.characterRect(node, offset);
      return (isColumns ? rect.left : rect.top) >= screenStart - 1;
    };

    const texts: Text[] = [];
    const walker = document.createTreeWalker(bookContent, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node as Text;
      if (text.data.trim() && !text.parentElement?.closest('style, script')) texts.push(text);
    }
    const lastLetter = (node: Text) => node.data.trimEnd().length - 1;

    let low = 0, high = texts.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (isOnOrAfterScreenStart(texts[mid], lastLetter(texts[mid]))) high = mid; else low = mid + 1;
    }
    if (low === texts.length) return undefined;

    const node = texts[low];
    let first = 0, last = lastLetter(node);
    while (first < last) {
      const mid = (first + last) >> 1;
      if (isOnOrAfterScreenStart(node, mid)) last = mid; else first = mid + 1;
    }
    while (first < last && !node.data[first].trim()) first++; // white space has no place of its own: the next letter
    return {node, offset: first};
  }

  /** Where the screen starts: its left edge in the column layouts (content padding skipped), its top in scroll. */
  private screenStart(bookContent: HTMLElement) {
    return this.layoutMode() !== BookPageLayoutMode.Default
      ? bookContent.getBoundingClientRect().left + parseFloat(getComputedStyle(bookContent).paddingLeft)
      : this.reader().nativeElement.getBoundingClientRect().top;
  }

  /** The offset of a text node's first letter (white space before it skipped). */
  private firstLetter(node: Text) {
    return Math.max(0, node.data.search(/\S/));
  }

  /** Whether a character is on the screen now (not on an earlier or later page / above or below it). */
  private isOnScreen(node: Text, offset: number, bookContent: HTMLElement) {
    const rect = this.characterRect(node, offset);
    const isColumns = this.layoutMode() !== BookPageLayoutMode.Default;
    const start = this.screenStart(bookContent);
    const size = isColumns ? this.measuredPageSize() : this.reader().nativeElement.getBoundingClientRect().height;
    const position = isColumns ? rect.left : rect.top;
    return position >= start - 1 && position < start + size;
  }

  /** Whether an element starts before the screen does (on an earlier page / above it). */
  private startsBeforeScreen(element: Element, bookContent: HTMLElement) {
    const rect = element.getBoundingClientRect();
    const start = this.layoutMode() !== BookPageLayoutMode.Default ? rect.left : rect.top;
    return start < this.screenStart(bookContent) - 1;
  }

  /**
   * The text on screen as an XPath to its text node, for a book whose story is bare text between empty blocks
   * ("<p> </p>Chapter Two<p> </p>"): the empty blocks have no text, so no element on screen qualified (the text's own
   * parent is the file's container, which is skipped) and the place saved stayed wherever it was - reopening went
   * back to the top of the file. Only when no element was found or the one found starts before the screen, and the
   * first text on screen sits loose beside block elements; any other book keeps its element.
   */
  private looseTextXPath(element: Element | null, bookContent: HTMLElement): string | undefined {
    if (element && !this.startsBeforeScreen(element, bookContent)) return undefined;
    const first = this.firstCharacterOnScreen(bookContent);
    const parent = first?.node.parentElement;
    if (!first || !parent || !bookContent.contains(parent)) return undefined;
    const besideBlocks = Array.from(parent.children).some(child => !getComputedStyle(child).display.includes('inline'));
    if (!besideBlocks) return undefined;
    const texts = Array.from(parent.childNodes).filter(node => node.nodeType === Node.TEXT_NODE) as Text[];
    let index = texts.indexOf(first.node);
    // A text node that began on an earlier page and runs onto this one would reopen there (one page back with every
    // reopen): take the next one that begins on screen - unless this one fills the whole page
    if (first.offset > this.firstLetter(first.node)) {
      const next = texts.findIndex((node, i) => i > index && node.data.trim() !== '');
      if (next !== -1 && this.isOnScreen(texts[next], this.firstLetter(texts[next]), bookContent)) index = next;
    }
    return `${this.readerService.getXPathTo(parent)}/text()[${index + 1}]`;
  }

  /** The text node an XPath ending in /text()[n] names (looseTextXPath), or null for any other path. */
  private textNodeFromXPath(path: string): Text | null {
    if (!/\/text\(\)\[\d+\]$/.test(path)) return null;
    try {
      const node = document.evaluate(path, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue;
      return node?.nodeType === Node.TEXT_NODE ? node as Text : null;
    } catch {
      return null;
    }
  }

  /** Shows the page holding this character; returns the scroll that set. */
  private scrollToCharacter(bookContent: HTMLElement, node: Text, offset: number) {
    const rect = this.characterRect(node, offset);
    if (this.layoutMode() === BookPageLayoutMode.Default) {
      const reader = this.reader().nativeElement;
      const target = Math.max(0, Math.round(reader.scrollTop + rect.top - reader.getBoundingClientRect().top));
      this.scrollService.scrollTo(target, reader, 'auto');
      return target;
    }

    return this.scrollToPageAt(bookContent, rect.left);
  }

  /**
   * Shows the page an element begins on (column layouts), from that page's edge: lining the element itself up with the
   * screen (scrollIntoView) shifted the whole page left by the element's indent. The middle of its first box, not its
   * left side, names the page: a hanging indent or a negative margin can start left of the page.
   */
  private scrollToElementPage(bookContent: HTMLElement, element: HTMLElement) {
    const rect = element.getClientRects()[0];
    if (!rect) return; // not laid out (display: none): it is on no page
    this.scrollToPageAt(bookContent, rect.left + Math.min(rect.width, this.measuredPageSize()) / 2);
  }

  /** Shows the page (column layouts) that holds a point `left` px across the window; returns the scroll that set. */
  private scrollToPageAt(bookContent: HTMLElement, left: number) {
    const pageSize = this.measuredPageSize();
    const contentLeft = bookContent.getBoundingClientRect().left + parseFloat(getComputedStyle(bookContent).paddingLeft);
    // +2px: a letter starting a column sits on its first pixel, which fractional layout can put a hair before it
    const page = Math.floor((left - contentLeft + bookContent.scrollLeft + 2) / pageSize);
    const target = page * pageSize;
    this.scrollService.scrollToX(target, bookContent, 'auto', () => this.handleScrollEvent(), {tolerance: 3, timeout: 2000});
    return target;
  }

  /**
   * The file being read as pages: a virtual page in the column layouts, one screen height in the scroll layout.
   * Vertical writing isn't measured.
   */
  private laidOutPages(bookContent: HTMLElement) {
    if (this.writingStyle() === WritingStyle.Vertical) return undefined;
    return this.layoutMode() === BookPageLayoutMode.Default
      ? this.scrollLayoutPages(bookContent)
      : this.columnLayoutPages(bookContent);
  }

  /**
   * Where the reader is in the chapter being read, for the bottom bar ("Ch page 2/10" = its 2nd of 10 pages).
   * Chapters are bounded by the table-of-contents entries that start in this file, and by the file's own first and
   * last page: a chapter that runs on into the next file is counted to the end of this one, and starts again there.
   */
  private chapterPageOf(bookContent: HTMLElement, pages: LaidOutPages): ChapterPage {
    if (pages.total <= 1) return {kind: 'one-page-file'};

    const chapterStarts = this.chapterStartPagesInThisFile(bookContent, pages.pageOf);
    // A chapter starting partway down the page on screen is the one being read: it owns that page
    const firstPage = Math.max(1, ...chapterStarts.filter(page => page <= pages.current));
    const nextChapterPage = Math.min(pages.total + 1, ...chapterStarts.filter(page => page > pages.current));

    return {kind: 'page', page: pages.current - firstPage + 1, total: nextChapterPage - firstPage};
  }

  /**
   * The table-of-contents entry being read, for the bottom bar's "Ch 3/23": the last entry that starts at or before the
   * page on screen (earlier files, then this file's entries by the page their anchor lays out on; at one spot, the
   * later entry: "Chapter 1" over the "Part One" heading above it). A numbered chapter shows its number, any other
   * entry its title.
   */
  private tocChapterOf(bookContent: HTMLElement, pages: LaidOutPages): TocChapter {
    const file = this.pageNum();
    let reading: {section: TocSection, file: number, page: number} | undefined;
    for (const section of this.tocSectionList()) {
      if (section.file > file) continue;
      const anchor = section.file === file && section.part !== ''
        ? bookContent.querySelector(`[id="${CSS.escape(section.part)}"], [name="${CSS.escape(section.part)}"]`)
        : null;
      // An entry of an earlier file, or one with no anchor here, starts on its file's first page
      const page = anchor ? pages.pageOf(anchor) : 1;
      if (section.file === file && page > pages.current) continue;
      if (!reading || section.file > reading.file || (section.file === reading.file && page >= reading.page)) {
        reading = {section, file: section.file, page};
      }
    }

    if (!reading) return {kind: 'none'};
    const {section} = reading;
    return section.chapterNumber !== null
      ? {kind: 'chapter', number: section.chapterNumber, total: section.runTotal, run: section.run}
      : {kind: 'section', title: section.title, run: section.run};
  }

  /** Pages of this file in a column layout: the reader's own virtual pages; an element's page from its x offset. */
  private columnLayoutPages(bookContent: HTMLElement): LaidOutPages | undefined {
    const [current, total, pageSize] = this.getVirtualPage();
    if (pageSize <= 0) return undefined;

    const contentLeft = bookContent.getBoundingClientRect().left + parseFloat(getComputedStyle(bookContent).paddingLeft);
    // +2px: an element starting a column sits on its first pixel, which fractional layout can put a hair before it
    const pageOf = (elem: Element) =>
      Math.floor((elem.getBoundingClientRect().left - contentLeft + bookContent.scrollLeft + 2) / pageSize) + 1;
    return {current, total, pageOf};
  }

  /** Pages of this file in the scroll layout: screen heights of the book content; an element's page from its y offset. */
  private scrollLayoutPages(bookContent: HTMLElement): LaidOutPages | undefined {
    const screen = this.reader().nativeElement.getBoundingClientRect();
    const content = bookContent.getBoundingClientRect();
    if (screen.height <= 0 || content.height <= 0) return undefined;

    const pageAt = (y: number) => Math.floor((y - content.top) / screen.height) + 1;
    return {
      current: Math.max(1, pageAt(screen.top + 1)),
      total: Math.max(1, Math.ceil(content.height / screen.height)),
      pageOf: (elem: Element) => pageAt(elem.getBoundingClientRect().top + 2),
    };
  }

  /** The page of every table-of-contents entry (any nesting level) whose anchor is in the file being read. */
  private chapterStartPagesInThisFile(bookContent: HTMLElement, pageOf: (elem: Element) => number) {
    const allEntries = (items: BookChapterItem[]): BookChapterItem[] =>
      items.flatMap(item => [item, ...allEntries(item.children ?? [])]);

    return allEntries(this.chapters)
      .filter(entry => entry.page === this.pageNum() && entry.part)
      .map(entry => bookContent.querySelector(`[id="${CSS.escape(entry.part)}"], [name="${CSS.escape(entry.part)}"]`))
      .filter((elem): elem is Element => elem !== null)
      .map(pageOf);
  }

  private getScrollOffsetAndTotalScroll() {
    const { nativeElement: bookContent } = this.bookContentElemRef();
    const scrollOffset = this.writingStyle() === WritingStyle.Vertical
        ? bookContent.scrollTop
        : bookContent.scrollLeft;
    const totalScroll = this.writingStyle() === WritingStyle.Vertical
        ? bookContent.scrollHeight
        : bookContent.scrollWidth;
    return [scrollOffset, totalScroll];
  }

  pageSize = computed(() => {
    const height = this.pageHeight();
    const width = this.pageWidth();
    const writingStyle = this.writingStyle();

    return writingStyle === WritingStyle.Vertical
      ? height
      : width;
  });

  private measuredPageSize() {
    if (this.layoutMode() === BookPageLayoutMode.Default) return this.pageSize();

    const bookContent = this.bookContentElemRef()?.nativeElement;
    if (!bookContent) return 0;

    // Columns sit on the fractional box size; offsetWidth/clientWidth round it, which drifts a little more every page
    const box = bookContent.getBoundingClientRect();
    const style = getComputedStyle(bookContent);
    const contentSize = this.writingStyle() === WritingStyle.Vertical
      ? box.height - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)
      : box.width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    if (contentSize <= 0) return 0;

    return contentSize + parseFloat(style.columnGap);
  }


  getFirstVisibleElementXPath() {
    let resumeElement: string | null = null;
    const bookContentElement = this.bookContentElemRef()?.nativeElement;
    if (!bookContentElement) return null;

    //const container = this.getViewportBoundingRect();

    const intersectingEntries = Array.from(bookContentElement.querySelectorAll('div,o,p,ul,li,a,img,h1,h2,h3,h4,h5,h6,span,figure'))
      .filter(element => !element.classList.contains('no-observe'))
      .filter(element => {
        //return this.isPartiallyContainedIn(container, element);
        return this.utilityService.isInViewport(element, this.topOffset)

        /* Remove main container element
        <div class="book-content"> <-- bookContentElement
          <div class="body"> <--- we don't need this
            <style></style>
            ...
          </div>
        </div>
        */
        && element.parentElement !== bookContentElement;
      })
      .filter((element, i, entries) => {
        // Remove any children element contained in another element that exist on this entries
        return !entries.some(item => element !== item && item.contains(element))

        // Remove element that don't have any content
        && (element.textContent?.trim().length || element.querySelectorAll('img, svg').length !== 0 || /^(img|svg)$/im.test(element.tagName));
      });

    intersectingEntries.sort((a, b) => this.sortElementsForLayout(a, b));

    const element = intersectingEntries.length > 0
      ? this.findTopLevelElement(intersectingEntries[0], intersectingEntries[1], bookContentElement)
      : null;
    const looseText = this.looseTextXPath(element, bookContentElement);
    if (looseText) return looseText;

    if (element) {
      let path = this.readerService.getXPathTo(element);
      if (path === '') return;

      resumeElement = path;
    }
    return resumeElement;
  }

  /**
   * Finds the top level element that has the same parent.
   * Illustrated with example below:
   *
   * <section>
   *  <p>  <-- We want to get this element instead
   *    <span> ... target ... </span>
   *  </p>
   *  <p>
   *    <span> ... nextSibling ... </span>
   *  </p>
   * <section>
  */
  private findTopLevelElement(target: Element, nextSibling: Element, root: Element): Element | null {

    // If no sibling provided, then lets transverse to parent element where the element display is not inline
    if (nextSibling == null) {
      let current: Element | null = target;
      while (current && current !== root) {
        const displayStyle = window.getComputedStyle(current).getPropertyValue('display');

        if (!displayStyle.includes('inline')) return current;
        current = current.parentElement;
      }

      return current;
    }

    // Immediately return if it's already sibling
    if (target.parentElement === nextSibling.parentElement) return target;

    const ancestors: Element[] = [];
    let current: Element | null = null

    // Collect all parent element from the next sibling
    current = nextSibling.parentElement;
    while (current && current !== root) {
      ancestors.push(current);
      current = current.parentElement;
    }

    // Traverse up from target to find the similar parent with nextSibling
    current = target;
    while (current && current !== root) {
      const parent: Element | null = current.parentElement;

      if (parent && ancestors.includes(parent)) {
        return current;
      }

      current = parent;
    }

    console.warn("Unable to find similar parent element from the next sibling", target, nextSibling);
    return target;
  }

  /**
   * Sort elements based on layout mode for better scroll position tracking
   */
  private sortElementsForLayout(a: Element, b: Element): number {
    const aRect = a.getBoundingClientRect();
    const bRect = b.getBoundingClientRect();

    switch (this.layoutMode()) {
      case BookPageLayoutMode.Default:
        return this.sortElements(a, b);
      case BookPageLayoutMode.Column1:
        return this.sortForSingleColumnLayout(a, b, aRect, bRect);
      case BookPageLayoutMode.Column2:
        return this.sortForTwoColumnLayout(a, b, aRect, bRect);
    }
  }

  /**
   * Sort for 2-column layout: prefer elements closer to the left (smaller scrollTop equivalent)
   */
  private sortForTwoColumnLayout(a: Element, b: Element, aRect: DOMRect, bRect: DOMRect): number {
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;

    // Convert horizontal position to a "reading order" score
    // Elements on the left column should be preferred over right column
    // Within the same column, prefer elements higher up

    // Determine which column each element is in
    const aColumn = aRect.left < viewportWidth / 2 ? 0 : 1; // 0 = left, 1 = right
    const bColumn = bRect.left < viewportWidth / 2 ? 0 : 1;

    // If elements are in different columns, prefer left column
    if (aColumn !== bColumn) {
      return aColumn - bColumn;
    }

    // If in the same column, prefer elements higher up (smaller top value)
    if (Math.abs(aRect.top - bRect.top) > 10) { // 10px tolerance for "same row"
      return aRect.top - bRect.top;
    }

    // If roughly at the same vertical level, prefer left-most
    return aRect.left - bRect.left;
  }

  /**
   * Sort for single column layout: prefer elements higher up
   */
  private sortForSingleColumnLayout(a: Element, b: Element, aRect: DOMRect, bRect: DOMRect): number {
    // Primary sort: vertical position (top to bottom)
    if (Math.abs(aRect.top - bRect.top) > 5) { // 5px tolerance
      return aRect.top - bRect.top;
    }

    // Secondary sort: horizontal position (left to right)
    return aRect.left - bRect.left;
  }

  /**
   * Applies styles onto the html of the book page.
   * Note: This has a critical role when margin changes and 2 column layout is in play
   */
  applyPageStyles(pageStyles: PageStyle) {
    const bookContentElemRef = this.bookContentElemRef();
    if (bookContentElemRef === undefined || !bookContentElemRef.nativeElement) return;

    // Needs to update the image size when reading mode is vertically
    this.updateImageSizes();

    // Line Height must be placed on each element in the page

    // Apply page level overrides
    Object.entries(pageStyles).forEach(item => {
      if (item[1] == '100%' || item[1] == '0px' || item[1] == 'inherit') {
        // Remove the style or skip
        this.renderer.removeStyle(this.bookContentElemRef().nativeElement, item[0]);
        return;
      }
      if (pageLevelStyles.includes(item[0])) {

        let value = item[1];
        // Convert vw for margin into fixed pixels otherwise when paging, 2 column mode will bleed text between columns
        if (item[0].startsWith('margin')) {
          const vw = parseInt(item[1].replace('vw', ''), 10);
          value = `${this.convertVwToPx(vw)}px`;
        }

        this.renderer.setStyle(this.bookContentElemRef().nativeElement, item[0], value, RendererStyleFlags2.Important);
      }
    });



    this.applyElementLevelStyles(bookContentElemRef.nativeElement, pageStyles);

    // NOTE: This is called almost always and not just from layout shift
    if (this.layoutMode() !== BookPageLayoutMode.Default) {
      this.updateWidthAndHeightCalcs();
      this.updateImageSizes(); // Re-call this as we will change window width/height again

      requestAnimationFrame(() => this.addEmptyPageIfRequired()); // Try add after layout updated on next frame
    }

    // A font or margin change moves every page break: bring your place back (keepReadingPlace: the character you were
    // reading, not the element holding it), and the chapter's and the book's page counts change even where the scroll
    // doesn't. A pending page scroll (scrollWithinPage, after a page load) is left to finish: keepReadingPlace waits
    requestAnimationFrame(() => afterFrame(() => this.keepPlaceAndRefreshPageLabels()));
  }

  /**
   * Line height and font family go on every top-level element of a file, not on the book content (a book's own CSS
   * sets them per element). Also used on the hidden copy that counts the book's pages, so it lays out the same.
   */
  private applyElementLevelStyles(container: HTMLElement, pageStyles: PageStyle) {
    const individualElementStyles = Object.entries(pageStyles).filter(item => elementLevelStyles.includes(item[0]));
    for(let i = 0; i < container.children.length; i++) {
      const elem = container.children.item(i);
      if (elem?.tagName === 'STYLE') continue;

      individualElementStyles.forEach(item => {
        if (item[1] == '100%' || item[1] == '0px' || item[1] == 'inherit') {
          // Remove the style or skip
          this.renderer.removeStyle(elem, item[0]);
          return;
        }
        this.renderer.setStyle(elem, item[0], item[1], RendererStyleFlags2.Important);
      });
    }
  }

  /** Counts the book's pages again when something a file's page count depends on has changed (bookLayoutKey). */
  private countBookPagesIfStale(bookContent: HTMLElement) {
    if (this.isLoading() || this.maxPages() <= 0 || this.writingStyle() === WritingStyle.Vertical) return;

    const layoutKey = this.bookLayoutKey(bookContent);
    if (layoutKey === this.bookPageCount.layoutKey) return;

    this.bookPageCount.layoutKey = layoutKey;
    const generation = ++this.bookPageCount.generation;
    const counted = this.bookPageCount.countsByLayout.get(layoutKey);
    if (counted) {
      this.filePageCounts.set(counted);
      return;
    }

    this.filePageCounts.set('counting');
    this.countBookPages(bookContent, layoutKey, generation)
      .catch(err => {
        console.error('Counting the book\'s pages failed', err);
        if (generation === this.bookPageCount.generation) this.filePageCounts.set('failed');
      });
  }

  /** Everything a file's page count depends on: a change in any of them means counting the book again. */
  private bookLayoutKey(bookContent: HTMLElement) {
    const box = bookContent.getBoundingClientRect();
    const style = getComputedStyle(bookContent);
    const screenHeight = this.reader().nativeElement.getBoundingClientRect().height;
    return [this.chapterId, this.layoutMode(), Math.round(box.width), Math.round(screenHeight),
      style.fontSize, style.columnWidth, style.maxHeight, JSON.stringify(this.pageStyles())].join('|');
  }

  /**
   * Counts the pages of every file of the book the way the reader would lay them out now: each file in turn in a
   * hidden copy of the book content (same classes, same parent, so the same CSS), then its virtual pages, or screen
   * heights in the scroll layout. ~1-3 s for a 34-file novel, most of it fetching the files (once per book).
   */
  private async countBookPages(bookContent: HTMLElement, layoutKey: string, generation: number) {
    const chapterId = this.chapterId;
    const files = await this.bookFilesHtml(chapterId);
    if (generation !== this.bookPageCount.generation || !bookContent.parentElement) return;

    const copy = bookContent.cloneNode(false) as HTMLElement;
    copy.setAttribute('aria-hidden', 'true');
    // Absolute positioning frees the width (a copy grew to 7992px and counted 5x the pages): pin it to the reader's
    Object.assign(copy.style, {
      position: 'absolute', left: '-100000px', top: '0', visibility: 'hidden', pointerEvents: 'none',
      width: `${bookContent.getBoundingClientRect().width}px`,
    });
    bookContent.parentElement.appendChild(copy);

    const counts: number[] = [];
    try {
      for (const html of files) {
        if (generation !== this.bookPageCount.generation) return;
        counts.push(await this.pagesOfFile(copy, html));
      }
    } finally {
      copy.remove();
    }

    this.bookPageCount.countsByLayout.set(layoutKey, counts);
    if (generation === this.bookPageCount.generation) this.filePageCounts.set(counts);
  }

  /** One file's page count, laid out in the hidden copy of the book content. */
  private async pagesOfFile(copy: HTMLElement, html: string) {
    if (this.checkSingleImagePage(html)) return 1; // the reader shows it whole, centered on one page

    copy.innerHTML = html;
    this.applyElementLevelStyles(copy, this.pageStyles());

    const images = Array.from(copy.querySelectorAll('img')).filter(img => !img.complete);
    if (images.length > 0) {
      await Promise.race([
        Promise.all(images.map(img => new Promise(resolve => { img.onload = img.onerror = resolve; }))),
        new Promise(resolve => setTimeout(resolve, IMAGE_WAIT_MS)),
      ]);
    }

    if (this.layoutMode() === BookPageLayoutMode.Default) {
      const screenHeight = this.reader().nativeElement.getBoundingClientRect().height;
      return Math.max(1, Math.ceil(copy.getBoundingClientRect().height / screenHeight));
    }
    return Math.max(1, Math.ceil(copy.scrollWidth / this.measuredPageSize()));
  }

  /** Every file of the book's HTML, fetched together, once per book. */
  private bookFilesHtml(chapterId: number) {
    if (this.bookFiles?.chapterId !== chapterId) {
      const files = Array.from({length: this.maxPages()},
        (_, file) => firstValueFrom(this.bookService.getBookPage(chapterId, file)));
      const html = Promise.all(files);
      html.catch(() => this.bookFiles = undefined); // a failed fetch is tried again by the next count
      this.bookFiles = {chapterId, html};
    }
    return this.bookFiles.html;
  }

  /**
   * Applies styles and classes that control theme
   * @param theme
   */
  applyColorTheme(theme: BookTheme) {
    // Remove all themes
    Array.from(this.document.querySelectorAll('style[id^="brtheme-"]')).forEach(elem => elem.remove());

    this.darkMode.set(theme.isDarkTheme);
    this.cdRef.markForCheck();

    const styleElem = this.renderer.createElement('style');
    styleElem.id = theme.selector;
    styleElem.innerHTML = theme.content;


    this.renderer.appendChild(this.document.querySelector('.reading-section'), styleElem);
    // I need to also apply the selector onto the body so that any css variables will take effect
    this.themeService.setBookTheme(theme.selector);
  }

  updateWidthAndHeightCalcs() {
    const readingSectionElemRef = this.readingSectionElemRef();
    this.windowHeight.set(Math.max(readingSectionElemRef.nativeElement.clientHeight, window.innerHeight));
    this.windowWidth.set(Math.max(readingSectionElemRef.nativeElement.clientWidth, window.innerWidth));

    // Recalculate if bottom action bar is needed
    const bookContentElemRef = this.bookContentElemRef();
    const reader = this.reader();
    this.scrollbarNeeded.set(bookContentElemRef?.nativeElement?.clientHeight > reader?.nativeElement?.clientHeight);
    this.horizontalScrollbarNeeded = bookContentElemRef?.nativeElement?.clientWidth > reader?.nativeElement?.clientWidth;
    this.cdRef.markForCheck();
  }

  private hasSetupReaderEffects = false;
  setupReaderSettingEffects(injector: Injector) {
    if (this.hasSetupReaderEffects) return;

    this.hasSetupReaderEffects = true;

    effect(() => {
      this.applyPageStyles(this.readerSettingsService.pageStyles());
    }, { injector: injector });
    effect(() => {
      this.showPaginationOverlay(this.readerSettingsService.clickToPaginate());
    }, { injector: injector });
    effect(() => {
      this.readerService.setFullscreen(this.readerSettingsService.isFullscreen());
    }, { injector: injector });
    effect(() => {
      this.readerSettingsService.writingStyle();
      this.applyWritingStyle();
    }, { injector: injector });
    effect(() => {
      this.applyLayoutMode(this.readerSettingsService.layoutMode(), true);
    }, { injector: injector });
    effect(() => {
      this.applyImmersiveMode(this.readerSettingsService.immersiveMode());
    }, { injector: injector });
    effect(() => {
      const bookTheme = this.readerSettingsService.activeTheme();
      if (bookTheme) {
        this.applyColorTheme(bookTheme);
      }
    }, { injector: injector });
    effect(() => {
      this.applyBookmarkIcons(!this.readerSettingsService.getSettingsForm().bookReaderDisableBookmarkIcon().value());
    }, { injector: injector });
  }

  toggleDrawer() {
    const drawerIsOpen = this.epubMenuService.isDrawerOpen();
    if (drawerIsOpen) {
      this.epubMenuService.closeAll();
    } else {
      this.epubMenuService.openSettingsDrawer(this.chapterId, this.seriesId, this.libraryId, this.profileSession.profile() ?? this.openingReadingProfile!, this.readerSettingsService);
    }

    if (this.immersiveMode()) { // NOTE: Shouldn't this check if drawer is open?
      this.actionBarVisible.set(false);
    }
    this.cdRef.markForCheck();
  }

  scrollTo(partSelector: string, timeout: number = 0) {
    const text = this.textNodeFromXPath(partSelector);
    if (text) { // a place in a bare-text book (looseTextXPath): the page holding the text's first letter
      afterFrame(() => this.scrollToCharacter(this.bookContentElemRef().nativeElement, text, this.firstLetter(text)));
      return;
    }

    const element = this.getElementFromXPath(partSelector) as HTMLElement;

    if (element === null) {
      if (!environment.production) {
        console.warn("Tried to scroll to a non existing XPath", partSelector);
      }

      return;
    }

    const layout = this.layoutMode();
    const writingStyle = this.writingStyle();

    if (layout !== BookPageLayoutMode.Default && writingStyle === WritingStyle.Horizontal) {
      afterFrame(() => this.scrollToElementPage(this.bookContentElemRef().nativeElement, element));
      return;
    }

    if (layout !== BookPageLayoutMode.Default) {
      afterFrame(() => {
        // scrollIntoView method will only scroll to the visible area of the element (not including margin)
        // so we need to apply scroll-margin to that element to correctly scroll into it
        const margin = window.getComputedStyle(element).margin;
        if(margin !== '0px') {
          element.style.scrollMargin = margin;
        }

        this.scrollService.scrollIntoView(element, {timeout, scrollIntoViewOptions: {'block': 'start', 'inline': 'start'}})
      });
      return;
    }

    switch (writingStyle) {
      case WritingStyle.Vertical:
        const windowWidth = window.innerWidth || document.documentElement.clientWidth;
        const scrollLeft = element.getBoundingClientRect().left + window.scrollX - (windowWidth - element.getBoundingClientRect().width);
        afterFrame(() => this.scrollService.scrollToX(scrollLeft, this.reader().nativeElement, 'smooth'));
        break;
      case WritingStyle.Horizontal:
        const fromTopOffset = element.getBoundingClientRect().top + window.scrollY + TOP_OFFSET;
        // We need to use a delay as webkit browsers (aka Apple devices) don't always have the document rendered by this point
        afterFrame(() => this.scrollService.scrollTo(fromTopOffset, this.reader().nativeElement));
    }
  }

  getElementFromXPath(partSelector: string) {
    if (partSelector.startsWith('#')) {
      partSelector = partSelector.substring(1, partSelector.length);
    }

    let element: Element | null = null;
    if (partSelector.startsWith('//') || partSelector.startsWith('id(')) {
      // Part selector is a XPATH
      element = this.readerService.getElementFromXPath(partSelector);
    } else {
      element = this.document.querySelector('*[id="' + partSelector + '"]');
    }

    return element ?? null;
  }

  /**
   * Turns off Incognito mode. This can only happen once if the user clicks the icon. This will modify URL state
   */
   turnOffIncognito() {
    this.incognitoMode.set(false);
    this.replaceReaderUrl();
    this.toastr.info(translate('toasts.incognito-off'));
    this.saveProgress();
  }

  toggleFullscreen() {
    this.readerService.toggleFullscreen();
  }

  applyWritingStyle() {
    setTimeout(() => this.updateImageSizes());
    if (this.layoutMode() !== BookPageLayoutMode.Default) {
      const lastSelector = this.readerService.scopeBookReaderXpath(this.lastSeenScrollPartPath);
      setTimeout(() => {
        this.scrollTo(lastSelector);
      });
    } else if (this.bookContentElemRef() !== undefined) {
      const resumeElement = this.getFirstVisibleElementXPath();
      if (resumeElement) {
        setTimeout(() => {
          this.scrollTo(resumeElement);
        });
      }
    }
    this.cdRef.markForCheck();
  }

  applyLayoutMode(mode: BookPageLayoutMode, isChange: boolean = false) {
    this.clearTimeout(this.updateImageSizeTimeout);
    this.updateImageSizeTimeout = setTimeout( () => {
      this.updateImageSizes();
      this.injectImageBookmarkIndicators(true);

      // This needs to be checked after the bookmark indicator has been injected or removed
      // When switching layout, these indicators may affect the page's total scrollWidth
      this.addEmptyPageIfRequired();
    }, 200);

    this.updateSingleImagePageStyles();

    // Calculate if bottom actionbar is needed. On a timeout to get accurate heights
    // if (this.bookContentElemRef == null) {
    //   setTimeout(() => this.applyLayoutMode(this.layoutMode()), 10);
    //   return;
    // }
    setTimeout(() => {
      // TODO: Why is this logic duplicated?
      const bookContentElemRef = this.bookContentElemRef();
      const reader = this.reader();
      this.scrollbarNeeded.set(bookContentElemRef?.nativeElement?.clientHeight > reader?.nativeElement?.clientHeight);
      this.horizontalScrollbarNeeded = bookContentElemRef?.nativeElement?.clientWidth > reader?.nativeElement?.clientWidth;
      this.cdRef.markForCheck();
    });

    const lastSelector = this.lastSeenScrollPartPath;
    if (isChange && lastSelector !== '') {
      setTimeout(() => this.scrollTo(lastSelector), SCROLL_DELAY);
    }
  }

  applyImmersiveMode(immersiveMode: boolean) {
    if (immersiveMode && !this.epubMenuService.isDrawerOpen()) {
      this.actionBarVisible.set(false);
      this.updateReadingSectionHeight();
    }

    this.cdRef.markForCheck();
  }

  applyBookmarkIcons(show: boolean) {
     if (show) {
       this.injectImageBookmarkIndicators(true);
       return;
     }

    const existingOverlays = this.readingSectionElemRef().nativeElement.querySelectorAll('.bookmark-overlay');
    existingOverlays.forEach(overlay => overlay.remove());
  }

  updateReadingSectionHeight() {
    const renderer = this.renderer;
    const elem = this.readingSectionElemRef();
    setTimeout(() => {
      if (renderer === undefined || elem === undefined) return;
      if (!this.immersiveMode()) {
        renderer.setStyle(elem.nativeElement, 'height', 'calc(var(--vh, 1vh) * 100 - ' + this.topOffset + 'px)', RendererStyleFlags2.Important);
      }
    });
  }

  // Table of Contents
  cleanIdSelector(id: string) {
    const tokens = id.split('/');
    if (tokens.length > 0) {
      return tokens[0];
    }
    return id;
  }

  getPageMarkers(ids: Array<string>) {
    try {
      return this.document.querySelectorAll(ids.map(id => '#' + this.cleanIdSelector(id)).join(', '));
    } catch (Exception) {
      // Fallback to anchors instead. Some books have ids that are not valid for querySelectors, so anchors should be used instead
      return this.document.querySelectorAll(ids.map(id => '[href="#' + id + '"]').join(', '));
    }
  }

  setupPageAnchors() {
    this.pageAnchors = {};
    this.currentPageAnchor = '';
    this.cdRef.markForCheck();
    const ids = this.chapters.map(item => item.children).flat().filter(item => item.page === this.pageNum()).map(item => item.part).filter(item => item.length > 0);
    if (ids.length > 0) {
      const elems = this.getPageMarkers(ids);
      elems.forEach(elem => {
        this.pageAnchors[elem.id] = elem.getBoundingClientRect().top;
      });
    }
  }

  // Settings Handlers
  showPaginationOverlay(clickToPaginate: boolean) {
    this.readerSettingsService.updateClickToPaginate(clickToPaginate);
    this.cdRef.markForCheck();

    this.clearTimeout(this.clickToPaginateVisualOverlayTimeout2);
    if (!clickToPaginate) { return; }

    this.clickToPaginateVisualOverlayTimeout2 = setTimeout(() => {
      this.showClickToPaginateVisualOverlay();
    }, 200);
  }

  clearTimeout(timeoutId: number | undefined) {
    if (timeoutId !== undefined) {
      clearTimeout(timeoutId);
      timeoutId = undefined;
    }
  }

  showClickToPaginateVisualOverlay() {
    this.clickToPaginateVisualOverlay = true;
    this.cdRef.markForCheck();

    if (this.clickToPaginateVisualOverlay && this.clickToPaginateVisualOverlayTimeout !== undefined) {
      clearTimeout(this.clickToPaginateVisualOverlayTimeout);
      this.clickToPaginateVisualOverlayTimeout = undefined;
    }
    this.clickToPaginateVisualOverlayTimeout = setTimeout(() => {
      this.clickToPaginateVisualOverlay = false;
      this.cdRef.markForCheck();
    }, 1000);

  }

  /**
   * Responsible for returning the class to show an overlay or not
   * @param side
   * @returns
   */
  clickOverlayClass(side: 'right' | 'left') {
    // TODO: See if we can use RXjs or a component to manage this aka an observable that emits the highlight to show at any given time
    if (!this.clickToPaginateVisualOverlay) {
      return '';
    }

    if (this.readingDirection() === ReadingDirection.LeftToRight) {
      return side === 'right' ? 'highlight' : 'highlight-2';
    }
    return side === 'right' ? 'highlight-2' : 'highlight';
  }

  handleReaderClick(event: MouseEvent) {
    if (!this.clickToPaginate() && !this.immersiveMode()) {
      event.preventDefault();
      event.stopPropagation();
      this.toggleMenu(event);
      return;
    }

    const isHighlighting = window.getSelection()?.toString() != '';
    if (isHighlighting) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
  }

  toggleMenu(event: MouseEvent) {
    const targetElement = (event.target as Element);
    const mouseOffset = 5;

    if (!this.immersiveMode()) return;
    if (targetElement.getAttribute('onclick') !== null || targetElement.getAttribute('href') !== null || targetElement.getAttribute('role') !== null || targetElement.getAttribute('kavita-part') != null) {
      // Don't do anything, it's actionable
      return;
    }

    if (
      Math.abs(this.mousePosition.x - event.clientX) <= mouseOffset &&
      Math.abs(this.mousePosition.y - event.clientY) <= mouseOffset
    ) {
      this.actionBarVisible.update(v => !v);
    }
  }

  mouseDown($event: MouseEvent) {
    this.mousePosition = {x: $event.clientX, y: $event.clientY};
  }

  refreshPersonalToC() {
    this.refreshPToC.emit();
  }

  updateLineOverlayOpen(isOpen: boolean) {
    this.isLineOverlayOpen.set(isOpen);
  }

  openShortcutModal() {
    this.readerService.openShortcutModal(KEYBIND_TARGETS, true);
  }


  viewBookmarkImages() {
    this.epubMenuService.openViewBookmarksDrawer(this.chapterId, this.pageNum(),
      (res: PageBookmark | null, action) => {
      if (res === null) return;

      if (action === 'loadPage') {
        if (res.xPath != null) {
          this.jumpToPage(res.page, res.xPath);
        } else {
          this.setPageNum(res.page);
        }
        return;
      } else if (action === 'removeBookmark') {
        this.loadImageBookmarks();
      }
    }, (res: LoadPageEvent) => {
        if (res === null) return;

        this.jumpToPage(res.pageNumber, res.part);
    });
  }

  async viewAnnotations() {
    await this.epubMenuService.openViewAnnotationsDrawer((annotation: Annotation) => {
      const currentPageNum = this.pageNum();
      if (this.pageNum() != annotation.pageNumber) {
        this.setPageNum(annotation.pageNumber);
      }

      if (annotation.xPath != null) {
        this.adhocPageHistory.push({page: currentPageNum, scrollPart: this.readerService.scopeBookReaderXpath(this.lastSeenScrollPartPath)});
        this.loadPage(annotation.xPath);
      }
    });
  }

  viewToCDrawer() {
    this.epubMenuService.openViewTocDrawer(this.chapterId, this.pageNum(), (res: LoadPageEvent | null) => {
      if (res === null) return;

      this.jumpToPage(res.pageNumber, res.part);
    });
  }

  /**
   * With queries and pure math, determines the actual viewport the user can see.
   *
   * NOTE: On Scroll LayoutMode, the height/bottom are not correct
   */
  getViewportBoundingRect(): Container {
    const margin = this.getMargin();
    const pageSize = this.pageWidth();
    const visibleBoundingBox = this.bookContentElemRef().nativeElement.getBoundingClientRect();

    let bookContentPadding = 20;
    const bookPadding = getComputedStyle(this.bookContentElemRef()?.nativeElement!).paddingTop;
    if (bookPadding) {
      bookContentPadding = parseInt(bookPadding.toString().replace('px', ''), 10);
    }

    // Adjust the bounding box for what is actually visible
    const bottomBarHeight = this.document.querySelector('.bottom-bar')?.getBoundingClientRect().height ?? 38;
    const topBarHeight = this.document.querySelector('.fixed-top')?.getBoundingClientRect().height ?? 48;


    const left = margin;
    const top = topBarHeight;
    const bottom = visibleBoundingBox.bottom - bottomBarHeight + bookContentPadding; // bookContent has a 20px padding top/bottom
    const width = pageSize;
    const height = bottom - top;
    const right = left + width;

    // console.log('Visible Viewport', {
    //   left, right, top, bottom, width, height
    // });

    return {
      left, right, top, bottom, width, height
    }
  }

  debugInsertViewportView() {

    const viewport = this.getViewportBoundingRect();

    // Insert a debug element to help visualize
    this.document.querySelector('#test')?.remove();

    // Create and inject the red rectangle div
    const redRect = this.document.createElement('div');
    redRect.id = 'test';
    redRect.style.position = 'absolute';
    redRect.style.left = `${viewport.left}px`;
    redRect.style.top = `${viewport.top}px`;
    redRect.style.width = `${viewport.width}px`;
    redRect.style.height = `${viewport.height}px`;
    redRect.style.outline = '1px solid red';
    redRect.style.pointerEvents = 'none';
    redRect.style.zIndex = '1000';
    redRect.title = `Width: ${viewport.width}px`;

    // Inject into the document
    this.document.body.appendChild(redRect);


    // Insert margin boxes as well
    const marginLeft = this.pageStyles()['margin-left'];
    const margin = (this.convertVwToPx(parseInt(marginLeft, 10)) * 2);


    // Insert a debug element to help visualize
    this.document.querySelector('#debug-marginLeft')?.remove();

    // Create and inject the red rectangle div
    let greenRect = this.document.createElement('div');
    greenRect.id = 'debug-marginLeft';
    greenRect.style.position = 'absolute';
    greenRect.style.left = `${viewport.left - margin}px`;
    greenRect.style.top = `${viewport.top}px`;
    greenRect.style.width = `${margin}px`;
    greenRect.style.height = `${viewport.height}px`;
    greenRect.style.outline = '1px solid green';
    greenRect.style.pointerEvents = 'none';
    greenRect.style.zIndex = '1000';
    greenRect.title = `Width: ${margin}px`;

    // Inject into the document
    this.document.body.appendChild(greenRect);


    this.document.querySelector('#debug-marginRight')?.remove();

    // Create and inject the red rectangle div
    greenRect = this.document.createElement('div');
    greenRect.id = 'debug-marginRight';
    greenRect.style.position = 'absolute';
    greenRect.style.left = `${viewport.left + viewport.width}px`;
    greenRect.style.top = `${viewport.top}px`;
    greenRect.style.width = `${margin}px`;
    greenRect.style.height = `${viewport.height}px`;
    greenRect.style.outline = '1px solid green';
    greenRect.style.pointerEvents = 'none';
    greenRect.style.zIndex = '1000';
    greenRect.title = `Width: ${margin}px`;

    // Inject into the document
    this.document.body.appendChild(greenRect);

  }

  /**
   * Get actual px margin (just one side), falls back to vw -> px mapping calculation
   */
  getMargin() {
    const pageStyles = this.pageStyles();
    let usedComputed = false;
    let margin = this.convertVwToPx(parseInt(pageStyles['margin-left'], 10));


    const computedMargin = getComputedStyle(this.bookContentElemRef()?.nativeElement!).marginLeft;
    if (computedMargin) {
      margin = parseInt(computedMargin.toString().replace('px', ''), 10);
      usedComputed = true;
    }

    // Sometimes computed will be 0 when first loading which can cause issues (first load)
    if (usedComputed && margin < this.convertVwToPx(parseInt(pageStyles['margin-left'], 10))) {
      console.warn('Computed margin was 0px when we expected non-zero. Defaulted back to derived vw->px value');
      return this.convertVwToPx(parseInt(pageStyles['margin-left'], 10));
    }


    return margin;
  }

  /**
   * A custom is visible method for column modes, that makes sense
   * @param container
   * @param element
   */
   isPartiallyContainedIn(container: Container, element: Element) {
    const rect = element.getBoundingClientRect();

    if (
      rect.top >= container.top &&
      rect.bottom <= container.bottom &&
      rect.right <= container.right &&
      rect.left >= container.left
    ) {
      return true;
    }

    // First element in the top, overflow to the left
    const isCloseByTop = Math.abs(rect.top - container.top) <= 0.05 * container.height;
    if (isCloseByTop && rect.left < container.left && rect.right < container.right && rect.right > container.left) {
      return true;
    }

    return false;
  }

  logSelectedElement(color='red') {
    const element = this.getElementFromXPath(this.lastSeenScrollPartPath) as HTMLElement | null;
    if (element) {
      console.log(element);
      element.style.outline = '1px solid ' + color;
      setTimeout(() => {
        element.style.outline = '';
      }, 1_000);
    }
  }


  protected readonly environment = environment;
  protected readonly ReadingDirection = ReadingDirection;
  protected readonly PAGING_DIRECTION = PAGING_DIRECTION;
}
