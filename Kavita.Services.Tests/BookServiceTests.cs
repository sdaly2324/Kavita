using System.IO.Abstractions;
using System.IO.Compression;
using System.Text;
using Kavita.API.Database;
using Kavita.API.Services;
using Kavita.Common;
using Kavita.Common.Helpers;
using Kavita.Models.DTOs.Account;
using Kavita.Models.Entities.Enums;
using Kavita.Models.Entities.Enums.User;
using Kavita.Models.Extensions;
using Kavita.Models.Images;
using Kavita.Services.Images;
using Kavita.Services.Scanner;
using Microsoft.Extensions.Logging;
using NSubstitute;
using VersOne.Epub;

namespace Kavita.Services.Tests;

public class BookServiceTests
{
    private readonly IBookService _bookService;
    private readonly ILogger<BookService> _logger = Substitute.For<ILogger<BookService>>();
    private readonly IMediaErrorService _mediaErrorService = Substitute.For<IMediaErrorService>();
    private readonly IUnitOfWork _unitOfWork = Substitute.For<IUnitOfWork>();

    public BookServiceTests()
    {
        var directoryService = new DirectoryService(Substitute.For<ILogger<DirectoryService>>(), new FileSystem());
        _bookService = new BookService(_logger, directoryService, _mediaErrorService, _unitOfWork);
    }

    [Fact]
    public async Task GetBookPage_PageFails_ReportsTheLibraryFileNotTheCacheCopy()
    {
        var testDirectory = Path.Join(Directory.GetCurrentDirectory(), "../../../Test Data/BookService");
        var libraryFile = Path.GetFullPath(Path.Join(testDirectory, "Role Refinement.epub"));
        var cacheFolder = Path.Join(Path.GetTempPath(), $"BookCache_{Guid.NewGuid():N}");
        var cachedFile = Path.Join(cacheFolder, "Role Refinement.epub");
        Directory.CreateDirectory(cacheFolder);
        File.Copy(libraryFile, cachedFile);
        _unitOfWork.UserRepository.GetAuthKeysForUserId(1, Arg.Any<CancellationToken>()).Returns(
            [new AuthKeyDto { Key = "key", Name = AuthKeyHelper.ImageOnlyKeyName, Provider = AuthKeyProvider.System }]);

        try
        {
            // A null bookmark list throws while the page is scoped, which takes the page-failure path
            await Assert.ThrowsAsync<KavitaException>(() => _bookService.GetBookPage(1, 0, 1, cachedFile, libraryFile,
                "//localhost/api/", null!, []));

            await _mediaErrorService.Received(1).ReportMediaIssueAsync(libraryFile, MediaErrorProducer.BookService,
                MediaErrorReason.CorruptEpub, Arg.Any<Exception>(), Arg.Any<CancellationToken>());
        }
        finally
        {
            Directory.Delete(cacheFolder, true);
        }
    }

    [Fact]
    public void BrokenEpub_ThrowsWithoutReporting()
    {
        var broken = Path.Join(Path.GetTempPath(), $"Broken_{Guid.NewGuid():N}.epub");
        File.WriteAllText(broken, "not an epub");

        try
        {
            Assert.ThrowsAny<Exception>(() => _bookService.GetComicInfo(broken, out _));
            Assert.ThrowsAny<Exception>(() => _bookService.ParseInfo(broken));
            Assert.Empty(_mediaErrorService.ReceivedCalls());
        }
        finally
        {
            File.Delete(broken);
        }
    }

    [Fact]
    public void ValidEpub_OpensStrictly()
    {
        var testDirectory = Path.Join(Directory.GetCurrentDirectory(), "../../../Test Data/BookService");

        _bookService.GetComicInfo(Path.Join(testDirectory, "Role Refinement.epub"), out var strictOpenError);

        Assert.Null(strictOpenError);
    }

    [Theory]
    [InlineData("The Golden Harpoon; Or, Lost Among the Floes A Story of the Whaling Grounds.epub", 16)]
    [InlineData("Non-existent file.epub", 0)]
    [InlineData("Non an ebub.pdf", 0)]
    [InlineData("test_ſ.pdf", 1)] // This is dependent on Docnet bug https://github.com/GowenGit/docnet/issues/80
    [InlineData("test.pdf", 1)]
    public void GetNumberOfPagesTest(string filePath, int expectedPages)
    {
        var testDirectory = Path.Join(Directory.GetCurrentDirectory(), "../../../Test Data/BookService");
        Assert.Equal(expectedPages, _bookService.GetNumberOfPages(Path.Join(testDirectory, filePath)));
    }

