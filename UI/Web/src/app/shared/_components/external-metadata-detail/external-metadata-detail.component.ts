import {ChangeDetectionStrategy, Component, computed, input} from '@angular/core';
import {TranslocoDirective} from "@jsverse/transloco";
import {IHasMetadataIds} from "../../../_models/common/i-has-metadata-ids";
import {HAS_METADATA_DEFAULTS} from "../edit-external-metadata-form/edit-external-metadata-form.component";
import {LabelCardComponent} from "../../../_single-module/label-card/label-card.component";

const URLS = {
  aniListId: 'https://anilist.co/manga/{id}/',
  malId: 'https://myanimelist.net/manga/{id}/',
  mangaBakaId: 'https://mangabaka.org/{id}',
  hardcoverId: 'https://hardcover.app/id/series/{id}',
  comicVineId: null,
  metronId: null,
  cbrId: null,
}

const INDIVIDUAL_URLS = {
  ...URLS,
  hardcoverId: 'https://hardcover.app/id/book/{id}',
}

/**
 * How to show each scheme of a book's identifier list ("amazon:B005LDTPOS,goodreads:132299490"): its label, and the
 * link built from the id when shown. Only ids are stored, so a new provider or a changed URL is one line here.
 * A scheme missing from this table still shows, labelled with the scheme itself and without a link.
 */
const IDENTIFIER_SCHEMES: Record<string, {label: string, url: string | null}> = {
  amazon: {label: 'Amazon', url: 'https://www.amazon.com/dp/{id}'},
  'mobi-asin': {label: 'Amazon', url: 'https://www.amazon.com/dp/{id}'},
  asin: {label: 'Amazon', url: 'https://www.amazon.com/dp/{id}'},
  amazon_uk: {label: 'Amazon UK', url: 'https://www.amazon.co.uk/dp/{id}'},
  goodreads: {label: 'Goodreads', url: 'https://www.goodreads.com/book/show/{id}'},
  google: {label: 'Google Books', url: 'https://books.google.com/books?id={id}'},
  barnesnoble: {label: 'Barnes & Noble', url: 'https://www.barnesandnoble.com/{id}'},
  oclc: {label: 'WorldCat', url: 'https://search.worldcat.org/title/{id}'},
  lccn: {label: 'LCCN', url: 'https://lccn.loc.gov/{id}'},
  issn: {label: 'ISSN', url: 'https://portal.issn.org/resource/ISSN/{id}'},
  upc: {label: 'UPC', url: null},
};

@Component({
  selector: 'app-external-metadata-detail',
  imports: [
    TranslocoDirective,
    LabelCardComponent
  ],
  templateUrl: './external-metadata-detail.component.html',
  styleUrl: './external-metadata-detail.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ExternalMetadataDetailComponent {

  entity = input.required<IHasMetadataIds>();
  /** Extra id to show in this section for details-tab */
  isbn = input<string | null>(null);
  /** A book's other ids as a "scheme:id,scheme:id" list (Chapter.identifiers); each becomes a card */
  identifiers = input<string | null>(null);

  identifierCards = computed(() => (this.identifiers() ?? '')
    .split(',')
    .map(pair => {
      const colon = pair.indexOf(':');
      return {scheme: pair.slice(0, colon), id: pair.slice(colon + 1)};
    })
    .filter(pair => pair.scheme.length > 0 && pair.id.length > 0)
    .map(({scheme, id}) => {
      const known = IDENTIFIER_SCHEMES[scheme];
      return {
        key: `${scheme}:${id}`,
        label: known?.label ?? scheme,
        value: id,
        linkUrl: known?.url ? known.url.replace('{id}', id) : undefined,
      };
    }));

  /**
   * Assume ids link to individual works instead of series where applicable
   */
  individualWork = input<boolean>(false);

  /** The provider ids this entity has; an unset provider shows no card (a novel has no Comic Vine id) */
  metadata = computed(() => {
    const e = this.entity();
    const urls = this.individualWork() ? INDIVIDUAL_URLS : URLS;

    return (Object.keys(HAS_METADATA_DEFAULTS) as (keyof IHasMetadataIds)[])
      .map(key => {
        const rawValue = e[key];
        const value = rawValue === 0 || rawValue == null ? null : rawValue;

        const urlTemplate = urls[key];
        const linkUrl = urlTemplate && value != null ? urlTemplate.replace('{id}', String(value)) : null;

        return { key, value, linkUrl };
      })
      .filter(item => item.value != null);
  });

  /** Nothing at all to show: one "Not set" instead of an empty section */
  isEmpty = computed(() => this.metadata().length === 0 && !this.isbn() && this.identifierCards().length === 0);
}
