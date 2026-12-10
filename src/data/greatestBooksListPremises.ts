import { NOVEL_SHORT_OVERVIEWS } from './novelShortOverviews.ts';
import { normalizeBookComparisonKey } from '../lib/bookComparisonKey.ts';

/**
 * Maps normalized `title||author` keys from Greatest Books lists to canonical
 * `NOVEL_SHORT_OVERVIEWS` IDs when title punctuation or wording differs from
 * the library slug.
 */
const GREATEST_BOOKS_OVERVIEW_ID_ALIASES: Record<string, string> = {
  'in search of lost time||marcel proust': 'lost-time',
  'odyssey||homer': 'the-odyssey',
  'brothers karamazov||fyodor dostoevsky': 'the-brothers-karamazov',
  'crime and punishment||fyodor dostoevsky': 'crime-punishment',
  'catcher in the rye||j d salinger': 'the-catcher-in-the-rye',
  'pride and prejudice||jane austen': 'pride-prejudice',
  'adventures of huckleberry finn||mark twain': 'huckleberry-finn',
  'alices adventures in wonderland||lewis carroll': 'alice-wonderland',
  'iliad||homer': 'the-iliad',
  'sound and the fury||william faulkner': 'the-sound-and-the-fury',
  'nineteen eighty four||george orwell': '1984',
  'grapes of wrath||john steinbeck': 'the-grapes-of-wrath',
  'trial||franz kafka': 'the-trial',
  'red and the black||stendhal': 'the-red-and-the-black',
  'stranger||albert camus': 'the-stranger',
  'aeneid||virgil': 'the-aeneid',
  'sun also rises||ernest hemingway': 'the-sun-also-rises',
  'magic mountain||thomas mann': 'the-magic-mountain',
  'portrait of the artist as a young man||james joyce': 'portrait-of-the-artist',
  'fairy tales||hans christian andersen': 'andersen-fairy-tales',
  'epic of gilgamesh||anonymous': 'gilgamesh',
  'book of job||anonymous': 'job',
  'le pere goriot||honore de balzac': 'pere-goriot',
  'decameron||giovanni boccaccio': 'the-decameron',
  'idiot||fyodor dostoevsky': 'the-idiot',
  'demons||fyodor dostoevsky': 'demons-dostoevsky',
  'tin drum||gunter grass': 'the-tin-drum',
  'tale of genji||murasaki shikibu': 'the-tale-of-genji',
  'passage to india||e m forster': 'a-passage-to-india',
  'good soldier||ford madox ford': 'the-good-soldier',
  'confessions of st augustine||augustine of hippo': 'confessions-augustine',
  'on the origin of species||charles darwin': 'origin-of-species',
  'essays||michel de montaigne': 'essays-montaigne',
  'prince||niccolo machiavelli': 'the-prince',
  'analects||confucius': 'the-analects',
  'castle||franz kafka': 'the-castle',
  'portrait of a lady||henry james': 'the-portrait-of-a-lady',
  'charterhouse of parma||stendhal': 'the-charterhouse-of-parma',
  'little prince||antoine de saint exupery': 'the-little-prince',
  'second sex||simone de beauvoir': 'the-second-sex',
  'gulag archipelago||aleksandr solzhenitsyn': 'the-gulag-archipelago',
  'diary of a young girl||anne frank': 'the-diary-of-a-young-girl',
  'handmaids tale||margaret atwood': 'the-handmaids-tale',
  'clockwork orange||anthony burgess': 'a-clockwork-orange',
  'remains of the day||kazuo ishiguro': 'the-remains-of-the-day',
  'age of innocence||edith wharton': 'the-age-of-innocence',
  'dispossessed||ursula k le guin': 'the-dispossessed',
  'jungle book||rudyard kipling': 'the-jungle-book',
  'unbearable lightness of being||milan kundera': 'the-unbearable-lightness-of-being',
  'war of the worlds||h g wells': 'the-war-of-the-worlds',
  'we||yevgeny zamyatin': 'we-zamyatin',
  'twenty thousand leagues under the seas||jules verne': 'twenty-thousand-leagues-under-the-sea',
  'strange case of dr jekyll and mr hyde||robert louis stevenson': 'jekyll-and-hyde',
  'secret history||donna tartt': 'the-secret-history',
  'oresteia||aeschylus': 'the-oresteia',
  'republic||plato': 'the-republic',
  'symposium||plato': 'symposium-plato',
  'histories||herodotus': 'the-histories',
  'ramayana||valmiki': 'the-ramayana',
  'history of the decline and fall of the roman empire||edward gibbon':
    'the-history-of-the-decline-and-fall-of-the-roman-empire',
  'brief history of time||stephen hawking': 'a-brief-history-of-time',
  'social contract||jean jacques rousseau': 'the-social-contract',
  'federalist papers||alexander hamilton james madison and john jay': 'the-federalist-papers',
  'narrative of the life of frederick douglass||frederick douglass':
    'narrative-frederick-douglass',
  'souls of black folk||w e b du bois': 'the-souls-of-black-folk',
  'night||elie wiesel': 'night-elie-wiesel',
  'selfish gene||richard dawkins': 'the-selfish-gene',
  'autobiography of malcolm x||malcolm x and alex haley': 'the-autobiography-of-malcolm-x',
  'i know why the caged bird sings||maya angelou': 'caged-bird-sings',
  'enquiry concerning human understanding||david hume':
    'an-enquiry-concerning-human-understanding',
  'theory of justice||john rawls': 'a-theory-of-justice',
  'dhammapada||anonymous': 'the-dhammapada',
  'enchiridion||epictetus': 'the-enchiridion',
  'varieties of religious experience||william james': 'the-varieties-of-religious-experience',
  'cherry orchard||anton chekhov': 'the-cherry-orchard',
  'savage detectives||roberto bolano': 'the-savage-detectives',
  'leopard||giuseppe tomasi di lampedusa': 'the-leopard',
};