    [Fact]
    public void ShouldHaveComicInfo()
    {
        var testDirectory = Path.Join(Directory.GetCurrentDirectory(), "../../../Test Data/BookService");
        var archive = Path.Join(testDirectory, "The Golden Harpoon; Or, Lost Among the Floes A Story of the Whaling Grounds.epub");
        const string summaryInfo = "Book Description";

        var comicInfo = _bookService.GetComicInfo(archive, out _);
        Assert.NotNull(comicInfo);
        Assert.Equal(summaryInfo, comicInfo.Summary);
        Assert.Equal("Genre1, Genre2", comicInfo.Genre);
    }

    /// <summary>
    /// Subjects keep the file's spelling: lowercasing them showed "fantasy" next to a comic's "Fiction", and made
    /// genre spellings flip between EPUB and comic libraries on every scan.
    /// </summary>
    [Fact]
    public void Epub_Subjects_KeepTheFilesCapitalization()
    {
        var epub = EpubWithMeta("<dc:subject> Epic Fantasy </dc:subject><dc:subject>Science Fiction</dc:subject>");
        try
        {
            var comicInfo = _bookService.GetComicInfo(epub, out _);

            Assert.NotNull(comicInfo);
            var genres = comicInfo.Genre.Split(',', StringSplitOptions.TrimEntries);
            Assert.Contains("Epic Fantasy", genres);
            Assert.Contains("Science Fiction", genres);
        }
        finally
        {
            File.Delete(epub);
        }
    }

    /// <summary>
    /// This tests an edge case where there is bad metadata
    /// </summary>
    [Fact]
    public void ShouldHaveComicInfo_WithAuthors()
    {
        var testDirectory = Path.Join(Directory.GetCurrentDirectory(), "../../../Test Data/BookService");
        var archive = Path.Join(testDirectory, "The Golden Harpoon; Or, Lost Among the Floes A Story of the Whaling Grounds.epub");

        var comicInfo = _bookService.GetComicInfo(archive, out _);
        Assert.NotNull(comicInfo);
        Assert.Equal("Roger Starbuck,Junya Inoue", comicInfo.Writer);
    }

    [Fact]
    public void ShouldHaveComicInfo_WithAuthors_ForRoleRefinement()
    {
        var testDirectory = Path.Join(Directory.GetCurrentDirectory(), "../../../Test Data/BookService");
        var archive = Path.Join(testDirectory, "Role Refinement.epub");

        var comicInfo = _bookService.GetComicInfo(archive, out _);
        Assert.NotNull(comicInfo);
        Assert.Equal("미아키 스가루", comicInfo.Writer); // This should not use the fallback for the test case ShouldHaveComicInfo_WithAuthors
    }

    [Fact]
    public void ShouldHaveComicInfo_WithEachCollectionCommaSeparated()
    {
        var testDirectory = Path.Join(Directory.GetCurrentDirectory(), "../../../Test Data/BookService");
        var archive = Path.Join(testDirectory, "Two Collections.epub");

        var comicInfo = _bookService.GetComicInfo(archive, out _);
        Assert.NotNull(comicInfo);
        Assert.Equal("Star Wars Legends,New Jedi Order", comicInfo.SeriesGroup);
    }

    [Fact]
    public void ShouldParseAsVolumeGroup_WithoutSeriesIndex()
    {
        var testDirectory = Path.Join(Directory.GetCurrentDirectory(), "../../../Test Data/BookService");
        var archive = Path.Join(testDirectory, "TitleWithVolume_NoSeriesOrSeriesIndex.epub");

        var comicInfo = _bookService.GetComicInfo(archive, out _);
        Assert.NotNull(comicInfo);
        Assert.Equal("1", comicInfo.Volume);
        Assert.Equal("Accel World", comicInfo.Series);
    }

    [Fact]
    public void ShouldParseAsVolumeGroup_WithSeriesIndex()
    {
        var testDirectory = Path.Join(Directory.GetCurrentDirectory(), "../../../Test Data/BookService");
        var archive = Path.Join(testDirectory, "TitleWithVolume.epub");

        var comicInfo = _bookService.GetComicInfo(archive, out _);
        Assert.NotNull(comicInfo);
        Assert.Equal("1.0", comicInfo.Volume);
        Assert.Equal("Accel World", comicInfo.Series);
    }

