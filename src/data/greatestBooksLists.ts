import { NovelMetadata } from '../types';
import { lookupGreatestBooksEntry } from './greatestBooksScores';
import { lookupGreatestBooksListPremise } from './greatestBooksListPremises';
import {
  cleanImportQueueNote,
  getQuickBookOverview,
  isMeaningfulImportQueueNote,
} from './novelShortOverviews';
import {
  findDuplicateQueueItem,
  findMatchingLibraryNovel,
  ImportQueueItem,
  normalizeBookComparisonKey,
} from '../services/importQueueService';

export type GreatestBooksListCategory =
  | 'all-time'
  | 'awards'
  | 'genre-era'
  | 'nonfiction'
  | 'world';

export const GREATEST_BOOKS_LIST_CATEGORY_LABELS: Record<
  GreatestBooksListCategory,
  string
> = {
  'all-time': 'All-Time Canon',
  awards: 'Awards & Prizes',
  'genre-era': 'Genre & Era',
  nonfiction: 'Nonfiction & Ideas',
  world: 'World & Regional',
};

export interface GreatestBookListEntry {
  rank: number;
  title: string;
  author: string;
  year?: string;
  genre?: string;
  notes?: string;
}

export interface GreatestBooksListDefinition {
  id: string;
  name: string;
  curator: string;
  category: GreatestBooksListCategory;
  description: string;
  books: GreatestBookListEntry[];
}

export type ListBookStatus = 'imported' | 'queued' | 'not_imported';

export interface UnifiedListBook {
  key: string;
  rank: number;
  title: string;
  author: string;
  year?: string;
  genre?: string;
  notes?: string;
  listNote?: string;
  status: ListBookStatus;
  greatestBooksScore: number | null;
  matchedNovel?: NovelMetadata | null;
  matchedQueueItem?: ImportQueueItem | null;
}

export interface GreatestBooksListDirectoryEntry {
  list: GreatestBooksListDefinition;
  totalCount: number;
  importedCount: number;
  queuedCount: number;
  notImportedCount: number;
  completionPercent: number;
}

type CompactBookTuple = [
  title: string,
  author: string,
  year: string,
  genre: string,
  notes?: string,
];

function buildRankedBooks(rows: CompactBookTuple[]): GreatestBookListEntry[] {
  return rows.map(([title, author, year, genre, notes], index) => ({
    rank: index + 1,
    title,
    author,
    year,
    genre,
    ...(notes ? { notes } : {}),
  }));
}

