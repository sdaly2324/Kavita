using System;
using System.IO;
using System.IO.Abstractions;
using System.IO.Abstractions.TestingHelpers;
using Kavita.Common;
using Kavita.Models.DTOs.Deletion;
using Microsoft.Extensions.Logging;
using NSubstitute;

namespace Kavita.Services.Tests;

public class DeletedFilesServiceTests
{
    private const string DeletedRoot = "C:/deleted";
    private static readonly DateTime LocalNow = new(2026, 11, 27, 20, 14, 0);

    private readonly MockFileSystem _fileSystem = new();
    private readonly DeletedFilesService _service;

    public DeletedFilesServiceTests()
    {
        var directoryService = new DirectoryService(Substitute.For<ILogger<DirectoryService>>(), _fileSystem);
        _service = new DeletedFilesService(directoryService, Substitute.For<ILogger<DeletedFilesService>>());
    }

    private string Full(string path) => _fileSystem.Path.GetFullPath(path);

    private void AddFile(string path) => _fileSystem.AddFile(path, new MockFileData("book"));

    private static FileToDelete InLibrary(string path, params string[] roots) => new(path, roots);

    [Fact]
    public void Move_MirrorsTheLibraryFolderUnderTheDeletedRoot()
    {
        AddFile("C:/lib/EPUB/Fiction/Kleopatra.epub");

        var moved = _service.MoveToDeletedFolder(DeletedRoot,
            [InLibrary("C:/lib/EPUB/Fiction/Kleopatra.epub", "C:/lib/EPUB/")], LocalNow);

        Assert.True(_fileSystem.File.Exists("C:/deleted/EPUB/Fiction/Kleopatra.epub"));
        Assert.False(_fileSystem.File.Exists("C:/lib/EPUB/Fiction/Kleopatra.epub"));
        var file = Assert.Single(moved);
        Assert.Equal(Full("C:/lib/EPUB/Fiction/Kleopatra.epub"), file.From);
        Assert.Equal(Full("C:/deleted/EPUB/Fiction/Kleopatra.epub"), file.To);
    }

    [Fact]
    public void Move_PicksTheRootThatContainsTheFile()
    {
        AddFile("C:/lib/b/Series/Book.epub");

        _service.MoveToDeletedFolder(DeletedRoot,
            [InLibrary("C:/lib/b/Series/Book.epub", "C:/lib/a/", "C:/lib/b/")], LocalNow);

        Assert.True(_fileSystem.File.Exists("C:/deleted/b/Series/Book.epub"));
    }

    [Fact]
    public void Move_NameClash_AddsDeletedStamp()
    {
        AddFile("C:/lib/EPUB/Fiction/Kleopatra.epub");
        _fileSystem.AddFile("C:/deleted/EPUB/Fiction/Kleopatra.epub", new MockFileData("older"));

        _service.MoveToDeletedFolder(DeletedRoot,
            [InLibrary("C:/lib/EPUB/Fiction/Kleopatra.epub", "C:/lib/EPUB/")], LocalNow);

        Assert.Equal("older", _fileSystem.File.ReadAllText("C:/deleted/EPUB/Fiction/Kleopatra.epub"));
        Assert.Equal("book", _fileSystem.File.ReadAllText("C:/deleted/EPUB/Fiction/Kleopatra (deleted 2026-11-27 2014).epub"));
    }

    [Fact]
    public void Move_RemovesEmptiedFolders_NeverTheRoot()
    {
        AddFile("C:/lib/EPUB/Fiction/Old/Only.epub");
        AddFile("C:/lib/EPUB/Kept/Other.epub");

        _service.MoveToDeletedFolder(DeletedRoot,
            [InLibrary("C:/lib/EPUB/Fiction/Old/Only.epub", "C:/lib/EPUB/")], LocalNow);

        Assert.False(_fileSystem.Directory.Exists("C:/lib/EPUB/Fiction/Old"));
        Assert.False(_fileSystem.Directory.Exists("C:/lib/EPUB/Fiction"));
        Assert.True(_fileSystem.Directory.Exists("C:/lib/EPUB/Kept"));
        Assert.True(_fileSystem.Directory.Exists("C:/lib/EPUB"));
    }

    [Fact]
    public void Move_EmptiedRoot_IsKept()
    {
        AddFile("C:/lib/EPUB/Only.epub");

        _service.MoveToDeletedFolder(DeletedRoot, [InLibrary("C:/lib/EPUB/Only.epub", "C:/lib/EPUB/")], LocalNow);

        Assert.True(_fileSystem.Directory.Exists("C:/lib/EPUB"));
    }