    [Fact]
    public void ShouldHaveComicInfoForPdf()
    {
        var testDirectory = Path.Join(Directory.GetCurrentDirectory(), "../../../Test Data/BookService");
        var document = Path.Join(testDirectory, "test.pdf");
        var comicInfo = _bookService.GetComicInfo(document, out _);
        Assert.NotNull(comicInfo);
        Assert.Equal("Variations Chromatiques de concert", comicInfo.Title);
        Assert.Equal("Georges Bizet \\(1838-1875\\)", comicInfo.Writer);
    }

    [Fact]
    public void GetCoverImage_Pdf_ProducesValidImage()
    {
        // End-to-end coverage for the NetVips GetPdfPage migration: Docnet renders page 0 to raw
        // BGRA bytes, GetPdfPage reorders to RGBA and encodes a PNG, then the image pipeline
        // (NetVips) thumbnails it. A malformed intermediate PNG would throw or yield an empty file.
        var testDirectory = Path.Join(Directory.GetCurrentDirectory(), "../../../Test Data/BookService");
        var document = Path.Join(testDirectory, "test.pdf");
        var outputDirectory = Path.Join(Path.GetTempPath(), $"PdfCoverOutput_{Guid.NewGuid():N}");
        Directory.CreateDirectory(outputDirectory);

        try
        {
            using var cover = _bookService.OpenCover(document);
            Assert.NotNull(cover);
            var coverFile = new ImagePipeline(Substitute.For<ILogger<ImagePipeline>>())
                .Write(cover.Source, ImageKind.ChapterCover, new ImagePolicy(EncodeFormat.PNG, CoverImageSize.Default),
                    outputDirectory, "test_pdf_cover" + EncodeFormat.PNG.GetExtension())
                .FileName;

            Assert.False(string.IsNullOrEmpty(coverFile), "Expected a cover image to be produced for the PDF");

            var fullPath = Path.Join(outputDirectory, coverFile);
            Assert.True(File.Exists(fullPath), $"Cover image was not written to {fullPath}");

            // Reload the written cover and confirm it is a valid, non-empty raster.
            using var image = NetVips.Image.NewFromFile(fullPath);
            Assert.True(image.Width > 0 && image.Height > 0,
                $"Expected a non-empty cover image, got {image.Width}x{image.Height}");
        }
        finally
        {
            if (Directory.Exists(outputDirectory))
            {
                Directory.Delete(outputDirectory, recursive: true);
            }
        }
    }

    //[Fact]
    public void ShouldUsePdfInfoDict()
    {
        var testDirectory = Path.Join(Directory.GetCurrentDirectory(), "../../../Test Data/ScannerService/Library/Books/PDFs");
        var document = Path.Join(testDirectory, "Rollo at Work SP01.pdf");
        var comicInfo = _bookService.GetComicInfo(document, out _);
        Assert.NotNull(comicInfo);
        Assert.Equal("Rollo at Work", comicInfo.Title);
        Assert.Equal("Jacob Abbott", comicInfo.Writer);
        Assert.Equal(2008, comicInfo.Year);
    }

    [Fact]
    public void ShouldHandleIndirectPdfObjects()
    {
        var testDirectory = Path.Join(Directory.GetCurrentDirectory(), "../../../Test Data/BookService");
        var document = Path.Join(testDirectory, "indirect.pdf");
        var comicInfo = _bookService.GetComicInfo(document, out _);
        Assert.NotNull(comicInfo);
        Assert.Equal(2018, comicInfo.Year);
        Assert.Equal(8, comicInfo.Month);
    }

    [Fact]
    public void EncryptedPdf_ThrowsForTheScannerToRecord()
    {
        var testDirectory = Path.Join(Directory.GetCurrentDirectory(), "../../../Test Data/BookService");
        var document = Path.Join(testDirectory, "encrypted.pdf");

        var ex = Assert.ThrowsAny<Exception>(() => _bookService.GetComicInfo(document, out _));
        Assert.Equal("Encryption not supported", ex.Message);
    }

