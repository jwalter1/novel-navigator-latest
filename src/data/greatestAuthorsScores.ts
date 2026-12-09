/**
 * Canonical "Greatest Authors of All Time" scores (0–100 scale) calibrated against
 * The Greatest Books condensed author rankings (https://thegreatestbooks.org/authors/view/condensed).
 *
 * The Greatest Books author algorithm aggregates individual book rankings across
 * hundreds of canonical lists, multi-work catalog depth, and classic longevity.
 * Key insertion order also defines the deterministic canonical tie-breaker when
 * two authors share the same integer score.
 */
export const GREATEST_AUTHORS_SCORES: Record<string, number> = {
  // 100–95: Apex World Literary Masters (Top Tier on thegreatestbooks.org/authors)
  'fyodor dostoevsky': 100,
  'charles dickens': 99,
  'leo tolstoy': 98,
  'william faulkner': 98,
  'william shakespeare': 98,
  'james joyce': 97,
  'virginia woolf': 97,
  'jane austen': 97,
  'ernest hemingway': 96,
  'franz kafka': 96,
  'henry james': 95,
  'joseph conrad': 95,
  'george orwell': 95,
  'homer': 95,

  // 94–90: Foundational Literary & Philosophical Giants
  'mark twain': 94,
  'gustave flaubert': 94,
  'victor hugo': 94,
  'herman melville': 94,
  'marcel proust': 94,
  'miguel de cervantes': 94,
  'george eliot': 93,
  'gabriel garcia marquez': 93,
  'vladimir nabokov': 93,
  'john steinbeck': 93,
  'toni morrison': 93,
  'thomas mann': 93,
  'plato': 93,
  'honore de balzac': 92,
  'thomas hardy': 92,
  'f scott fitzgerald': 92,
  'dante alighieri': 92,
  'aristotle': 92,
  'johann wolfgang von goethe': 92,
  'albert camus': 91,
  'anton chekhov': 91,
  'emile zola': 91,
  'd h lawrence': 91,
  'j r r tolkien': 91,
  'jorge luis borges': 91,
  'samuel beckett': 91,
  'kurt vonnegut': 90,
  'charlotte bronte': 90,
  'emily bronte': 90,
  'sophocles': 90,
  'e m forster': 90,
  'stendhal': 90,
  'friedrich nietzsche': 90,
  'charles darwin': 90,
  'michel de montaigne': 90,

  // 89–85: Major Canonical Authors & Thinkers
  'nathaniel hawthorne': 89,
  'edith wharton': 89,
  'ivan turgenev': 89,
  'nikolai gogol': 89,
  'alexandre dumas': 89,
  'geoffrey chaucer': 89,
  'virgil': 89,
  'voltaire': 89,
  'jonathan swift': 89,
  'mary shelley': 89,
  'oscar wilde': 89,
  'aldous huxley': 89,
  'thomas pynchon': 89,
  'italo calvino': 89,
  'salman rushdie': 89,
  'margaret atwood': 89,
  'hermann hesse': 88,
  'henrik ibsen': 88,
  'euripides': 88,
  'aeschylus': 88,
  'willa cather': 88,
  'james baldwin': 88,
  'cormac mccarthy': 88,
  'don delillo': 88,
  'kazuo ishiguro': 88,
  'evelyn waugh': 88,
  'robert louis stevenson': 88,
  'lewis carroll': 88,
  'h g wells': 88,
  'jules verne': 88,
  'john milton': 88,
  'immanuel kant': 88,
  'saint augustine': 88,
  'sigmund freud': 88,
  'karl marx': 88,
  'adam smith': 88,
  'niccolo machiavelli': 88,
  'william makepeace thackeray': 87,
  'laurence sterne': 87,
  'francois rabelais': 87,
  'giovanni boccaccio': 87,
  'murasaki shikibu': 87,
  'cao xueqin': 87,
  'wu cheng en': 87,
  'chinua achebe': 87,
  'mikhail bulgakov': 87,
  'aleksandr solzhenitsyn': 87,
  'boris pasternak': 87,
  'gunter grass': 87,
  'roberto bolano': 87,
  'umberto eco': 87,
  'milan kundera': 87,
  'ursula k le guin': 87,
  'philip k dick': 87,
  'ray bradbury': 87,
  'frank herbert': 87,
  'isaac asimov': 87,
  'arthur c clarke': 87,
  'rudyard kipling': 87,
  'jack london': 87,
  'henry david thoreau': 87,
  'jean jacques rousseau': 87,
  'thomas hobbes': 87,
  'john stuart mill': 87,
  'david hume': 87,
  'baruch spinoza': 87,
  'rene descartes': 87,
  'soren kierkegaard': 87,
  'alexis de tocqueville': 87,
  'hannah arendt': 87,
  'herodotus': 87,
  'thucydides': 87,
  'edward gibbon': 87,
  'laozi': 87,
  'confucius': 87,
  't s eliott': 86,
  't s eliot': 86,
  'walt whitman': 86,
  'j d salinger': 86,
  'harper lee': 86,
  'ralph ellison': 86,
  'joseph heller': 86,
  'zora neale hurston': 86,
  'richard wright': 86,
  'jack kerouac': 86,
  'truman capote': 86,
  'ian mcewan': 86,
  'octavia e butler': 86,
  'c s lewis': 86,
  'bram stoker': 86,
  'daphne du maurier': 86,
  'anthony burgess': 86,
  'william golding': 86,
  'robert musil': 86,
  'alfred doblin': 86,
  'ford madox ford': 86,
  'malcolm lowry': 86,
  'juan rulfo': 86,
  'primo levi': 86,
  'giuseppe tomasi di lampedusa': 86,
  'antoine de saint exupery': 86,
  'erich maria remarque': 86,
  'yevgeny zamyatin': 86,
  'stanislaw lem': 86,
  'simone de beauvoir': 86,
  'ludwig wittgenstein': 86,
  'martin heidegger': 86,
  'william james': 86,
  'max weber': 86,
  'carl gustav jung': 86,
  'seneca': 86,
  'epictetus': 86,
  'marcus aurelius': 86,
  'sun tzu': 86,
  'frederick douglass': 86,
  'w e b du bois': 86,
  'vyasa': 86,
  'valmiki': 86,
  'ferdowsi': 86,
  'john rawls': 85,
  'karl popper': 85,
  'thomas s kuhn': 85,
  'anne frank': 85,
  'elie wiesel': 85,
  'viktor e frankl': 85,
  'rachel carson': 85,
  'ken kesey': 85,
  'kate chopin': 85,
  'arthur koestler': 85,
  'douglas adams': 85,
  'william gibson': 85,
  'donna tartt': 85,
  'e b white': 85,
  'kenneth grahame': 85,
  'edmond rostand': 85,
  'kahlil gibran': 85,
  'thomas a kempis': 85,
  'vishnu sharma': 85,
  'gautama buddha': 85,
  'king david': 85,

  // 84–76: Acclaimed Modern Authors, Essayists, Scientists & Thinkers
  'daniel kahneman': 84,
  'richard dawkins': 84,
  'stephen hawking': 84,
  'carl sagan': 84,
  'jared diamond': 84,
  'douglas r hofstadter': 84,
  'f a hayek': 84,
  'ayn rand': 84,
  'malcolm x': 84,
  'alexander hamilton': 84,
  'erich fromm': 83,
  'robert m pirsig': 83,
  'yuval noah harari': 83,
  'joseph campbell': 83,
  'ernest becker': 83,
  'daniel c dennett': 82,
  'mihaly csikszentmihalyi': 82,
  'irvin d yalom': 82,
  'james d watson': 82,
  'michael lewis': 82,
  'tracy kidder': 82,
  'frederick p brooks jr': 81,
  'william strunk jr': 81,
  'bessel van der kolk': 81,
  'gabor mate': 80,
  'eckhart tolle': 80,
  'james clear': 80,
  'erich neumann': 79,
  'bernard suits': 79,
  'james p carse': 79,
  'terrence w deacon': 79,
  'richard w hamming': 79,
  'w timothy gallwey': 78,
  'katie hafner': 77,
  'kerry patterson': 77,
  'haruki murakami': 88,
  'stephen king': 85,
  'agatha christie': 86,
  'arthur conan doyle': 87,
  'edgar allan poe': 89,
  'h p lovecraft': 85,
  'j k rowling': 85,
  'roald dahl': 85,
  'neil gaiman': 83,
  'terry pratchett': 84,
  'ernest shackleford': 75,
  'philip roth': 89,
  'saul bellow': 89,
  'john updike': 87,
  'flannery oconnor': 89,
  'eudora welty': 86,
  'carson mccullers': 86,
  'j m coetzee': 88,
  'nadine gordimer': 86,
  'doris lessing': 87,
  'iris murdoch': 86,
  'graham greene': 89,
  'somerset maugham': 87,
  'w somerset maugham': 87,
  'joseph roth': 86,
  'stefan zweig': 86,
  'rainer maria rilke': 88,
  'bertolt brecht': 87,
  'emily dickinson': 90,
  'robert frost': 87,
  'w b yeats': 89,
  'william butler yeats': 89,
  'seamus heaney': 86,
  'pablo neruda': 88,
  'octavio paz': 86,
  'julio cortazar': 87,
  'mario vargas llosa': 87,
  'isabel allende': 84,
  'elena ferrante': 85,
  'alberto moravia': 84,
  'cesare pavese': 84,
  'andre gide': 87,
  'jean paul sartre': 88,
  'colette': 85,
  'marguerite duras': 85,
  'alexandre pushkin': 90,
  'alexander pushkin': 90,
  'mikhail lermontov': 86,
  'isaac babel': 86,
  'vasily grossman': 86,
  'yukio mishima': 87,
  'yasunari kawabata': 87,
  'kenzaburo oe': 85,
  'natsume soseki': 87,
  'osamu dazai': 85,
  'lu xun': 86,
  'rabindranath tagore': 87,
  'r k narayan': 85,
  'arundhati roy': 84,
  'chimamanda ngozi adichie': 83,
  'ngugi wa thiongo': 85,
  'naguib mahfouz': 87,
  'orhan pamuk': 85,
  'elias canetti': 86,
  'knut hamsun': 87,
  'august strindberg': 87,
  'karen blixen': 85,
  'isak dinesen': 85,
  'halldor laxness': 85,
  'jose saramago': 87,
  'fernando pessoa': 87,
  'machado de assis': 89,
  'clarice lispector': 87,
  'herman brock': 84,
  'hermann broch': 86,
  'heinrich boll': 85,
  'w g sebald': 87,
  'thomas bernhard': 86,
  'peter handke': 84,
  'patrick white': 85,
  'peter carey': 83,
  'alice munro': 88,
  'robertson davies': 84,
  'michael ondaatje': 84,
  'hilary mantel': 85,
  'zadie smith': 83,
  'julian barnes': 84,
  'martin amis': 84,
  'anthony trollope': 88,
  'wilkie collins': 86,
  'elizabeth gaskell': 86,
  'daniel defoe': 89,
  'henry fielding': 88,
  'samuel richardson': 86,
  'tobias smollett': 84,
  'john bunyan': 86,
  'christopher marlowe': 87,
  'ben jonson': 86,
  'john donne': 87,
  'william blake': 89,
  'william wordsworth': 88,
  'samuel taylor coleridge': 87,
  'john keats': 88,
  'percy bysshe shelley': 87,
  'lord byron': 87,
  'alfred lord tennyson': 86,
  'robert browning': 86,
  'ovid': 89,
  'horace': 87,
  'cicero': 87,
  'plutarch': 88,
  'tacitus': 87,
  'aristophanes': 88,
  'sappho': 87,
  'lucretius': 86,
  'moliere': 89,
  'jean racine': 87,
  'pierre corneille': 85,
  'blaise pascal': 88,
  'denis diderot': 86,
  'guy de maupassant': 88,
  'charles baudelaire': 89,
  'arthur rimbaud': 87,
  'paul verlaine': 85,
  'stephane mallarme': 85,
  'giacomo leopardi': 86,
  'petrarch': 87,
  'lope de vega': 86,
  'pedro calderon de la barca': 86,
  'federico garcia lorca': 87,
  'miguel de unamuno': 85,
  'johann christoph friedrich von schiller': 87,
  'friedrich schiller': 87,
  'heinrich von kleist': 86,
  'e t a hoffmann': 86,
  'theodor fontane': 85,
  'georg wilhelm friedrich hegel': 88,
  'arthur schopenhauer': 87,
  'john locke': 88,
  'montesquieu': 87,
  'francis bacon': 87,
  'erasmus': 87,
  'thomas aquinas': 88,
  'galileo galilei': 88,
  'isaac newton': 89,
  'albert einstein': 89,
  'john maynard keynes': 87,
  'winston churchill': 85,
  'benjamin franklin': 86,
  'ralph waldo emerson': 88,
  'louisa may alcott': 86,
  'harriet beecher stowe': 86,
  'stephen crane': 86,
  'theodore dreiser': 86,
  'sinclair lewis': 85,
  'sherwood anderson': 85,
  'john dos passos': 86,
  'eugene oneill': 87,
  'tennessee williams': 87,
  'arthur miller': 87,
  'edward albee': 84,
  'august wilson': 85,
  'sylvia plath': 87,
  'joan didion': 86,
  'raymond carver': 86,
  'raymond chandler': 86,
  'dashiell hammett': 85,
  'patricia highsmith': 85,
  'john le carre': 86,
  'richard yates': 85,
  'john cheever': 86,
  'bernard malamud': 85,
  'isaac bashevis singer': 86,
  'david foster wallace': 87,
  'george saunders': 83,
  'colson whitehead': 83,
  'richard powers': 83,
  'barbara kingsolver': 83,
  'marilynne robinson': 86,
  'louise erdrich': 85,
  'joyce carol oates': 85,
  'annie proulx': 83,
  'shirley jackson': 86,
  'madeleine lengle': 83,
  'lois lowry': 83,
  'philip pullman': 84,
  'suzanne collins': 81,
  'khaled hosseini': 82,
  'paulo coelho': 82,
  'carlos ruiz zafon': 82,
  'stieg larsson': 82,
  'henry adams': 86,
  'henri bergson': 85,
  'frederic l paxson': 78,
  'bertrand russell': 88,
  'margaret mitchell': 83,
};