export const GREATEST_BOOKS_LISTS: GreatestBooksListDefinition[] = [
  // =========================================================================
  // ALL-TIME CANON
  // =========================================================================
  {
    id: 'the-greatest-books-all-time',
    name: 'The Greatest Books of All Time',
    curator: 'thegreatestbooks.org Meta-Ranking',
    category: 'all-time',
    description:
      'Consensus top 50 works of fiction aggregated across more than 130 international literary rankings.',
    books: buildRankedBooks([
      ['In Search of Lost Time', 'Marcel Proust', '1913', 'Modernist Fiction'],
      ['Ulysses', 'James Joyce', '1922', 'Modernist Fiction'],
      ['Don Quixote', 'Miguel de Cervantes', '1605', 'Satire'],
      ['One Hundred Years of Solitude', 'Gabriel García Márquez', '1967', 'Magical Realism'],
      ['The Great Gatsby', 'F. Scott Fitzgerald', '1925', 'Literary Fiction'],
      ['Moby-Dick', 'Herman Melville', '1851', 'Adventure'],
      ['War and Peace', 'Leo Tolstoy', '1869', 'Historical Fiction'],
      ['Hamlet', 'William Shakespeare', '1603', 'Tragedy'],
      ['The Odyssey', 'Homer', 'c. 700 BCE', 'Epic'],
      ['Madame Bovary', 'Gustave Flaubert', '1856', 'Literary Fiction'],
      ['The Divine Comedy', 'Dante Alighieri', '1320', 'Epic Poetry'],
      ['Lolita', 'Vladimir Nabokov', '1955', 'Literary Fiction'],
      ['The Brothers Karamazov', 'Fyodor Dostoevsky', '1880', 'Philosophical Fiction'],
      ['Crime and Punishment', 'Fyodor Dostoevsky', '1866', 'Psychological Fiction'],
      ['Wuthering Heights', 'Emily Brontë', '1847', 'Gothic'],
      ['The Catcher in the Rye', 'J. D. Salinger', '1951', 'Coming-of-Age'],
      ['Pride and Prejudice', 'Jane Austen', '1813', 'Romance'],
      ['Adventures of Huckleberry Finn', 'Mark Twain', '1884', 'Adventure'],
      ['Anna Karenina', 'Leo Tolstoy', '1878', 'Literary Fiction'],
      ['Alice’s Adventures in Wonderland', 'Lewis Carroll', '1865', 'Fantasy'],
      ['The Iliad', 'Homer', 'c. 750 BCE', 'Epic'],
      ['To the Lighthouse', 'Virginia Woolf', '1927', 'Modernist Fiction'],
      ['Catch-22', 'Joseph Heller', '1961', 'Satire'],
      ['Heart of Darkness', 'Joseph Conrad', '1899', 'Literary Fiction'],
      ['The Sound and the Fury', 'William Faulkner', '1929', 'Modernist Fiction'],
      ['Nineteen Eighty-Four', 'George Orwell', '1949', 'Dystopian'],
      ['Great Expectations', 'Charles Dickens', '1861', 'Coming-of-Age'],
      ['One Thousand and One Nights', 'Various', 'c. 800', 'Folklore'],
      ['The Grapes of Wrath', 'John Steinbeck', '1939', 'Historical Fiction'],
      ['Absalom, Absalom!', 'William Faulkner', '1936', 'Southern Gothic'],
      ['Invisible Man', 'Ralph Ellison', '1952', 'Literary Fiction'],
      ['To Kill a Mockingbird', 'Harper Lee', '1960', 'Literary Fiction'],
      ['The Trial', 'Franz Kafka', '1925', 'Absurdist Fiction'],
      ['The Red and the Black', 'Stendhal', '1830', 'Historical Fiction'],
      ['Middlemarch', 'George Eliot', '1871', 'Literary Fiction'],
      ['Gulliver’s Travels', 'Jonathan Swift', '1726', 'Satire'],
      ['Beloved', 'Toni Morrison', '1987', 'Historical Fiction'],
      ['Mrs. Dalloway', 'Virginia Woolf', '1925', 'Modernist Fiction'],
      ['The Stories of Anton Chekhov', 'Anton Chekhov', '1886', 'Short Stories'],
      ['The Stranger', 'Albert Camus', '1942', 'Philosophical Fiction'],
      ['Jane Eyre', 'Charlotte Brontë', '1847', 'Gothic'],
      ['The Aeneid', 'Virgil', '19 BCE', 'Epic'],
      ['Collected Fictions', 'Jorge Luis Borges', '1944', 'Short Stories'],
      ['The Sun Also Rises', 'Ernest Hemingway', '1926', 'Modernist Fiction'],
      ['David Copperfield', 'Charles Dickens', '1850', 'Coming-of-Age'],
      ['Tristram Shandy', 'Laurence Sterne', '1759', 'Satire'],
      ['Leaves of Grass', 'Walt Whitman', '1855', 'Poetry'],
      ['The Magic Mountain', 'Thomas Mann', '1924', 'Philosophical Fiction'],
      ['A Portrait of the Artist as a Young Man', 'James Joyce', '1916', 'Modernist Fiction'],
      ['Midnight’s Children', 'Salman Rushdie', '1981', 'Magical Realism'],
    ]),
  },
  {
    id: 'norwegian-book-club-world-library',
    name: 'Norwegian Book Club: World Library',
    curator: '100 Authors from 54 Countries (2002)',
    category: 'all-time',
    description:
      'Selected by 100 renowned international writers to represent the most enduring works of world literature.',
    books: buildRankedBooks([
      ['Don Quixote', 'Miguel de Cervantes', '1605', 'Satire', 'Named the single greatest book of all time by the panel.'],
      ['Things Fall Apart', 'Chinua Achebe', '1958', 'Historical Fiction'],
      ['Fairy Tales', 'Hans Christian Andersen', '1835', 'Folklore'],
      ['The Divine Comedy', 'Dante Alighieri', '1320', 'Epic Poetry'],
      ['The Epic of Gilgamesh', 'Anonymous', 'c. 2100 BCE', 'Epic'],
      ['The Book of Job', 'Anonymous', 'c. 500 BCE', 'Sacred Text'],
      ['One Thousand and One Nights', 'Various', 'c. 800', 'Folklore'],
      ['Njál’s Saga', 'Anonymous', 'c. 1280', 'Saga'],
      ['Pride and Prejudice', 'Jane Austen', '1813', 'Romance'],
      ['Le Père Goriot', 'Honoré de Balzac', '1835', 'Literary Fiction'],
      ['Molloy', 'Samuel Beckett', '1951', 'Modernist Fiction'],
      ['The Decameron', 'Giovanni Boccaccio', '1353', 'Literary Fiction'],
      ['Ficciones', 'Jorge Luis Borges', '1944', 'Short Stories'],
      ['Wuthering Heights', 'Emily Brontë', '1847', 'Gothic'],
      ['The Stranger', 'Albert Camus', '1942', 'Philosophical Fiction'],
      ['Journey to the End of the Night', 'Louis-Ferdinand Céline', '1932', 'Modernist Fiction'],
      ['The Canterbury Tales', 'Geoffrey Chaucer', '1400', 'Poetry'],
      ['Nostromo', 'Joseph Conrad', '1904', 'Literary Fiction'],
      ['Great Expectations', 'Charles Dickens', '1861', 'Coming-of-Age'],
      ['Jacques the Fatalist', 'Denis Diderot', '1796', 'Philosophical Fiction'],
      ['Berlin Alexanderplatz', 'Alfred Döblin', '1929', 'Modernist Fiction'],
      ['Crime and Punishment', 'Fyodor Dostoevsky', '1866', 'Psychological Fiction'],
      ['The Idiot', 'Fyodor Dostoevsky', '1869', 'Philosophical Fiction'],
      ['Demons', 'Fyodor Dostoevsky', '1872', 'Political Fiction'],
      ['The Brothers Karamazov', 'Fyodor Dostoevsky', '1880', 'Philosophical Fiction'],
      ['Middlemarch', 'George Eliot', '1871', 'Literary Fiction'],
      ['Invisible Man', 'Ralph Ellison', '1952', 'Literary Fiction'],
      ['Medea', 'Euripides', '431 BCE', 'Tragedy'],
      ['Absalom, Absalom!', 'William Faulkner', '1936', 'Southern Gothic'],
      ['The Sound and the Fury', 'William Faulkner', '1929', 'Modernist Fiction'],
      ['Madame Bovary', 'Gustave Flaubert', '1856', 'Literary Fiction'],
      ['Sentimental Education', 'Gustave Flaubert', '1869', 'Literary Fiction'],
      ['One Hundred Years of Solitude', 'Gabriel García Márquez', '1967', 'Magical Realism'],
      ['Love in the Time of Cholera', 'Gabriel García Márquez', '1985', 'Romance'],
      ['Faust', 'Johann Wolfgang von Goethe', '1808', 'Tragedy'],
      ['Dead Souls', 'Nikolai Gogol', '1842', 'Satire'],
      ['The Tin Drum', 'Günter Grass', '1959', 'Historical Fiction'],
      ['Hunger', 'Knut Hamsun', '1890', 'Psychological Fiction'],
      ['The Old Man and the Sea', 'Ernest Hemingway', '1952', 'Literary Fiction'],
      ['The Tale of Genji', 'Murasaki Shikibu', 'c. 1008', 'Historical Fiction'],
    ]),
  },
  {
    id: 'modern-library-100-best-novels',
    name: 'Modern Library 100 Best Novels',
    curator: 'Modern Library Editorial Board (1998)',
    category: 'all-time',
    description:
      'The influential editorial ranking of the finest English-language novels of the 20th century.',
    books: buildRankedBooks([
      ['Ulysses', 'James Joyce', '1922', 'Modernist Fiction'],
      ['The Great Gatsby', 'F. Scott Fitzgerald', '1925', 'Literary Fiction'],
      ['A Portrait of the Artist as a Young Man', 'James Joyce', '1916', 'Modernist Fiction'],
      ['Lolita', 'Vladimir Nabokov', '1955', 'Literary Fiction'],
      ['Brave New World', 'Aldous Huxley', '1932', 'Dystopian'],
      ['The Sound and the Fury', 'William Faulkner', '1929', 'Modernist Fiction'],
      ['Catch-22', 'Joseph Heller', '1961', 'Satire'],
      ['Darkness at Noon', 'Arthur Koestler', '1940', 'Political Fiction'],
      ['Sons and Lovers', 'D. H. Lawrence', '1913', 'Literary Fiction'],
      ['The Grapes of Wrath', 'John Steinbeck', '1939', 'Historical Fiction'],
      ['Under the Volcano', 'Malcolm Lowry', '1947', 'Modernist Fiction'],
      ['The Way of All Flesh', 'Samuel Butler', '1903', 'Satire'],
      ['Nineteen Eighty-Four', 'George Orwell', '1949', 'Dystopian'],
      ['I, Claudius', 'Robert Graves', '1934', 'Historical Fiction'],
      ['To the Lighthouse', 'Virginia Woolf', '1927', 'Modernist Fiction'],
      ['An American Tragedy', 'Theodore Dreiser', '1925', 'Tragedy'],
      ['The Heart Is a Lonely Hunter', 'Carson McCullers', '1940', 'Southern Gothic'],
      ['Slaughterhouse-Five', 'Kurt Vonnegut', '1969', 'Science Fiction'],
      ['Invisible Man', 'Ralph Ellison', '1952', 'Literary Fiction'],
      ['Native Son', 'Richard Wright', '1940', 'Literary Fiction'],
      ['Henderson the Rain King', 'Saul Bellow', '1959', 'Literary Fiction'],
      ['Appointment in Samarra', 'John O’Hara', '1934', 'Literary Fiction'],
      ['U.S.A. Trilogy', 'John Dos Passos', '1938', 'Historical Fiction'],
      ['Winesburg, Ohio', 'Sherwood Anderson', '1919', 'Short Stories'],
      ['A Passage to India', 'E. M. Forster', '1924', 'Literary Fiction'],
      ['The Wings of the Dove', 'Henry James', '1902', 'Literary Fiction'],
      ['The Ambassadors', 'Henry James', '1903', 'Literary Fiction'],
      ['Tender Is the Night', 'F. Scott Fitzgerald', '1934', 'Literary Fiction'],
      ['Studs Lonigan', 'James T. Farrell', '1935', 'Literary Fiction'],
      ['The Good Soldier', 'Ford Madox Ford', '1915', 'Modernist Fiction'],
      ['Animal Farm', 'George Orwell', '1945', 'Satire'],
      ['The Golden Bowl', 'Henry James', '1904', 'Literary Fiction'],
      ['Sister Carrie', 'Theodore Dreiser', '1900', 'Literary Fiction'],
      ['A Handful of Dust', 'Evelyn Waugh', '1934', 'Satire'],
      ['As I Lay Dying', 'William Faulkner', '1930', 'Southern Gothic'],
      ['All the King’s Men', 'Robert Penn Warren', '1946', 'Political Fiction'],
      ['The Bridge of San Luis Rey', 'Thornton Wilder', '1927', 'Historical Fiction'],
      ['Howards End', 'E. M. Forster', '1910', 'Literary Fiction'],
      ['Go Tell It on the Mountain', 'James Baldwin', '1953', 'Coming-of-Age'],
      ['The Heart of the Matter', 'Graham Greene', '1948', 'Literary Fiction'],
    ]),
  },
  {
    id: 'harvard-classics',
    name: 'The Harvard Classics (Five-Foot Shelf)',
    curator: 'Charles W. Eliot, Harvard University',
    category: 'all-time',
    description:
      'Core literary, philosophical, scientific, and historical works curated as a complete liberal education.',
    books: buildRankedBooks([
      ['The Autobiography of Benjamin Franklin', 'Benjamin Franklin', '1791', 'Biography'],
      ['The Apology, Phaedo and Crito', 'Plato', 'c. 399 BCE', 'Philosophy'],
      ['The Golden Sayings of Epictetus', 'Epictetus', 'c. 125', 'Philosophy'],
      ['Meditations', 'Marcus Aurelius', 'c. 180', 'Philosophy'],
      ['Essays', 'Francis Bacon', '1597', 'Philosophy'],
      ['The Confessions of St. Augustine', 'Augustine of Hippo', '400', 'Philosophy'],
      ['The Imitation of Christ', 'Thomas à Kempis', '1418', 'Philosophy'],
      ['Nine Greek Dramas (Oresteia, Oedipus, Antigone)', 'Aeschylus & Sophocles', 'c. 458 BCE', 'Tragedy'],
      ['The Wealth of Nations', 'Adam Smith', '1776', 'Economics'],
      ['On the Origin of Species', 'Charles Darwin', '1859', 'Science'],
      ['Plutarch’s Lives', 'Plutarch', 'c. 100', 'Biography'],
      ['The Aeneid', 'Virgil', '19 BCE', 'Epic'],
      ['Don Quixote', 'Miguel de Cervantes', '1605', 'Satire'],
      ['The Pilgrim’s Progress', 'John Bunyan', '1678', 'Allegory'],
      ['The Divine Comedy', 'Dante Alighieri', '1320', 'Epic Poetry'],
      ['The Odyssey', 'Homer', 'c. 700 BCE', 'Epic'],
      ['I Promessi Sposi (The Betrothed)', 'Alessandro Manzoni', '1827', 'Historical Fiction'],
      ['The Voyage of the Beagle', 'Charles Darwin', '1839', 'Science'],
      ['Essays', 'Michel de Montaigne', '1580', 'Philosophy'],
      ['The Prince', 'Niccolò Machiavelli', '1532', 'Political Philosophy'],
      ['Utopia', 'Thomas More', '1516', 'Political Philosophy'],
      ['Two Years Before the Mast', 'Richard Henry Dana Jr.', '1840', 'Memoir'],
      ['The Compleat Angler', 'Izaak Walton', '1653', 'Nonfiction'],
      ['Faust', 'Johann Wolfgang von Goethe', '1808', 'Tragedy'],
      ['The Autobiography of Benvenuto Cellini', 'Benvenuto Cellini', '1563', 'Biography'],
      ['Discourse on Method', 'René Descartes', '1637', 'Philosophy'],
      ['On Liberty', 'John Stuart Mill', '1859', 'Philosophy'],
      ['The Analects', 'Confucius', 'c. 475 BCE', 'Philosophy'],
      ['Bhagavad Gita', 'Vyasa', 'c. 200 BCE', 'Sacred Text'],
      ['Paradise Lost', 'John Milton', '1667', 'Epic Poetry'],
    ]),
  },
  {
    id: 'harold-bloom-western-canon',
    name: 'Harold Bloom’s The Western Canon',
    curator: 'Harold Bloom (1994)',
    category: 'all-time',
    description:
      'Central pillars of the Western literary tradition from Shakespeare and Dante to Joyce and Beckett.',
    books: buildRankedBooks([
      ['Hamlet', 'William Shakespeare', '1603', 'Tragedy'],
      ['King Lear', 'William Shakespeare', '1606', 'Tragedy'],
      ['Macbeth', 'William Shakespeare', '1606', 'Tragedy'],
      ['The Divine Comedy', 'Dante Alighieri', '1320', 'Epic Poetry'],
      ['The Canterbury Tales', 'Geoffrey Chaucer', '1400', 'Poetry'],
      ['Don Quixote', 'Miguel de Cervantes', '1605', 'Satire'],
      ['Essays', 'Michel de Montaigne', '1580', 'Philosophy'],
      ['The Misanthrope', 'Molière', '1666', 'Comedy'],
      ['Paradise Lost', 'John Milton', '1667', 'Epic Poetry'],
      ['Faust', 'Johann Wolfgang von Goethe', '1808', 'Tragedy'],
      ['Lyrical Ballads', 'William Wordsworth', '1798', 'Poetry'],
      ['Emma', 'Jane Austen', '1815', 'Romance'],
      ['Leaves of Grass', 'Walt Whitman', '1855', 'Poetry'],
      ['The Poems of Emily Dickinson', 'Emily Dickinson', '1890', 'Poetry'],
      ['Bleak House', 'Charles Dickens', '1853', 'Literary Fiction'],
      ['Middlemarch', 'George Eliot', '1871', 'Literary Fiction'],
      ['War and Peace', 'Leo Tolstoy', '1869', 'Historical Fiction'],
      ['Peer Gynt', 'Henrik Ibsen', '1867', 'Drama'],
      ['The Interpretation of Dreams', 'Sigmund Freud', '1899', 'Psychology'],
      ['In Search of Lost Time', 'Marcel Proust', '1913', 'Modernist Fiction'],
      ['Ulysses', 'James Joyce', '1922', 'Modernist Fiction'],
      ['Orlando', 'Virginia Woolf', '1928', 'Modernist Fiction'],
      ['The Castle', 'Franz Kafka', '1926', 'Absurdist Fiction'],
      ['Ficciones', 'Jorge Luis Borges', '1944', 'Short Stories'],
      ['Canto General', 'Pablo Neruda', '1950', 'Poetry'],
      ['The Book of Disquiet', 'Fernando Pessoa', '1982', 'Modernist Fiction'],
      ['Waiting for Godot', 'Samuel Beckett', '1953', 'Drama'],
      ['Moby-Dick', 'Herman Melville', '1851', 'Adventure'],
      ['The Scarlet Letter', 'Nathaniel Hawthorne', '1850', 'Historical Fiction'],
      ['The Portrait of a Lady', 'Henry James', '1881', 'Literary Fiction'],
      ['Madame Bovary', 'Gustave Flaubert', '1856', 'Literary Fiction'],
      ['The Brothers Karamazov', 'Fyodor Dostoevsky', '1880', 'Philosophical Fiction'],
      ['The Charterhouse of Parma', 'Stendhal', '1839', 'Historical Fiction'],
      ['The Metamorphoses', 'Ovid', '8 CE', 'Mythology'],
      ['Gargantua and Pantagruel', 'François Rabelais', '1532', 'Satire'],
    ]),
  },
  {
    id: 'le-monde-100-books-century',
    name: 'Le Monde’s 100 Books of the Century',
    curator: 'Le Monde & Fnac Readers Poll (1999)',
    category: 'all-time',
    description:
      'Top 30 defining 20th-century books selected by French readers and literary critics.',
    books: buildRankedBooks([
      ['The Stranger', 'Albert Camus', '1942', 'Philosophical Fiction'],
      ['In Search of Lost Time', 'Marcel Proust', '1913', 'Modernist Fiction'],
      ['The Trial', 'Franz Kafka', '1925', 'Absurdist Fiction'],
      ['The Little Prince', 'Antoine de Saint-Exupéry', '1943', 'Fable'],
      ['Man’s Fate', 'André Malraux', '1933', 'Historical Fiction'],
      ['Journey to the End of the Night', 'Louis-Ferdinand Céline', '1932', 'Modernist Fiction'],
      ['The Grapes of Wrath', 'John Steinbeck', '1939', 'Historical Fiction'],
      ['For Whom the Bell Tolls', 'Ernest Hemingway', '1940', 'Historical Fiction'],
      ['Le Grand Meaulnes', 'Alain-Fournier', '1913', 'Coming-of-Age'],
      ['Froth on the Daydream', 'Boris Vian', '1947', 'Surrealist Fiction'],
      ['The Second Sex', 'Simone de Beauvoir', '1949', 'Philosophy'],
      ['Waiting for Godot', 'Samuel Beckett', '1953', 'Drama'],
      ['Being and Nothingness', 'Jean-Paul Sartre', '1943', 'Philosophy'],
      ['The Name of the Rose', 'Umberto Eco', '1980', 'Historical Mystery'],
      ['The Gulag Archipelago', 'Aleksandr Solzhenitsyn', '1973', 'History'],
      ['Paroles', 'Jacques Prévert', '1946', 'Poetry'],
      ['Alcools', 'Guillaume Apollinaire', '1913', 'Poetry'],
      ['The Diary of a Young Girl', 'Anne Frank', '1947', 'Memoir'],
      ['Tristes Tropiques', 'Claude Lévi-Strauss', '1955', 'Anthropology'],
      ['Brave New World', 'Aldous Huxley', '1932', 'Dystopian'],
      ['Nineteen Eighty-Four', 'George Orwell', '1949', 'Dystopian'],
      ['The Counterfeiters', 'André Gide', '1925', 'Modernist Fiction'],
      ['The Horseman on the Roof', 'Jean Giono', '1951', 'Historical Fiction'],
      ['Belle du Seigneur', 'Albert Cohen', '1968', 'Romance'],
      ['One Hundred Years of Solitude', 'Gabriel García Márquez', '1967', 'Magical Realism'],
      ['The Sound and the Fury', 'William Faulkner', '1929', 'Modernist Fiction'],
      ['Thérèse Desqueyroux', 'François Mauriac', '1927', 'Literary Fiction'],
      ['Zazie in the Metro', 'Raymond Queneau', '1959', 'Satire'],
      ['Confusion of Feelings', 'Stefan Zweig', '1927', 'Psychological Fiction'],
      ['Gone with the Wind', 'Margaret Mitchell', '1936', 'Historical Fiction'],
    ]),
  },
  {
    id: 'bbc-100-novels-shaped-world',
    name: 'BBC: Novels That Shaped Our World',
    curator: 'BBC Arts Literary Panel (2019)',
    category: 'all-time',
    description:
      'Landmark English-language novels chosen across identity, politics, adventure, romance, and speculative fiction.',
    books: buildRankedBooks([
      ['Pride and Prejudice', 'Jane Austen', '1813', 'Romance'],
      ['To Kill a Mockingbird', 'Harper Lee', '1960', 'Literary Fiction'],
      ['Jane Eyre', 'Charlotte Brontë', '1847', 'Gothic'],
      ['Frankenstein', 'Mary Shelley', '1818', 'Gothic'],
      ['Nineteen Eighty-Four', 'George Orwell', '1949', 'Dystopian'],
      ['The Lord of the Rings', 'J. R. R. Tolkien', '1954', 'Fantasy'],
      ['Beloved', 'Toni Morrison', '1987', 'Historical Fiction'],
      ['Things Fall Apart', 'Chinua Achebe', '1958', 'Historical Fiction'],
      ['Their Eyes Were Watching God', 'Zora Neale Hurston', '1937', 'Literary Fiction'],
      ['Wide Sargasso Sea', 'Jean Rhys', '1966', 'Literary Fiction'],
      ['The Color Purple', 'Alice Walker', '1982', 'Epistolary'],
      ['A Suitable Boy', 'Vikram Seth', '1993', 'Historical Fiction'],
      ['The God of Small Things', 'Arundhati Roy', '1997', 'Literary Fiction'],
      ['Midnight’s Children', 'Salman Rushdie', '1981', 'Magical Realism'],
      ['White Teeth', 'Zadie Smith', '2000', 'Literary Fiction'],
      ['Middlemarch', 'George Eliot', '1871', 'Literary Fiction'],
      ['The Handmaid’s Tale', 'Margaret Atwood', '1985', 'Dystopian'],
      ['The Left Hand of Darkness', 'Ursula K. Le Guin', '1969', 'Science Fiction'],
      ['Dune', 'Frank Herbert', '1965', 'Science Fiction'],
      ['Treasure Island', 'Robert Louis Stevenson', '1883', 'Adventure'],
      ['Robinson Crusoe', 'Daniel Defoe', '1719', 'Adventure'],
      ['Rebecca', 'Daphne du Maurier', '1938', 'Gothic'],
      ['The Hound of the Baskervilles', 'Arthur Conan Doyle', '1902', 'Mystery'],
      ['And Then There Were None', 'Agatha Christie', '1939', 'Mystery'],
      ['A Clockwork Orange', 'Anthony Burgess', '1962', 'Dystopian'],
      ['The Remains of the Day', 'Kazuo Ishiguro', '1989', 'Literary Fiction'],
      ['Wolf Hall', 'Hilary Mantel', '2009', 'Historical Fiction'],
      ['The Golden Notebook', 'Doris Lessing', '1962', 'Literary Fiction'],
      ['Invisible Man', 'Ralph Ellison', '1952', 'Literary Fiction'],
      ['Giovanni’s Room', 'James Baldwin', '1956', 'Literary Fiction'],
    ]),
  },

  // =========================================================================
  // AWARDS & PRIZES
  // =========================================================================
  {
    id: 'pulitzer-prize-fiction',
    name: 'Pulitzer Prize for Fiction (Classics & Landmarks)',
    curator: 'Columbia University Pulitzer Board',
    category: 'awards',
    description:
      'Distinguished American novels awarded the Pulitzer Prize for Fiction from 1921 to the modern era.',
    books: buildRankedBooks([
      ['The Age of Innocence', 'Edith Wharton', '1920', 'Literary Fiction', '1921 Pulitzer Prize winner.'],
      ['The Bridge of San Luis Rey', 'Thornton Wilder', '1927', 'Historical Fiction', '1928 Pulitzer Prize winner.'],
      ['The Good Earth', 'Pearl S. Buck', '1931', 'Historical Fiction', '1932 Pulitzer Prize winner.'],
      ['Gone with the Wind', 'Margaret Mitchell', '1936', 'Historical Fiction', '1937 Pulitzer Prize winner.'],
      ['The Yearling', 'Marjorie Kinnan Rawlings', '1938', 'Coming-of-Age', '1939 Pulitzer Prize winner.'],
      ['The Grapes of Wrath', 'John Steinbeck', '1939', 'Historical Fiction', '1940 Pulitzer Prize winner.'],
      ['All the King’s Men', 'Robert Penn Warren', '1946', 'Political Fiction', '1947 Pulitzer Prize winner.'],
      ['The Caine Mutiny', 'Herman Wouk', '1951', 'War Fiction', '1952 Pulitzer Prize winner.'],
      ['The Old Man and the Sea', 'Ernest Hemingway', '1952', 'Literary Fiction', '1953 Pulitzer Prize winner.'],
      ['A Death in the Family', 'James Agee', '1957', 'Literary Fiction', '1958 Pulitzer Prize winner.'],
      ['To Kill a Mockingbird', 'Harper Lee', '1960', 'Literary Fiction', '1961 Pulitzer Prize winner.'],
      ['The Reivers', 'William Faulkner', '1962', 'Literary Fiction', '1963 Pulitzer Prize winner.'],
      ['The Fixer', 'Bernard Malamud', '1966', 'Historical Fiction', '1967 Pulitzer Prize winner.'],
      ['The Confessions of Nat Turner', 'William Styron', '1967', 'Historical Fiction', '1968 Pulitzer Prize winner.'],
      ['Angle of Repose', 'Wallace Stegner', '1971', 'Historical Fiction', '1972 Pulitzer Prize winner.'],
      ['Humboldt’s Gift', 'Saul Bellow', '1975', 'Literary Fiction', '1976 Pulitzer Prize winner.'],
      ['A Confederacy of Dunces', 'John Kennedy Toole', '1980', 'Satire', '1981 Pulitzer Prize winner.'],
      ['Rabbit Is Rich', 'John Updike', '1981', 'Literary Fiction', '1982 Pulitzer Prize winner.'],
      ['The Color Purple', 'Alice Walker', '1982', 'Epistolary', '1983 Pulitzer Prize winner.'],
      ['Lonesome Dove', 'Larry McMurtry', '1985', 'Western', '1986 Pulitzer Prize winner.'],
      ['Beloved', 'Toni Morrison', '1987', 'Historical Fiction', '1988 Pulitzer Prize winner.'],
      ['The Shipping News', 'Annie Proulx', '1993', 'Literary Fiction', '1994 Pulitzer Prize winner.'],
      ['American Pastoral', 'Philip Roth', '1997', 'Literary Fiction', '1998 Pulitzer Prize winner.'],
      ['The Hours', 'Michael Cunningham', '1998', 'Literary Fiction', '1999 Pulitzer Prize winner.'],
      ['Interpreter of Maladies', 'Jhumpa Lahiri', '1999', 'Short Stories', '2000 Pulitzer Prize winner.'],
      ['The Amazing Adventures of Kavalier & Clay', 'Michael Chabon', '2000', 'Historical Fiction', '2001 Pulitzer Prize winner.'],
      ['Middlesex', 'Jeffrey Eugenides', '2002', 'Literary Fiction', '2003 Pulitzer Prize winner.'],
      ['Gilead', 'Marilynne Robinson', '2004', 'Literary Fiction', '2005 Pulitzer Prize winner.'],
      ['The Road', 'Cormac McCarthy', '2006', 'Post-Apocalyptic', '2007 Pulitzer Prize winner.'],
      ['All the Light We Cannot See', 'Anthony Doerr', '2014', 'Historical Fiction', '2015 Pulitzer Prize winner.'],
    ]),
  },
  {
    id: 'booker-prize-winners',
    name: 'Booker Prize Winners (Landmark Novels)',
    curator: 'The Booker Prize Foundation',
    category: 'awards',
    description:
      'Essential novels awarded the Booker Prize for fiction published in English.',
    books: buildRankedBooks([
      ['Midnight’s Children', 'Salman Rushdie', '1981', 'Magical Realism', '1981 Booker winner & Best of the Booker.'],
      ['The Remains of the Day', 'Kazuo Ishiguro', '1989', 'Literary Fiction', '1989 Booker Prize winner.'],
      ['Wolf Hall', 'Hilary Mantel', '2009', 'Historical Fiction', '2009 Booker Prize winner.'],
      ['The English Patient', 'Michael Ondaatje', '1992', 'Historical Fiction', '1992 Booker winner & Golden Man Booker.'],
      ['The God of Small Things', 'Arundhati Roy', '1997', 'Literary Fiction', '1997 Booker Prize winner.'],
      ['Disgrace', 'J. M. Coetzee', '1999', 'Literary Fiction', '1999 Booker Prize winner.'],
      ['Life & Times of Michael K', 'J. M. Coetzee', '1983', 'Literary Fiction', '1983 Booker Prize winner.'],
      ['Possession', 'A. S. Byatt', '1990', 'Literary Fiction', '1990 Booker Prize winner.'],
      ['Life of Pi', 'Yann Martel', '2001', 'Adventure', '2002 Booker Prize winner.'],
      ['Schindler’s Ark', 'Thomas Keneally', '1982', 'Historical Fiction', '1982 Booker Prize winner.'],
      ['The Sea, the Sea', 'Iris Murdoch', '1978', 'Literary Fiction', '1978 Booker Prize winner.'],
      ['Rites of Passage', 'William Golding', '1980', 'Historical Fiction', '1980 Booker Prize winner.'],
      ['The Siege of Krishnapur', 'J. G. Farrell', '1973', 'Historical Fiction', '1973 Booker Prize winner.'],
      ['In a Free State', 'V. S. Naipaul', '1971', 'Literary Fiction', '1971 Booker Prize winner.'],
      ['Oscar and Lucinda', 'Peter Carey', '1988', 'Historical Fiction', '1988 Booker Prize winner.'],
      ['The Blind Assassin', 'Margaret Atwood', '2000', 'Literary Fiction', '2000 Booker Prize winner.'],
      ['Amsterdam', 'Ian McEwan', '1998', 'Satire', '1998 Booker Prize winner.'],
      ['The Line of Beauty', 'Alan Hollinghurst', '2004', 'Literary Fiction', '2004 Booker Prize winner.'],
      ['The White Tiger', 'Aravind Adiga', '2008', 'Satire', '2008 Booker Prize winner.'],
      ['The Sense of an Ending', 'Julian Barnes', '2011', 'Psychological Fiction', '2011 Booker Prize winner.'],
      ['Bring Up the Bodies', 'Hilary Mantel', '2012', 'Historical Fiction', '2012 Booker Prize winner.'],
      ['The Luminaries', 'Eleanor Catton', '2013', 'Historical Mystery', '2013 Booker Prize winner.'],
      ['Lincoln in the Bardo', 'George Saunders', '2017', 'Experimental Fiction', '2017 Booker Prize winner.'],
      ['Shuggie Bain', 'Douglas Stuart', '2020', 'Literary Fiction', '2020 Booker Prize winner.'],
      ['The Famished Road', 'Ben Okri', '1991', 'Magical Realism', '1991 Booker Prize winner.'],
    ]),
  },
  {
    id: 'hugo-nebula-masterpieces',
    name: 'Hugo & Nebula Award Masterpieces',
    curator: 'World Science Fiction Society & SFWA',
    category: 'awards',
    description:
      'Double-crown Hugo & Nebula winners and foundational landmarks of science fiction and fantasy.',
    books: buildRankedBooks([
      ['Dune', 'Frank Herbert', '1965', 'Science Fiction', 'Hugo & Nebula double winner.'],
      ['The Left Hand of Darkness', 'Ursula K. Le Guin', '1969', 'Science Fiction', 'Hugo & Nebula double winner.'],
      ['The Dispossessed', 'Ursula K. Le Guin', '1974', 'Science Fiction', 'Hugo & Nebula double winner.'],
      ['Ringworld', 'Larry Niven', '1970', 'Science Fiction', 'Hugo & Nebula double winner.'],
      ['The Gods Themselves', 'Isaac Asimov', '1972', 'Science Fiction', 'Hugo & Nebula double winner.'],
      ['Rendezvous with Rama', 'Arthur C. Clarke', '1973', 'Science Fiction', 'Hugo & Nebula double winner.'],
      ['The Forever War', 'Joe Haldeman', '1974', 'Science Fiction', 'Hugo & Nebula double winner.'],
      ['Gateway', 'Frederik Pohl', '1977', 'Science Fiction', 'Hugo & Nebula double winner.'],
      ['Neuromancer', 'William Gibson', '1984', 'Cyberpunk', 'Hugo, Nebula & Philip K. Dick triple crown.'],
      ['Ender’s Game', 'Orson Scott Card', '1985', 'Science Fiction', 'Hugo & Nebula double winner.'],
      ['Speaker for the Dead', 'Orson Scott Card', '1986', 'Science Fiction', 'Hugo & Nebula double winner.'],
      ['Hyperion', 'Dan Simmons', '1989', 'Science Fiction', 'Hugo Award winner.'],
      ['Doomsday Book', 'Connie Willis', '1992', 'Science Fiction', 'Hugo & Nebula double winner.'],
      ['A Fire Upon the Deep', 'Vernor Vinge', '1992', 'Science Fiction', 'Hugo Award winner.'],
      ['Red Mars', 'Kim Stanley Robinson', '1992', 'Science Fiction', 'Nebula Award winner.'],
      ['The Diamond Age', 'Neal Stephenson', '1995', 'Science Fiction', 'Hugo Award winner.'],
      ['American Gods', 'Neil Gaiman', '2001', 'Fantasy', 'Hugo & Nebula double winner.'],
      ['Jonathan Strange & Mr Norrell', 'Susanna Clarke', '2004', 'Fantasy', 'Hugo Award winner.'],
      ['The Three-Body Problem', 'Cixin Liu', '2008', 'Science Fiction', 'Hugo Award winner.'],
      ['The Fifth Season', 'N. K. Jemisin', '2015', 'Fantasy', 'Hugo Award winner.'],
      ['Foundation', 'Isaac Asimov', '1951', 'Science Fiction', 'Hugo Award for Best All-Time Series.'],
      ['The Man in the High Castle', 'Philip K. Dick', '1962', 'Alternate History', 'Hugo Award winner.'],
      ['Stranger in a Strange Land', 'Robert A. Heinlein', '1961', 'Science Fiction', 'Hugo Award winner.'],
      ['The Moon Is a Harsh Mistress', 'Robert A. Heinlein', '1966', 'Science Fiction', 'Hugo Award winner.'],
      ['A Canticle for Leibowitz', 'Walter M. Miller Jr.', '1959', 'Post-Apocalyptic', 'Hugo Award winner.'],
      ['The Demolished Man', 'Alfred Bester', '1953', 'Science Fiction', 'First-ever Hugo Award for Best Novel.'],
      ['Flowers for Algernon', 'Daniel Keyes', '1966', 'Science Fiction', 'Nebula Award winner.'],
      ['Kindred', 'Octavia E. Butler', '1979', 'Science Fiction'],
      ['Parable of the Sower', 'Octavia E. Butler', '1993', 'Dystopian'],
      ['Ancillary Justice', 'Ann Leckie', '2013', 'Science Fiction', 'Hugo & Nebula double winner.'],
    ]),
  },
  {
    id: 'nobel-laureates-signature-works',
    name: 'Nobel Prize in Literature (Signature Works)',
    curator: 'Swedish Academy Laureates',
    category: 'awards',
    description:
      'Defining masterpieces by Nobel Prize in Literature laureates across a century of world writing.',
    books: buildRankedBooks([
      ['One Hundred Years of Solitude', 'Gabriel García Márquez', '1967', 'Magical Realism', '1982 Nobel Laureate.'],
      ['Beloved', 'Toni Morrison', '1987', 'Historical Fiction', '1993 Nobel Laureate.'],
      ['The Stranger', 'Albert Camus', '1942', 'Philosophical Fiction', '1957 Nobel Laureate.'],
      ['The Sound and the Fury', 'William Faulkner', '1929', 'Modernist Fiction', '1949 Nobel Laureate.'],
      ['The Magic Mountain', 'Thomas Mann', '1924', 'Philosophical Fiction', '1929 Nobel Laureate.'],
      ['The Grapes of Wrath', 'John Steinbeck', '1939', 'Historical Fiction', '1962 Nobel Laureate.'],
      ['The Old Man and the Sea', 'Ernest Hemingway', '1952', 'Literary Fiction', '1954 Nobel Laureate.'],
      ['Doctor Zhivago', 'Boris Pasternak', '1957', 'Historical Fiction', '1958 Nobel Laureate.'],
      ['One Day in the Life of Ivan Denisovich', 'Aleksandr Solzhenitsyn', '1962', 'Historical Fiction', '1970 Nobel Laureate.'],
      ['The Remains of the Day', 'Kazuo Ishiguro', '1989', 'Literary Fiction', '2017 Nobel Laureate.'],
      ['Siddhartha', 'Hermann Hesse', '1922', 'Philosophical Fiction', '1946 Nobel Laureate.'],
      ['Waiting for Godot', 'Samuel Beckett', '1953', 'Drama', '1969 Nobel Laureate.'],
      ['The Tin Drum', 'Günter Grass', '1959', 'Historical Fiction', '1999 Nobel Laureate.'],
      ['Blindness', 'José Saramago', '1995', 'Dystopian', '1998 Nobel Laureate.'],
      ['My Name Is Red', 'Orhan Pamuk', '1998', 'Historical Mystery', '2006 Nobel Laureate.'],
      ['Snow Country', 'Yasunari Kawabata', '1948', 'Literary Fiction', '1968 Nobel Laureate.'],
      ['Palace Walk', 'Naguib Mahfouz', '1956', 'Historical Fiction', '1988 Nobel Laureate.'],
      ['Lord of the Flies', 'William Golding', '1954', 'Allegory', '1983 Nobel Laureate.'],
      ['Disgrace', 'J. M. Coetzee', '1999', 'Literary Fiction', '2003 Nobel Laureate.'],
      ['The Golden Notebook', 'Doris Lessing', '1962', 'Literary Fiction', '2007 Nobel Laureate.'],
      ['Hunger', 'Knut Hamsun', '1890', 'Psychological Fiction', '1920 Nobel Laureate.'],
      ['Kim', 'Rudyard Kipling', '1901', 'Adventure', '1907 Nobel Laureate.'],
      ['The Jungle Book', 'Rudyard Kipling', '1894', 'Fable', '1907 Nobel Laureate.'],
      ['Nausea', 'Jean-Paul Sartre', '1938', 'Philosophical Fiction', '1964 Nobel Laureate (declined).'],
      ['The Adventures of Augie March', 'Saul Bellow', '1953', 'Literary Fiction', '1976 Nobel Laureate.'],
      ['Gitanjali', 'Rabindranath Tagore', '1910', 'Poetry', '1913 Nobel Laureate.'],
      ['Independent People', 'Halldór Laxness', '1934', 'Historical Fiction', '1955 Nobel Laureate.'],
      ['The Bridge on the Drina', 'Ivo Andrić', '1945', 'Historical Fiction', '1961 Nobel Laureate.'],
      ['The Unbearable Lightness of Being', 'Milan Kundera', '1984', 'Philosophical Fiction'],
      ['The Vegetarian', 'Han Kang', '2007', 'Literary Fiction', '2024 Nobel Laureate.'],
    ]),
  },

  // =========================================================================
  // GENRE & ERA
  // =========================================================================
  {
    id: 'greatest-scifi-dystopian',
    name: 'Greatest Science Fiction & Dystopian Novels',
    curator: 'Speculative Literature Meta-Ranking',
    category: 'genre-era',
    description:
      'Foundational visions of the future, dystopia, artificial intelligence, and cosmic exploration.',
    books: buildRankedBooks([
      ['Nineteen Eighty-Four', 'George Orwell', '1949', 'Dystopian'],
      ['Brave New World', 'Aldous Huxley', '1932', 'Dystopian'],
      ['Dune', 'Frank Herbert', '1965', 'Science Fiction'],
      ['Frankenstein', 'Mary Shelley', '1818', 'Science Fiction'],
      ['Fahrenheit 451', 'Ray Bradbury', '1953', 'Dystopian'],
      ['The Handmaid’s Tale', 'Margaret Atwood', '1985', 'Dystopian'],
      ['Slaughterhouse-Five', 'Kurt Vonnegut', '1969', 'Science Fiction'],
      ['The Left Hand of Darkness', 'Ursula K. Le Guin', '1969', 'Science Fiction'],
      ['Foundation', 'Isaac Asimov', '1951', 'Science Fiction'],
      ['Neuromancer', 'William Gibson', '1984', 'Cyberpunk'],
      ['The Time Machine', 'H. G. Wells', '1895', 'Science Fiction'],
      ['The War of the Worlds', 'H. G. Wells', '1898', 'Science Fiction'],
      ['Do Androids Dream of Electric Sheep?', 'Philip K. Dick', '1968', 'Science Fiction'],
      ['A Clockwork Orange', 'Anthony Burgess', '1962', 'Dystopian'],
      ['The Hitchhiker’s Guide to the Galaxy', 'Douglas Adams', '1979', 'Comic Science Fiction'],
      ['2001: A Space Odyssey', 'Arthur C. Clarke', '1968', 'Science Fiction'],
      ['Childhood’s End', 'Arthur C. Clarke', '1953', 'Science Fiction'],
      ['We', 'Yevgeny Zamyatin', '1924', 'Dystopian'],
      ['Solaris', 'Stanisław Lem', '1961', 'Science Fiction'],
      ['Roadside Picnic', 'Arkady and Boris Strugatsky', '1972', 'Science Fiction'],
      ['Cat’s Cradle', 'Kurt Vonnegut', '1963', 'Satire'],
      ['The Martian Chronicles', 'Ray Bradbury', '1950', 'Science Fiction'],
      ['Twenty Thousand Leagues Under the Seas', 'Jules Verne', '1870', 'Adventure'],
      ['Snow Crash', 'Neal Stephenson', '1992', 'Cyberpunk'],
      ['Never Let Me Go', 'Kazuo Ishiguro', '2005', 'Dystopian'],
      ['The Road', 'Cormac McCarthy', '2006', 'Post-Apocalyptic'],
      ['I, Robot', 'Isaac Asimov', '1950', 'Science Fiction'],
      ['The Lathe of Heaven', 'Ursula K. Le Guin', '1971', 'Science Fiction'],
      ['Station Eleven', 'Emily St. John Mandel', '2014', 'Post-Apocalyptic'],
      ['Ubik', 'Philip K. Dick', '1969', 'Science Fiction'],
    ]),
  },
  {
    id: 'greatest-mystery-gothic-crime',
    name: 'Greatest Mystery, Crime & Gothic Classics',
    curator: 'Crime Writers’ Association & Gothic Canon',
    category: 'genre-era',
    description:
      'Essential detective novels, psychological thrillers, and atmospheric gothic tales.',
    books: buildRankedBooks([
      ['The Hound of the Baskervilles', 'Arthur Conan Doyle', '1902', 'Mystery'],
      ['And Then There Were None', 'Agatha Christie', '1939', 'Mystery'],
      ['The Murder of Roger Ackroyd', 'Agatha Christie', '1926', 'Mystery'],
      ['Murder on the Orient Express', 'Agatha Christie', '1934', 'Mystery'],
      ['The Name of the Rose', 'Umberto Eco', '1980', 'Historical Mystery'],
      ['Crime and Punishment', 'Fyodor Dostoevsky', '1866', 'Psychological Fiction'],
      ['Rebecca', 'Daphne du Maurier', '1938', 'Gothic'],
      ['Dracula', 'Bram Stoker', '1897', 'Gothic'],
      ['The Picture of Dorian Gray', 'Oscar Wilde', '1890', 'Gothic'],
      ['Strange Case of Dr Jekyll and Mr Hyde', 'Robert Louis Stevenson', '1886', 'Gothic'],
      ['The Moonstone', 'Wilkie Collins', '1868', 'Mystery'],
      ['The Woman in White', 'Wilkie Collins', '1859', 'Mystery'],
      ['The Big Sleep', 'Raymond Chandler', '1939', 'Noir'],
      ['The Long Goodbye', 'Raymond Chandler', '1953', 'Noir'],
      ['The Maltese Falcon', 'Dashiell Hammett', '1930', 'Noir'],
      ['The Talented Mr. Ripley', 'Patricia Highsmith', '1955', 'Thriller'],
      ['In Cold Blood', 'Truman Capote', '1966', 'True Crime'],
      ['The Spy Who Came in from the Cold', 'John le Carré', '1963', 'Espionage'],
      ['Tinker Tailor Soldier Spy', 'John le Carré', '1974', 'Espionage'],
      ['The Turn of the Screw', 'Henry James', '1898', 'Gothic'],
      ['The Haunting of Hill House', 'Shirley Jackson', '1959', 'Gothic'],
      ['We Have Always Lived in the Castle', 'Shirley Jackson', '1962', 'Gothic'],
      ['The Murders in the Rue Morgue & Tales', 'Edgar Allan Poe', '1841', 'Mystery'],
      ['The Daughter of Time', 'Josephine Tey', '1951', 'Mystery'],
      ['The Secret History', 'Donna Tartt', '1992', 'Mystery'],
    ]),
  },
  {
    id: 'greatest-ancient-classical',
    name: 'Greatest Ancient & Classical Masterpieces',
    curator: 'Classical & World Antiquity Canon',
    category: 'genre-era',
    description:
      'Foundational epics, tragedies, histories, and philosophies from the ancient Mediterranean and Asia.',
    books: buildRankedBooks([
      ['The Iliad', 'Homer', 'c. 750 BCE', 'Epic'],
      ['The Odyssey', 'Homer', 'c. 700 BCE', 'Epic'],
      ['The Epic of Gilgamesh', 'Anonymous', 'c. 2100 BCE', 'Epic'],
      ['The Aeneid', 'Virgil', '19 BCE', 'Epic'],
      ['Metamorphoses', 'Ovid', '8 CE', 'Mythology'],
      ['Oedipus Rex', 'Sophocles', 'c. 429 BCE', 'Tragedy'],
      ['Antigone', 'Sophocles', 'c. 441 BCE', 'Tragedy'],
      ['The Oresteia', 'Aeschylus', '458 BCE', 'Tragedy'],
      ['Medea', 'Euripides', '431 BCE', 'Tragedy'],
      ['The Bacchae', 'Euripides', '405 BCE', 'Tragedy'],
      ['The Republic', 'Plato', 'c. 375 BCE', 'Philosophy'],
      ['Symposium', 'Plato', 'c. 385 BCE', 'Philosophy'],
      ['Nicomachean Ethics', 'Aristotle', 'c. 340 BCE', 'Philosophy'],
      ['Poetics', 'Aristotle', 'c. 335 BCE', 'Literary Criticism'],
      ['The Histories', 'Herodotus', 'c. 430 BCE', 'History'],
      ['History of the Peloponnesian War', 'Thucydides', 'c. 400 BCE', 'History'],
      ['Meditations', 'Marcus Aurelius', 'c. 180', 'Philosophy'],
      ['Letters from a Stoic', 'Seneca', 'c. 65 CE', 'Philosophy'],
      ['On the Nature of Things', 'Lucretius', 'c. 50 BCE', 'Philosophy'],
      ['The Art of War', 'Sun Tzu', 'c. 500 BCE', 'Strategy'],
      ['Tao Te Ching', 'Laozi', 'c. 400 BCE', 'Philosophy'],
      ['The Analects', 'Confucius', 'c. 475 BCE', 'Philosophy'],
      ['Bhagavad Gita', 'Vyasa', 'c. 200 BCE', 'Sacred Text'],
      ['The Ramayana', 'Valmiki', 'c. 500 BCE', 'Epic'],
      ['The Golden Ass', 'Apuleius', 'c. 170 CE', 'Satire'],
    ]),
  },
  {
    id: 'greatest-19th-century-novels',
    name: 'Greatest 19th-Century Novels',
    curator: '19th-Century Literary Meta-Ranking',
    category: 'genre-era',
    description:
      'The golden age of the novel across Russia, Britain, France, and America.',
    books: buildRankedBooks([
      ['War and Peace', 'Leo Tolstoy', '1869', 'Historical Fiction'],
      ['Anna Karenina', 'Leo Tolstoy', '1878', 'Literary Fiction'],
      ['Madame Bovary', 'Gustave Flaubert', '1856', 'Literary Fiction'],
      ['Moby-Dick', 'Herman Melville', '1851', 'Adventure'],
      ['The Brothers Karamazov', 'Fyodor Dostoevsky', '1880', 'Philosophical Fiction'],
      ['Crime and Punishment', 'Fyodor Dostoevsky', '1866', 'Psychological Fiction'],
      ['Pride and Prejudice', 'Jane Austen', '1813', 'Romance'],
      ['Middlemarch', 'George Eliot', '1871', 'Literary Fiction'],
      ['Wuthering Heights', 'Emily Brontë', '1847', 'Gothic'],
      ['Jane Eyre', 'Charlotte Brontë', '1847', 'Gothic'],
      ['Great Expectations', 'Charles Dickens', '1861', 'Coming-of-Age'],
      ['Bleak House', 'Charles Dickens', '1853', 'Literary Fiction'],
      ['David Copperfield', 'Charles Dickens', '1850', 'Coming-of-Age'],
      ['Adventures of Huckleberry Finn', 'Mark Twain', '1884', 'Adventure'],
      ['Les Misérables', 'Victor Hugo', '1862', 'Historical Fiction'],
      ['The Count of Monte Cristo', 'Alexandre Dumas', '1844', 'Adventure'],
      ['The Red and the Black', 'Stendhal', '1830', 'Historical Fiction'],
      ['Frankenstein', 'Mary Shelley', '1818', 'Gothic'],
      ['The Scarlet Letter', 'Nathaniel Hawthorne', '1850', 'Historical Fiction'],
      ['Emma', 'Jane Austen', '1815', 'Romance'],
      ['Vanity Fair', 'William Makepeace Thackeray', '1848', 'Satire'],
      ['Tess of the d’Urbervilles', 'Thomas Hardy', '1891', 'Tragedy'],
      ['Jude the Obscure', 'Thomas Hardy', '1895', 'Tragedy'],
      ['The Portrait of a Lady', 'Henry James', '1881', 'Literary Fiction'],
      ['Fathers and Sons', 'Ivan Turgenev', '1862', 'Literary Fiction'],
      ['Dead Souls', 'Nikolai Gogol', '1842', 'Satire'],
      ['Germinal', 'Émile Zola', '1885', 'Naturalism'],
      ['Le Père Goriot', 'Honoré de Balzac', '1835', 'Literary Fiction'],
      ['Heart of Darkness', 'Joseph Conrad', '1899', 'Literary Fiction'],
      ['Alice’s Adventures in Wonderland', 'Lewis Carroll', '1865', 'Fantasy'],
    ]),
  },

  // =========================================================================
  // NONFICTION & IDEAS
  // =========================================================================
  {
    id: 'greatest-nonfiction-all-time',
    name: 'The Greatest Nonfiction Books of All Time',
    curator: 'thegreatestbooks.org Nonfiction Meta-Ranking',
    category: 'nonfiction',
    description:
      'Landmark works of science, history, philosophy, economics, politics, and memoir.',
    books: buildRankedBooks([
      ['On the Origin of Species', 'Charles Darwin', '1859', 'Science'],
      ['The Republic', 'Plato', 'c. 375 BCE', 'Philosophy'],
      ['The Wealth of Nations', 'Adam Smith', '1776', 'Economics'],
      ['The Prince', 'Niccolò Machiavelli', '1532', 'Political Philosophy'],
      ['The Diary of a Young Girl', 'Anne Frank', '1947', 'Memoir'],
      ['The Interpretation of Dreams', 'Sigmund Freud', '1899', 'Psychology'],
      ['The Histories', 'Herodotus', 'c. 430 BCE', 'History'],
      ['The History of the Decline and Fall of the Roman Empire', 'Edward Gibbon', '1776', 'History'],
      ['Essays', 'Michel de Montaigne', '1580', 'Philosophy'],
      ['The Confessions of St. Augustine', 'Augustine of Hippo', '400', 'Philosophy'],
      ['Leviathan', 'Thomas Hobbes', '1651', 'Political Philosophy'],
      ['Walden', 'Henry David Thoreau', '1854', 'Philosophy'],
      ['The Second Sex', 'Simone de Beauvoir', '1949', 'Philosophy'],
      ['Silent Spring', 'Rachel Carson', '1962', 'Science'],
      ['A Brief History of Time', 'Stephen Hawking', '1988', 'Science'],
      ['Meditations', 'Marcus Aurelius', 'c. 180', 'Philosophy'],
      ['The Art of War', 'Sun Tzu', 'c. 500 BCE', 'Strategy'],
      ['Critique of Pure Reason', 'Immanuel Kant', '1781', 'Philosophy'],
      ['The Social Contract', 'Jean-Jacques Rousseau', '1762', 'Political Philosophy'],
      ['On Liberty', 'John Stuart Mill', '1859', 'Philosophy'],
      ['Democracy in America', 'Alexis de Tocqueville', '1835', 'Political Science'],
      ['The Federalist Papers', 'Alexander Hamilton, James Madison & John Jay', '1788', 'Political Science'],
      ['Narrative of the Life of Frederick Douglass', 'Frederick Douglass', '1845', 'Memoir'],
      ['The Souls of Black Folk', 'W. E. B. Du Bois', '1903', 'Sociology'],
      ['Man’s Search for Meaning', 'Viktor E. Frankl', '1946', 'Psychology'],
      ['Night', 'Elie Wiesel', '1956', 'Memoir'],
      ['The Gulag Archipelago', 'Aleksandr Solzhenitsyn', '1973', 'History'],
      ['The Structure of Scientific Revolutions', 'Thomas S. Kuhn', '1962', 'Philosophy of Science'],
      ['The Selfish Gene', 'Richard Dawkins', '1976', 'Science'],
      ['Guns, Germs, and Steel', 'Jared Diamond', '1997', 'History'],
      ['Thinking, Fast and Slow', 'Daniel Kahneman', '2011', 'Psychology'],
      ['Sapiens: A Brief History of Humankind', 'Yuval Noah Harari', '2011', 'History'],
      ['In Cold Blood', 'Truman Capote', '1966', 'True Crime'],
      ['The Autobiography of Malcolm X', 'Malcolm X & Alex Haley', '1965', 'Biography'],
      ['I Know Why the Caged Bird Sings', 'Maya Angelou', '1969', 'Memoir'],
    ]),
  },
  {
    id: 'greatest-philosophy-wisdom',
    name: 'Greatest Philosophy & Wisdom Texts',
    curator: 'East & West Philosophical Canon',
    category: 'nonfiction',
    description:
      'Essential works of ethics, metaphysics, existentialism, stoicism, and political thought.',
    books: buildRankedBooks([
      ['The Republic', 'Plato', 'c. 375 BCE', 'Philosophy'],
      ['Nicomachean Ethics', 'Aristotle', 'c. 340 BCE', 'Philosophy'],
      ['Meditations', 'Marcus Aurelius', 'c. 180', 'Philosophy'],
      ['Tao Te Ching', 'Laozi', 'c. 400 BCE', 'Philosophy'],
      ['The Analects', 'Confucius', 'c. 475 BCE', 'Philosophy'],
      ['Critique of Pure Reason', 'Immanuel Kant', '1781', 'Philosophy'],
      ['Ethics', 'Baruch Spinoza', '1677', 'Philosophy'],
      ['Meditations on First Philosophy', 'René Descartes', '1641', 'Philosophy'],
      ['An Enquiry Concerning Human Understanding', 'David Hume', '1748', 'Philosophy'],
      ['Thus Spoke Zarathustra', 'Friedrich Nietzsche', '1883', 'Philosophy'],
      ['Beyond Good and Evil', 'Friedrich Nietzsche', '1886', 'Philosophy'],
      ['Being and Time', 'Martin Heidegger', '1927', 'Philosophy'],
      ['Philosophical Investigations', 'Ludwig Wittgenstein', '1953', 'Philosophy'],
      ['Tractatus Logico-Philosophicus', 'Ludwig Wittgenstein', '1921', 'Philosophy'],
      ['The Myth of Sisyphus', 'Albert Camus', '1942', 'Philosophy'],
      ['Fear and Trembling', 'Søren Kierkegaard', '1843', 'Philosophy'],
      ['Phenomenology of Spirit', 'Georg Wilhelm Friedrich Hegel', '1807', 'Philosophy'],
      ['The World as Will and Representation', 'Arthur Schopenhauer', '1818', 'Philosophy'],
      ['Two Treatises of Government', 'John Locke', '1689', 'Political Philosophy'],
      ['A Theory of Justice', 'John Rawls', '1971', 'Political Philosophy'],
      ['Pensées', 'Blaise Pascal', '1670', 'Philosophy'],
      ['The Dhammapada', 'Anonymous', 'c. 300 BCE', 'Sacred Text'],
      ['Zhuangzi', 'Zhuang Zhou', 'c. 300 BCE', 'Philosophy'],
      ['Enchiridion', 'Epictetus', 'c. 125', 'Philosophy'],
      ['The Varieties of Religious Experience', 'William James', '1902', 'Philosophy'],
    ]),
  },

  // =========================================================================
  // WORLD & REGIONAL
  // =========================================================================
  {
    id: 'greatest-russian-literature',
    name: 'Greatest Russian Literature',
    curator: 'Russian Literary Canon',
    category: 'world',
    description:
      'Sweeping epics, psychological masterpieces, and incisive short fiction from Russia’s golden and silver ages.',
    books: buildRankedBooks([
      ['War and Peace', 'Leo Tolstoy', '1869', 'Historical Fiction'],
      ['Anna Karenina', 'Leo Tolstoy', '1878', 'Literary Fiction'],
      ['The Brothers Karamazov', 'Fyodor Dostoevsky', '1880', 'Philosophical Fiction'],
      ['Crime and Punishment', 'Fyodor Dostoevsky', '1866', 'Psychological Fiction'],
      ['The Master and Margarita', 'Mikhail Bulgakov', '1967', 'Satire'],
      ['Dead Souls', 'Nikolai Gogol', '1842', 'Satire'],
      ['Eugene Onegin', 'Alexander Pushkin', '1833', 'Verse Novel'],
      ['The Idiot', 'Fyodor Dostoevsky', '1869', 'Philosophical Fiction'],
      ['Demons', 'Fyodor Dostoevsky', '1872', 'Political Fiction'],
      ['Notes from Underground', 'Fyodor Dostoevsky', '1864', 'Philosophical Fiction'],
      ['Fathers and Sons', 'Ivan Turgenev', '1862', 'Literary Fiction'],
      ['Doctor Zhivago', 'Boris Pasternak', '1957', 'Historical Fiction'],
      ['The Death of Ivan Ilyich', 'Leo Tolstoy', '1886', 'Novella'],
      ['A Hero of Our Time', 'Mikhail Lermontov', '1840', 'Psychological Fiction'],
      ['Oblomov', 'Ivan Goncharov', '1859', 'Satire'],
      ['The Stories of Anton Chekhov', 'Anton Chekhov', '1886', 'Short Stories'],
      ['The Cherry Orchard', 'Anton Chekhov', '1904', 'Drama'],
      ['Life and Fate', 'Vasily Grossman', '1980', 'Historical Fiction'],
      ['One Day in the Life of Ivan Denisovich', 'Aleksandr Solzhenitsyn', '1962', 'Historical Fiction'],
      ['We', 'Yevgeny Zamyatin', '1924', 'Dystopian'],
      ['The Overcoat and Other Tales', 'Nikolai Gogol', '1842', 'Short Stories'],
      ['Pale Fire', 'Vladimir Nabokov', '1962', 'Modernist Fiction'],
      ['Red Cavalry', 'Isaac Babel', '1926', 'Short Stories'],
      ['And Quiet Flows the Don', 'Mikhail Sholokhov', '1928', 'Historical Fiction'],
      ['Heart of a Dog', 'Mikhail Bulgakov', '1925', 'Satire'],
    ]),
  },
  {
    id: 'greatest-world-translated-classics',
    name: 'Greatest World & Latin American Classics',
    curator: 'Global Literature Canon',
    category: 'world',
    description:
      'Essential masterworks from Latin America, East Asia, the Middle East, Africa, and continental Europe.',
    books: buildRankedBooks([
      ['One Hundred Years of Solitude', 'Gabriel García Márquez', '1967', 'Magical Realism'],
      ['Ficciones', 'Jorge Luis Borges', '1944', 'Short Stories'],
      ['Pedro Páramo', 'Juan Rulfo', '1955', 'Magical Realism'],
      ['The Tale of Genji', 'Murasaki Shikibu', 'c. 1008', 'Historical Fiction'],
      ['Dream of the Red Chamber', 'Cao Xueqin', '1791', 'Literary Fiction'],
      ['Journey to the West', 'Wu Cheng’en', '1592', 'Fantasy'],
      ['Romance of the Three Kingdoms', 'Luo Guanzhong', 'c. 1370', 'Historical Fiction'],
      ['One Thousand and One Nights', 'Various', 'c. 800', 'Folklore'],
      ['Things Fall Apart', 'Chinua Achebe', '1958', 'Historical Fiction'],
      ['Season of Migration to the North', 'Tayeb Salih', '1966', 'Literary Fiction'],
      ['The Cairo Trilogy (Palace Walk)', 'Naguib Mahfouz', '1956', 'Historical Fiction'],
      ['Hopscotch', 'Julio Cortázar', '1963', 'Experimental Fiction'],
      ['2666', 'Roberto Bolaño', '2004', 'Literary Fiction'],
      ['The Savage Detectives', 'Roberto Bolaño', '1998', 'Literary Fiction'],
      ['The House of the Spirits', 'Isabel Allende', '1982', 'Magical Realism'],
      ['The Posthumous Memoirs of Brás Cubas', 'Machado de Assis', '1881', 'Satire'],
      ['Dom Casmurro', 'Machado de Assis', '1899', 'Psychological Fiction'],
      ['Kokoro', 'Natsume Sōseki', '1914', 'Psychological Fiction'],
      ['The Wind-Up Bird Chronicle', 'Haruki Murakami', '1994', 'Magical Realism'],
      ['No Longer Human', 'Osamu Dazai', '1948', 'Psychological Fiction'],
      ['Invisible Cities', 'Italo Calvino', '1972', 'Experimental Fiction'],
      ['The Leopard', 'Giuseppe Tomasi di Lampedusa', '1958', 'Historical Fiction'],
      ['The Shadow of the Wind', 'Carlos Ruiz Zafón', '2001', 'Mystery'],
      ['My Name Is Red', 'Orhan Pamuk', '1998', 'Historical Mystery'],
      ['Pachinko', 'Min Jin Lee', '2017', 'Historical Fiction'],
    ]),
  },
];