    [Fact]
    public void Move_EmptiedFolderCannotBeRemoved_StillSucceeds()
    {
        // A folder Explorer or antivirus holds open: removing it throws. The cleanup is cosmetic - the move already
        // happened, so the delete must still succeed (else Kavita keeps the book while its file is gone)
        AddFile("C:/lib/EPUB/Fiction/Old/Only.epub");
        var lockedFolders = Substitute.For<IDirectory>();
        lockedFolders.Exists(Arg.Any<string>()).Returns(ci => _fileSystem.Directory.Exists(ci.Arg<string>()));
        lockedFolders.CreateDirectory(Arg.Any<string>()).Returns(ci => _fileSystem.Directory.CreateDirectory(ci.Arg<string>()));
        lockedFolders.EnumerateFileSystemEntries(Arg.Any<string>())
            .Returns(ci => _fileSystem.Directory.EnumerateFileSystemEntries(ci.Arg<string>()));
        lockedFolders.When(d => d.Delete(Arg.Any<string>())).Do(_ => throw new IOException("The process cannot access the file"));
        var fileSystem = Substitute.For<IFileSystem>();
        fileSystem.File.Returns(_fileSystem.File);
        fileSystem.Path.Returns(_fileSystem.Path);
        fileSystem.Directory.Returns(lockedFolders);
        var service = new DeletedFilesService(new DirectoryService(Substitute.For<ILogger<DirectoryService>>(), fileSystem),
            Substitute.For<ILogger<DeletedFilesService>>());

        var moved = service.MoveToDeletedFolder(DeletedRoot,
            [InLibrary("C:/lib/EPUB/Fiction/Old/Only.epub", "C:/lib/EPUB/")], LocalNow);

        Assert.Single(moved);
        Assert.True(_fileSystem.File.Exists("C:/deleted/EPUB/Fiction/Old/Only.epub"));
    }

    [Fact]
    public void Move_FileAlreadyMissing_IsSkipped()
    {
        AddFile("C:/lib/EPUB/S/Here.epub");

        var moved = _service.MoveToDeletedFolder(DeletedRoot,
        [
            InLibrary("C:/lib/EPUB/S/Gone.epub", "C:/lib/EPUB/"),
            InLibrary("C:/lib/EPUB/S/Here.epub", "C:/lib/EPUB/"),
        ], LocalNow);

        Assert.Equal(Full("C:/deleted/EPUB/S/Here.epub"), Assert.Single(moved).To);
    }

    [Fact]
    public void Move_SamePathTwice_MovesOnce()
    {
        AddFile("C:/lib/EPUB/S/Book.epub");

        var moved = _service.MoveToDeletedFolder(DeletedRoot,
        [
            InLibrary("C:/lib/EPUB/S/Book.epub", "C:/lib/EPUB/"),
            InLibrary("C:/lib/EPUB/S/Book.epub", "C:/lib/EPUB/"),
        ], LocalNow);

        Assert.Single(moved);
        Assert.False(_fileSystem.File.Exists("C:/deleted/EPUB/S/Book (deleted 2026-11-27 2014).epub"));
    }

    [Fact]
    public void Move_FailureHalfway_PutsEverythingBack()
    {
        AddFile("C:/lib/EPUB/S/1.epub");
        AddFile("C:/lib/EPUB/T/2.epub");
        // A FILE where book 2's target folder has to go: its move cannot happen
        _fileSystem.AddFile("C:/deleted/EPUB/T", new MockFileData("blocker"));

        var ex = Assert.Throws<KavitaException>(() => _service.MoveToDeletedFolder(DeletedRoot,
        [
            InLibrary("C:/lib/EPUB/S/1.epub", "C:/lib/EPUB/"),
            InLibrary("C:/lib/EPUB/T/2.epub", "C:/lib/EPUB/"),
        ], LocalNow));

        Assert.Equal("delete-move-failed", ex.Message);
        Assert.True(_fileSystem.File.Exists("C:/lib/EPUB/S/1.epub"));
        Assert.True(_fileSystem.File.Exists("C:/lib/EPUB/T/2.epub"));
        Assert.False(_fileSystem.File.Exists("C:/deleted/EPUB/S/1.epub"));
    }

    [Fact]
    public void Move_FileOutsideEveryRoot_RefusesBeforeMovingAnything()
    {
        AddFile("C:/lib/EPUB/S/Valid.epub");
        AddFile("C:/elsewhere/Stale.epub");

        var ex = Assert.Throws<KavitaException>(() => _service.MoveToDeletedFolder(DeletedRoot,
        [
            InLibrary("C:/lib/EPUB/S/Valid.epub", "C:/lib/EPUB/"),
            InLibrary("C:/elsewhere/Stale.epub", "C:/lib/EPUB/"),
        ], LocalNow));

        Assert.Equal("delete-move-failed", ex.Message);
        Assert.True(_fileSystem.File.Exists("C:/lib/EPUB/S/Valid.epub"));
    }

    [Fact]
    public void Move_RootIsAPrefixOfAnotherFolderName_IsNotTreatedAsContaining()
    {
        AddFile("C:/lib/EPUB2/S/Book.epub");

        Assert.Throws<KavitaException>(() => _service.MoveToDeletedFolder(DeletedRoot,
            [InLibrary("C:/lib/EPUB2/S/Book.epub", "C:/lib/EPUB")], LocalNow));
        Assert.True(_fileSystem.File.Exists("C:/lib/EPUB2/S/Book.epub"));
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    public void Move_BlankDeletedRoot_Throws(string deletedRoot)
    {
        AddFile("C:/lib/EPUB/S/Book.epub");

        var ex = Assert.Throws<KavitaException>(() => _service.MoveToDeletedFolder(deletedRoot,
            [InLibrary("C:/lib/EPUB/S/Book.epub", "C:/lib/EPUB/")], LocalNow));

        Assert.Equal("deleted-folder-not-set", ex.Message);
        Assert.True(_fileSystem.File.Exists("C:/lib/EPUB/S/Book.epub"));
    }
}