    [Fact]
    public void ShouldReadInfoDictFromObjectStreamBehindPredictorXrefStream()
    {
        // qpdf/pikepdf/OCRmyPDF layout: a cross-reference stream encoded with /Predictor 12, and
        // the Info dictionary stored compressed inside an /ObjStm (xref entry type 2).
        var testDirectory = Path.Join(Directory.GetCurrentDirectory(), "../../../Test Data/BookService");
        var document = Path.Join(testDirectory, "xref-stream-objstm.pdf");
        var comicInfo = _bookService.GetComicInfo(document, out _);
        Assert.NotNull(comicInfo);
        Assert.Equal("Object Stream Title", comicInfo.Title);
        Assert.Equal("Object Stream Author", comicInfo.Writer);
    }

    [Fact]
    public void ShouldPreferNewestXrefTableAfterIncrementalUpdate()
    {
        // Classic xref table followed by an incremental update that rewrites the Info dictionary.
        // The newest section must win over the /Prev section it supersedes.
        var testDirectory = Path.Join(Directory.GetCurrentDirectory(), "../../../Test Data/BookService");
        var document = Path.Join(testDirectory, "incremental-update.pdf");
        var comicInfo = _bookService.GetComicInfo(document, out _);
        Assert.NotNull(comicInfo);
        Assert.Equal("Incremental Title", comicInfo.Title);
        Assert.Equal("Updated Author", comicInfo.Writer);
    }

    [Fact]
    public void ShouldIgnoreNullInfoDictValues()
    {
        // calibre writes "/Subject null /Trapped null"; a null value means "absent" (PDF 7.3.9).
        var testDirectory = Path.Join(Directory.GetCurrentDirectory(), "../../../Test Data/BookService");
        var document = Path.Join(testDirectory, "null-info-value.pdf");
        var comicInfo = _bookService.GetComicInfo(document, out _);
        Assert.NotNull(comicInfo);
        Assert.Equal("Null Value Title", comicInfo.Title);
        Assert.Equal("Null Value Author", comicInfo.Writer);
    }

    #region Omnibus fields

    private const string SwordContents = "The Sword of Shannara; The Elfstones of Shannara; The Wishsong of Shannara";

    /// <summary>
    /// A temp copy of Role Refinement.epub with <paramref name="extraMeta"/> added to its OPF metadata.
    /// </summary>
    private static string EpubWithMeta(string extraMeta)
    {
        var testDirectory = Path.Join(Directory.GetCurrentDirectory(), "../../../Test Data/BookService");
        var copy = Path.Join(Path.GetTempPath(), $"Omnibus_{Guid.NewGuid():N}.epub");
        File.Copy(Path.Join(testDirectory, "Role Refinement.epub"), copy);

        using var zip = ZipFile.Open(copy, ZipArchiveMode.Update);
        var opf = zip.Entries.First(e => e.FullName.EndsWith(".opf", StringComparison.OrdinalIgnoreCase));
        string xml;
        using (var reader = new StreamReader(opf.Open())) xml = reader.ReadToEnd();
        var name = opf.FullName;
        opf.Delete();
        using var writer = new StreamWriter(zip.CreateEntry(name).Open());
        writer.Write(xml.Replace("</metadata>", extraMeta + "</metadata>"));
        return copy;
    }

    /// <summary>
    /// A one-page PDF whose Info dictionary holds exactly <paramref name="infoEntries"/>, with a correct xref table,
    /// and, when <paramref name="xmpDescription"/> is given, an XMP metadata stream with that rdf:Description inside.
    /// </summary>
    private static string PdfWithInfo(string infoEntries, string? xmpDescription = null)
    {
        // Wrapped in the xpacket header real files carry; the reader skips up to its "?>"
        var xmp = xmpDescription == null ? null :
            "<?xpacket begin=\"\" id=\"W5M0MpCehiHzreSzNTczkc9d\"?>" +
            "<x:xmpmeta xmlns:x=\"adobe:ns:meta/\"><rdf:RDF xmlns:rdf=\"http://www.w3.org/1999/02/22-rdf-syntax-ns#\">" +
            xmpDescription + "</rdf:RDF></x:xmpmeta><?xpacket end=\"w\"?>";
        List<string> objects =
        [
            xmp == null ? "<</Type/Catalog/Pages 2 0 R>>" : "<</Type/Catalog/Pages 2 0 R/Metadata 5 0 R>>",
            "<</Type/Pages/Count 1/Kids[3 0 R]>>",
            "<</Type/Page/MediaBox[0 0 200 200]/Parent 2 0 R>>",
            $"<<{infoEntries}>>",
        ];
        if (xmp != null) objects.Add($"<</Type/Metadata/Subtype/XML/Length {xmp.Length}>>\nstream\n{xmp}\nendstream");
        var pdf = new StringBuilder("%PDF-1.7\n");
        var offsets = new List<int>();
        for (var i = 0; i < objects.Count; i++)
        {
            offsets.Add(pdf.Length);
            pdf.Append($"{i + 1} 0 obj\n{objects[i]}\nendobj\n");
        }
        var xref = pdf.Length;
        pdf.Append($"xref\n0 {objects.Count + 1}\n0000000000 65535 f \n");
        foreach (var offset in offsets) pdf.Append($"{offset:D10} 00000 n \n");
        pdf.Append($"trailer\n<</Size {objects.Count + 1}/Root 1 0 R/Info 4 0 R>>\nstartxref\n{xref}\n%%EOF\n");

        var path = Path.Join(Path.GetTempPath(), $"Test_{Guid.NewGuid():N}.pdf");
        File.WriteAllText(path, pdf.ToString(), Encoding.Latin1);
        return path;
    }