export function resolveGreatestBooksListEntries(params: {
  list: GreatestBooksListDefinition;
  novels: NovelMetadata[];
  queueItems: ImportQueueItem[];
}): {
  notImported: UnifiedListBook[];
  queued: UnifiedListBook[];
  imported: UnifiedListBook[];
  all: UnifiedListBook[];
} {
  const { list, novels, queueItems } = params;
  const activeQueueItems = queueItems.filter((item) => item.status !== 'archived');

  const all: UnifiedListBook[] = list.books.map((entry) => {
    const matchedNovel = findMatchingLibraryNovel(entry.title, entry.author, novels);
    const matchedQueueItem = matchedNovel
      ? null
      : findDuplicateQueueItem(entry.title, entry.author, activeQueueItems);

    const status: ListBookStatus = matchedNovel
      ? 'imported'
      : matchedQueueItem
        ? 'queued'
        : 'not_imported';

    const scoreLookup = lookupGreatestBooksEntry({
      id: matchedNovel?.id,
      title: entry.title,
      author: entry.author,
    });

    const key = `${list.id}:${entry.rank}:${normalizeBookComparisonKey(entry.title)}:${normalizeBookComparisonKey(entry.author)}`;

    const cleanedQueueNote = cleanImportQueueNote(matchedQueueItem?.notes);
    const novelOverview =
      matchedNovel && matchedNovel.id !== 'hugo-and-nebula-masters'
        ? getQuickBookOverview(matchedNovel.id, matchedNovel.description)
        : undefined;
    const curatedPremise = lookupGreatestBooksListPremise(entry.title, entry.author);
    const cleanedEntryNote = cleanImportQueueNote(entry.notes);

    const resolvedPremise =
      (isMeaningfulImportQueueNote(cleanedQueueNote) ? cleanedQueueNote : undefined) ??
      (novelOverview || undefined) ??
      curatedPremise ??
      (isMeaningfulImportQueueNote(cleanedEntryNote) ? cleanedEntryNote : undefined) ??
      (cleanedEntryNote || undefined);

    const normalizedListNote = cleanedEntryNote
      ? cleanedEntryNote.replace(/\.+$/, '').trim()
      : undefined;
    const listNote =
      normalizedListNote && normalizedListNote !== resolvedPremise?.replace(/\.+$/, '').trim()
        ? normalizedListNote
        : undefined;

    return {
      key,
      rank: entry.rank,
      title: entry.title,
      author: entry.author,
      year: entry.year,
      genre: entry.genre,
      notes: resolvedPremise,
      ...(listNote ? { listNote } : {}),
      status,
      greatestBooksScore: scoreLookup.score,
      matchedNovel,
      matchedQueueItem,
    };
  });

  const notImported = all.filter((b) => b.status === 'not_imported');
  const queued = all.filter((b) => b.status === 'queued');
  const imported = all.filter((b) => b.status === 'imported');

  return { notImported, queued, imported, all };
}

export function buildGreatestBooksListDirectory(
  novels: NovelMetadata[],
  queueItems: ImportQueueItem[],
): GreatestBooksListDirectoryEntry[] {
  return GREATEST_BOOKS_LISTS.map((list) => {
    const resolved = resolveGreatestBooksListEntries({ list, novels, queueItems });
    const totalCount = resolved.all.length;
    const importedCount = resolved.imported.length;
    const queuedCount = resolved.queued.length;
    const notImportedCount = resolved.notImported.length;
    const completionPercent =
      totalCount > 0 ? Math.round((importedCount / totalCount) * 100) : 0;

    return {
      list,
      totalCount,
      importedCount,
      queuedCount,
      notImportedCount,
      completionPercent,
    };
  });
}