/**
 * Hydrated dynamically on demand from S3 (`catalog-data/auxiliary-catalog.json.gz`).
 */
export const GREATEST_BOOKS_LIST_PREMISES: Record<string, string> = {};

let normalizedShortOverviewsCache: Map<string, string> | null = null;
let normalizedShortOverviewsCount = -1;

function getNormalizedShortOverviews(): Map<string, string> {
  const keys = Object.keys(NOVEL_SHORT_OVERVIEWS);
  if (!normalizedShortOverviewsCache || normalizedShortOverviewsCount !== keys.length) {
    const map = new Map<string, string>();
    for (const id of keys) {
      map.set(id.replace(/-/g, ' '), NOVEL_SHORT_OVERVIEWS[id]);
    }
    normalizedShortOverviewsCache = map;
    normalizedShortOverviewsCount = keys.length;
  }
  return normalizedShortOverviewsCache;
}

/**
 * Looks up a crisp high-concept premise for any book in the Greatest Books
 * lists, using explicit curated premises, alias mappings to library overviews,
 * and direct normalized-title lookups in NOVEL_SHORT_OVERVIEWS.
 */
export function lookupGreatestBooksListPremise(
  title: string,
  author: string,
): string | undefined {
  const normTitle = normalizeBookComparisonKey(title);
  const normAuthor = normalizeBookComparisonKey(author);
  if (!normTitle) return undefined;

  const pairKey = `${normTitle}||${normAuthor}`;

  const direct = GREATEST_BOOKS_LIST_PREMISES[pairKey];
  if (direct) return direct;

  const aliasId = GREATEST_BOOKS_OVERVIEW_ID_ALIASES[pairKey];
  if (aliasId && NOVEL_SHORT_OVERVIEWS[aliasId]) {
    return NOVEL_SHORT_OVERVIEWS[aliasId];
  }

  const normalizedShortOverviews = getNormalizedShortOverviews();
  const fromShort =
    normalizedShortOverviews.get(normTitle) ??
    normalizedShortOverviews.get(normTitle.replace(/^the /, '')) ??
    normalizedShortOverviews.get(`the ${normTitle}`);
  if (fromShort) return fromShort;

  return undefined;
}
