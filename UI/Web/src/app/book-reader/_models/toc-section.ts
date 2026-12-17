import type {BookChapterItem} from './book-chapter-item';

/**
 * A table-of-contents entry, flattened in reading order, with the chapter number its title gives ("Chapter 12",
 * "Chapter Twelve", "CHAPTER XII", "Chapter 1 The Book", "12", "XII. Title", and "5 Guilt" / "XII The Fall" in a run
 * of them), or null for anything else (Prologue, Interlude, Part One, a numbered part over numbered chapters, Map).
 * A book's chapters can restart at 1 (an omnibus: one run per book inside it): `run` says which run the entry belongs
 * to, and `runTotal` how many chapters that run has.
 */
export type TocSection = {
  title: string,
  file: number,
  part: string,
  chapterNumber: number | null,
  run: number,
  runTotal: number,
};

const NUMBER_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20,
  thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};
const ROMAN_VALUES: Record<string, number> = {I: 1, V: 5, X: 10, L: 50, C: 100};
// I to CXCIX: a chapter number, not a word made of the same letters ("CIVIL", "LIVID")
const ROMAN_NUMBER = /^C?(XC|XL|L?X{0,3})(IX|IV|V?I{0,3})$/;

/** "Twenty-One" / "One Hundred and Five" as a number, or null if any word isn't a number word */
function numberOfWords(text: string) {
  const words = text.toLowerCase().split(/[\s-]+/).filter(word => word !== '' && word !== 'and');
  if (words.length === 0) return null;
  let total = 0;
  for (const word of words) {
    if (word === 'hundred') total = (total || 1) * 100;
    else if (word in NUMBER_WORDS) total += NUMBER_WORDS[word];
    else return null;
  }
  return total;
}

/** "XII" as a number, or null if it isn't an uppercase Roman number */
function numberOfRoman(text: string) {
  if (text === '' || !ROMAN_NUMBER.test(text)) return null;
  let total = 0;
  for (let i = 0; i < text.length; i++) {
    const value = ROMAN_VALUES[text[i]];
    total += value < (ROMAN_VALUES[text[i + 1]] ?? 0) ? -value : value;
  }
  return total;
}

/** A number written as digits, uppercase Roman numerals or words, or null */
function numberOf(text: string) {
  if (/^\d+$/.test(text)) return parseInt(text, 10);
  return numberOfRoman(text) ?? numberOfWords(text);
}

/** Above this a number in a title is no chapter: a year ("1597", Dublin Saga) or a count ("100 Years Later") */
const MAX_CHAPTER_NUMBER = 300;

/** The number a title gives: weak (a bare "1 Title", see titleNumber), and whether the title says "Chapter" */
type TitleNumber = {number: number, weak: boolean, saysChapter: boolean};

/**
 * The number a table-of-contents title gives as a chapter, and whether it is weak: a bare "1 Title" / "XII Title"
 * is a chapter in one book ("V The Coming of The Elves") and a story's title in another ("I Sing the Body Electric!"),
 * so it counts only next to its neighbour number in the same form (tocSections). Null: not a numbered chapter.
 */