export const GREATEST_AUTHORS_RANK_ORDER: Record<string, number> = Object.fromEntries(
  Object.keys(GREATEST_AUTHORS_SCORES).map((key, index) => [key, index]),
);

function normalizeAuthorScoreKey(raw: string): string {
  return raw
    .replace(/\s*\([^)]*\)/g, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’`.]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export interface GreatestAuthorLookupResult {
  score: number | null;
  rank: number;
}

/**
 * Resolves a Greatest Books Author score + canonical tie-break rank for an author name.
 * Handles diacritics, initials, parentheticals, and co-author strings cleanly.
 */
export function lookupGreatestAuthorEntry(
  authorName: string,
): GreatestAuthorLookupResult {
  if (!authorName || typeof authorName !== 'string') {
    return { score: null, rank: Number.MAX_SAFE_INTEGER };
  }

  const fullKey = normalizeAuthorScoreKey(authorName);
  if (fullKey && Object.prototype.hasOwnProperty.call(GREATEST_AUTHORS_SCORES, fullKey)) {
    return {
      score: GREATEST_AUTHORS_SCORES[fullKey],
      rank: GREATEST_AUTHORS_RANK_ORDER[fullKey] ?? Number.MAX_SAFE_INTEGER,
    };
  }

  // Try matching individual co-authors (e.g. "Alexander Hamilton, James Madison & John Jay")
  const segments = authorName
    .replace(/\s*\([^)]*\)/g, '')
    .split(/\s*(?:&|,|;|\band\b)\s*/i)
    .map((s) => normalizeAuthorScoreKey(s))
    .filter(Boolean);

  let best: GreatestAuthorLookupResult = {
    score: null,
    rank: Number.MAX_SAFE_INTEGER,
  };

  for (const seg of segments) {
    if (Object.prototype.hasOwnProperty.call(GREATEST_AUTHORS_SCORES, seg)) {
      const score = GREATEST_AUTHORS_SCORES[seg];
      const rank = GREATEST_AUTHORS_RANK_ORDER[seg] ?? Number.MAX_SAFE_INTEGER;
      if (
        best.score === null ||
        score > best.score ||
        (score === best.score && rank < best.rank)
      ) {
        best = { score, rank };
      }
    }
  }

  return best;
}

export function getGreatestAuthorScore(authorName: string): number | null {
  return lookupGreatestAuthorEntry(authorName).score;
}

/**
 * Compares two authors by Greatest Books Author Score (highest first),
 * then canonical rank order, then alphabetical name.
 */
export function compareAuthorsByGreatestScore(
  authorA: string,
  authorB: string,
  direction: 'desc' | 'asc' = 'desc',
): number {
  const a = lookupGreatestAuthorEntry(authorA);
  const b = lookupGreatestAuthorEntry(authorB);

  // Unranked authors always sink to the bottom regardless of asc/desc
  if (a.score !== null && b.score === null) return -1;
  if (a.score === null && b.score !== null) return 1;

  if (a.score !== null && b.score !== null) {
    if (a.score !== b.score) {
      return direction === 'desc' ? b.score - a.score : a.score - b.score;
    }
    if (a.rank !== b.rank) {
      return direction === 'desc' ? a.rank - b.rank : b.rank - a.rank;
    }
  }

  return authorA.localeCompare(authorB, undefined, { sensitivity: 'base' });
}