    [Fact]
    public void Epub_OmnibusMeta_FillsTheOmnibusCountAndContents()
    {
        var epub = EpubWithMeta($"<meta name=\"kavita:omnibus-count\" content=\"3\"/><meta name=\"kavita:omnibus-contents\" content=\"{SwordContents}\"/>");
        try
        {
            var comicInfo = _bookService.GetComicInfo(epub, out _);

            Assert.NotNull(comicInfo);
            Assert.Equal(3, comicInfo.OmnibusCount);
            Assert.Equal(SwordContents, comicInfo.OmnibusContents);
        }
        finally
        {
            File.Delete(epub);
        }
    }

    [Fact]
    public void Epub_OmnibusCountThatIsNotANumber_IsZero()
    {
        var epub = EpubWithMeta("<meta name=\"kavita:omnibus-count\" content=\"three\"/>");
        try
        {
            var comicInfo = _bookService.GetComicInfo(epub, out _);

            Assert.NotNull(comicInfo);
            Assert.Equal(0, comicInfo.OmnibusCount);
        }
        finally
        {
            File.Delete(epub);
        }
    }

    [Fact]
    public void Epub_WithoutOmnibusMeta_IsNotAnOmnibus()
    {
        var testDirectory = Path.Join(Directory.GetCurrentDirectory(), "../../../Test Data/BookService");

        var comicInfo = _bookService.GetComicInfo(Path.Join(testDirectory, "Role Refinement.epub"), out _);

        Assert.NotNull(comicInfo);
        Assert.Equal(0, comicInfo.OmnibusCount);
        Assert.Equal(string.Empty, comicInfo.OmnibusContents);
    }

    [Fact]
    public void Pdf_OmnibusInfoKeys_FillTheOmnibusCountAndContents()
    {
        var pdf = PdfWithInfo($"/Title(The Sword of Shannara Trilogy)/OmnibusCount(3)/OmnibusContents({SwordContents})");
        try
        {
            var comicInfo = _bookService.GetComicInfo(pdf, out _);

            Assert.NotNull(comicInfo);
            Assert.Equal("The Sword of Shannara Trilogy", comicInfo.Title);
            Assert.Equal(3, comicInfo.OmnibusCount);
            Assert.Equal(SwordContents, comicInfo.OmnibusContents);
        }
        finally
        {
            File.Delete(pdf);
        }
    }

    [Fact]
    public void Pdf_WithoutOmnibusInfoKeys_IsNotAnOmnibus()
    {
        var pdf = PdfWithInfo("/Title(Akhenaten)");
        try
        {
            var comicInfo = _bookService.GetComicInfo(pdf, out _);

            Assert.NotNull(comicInfo);
            Assert.Equal("Akhenaten", comicInfo.Title);
            Assert.Equal(0, comicInfo.OmnibusCount);
            Assert.Equal(string.Empty, comicInfo.OmnibusContents);
        }
        finally
        {
            File.Delete(pdf);
        }
    }

    #endregion

    #region Identifiers