function titleNumber(title: string): TitleNumber | null {
  const text = title.trim().replace(/\s+/g, ' ');
  const found = (number: number | null, weak = false) =>
    number && number <= MAX_CHAPTER_NUMBER ? {number, weak, saysChapter: /^chapter\s/i.test(text)} : null;

  // "Chapter 12", "CHAPTER XII", "Chapter Twenty-One", each maybe followed by ": Title" / ". Title" / " - Title"
  const chapter = text.match(/^chapter\s+(.+?)\s*(?:[.:–—]|\s-\s|$)/i);
  if (chapter) {
    const number = numberOf(chapter[1]) ?? numberOf(chapter[1].toUpperCase());
    if (number) return found(number);
    // "Chapter 1 The Book", "CHAPTER XII Thinking", "Chapter One The Fall": the number, then a title
    const words = chapter[1].split(' ');
    const first = numberOf(words[0]) ?? numberOf(words[0].toUpperCase());
    if (first) return found(first);
    for (let count = words.length - 1; count > 0; count--) {
      const wordNumber = numberOfWords(words.slice(0, count).join(' '));
      if (wordNumber) return found(wordNumber);
    }
    return null;
  }

  // "12", "12. Title", "XII", "XII. Title", "Twelve", "Twenty-One" (a space after the dot: "L.A., Outta the Way" isn't 50)
  const numbered = text.match(/^([^.:]+?)(?:[.:](?:\s.*)?)?$/);
  const number = numbered ? numberOf(numbered[1]) : null;
  if (number) return found(number);

  // weak: "1 ANCHOR", "5 Guilt", "XII The Fall"
  const leading = text.match(/^(\d+|[IVXLC]+) \S/);
  return leading ? found(numberOf(leading[1]), true) : null;
}

/** The chapter number a table-of-contents title gives on its own, or null (a weak "1 Title" needs its neighbours) */
export function tocChapterNumber(title: string): number | null {
  const read = titleNumber(title);
  return read && !read.weak ? read.number : null;
}

/**
 * Every table-of-contents entry (any nesting level), in reading order, with its chapter number and run. Where numbered
 * entries nest under a numbered entry, one level is the chapters: under "I TITAN" (a part) the "1. A Shriek in the
 * Night" entries are; under "Chapter 1 The Descendant" (it says Chapter) its "1." / "2." entries are sections of it.
 */
export function tocSections(chapters: BookChapterItem[]): TocSection[] {
  const entries: {entry: BookChapterItem, read: TitleNumber | null}[] = [];
  const walk = (items: BookChapterItem[], inNumberedChapter: boolean) => {
    for (const item of items) {
      const children = item.children ?? [];
      const read = titleNumber(item.title);
      const hasNumberedChildren = children.some(child => titleNumber(child.title) !== null);
      const isPart = read !== null && !read.saysChapter && hasNumberedChildren;
      entries.push({entry: item, read: inNumberedChapter || isPart ? null : read});
      walk(children, inNumberedChapter || (read !== null && read.saysChapter && hasNumberedChildren));
    }
  };
  walk(chapters, false);

  // A weak "5 Guilt" is a chapter when the book also has a weak 4 or 6: a run of them, not one story's title
  const weakNumbers = new Set(entries.filter(({read}) => read?.weak).map(({read}) => read!.number));
  const chapterNumber = (r: TitleNumber | null) =>
    r && (!r.weak || weakNumbers.has(r.number - 1) || weakNumbers.has(r.number + 1)) ? r.number : null;

  const sections = entries.map(({entry, read}) => ({
    title: entry.title, file: entry.page, part: entry.part ?? '', chapterNumber: chapterNumber(read),
    run: -1, runTotal: 0,
  }));

  // A chapter number that doesn't go up starts a new run
  const runTotals: number[] = [];
  let previous = 0;
  for (const section of sections) {
    if (section.chapterNumber === null) continue;
    if (runTotals.length === 0 || section.chapterNumber <= previous) runTotals.push(0);
    section.run = runTotals.length - 1;
    runTotals[section.run] = Math.max(runTotals[section.run], section.chapterNumber);
    previous = section.chapterNumber;
  }

  // An entry that isn't a chapter belongs to the run of the next chapter (a Prologue leads into its book), or of the
  // last one when none follows (the Epilogue)
  let nextRun = -1;
  for (let i = sections.length - 1; i >= 0; i--) {
    if (sections[i].run >= 0) nextRun = sections[i].run;
    else sections[i].run = nextRun >= 0 ? nextRun : runTotals.length - 1;
  }
  for (const section of sections) section.runTotal = runTotals[section.run] ?? 0;
  return sections;
}