    [Fact]
    public void Epub_Identifiers_KeepsEveryExternalIdInFileOrder()
    {
        // Calibre's opf:scheme form, plus the scheme:value form some files use instead
        var epub = EpubWithMeta(
            "<dc:identifier opf:scheme=\"calibre\">99d54b82-e364-4b8e-baa5-1456d6734a6f</dc:identifier>" +
            "<dc:identifier opf:scheme=\"ISBN\">9780765324252</dc:identifier>" +
            "<dc:identifier opf:scheme=\"AMAZON\">0765324253</dc:identifier>" +
            "<dc:identifier opf:scheme=\"GOOGLE\">oCOuuQAACAAJ</dc:identifier>" +
            "<dc:identifier opf:scheme=\"BARNESNOBLE\">w/crackd-pot-trail-steven-erikson/1100275501</dc:identifier>" +
            "<dc:identifier>goodreads:63039753</dc:identifier>" +
            "<dc:identifier>urn:oclc:18250803</dc:identifier>" +
            "<dc:identifier>urn:uuid:4399e94f-af20-4ecb-9b2b-d8fb9ff1eb8e</dc:identifier>" +
            "<dc:identifier>9780062406781</dc:identifier>");
        try
        {
            var comicInfo = _bookService.GetComicInfo(epub, out _);

            Assert.NotNull(comicInfo);
            Assert.Equal("amazon:0765324253,google:oCOuuQAACAAJ,barnesnoble:w/crackd-pot-trail-steven-erikson/1100275501," +
                         "goodreads:63039753,oclc:18250803", comicInfo.Identifiers);
            Assert.Equal("9780765324252", comicInfo.Isbn);
        }
        finally
        {
            File.Delete(epub);
        }
    }

    [Theory]
    // An ISBN-prefixed value is an ISBN whatever its id (publishers and Calibre use bookid, PrimaryID, uid...)
    [InlineData("<dc:identifier id=\"bookid\">ISBN:9780062406781</dc:identifier>", "9780062406781")]
    [InlineData("<dc:identifier id=\"PrimaryID\">urn:isbn:9780062406781</dc:identifier>", "9780062406781")]
    // EPUB 3.3: a bare number is the ISBN only under id="pub-id"
    [InlineData("<dc:identifier id=\"pub-id\">9780062406781</dc:identifier>", "9780062406781")]
    // Hyphens and spaces are dropped before the number is checked
    [InlineData("<dc:identifier id=\"bookid\">ISBN:978-0-14-190968-4</dc:identifier>", "9780141909684")]
    [InlineData("<dc:identifier>urn:isbn:978 0 14 190968 4</dc:identifier>", "9780141909684")]
    public void Epub_IsbnIdentifier_IsRead(string identifier, string isbn)
    {
        var epub = EpubWithMeta(identifier);
        try
        {
            var comicInfo = _bookService.GetComicInfo(epub, out _);

            Assert.NotNull(comicInfo);
            Assert.Equal(isbn, comicInfo.Isbn);
        }
        finally
        {
            File.Delete(epub);
        }
    }

    [Theory]
    [InlineData("<dc:identifier id=\"uuid_id\">urn:uuid:4399e94f-af20-4ecb-9b2b-d8fb9ff1eb8e</dc:identifier>")]
    // 0765324253 is a valid ISBN-10, but the scheme says it is an Amazon id
    [InlineData("<dc:identifier id=\"amazon\" opf:scheme=\"AMAZON\">0765324253</dc:identifier>")]
    // A bare number under any id but pub-id stays unread
    [InlineData("<dc:identifier id=\"bookid\">9780062406781</dc:identifier>")]
    public void Epub_NonIsbnIdentifier_IsNotTheIsbn(string identifier)
    {
        var epub = EpubWithMeta(identifier);
        try
        {
            var comicInfo = _bookService.GetComicInfo(epub, out _);

            Assert.NotNull(comicInfo);
            Assert.True(string.IsNullOrEmpty(comicInfo.Isbn), $"Isbn was '{comicInfo.Isbn}'");
        }
        finally
        {
            File.Delete(epub);
        }
    }

    [Fact]
    public void Epub_WithOnlyAUrlIdentifier_HasNoIdentifiers()
    {
        var testDirectory = Path.Join(Directory.GetCurrentDirectory(), "../../../Test Data/BookService");

        var comicInfo = _bookService.GetComicInfo(Path.Join(testDirectory, "Role Refinement.epub"), out _);

        Assert.NotNull(comicInfo);
        Assert.Equal(string.Empty, comicInfo.Identifiers);
    }

    [Fact]
    public void Pdf_XmpIdentifiersAndIssn_FillTheIdentifiers()
    {
        // The shape our library's PDFs carry (xmp:Identifier bag of scheme/value pairs) plus prism:issn
        var pdf = PdfWithInfo("/Title(American Folklore and Legends)",
            "<rdf:Description rdf:about=\"\" xmlns:xmp=\"http://ns.adobe.com/xap/1.0/\" " +
            "xmlns:xmpidq=\"http://ns.adobe.com/xmp/Identifier/qual/1.0/\" xmlns:prism=\"http://prismstandard.org/namespaces/basic/2.0/\">" +
            "<xmp:Identifier><rdf:Bag>" +
            "<rdf:li rdf:parseType=\"Resource\"><xmpidq:Scheme>amazon</xmpidq:Scheme><rdf:value>B005LDTPOS</rdf:value></rdf:li>" +
            "<rdf:li rdf:parseType=\"Resource\"><xmpidq:Scheme>goodreads</xmpidq:Scheme><rdf:value>132299490</rdf:value></rdf:li>" +
            "</rdf:Bag></xmp:Identifier>" +
            "<prism:issn>0362-1596</prism:issn>" +
            "</rdf:Description>");
        try
        {
            var comicInfo = _bookService.GetComicInfo(pdf, out _);

            Assert.NotNull(comicInfo);
            Assert.Equal("amazon:B005LDTPOS,goodreads:132299490,issn:0362-1596", comicInfo.Identifiers);
        }
        finally
        {
            File.Delete(pdf);
        }
    }

    [Fact]
    public void Pdf_WithoutXmpIdentifiers_HasNoIdentifiers()
    {
        var pdf = PdfWithInfo("/Title(Akhenaten)");
        try
        {
            var comicInfo = _bookService.GetComicInfo(pdf, out _);

            Assert.NotNull(comicInfo);
            Assert.Equal(string.Empty, comicInfo.Identifiers);
        }
        finally
        {
            File.Delete(pdf);
        }
    }

    #endregion

    [Fact]
    public void SeriesFallBackToMetadataTitle()
    {
        var ds = new DirectoryService(Substitute.For<ILogger<DirectoryService>>(), new FileSystem());
        var pdfParser = new PdfParser(ds);

        var testDirectory = Path.Join(Directory.GetCurrentDirectory(), "../../../Test Data/BookService");
        var filePath = Path.Join(testDirectory, "Bizet-Variations_Chromatiques_de_concert_Theme_A4.pdf");

        var comicInfo = _bookService.GetComicInfo(filePath, out _);
        Assert.NotNull(comicInfo);

        var parserInfo = pdfParser.Parse(filePath, testDirectory, ds.GetParentDirectoryName(testDirectory), LibraryType.Book, true, comicInfo).Info;
        Assert.NotNull(parserInfo);
        Assert.Equal(parserInfo.Title, comicInfo.Title);
        Assert.Equal(parserInfo.Series, comicInfo.Title);
    }

    /// <summary>
    /// Tests that the ./ rewrite hack works as expected
    /// </summary>
    [Fact]
    public async Task ShouldBeAbleToLookUpImage()
    {
        var testDirectory = Path.Join(Directory.GetCurrentDirectory(), "../../../Test Data/BookService");
        var filePath = Path.Join(testDirectory, "Relative Key Test File.epub");

        var result = await _bookService.GetResourceAsync(filePath, "./images/titlepage800.png");

        Assert.True(result.IsSuccess);
        Assert.Equal("image/png", result.ContentType);
    }

    [Theory]
    [InlineData("images/V02%20TBC.jpg", "images%2FV02%20TBC.jpg")]
    [InlineData("images/V02 TBC.jpg", "images%2FV02%20TBC.jpg")]
    [InlineData("images/100% cover.jpg", "images%2F100%25%20cover.jpg")]
    public void EncodeResourcePath_EncodesPathExactlyOnce(string resourcePath, string expected)
    {
        Assert.Equal(expected, BookService.EncodeResourcePath(resourcePath));
    }

    [Fact]
    public async Task GracefullyHandleDuplicateSpineEntry()
    {
        var testDirectory = Path.Join(Directory.GetCurrentDirectory(), "../../../Test Data/BookService");
        var bookFilePath = Path.Join(testDirectory, "duplicate-spine-entry.epub");

        var book = await EpubReader.OpenBookAsync(bookFilePath);
        var pageMapping = await BookService.CreateKeyToPageMappingAsync(book);

        Assert.Equal(
            new Dictionary<string, int> { { "text00000.html", 0 } },
            pageMapping);
    }
}
