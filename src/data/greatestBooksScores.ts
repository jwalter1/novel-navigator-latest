import { NOVELS_METADATA } from './novels/metadata.ts';

/**
 * Canonical "Greatest Books of All Time" scores (0–100 scale) for the library catalog.
 * Grounded in literary & nonfiction meta-rankings (The Greatest Books, Norwegian Book Club
 * World Library, Modern Library, BBC, and Harvard Classics).
 *
 * Key insertion order also defines the deterministic canonical tie-breaker when two books
 * share the same integer score.
 */
export const GREATEST_BOOKS_SCORES: Record<string, number> = {
  // 99–93: Apex World Classics & Foundational Sacred/Philosophical Works
  'ulysses': 99,
  'lost-time': 99,
  'don-quixote': 98,
  'great-gatsby': 98,
  'moby-dick': 98,
  'war-and-peace': 97,
  'anna-karenina': 97,
  'madame-bovary': 97,
  '1984': 97,
  'one-hundred-years-of-solitude': 97,
  'hamlet': 97,
  'the-iliad': 97,
  'the-odyssey': 97,
  'the-brothers-karamazov': 96,
  'divine-comedy': 96,
  'crime-punishment': 96,
  'middlemarch': 96,
  'huckleberry-finn': 95,
  'the-catcher-in-the-rye': 95,
  'to-kill-a-mockingbird': 95,
  'the-grapes-of-wrath': 95,
  'faust': 95,
  'pride-prejudice': 95,
  'to-the-lighthouse': 95,
  'alice-wonderland': 95,
  'canterbury-tales': 95,
  'macbeth': 95,
  'the-aeneid': 95,
  'one-thousand-and-one-nights': 95,
  'the-sound-and-the-fury': 94,
  'invisible-man': 94,
  'wuthering-heights': 94,
  'king-lear': 94,
  'othello': 94,
  'mrs-dalloway': 94,
  'the-republic': 94,
  'tao-te-ching': 94,
  'origin-of-species': 94,
  'heart-of-darkness': 94,
  'essays-montaigne': 94,
  'confessions-augustine': 94,
  'book-of-psalms': 94,
  'les-miserables': 93,
  'frankenstein': 93,
  'beloved': 93,
  'genesis': 93,
  'job': 93,
  'bhagavad-gita': 93,
  'the-upanishads': 93,
  'gilgamesh': 93,
  'portrait-of-the-artist': 93,
  'the-metamorphosis': 93,
  'wealth-of-nations': 93,
  'scarlet-letter': 93,
  'the-prince': 93,
  'leviathan': 93,
  'demons-dostoevsky': 93,
  'journey-to-the-west': 93,
  'the-decameron': 93,
  'oedipus-rex': 93,
  'critique-of-pure-reason': 93,
  'shakespeares-sonnets': 93,

  // 92–87: Enduring Literary & Intellectual Landmarks
  'great-expectations': 92,
  'jane-eyre': 92,
  'absalom-absalom': 92,
  'death-of-ivan-ilyich': 92,
  'notes-from-underground': 92,
  'the-trial': 92,
  'the-stranger': 92,
  'symposium-plato': 92,
  'their-eyes-were-watching-god': 92,
  'origins-of-totalitarianism': 92,
  'democracy-in-america': 92,
  'interpretation-of-dreams': 92,
  'catch-22': 92,
  'dead-souls': 92,
  'bleak-house': 92,
  'the-red-and-the-black': 92,
  'tristram-shandy': 92,
  'gargantua-and-pantagruel': 92,
  'the-tale-of-genji': 92,
  'things-fall-apart': 92,
  'twelfth-night': 92,
  'david-copperfield': 91,
  'gullivers-travels': 91,
  'paradise-lost': 91,
  'the-sun-also-rises': 91,
  'old-man-and-the-sea': 91,
  'picture-of-dorian-gray': 91,
  'brave-new-world': 91,
  'slaughterhouse-five': 91,
  'master-and-margarita': 91,
  'fathers-and-sons': 91,
  'on-liberty': 91,
  'art-of-war': 91,
  'count-of-monte-cristo': 91,
  'fear-and-trembling': 91,
  'leaves-of-grass': 91,
  'the-waste-land': 91,
  'ficciones': 91,
  'structure-of-scientific-revolutions': 91,
  'mans-search-for-meaning': 91,
  'lord-of-the-flies': 91,
  'a-passage-to-india': 91,
  'the-plague': 91,
  'the-tin-drum': 91,
  'midnights-children': 91,
  'pedro-paramo': 91,
  'the-portrait-of-a-lady': 91,
  'sentimental-education': 91,
  'the-histories': 91,
  'history-of-the-peloponnesian-war': 91,
  'the-analects': 91,
  'the-social-contract': 91,
  'if-this-is-a-man': 91,
  'the-diary-of-a-young-girl': 91,
  'a-room-of-ones-own': 91,
  'the-second-sex': 91,
  'candide': 90,
  'the-magic-mountain': 90,
  'lord-of-the-rings': 90,
  'dune': 90,
  'fahrenheit-451': 90,
  'animal-farm': 90,
  'das-kapital': 90,
  'nicomachean-ethics': 90,
  'meditations': 90,
  'midsummer-nights-dream': 90,
  'walden': 90,
  'the-hobbit': 90,
  'night-elie-wiesel': 90,
  'invisible-cities': 90,
  'left-hand-of-darkness': 90,
  'myth-of-sisyphus': 90,
  'adventures-of-tom-sawyer': 90,
  'dracula': 90,
  'narrative-frederick-douglass': 90,
  'letters-from-a-stoic': 90,
  'discourses-and-enchiridion': 90,
  'the-oresteia': 90,
  'medea': 90,
  'antigone': 90,
  'politics': 90,
  'the-dhammapada': 90,
  'julius-caesar': 91,
  'the-gulag-archipelago': 90,
  'vanity-fair': 90,
  'tess-of-the-durbervilles': 90,
  'pere-goriot': 90,
  'the-charterhouse-of-parma': 90,
  'buddenbrooks': 90,
  'sons-and-lovers': 90,
  'nostromo': 90,
  'for-whom-the-bell-tolls': 90,
  'a-farewell-to-arms': 90,
  'east-of-eden': 90,
  'of-mice-and-men': 90,
  'the-age-of-innocence': 90,
  'the-little-prince': 90,
  'the-merchant-of-venice': 90,
  'name-of-the-rose': 89,
  'the-man-without-qualities': 89,
  'berlin-alexanderplatz': 89,
  'waiting-for-godot': 89,
  'molloy': 89,
  'under-the-volcano': 89,
  'pale-fire': 89,
  'the-good-soldier': 89,
  'jude-the-obscure': 89,
  'in-cold-blood': 90,
  'silent-spring': 90,
  'the-history-of-the-decline-and-fall-of-the-roman-empire': 90,
  'the-varieties-of-religious-experience': 90,
  'the-education-of-henry-adams': 90,
  'a-brief-history-of-time': 90,
  'germinal': 89,
  'the-hunchback-of-notre-dame': 89,
  'the-three-musketeers': 89,
  'oliver-twist': 89,
  'a-christmas-carol': 89,
  'the-awakening': 89,
  'my-antonia': 89,
  'native-son': 89,
  'go-tell-it-on-the-mountain': 89,
  'song-of-solomon': 89,
  'on-the-road': 89,
  'a-clockwork-orange': 89,
  'one-flew-over-the-cuckoos-nest': 89,
  'all-quiet-on-the-western-front': 89,
  'darkness-at-noon': 89,
  'much-ado-about-nothing': 89,
  'as-you-like-it': 89,
  'the-lion-the-witch-and-the-wardrobe': 88,
  'the-road-to-serfdom': 88,
  'blood-meridian': 88,
  'the-handmaids-tale': 88,
  'philosophical-investigations': 88,
  'a-theory-of-justice': 88,
  'dream-of-the-red-chamber': 88,
  'the-mahabharata': 88,
  'the-ramayana': 88,
  'beowulf': 88,
  'the-shahnameh': 88,
  'ethics': 88,
  'meditations-on-first-philosophy': 88,
  'an-enquiry-concerning-human-understanding': 88,
  'being-and-time': 88,
  'the-federalist-papers': 88,
  'the-souls-of-black-folk': 88,
  'the-autobiography-of-malcolm-x': 88,
  'henry-iv-part-1': 88,
  'henry-v': 88,
  'the-savage-detectives': 87,
  'the-remains-of-the-day': 87,
  'never-let-me-go': 87,
  'atonement': 87,
  'rebecca': 87,
  'brideshead-revisited': 87,
  'the-secret-history': 87,
  'the-confessions-of-jean-jacques-rousseau': 88,
  'doctor-zhivago': 88,
  'the-leopard': 88,
  'charlottes-web': 88,
  'hugo-and-nebula-masters': 88,
  '2666': 87,
  'the-unbearable-lightness-of-being': 87,
  'love-in-the-time-of-cholera': 87,
  'speak-memory': 87,
  'foundation': 87,
  'the-dispossessed': 87,
  'neuromancer': 87,
  'childhoods-end': 87,
  'solaris': 87,
  'the-elements-of-style': 86,
  'the-dream-of-a-ridiculous-man': 78,
  'the-rebel': 85,
  'eichmann-in-jerusalem': 85,
  'the-human-condition': 85,
  'the-winters-tale': 86,
  'measure-for-measure': 85,
  'the-taming-of-the-shrew': 84,
  'richard-ii': 83,
  'henry-iv-part-2': 82,
  'troilus-and-cressida': 81,
  'richard-iii': 87,
  'antony-and-cleopatra': 87,
  'coriolanus': 84,
  'cymbeline': 80,
  'the-comedy-of-errors': 79,
  'loves-labours-lost': 78,
  'titus-andronicus': 77,
  'timon-of-athens': 76,
  'pericles-prince-of-tyre': 75,
  'the-merry-wives-of-windsor': 73,
  'king-john': 73,
  'alls-well-that-ends-well': 72,
  'venus-and-adonis': 75,
  'the-rape-of-lucrece': 74,
  'little-dorrit': 86,
  'hard-times': 85,
  'our-mutual-friend': 85,
  'the-pickwick-papers': 84,
  'nicholas-nickleby': 82,
  'the-cossacks': 84,
  'the-house-of-the-dead': 84,
  'the-kingdom-of-god-is-within-you': 82,
  'poor-folk': 82,
  'the-gambler': 81,
  'in-our-time': 86,
  'men-without-women': 81,
  'in-the-penal-colony': 83,
  'amerika': 81,
  'a-hunger-artist': 80,
  'dombey-and-son': 81,
  'martin-chuzzlewit': 80,
  'the-old-curiosity-shop': 79,
  'the-double': 80,
  'the-judgment': 79,
  'barnaby-rudge': 76,
  'the-mystery-of-edwin-drood': 75,
  'sketches-by-boz': 73,
  'the-second-common-reader': 72,
  'father-sergius': 76,
  'what-i-believe': 75,
  'the-fruits-of-enlightenment': 72,
  'a-writers-diary': 75,
  'winter-notes-on-summer-impressions': 72,
  'letter-to-his-father': 78,
  'a-country-doctor': 77,
  'letters-to-milena': 74,
  'the-great-wall-of-china': 73,
  'the-common-reader': 77,
  'moments-of-being': 76,
  'white-nights': 79,
  'humiliated-and-insulted': 77,
  'the-eternal-husband': 76,
  'the-adolescent': 74,
  'a-gentle-creature': 73,
  'american-notes': 68,
  'pictures-from-italy': 66,
  'mosquitoes': 66,
  'contemplation': 71,
  'the-chimes': 70,
  'the-cricket-on-the-hearth': 69,
  'the-haunted-man-and-the-ghosts-bargain': 65,
  'the-battle-of-life': 63,
  'a-childs-history-of-england': 62,
  'netochka-nezvanova': 70,
  'the-village-of-stepanchikovo': 69,
  'uncles-dream': 68,
  'the-stoker': 69,
  'cosmos': 86,
  'the-art-of-loving': 86,
  'escape-from-freedom': 86,
  'the-denial-of-death': 86,
  'zen-and-the-art-of-motorcycle-maintenance': 86,
  'mere-christianity': 86,
  'guns-germs-and-steel': 86,
  'sapiens-a-brief-history-of-humankind': 86,
  'the-war-of-the-worlds': 87,
  'twenty-thousand-leagues-under-the-sea': 87,
  'around-the-world-in-eighty-days': 87,
  'a-dolls-house': 87,
  'cyrano-de-bergerac': 87,
  'the-cherry-orchard': 87,
  'uncle-vanya': 87,
  'the-seagull': 87,
  'the-importance-of-being-earnest': 87,
  'protestant-ethic-spirit-of-capitalism': 89,
  'treasure-island': 89,
  'beyond-good-and-evil': 89,
  'as-i-lay-dying': 89,
  'gravity-rainbow': 89,
  'the-castle': 89,
  'metamorphoses': 89,
  'emma': 89,
  'through-the-looking-glass': 89,
  'robinson-crusoe': 89,
  'romeo-juliet': 89,
  'poems-of-emily-dickinson': 89,
  'ecclesiastes': 89,
  'thinking-fast-and-slow': 89,
  'the-selfish-gene': 89,
  'crying-of-lot-49': 89,
  'white-noise': 89,
  'logic-of-scientific-discovery': 89,
  'the-idiot': 88,
  'a-tale-of-two-cities': 88,
  'the-tempest': 88,
  'the-dead': 88,
  'infinite-jest': 88,
  'godel-escher-bach': 88,
  'economy-and-society': 88,
  'the-open-society-and-its-enemies': 88,
  'romance-of-the-three-kingdoms': 88,
  'homage-to-catalonia': 88,
  'wizard-of-earthsea': 88,
  'do-androids-dream-of-electric-sheep': 88,
  'imitation-of-christ': 88,
  'panchatantra': 88,
  'the-prophet': 88,
  'uncle-toms-cabin': 88,
  'collected-poems-of-robert-frost': 88,
  'the-adventures-of-sherlock-holmes': 88,
  'little-women': 88,
  'lysistrata': 88,
  'caged-bird-sings': 87,
  'the-bell-jar': 87,
  'death-in-venice': 87,
  'we-zamyatin': 87,
  'thus-spoke-zarathustra': 87,
  'grimms-fairy-tales': 87,
  'andersen-fairy-tales': 87,
  'complete-fairy-tales-wilde': 87,
  'aesop-fables': 87,
  'rumi': 87,
  'memories-dreams-reflections': 87,
  'the-silmarillion': 87,
  'gone-with-the-wind': 87,
  'the-enchiridion': 87,

  // 86–78: Major Classics & Highly Acclaimed Modern Works
  'persuasion': 86,
  'sense-and-sensibility': 86,
  'the-hero-with-a-thousand-faces': 86,
  'time-machine': 86,
  'hitchhikers-guide-to-the-galaxy': 86,
  'siddhartha': 86,
  'the-glass-bead-game': 86,
  'el-aleph': 86,
  'call-of-the-wild': 86,
  'man-and-his-symbols': 86,
  'the-problems-of-philosophy': 86,
  'a-room-with-a-view': 86,
  'a-modest-proposal': 86,
  'foundation-and-empire': 86,
  'second-foundation': 86,
  'villette': 85,
  'jekyll-and-hyde': 85,
  'doctor-faustus': 85,
  'parable-of-the-sower': 85,
  'parable-of-the-talents': 85,
  'autobiography-of-benjamin-franklin': 85,
  'kim': 85,
  'wind-in-the-willows': 85,
  'poverty-of-historicism': 85,
  'power-of-myth': 85,
  'plain-tales-from-the-hills': 85,
  'the-yellow-wallpaper': 85,
  'the-legend-of-sleepy-hollow': 85,
  'steppenwolf': 84,
  'demian': 84,
  'mansfield-park': 84,
  'northanger-abbey': 84,
  'harry-potter-philosophers-stone': 84,
  'the-jungle-book': 84,
  'a-wrinkle-in-time': 84,
  'how-to-win-friends-and-influence-people': 84,
  'the-archetypes-and-the-collective-unconscious': 84,
  'restaurant-at-end-of-universe': 84,
  'flow-psychology-of-optimal-experience': 84,
  'the-conquest-of-happiness': 84,
  'exhalation': 84,
  'creative-evolution': 84,
  'henderson-the-rain-king': 84,
  'the-poisonwood-bible': 83,
  'modern-man-in-search-of-a-soul': 83,
  'ubik': 83,
  'hadji-murad': 83,
  'the-screwtape-letters': 83,
  'all-the-light-we-cannot-see': 83,
  'the-invisible-man': 83,
  'the-world-crisis': 83,
  'the-blue-castle': 83,
  'harry-potter-prisoner-of-azkaban': 83,
  'harry-potter-deathly-hallows': 83,
  'origins-and-history-of-consciousness': 83,
  'the-body-keeps-the-score': 83,
  'foundations-edge': 83,
  'a-confession': 82,
  'the-fountainhead': 82,
  'atlas-shrugged': 82,
  'the-story-of-my-life': 82,
  'finite-and-infinite-games': 82,
  'amusing-ourselves-to-death': 82,
  'soul-of-a-new-machine': 82,
  'prelude-to-foundation': 82,
  'forward-the-foundation': 82,
  'resurrection': 81,
  'harry-potter-goblet-of-fire': 81,
  'harry-potter-half-blood-prince': 81,
  'loves-executioner': 81,
  'the-power-of-now': 81,
  'network-effect': 81,
  'a-desolation-called-peace': 81,
  'foundation-and-earth': 81,
  'three-moments-of-an-explosion': 81,
  'harry-potter-order-of-the-phoenix': 80,
  'harry-potter-chamber-of-secrets': 80,
  'sophies-world': 80,
  'consciousness-explained': 80,
  'the-man-who-would-be-king': 80,
  'just-so-stories': 80,
  'what-is-art': 80,
  'in-the-realm-of-hungry-ghosts': 80,
  'atomic-habits': 80,
  'history-of-the-american-frontier': 80,
  'the-tainted-cup': 80,
  'island': 79,
  'the-grasshopper': 79,
  'the-drama-of-the-gifted-child': 79,
  'theory-and-practice-of-group-psychotherapy': 79,
  'synchronicity': 79,
  'nonviolent-communication': 79,
  'the-everlasting': 79,
  'someone-you-can-build-a-nest-in': 79,
  'wherever-you-go': 78,
  'collected-short-stories-mark-twain': 78,
  'essays-of-mark-twain': 78,
  'laches': 78,
  'tolstoy-biography': 78,
  'hackers-and-painters': 78,
  'crucial-conversations': 78,

  // 77–68: Notable, Specialized, Contemporary & Regional Works
  'poems-of-rudyard-kipling': 77,
  'captains-courageous': 77,
  'the-second-jungle-book': 77,
  'the-courage-to-be-disliked': 77,
  'a-calendar-of-wisdom': 77,
  'the-death-of-the-beautiful-deer': 76,
  'how-i-came-to-know-fish': 76,
  'incomplete-nature': 76,
  'surfaces-and-essences': 76,
  'maps-of-meaning': 76,
  'the-myth-of-normal': 76,
  'civilized-to-death': 76,
  'streams-in-the-desert': 75,
  'the-body-never-lies': 74,
  'the-symbolic-and-the-real': 74,
  'celestine-prophecy': 74,
  'synergistic-selection': 73,
  'my-life-with-the-walter-boys': 73,
  'knowing-the-score': 72,
  'a-chosen-faith': 72,
  'problem-solving-group-therapy': 71,
  'unfuk-yourself': 70,
  'assimilative-memory': 70,
  'the-addiction-manifesto': 68,
};

export const GREATEST_BOOKS_RANK_ORDER: Record<string, number> = Object.fromEntries(
  Object.keys(GREATEST_BOOKS_SCORES).map((id, index) => [id, index])
);

/**
 * Curated "Greatest Books of All Time" scores (0–100 scale) for notable works not yet
 * imported into the library catalog (used to order and rank the Import Queue consistently
 * with the Available Novels shelf).
 *
 * Keys are normalized titles (lowercase, diacritics stripped, leading articles removed,
 * punctuation collapsed to single spaces). Key insertion order defines the canonical
 * tie-breaker when two books share the same integer score.
 */
export const UNIMPORTED_GREATEST_BOOKS_SCORES: Record<string, number> = {
  // 98–93: Apex World Classics & Foundational Works
  'madame bovary': 97,
  'middlemarch': 96,
  'lolita': 96,
  'aeneid': 95,
  'one thousand and one nights': 95,
  'arabian nights': 95,
  'catcher in the rye': 95,
  'to kill a mockingbird': 95,
  'grapes of wrath': 95,
  'faust': 95,
  'heart of darkness': 94,
  'complete essays': 94,
  'essays': 94,
  'confessions': 94,
  'book of psalms': 94,
  'psalms': 94,
  'scarlet letter': 93,
  'wealth of nations': 93,
  'prince': 93,
  'leviathan': 93,
  'demons': 93,
  'possessed': 93,
  'journey to the west': 93,
  'decameron': 93,
  'oedipus rex': 93,
  'critique of pure reason': 93,

  // 92–88: Enduring Literary & Intellectual Landmarks
  'their eyes were watching god': 92,
  'democracy in america': 92,
  'interpretation of dreams': 92,
  'origins of totalitarianism': 92,
  'catch 22': 92,
  'dead souls': 92,
  'bleak house': 92,
  'red and the black': 92,
  'tristram shandy': 92,
  'life and opinions of tristram shandy gentleman': 92,
  'gargantua and pantagruel': 92,
  'tale of genji': 92,
  'things fall apart': 92,
  'lord of the flies': 91,
  'passage to india': 91,
  'plague': 91,
  'tin drum': 91,
  'midnights children': 91,
  'pedro paramo': 91,
  'portrait of a lady': 91,
  'sentimental education': 91,
  'histories': 91,
  'history of the peloponnesian war': 91,
  'analects': 91,
  'social contract': 91,
  'if this is a man': 91,
  'survival in auschwitz': 91,
  'diary of a young girl': 91,
  'room of ones own': 91,
  'second sex': 91,
  'fathers and sons': 91,
  'structure of scientific revolutions': 91,
  'on liberty': 91,
  'art of war': 91,
  'count of monte cristo': 91,
  'fear and trembling': 91,
  'mans search for meaning': 91,
  'oresteia': 90,
  'medea': 90,
  'antigone': 90,
  'politics': 90,
  'dhammapada': 90,
  'gulag archipelago': 90,
  'vanity fair': 90,
  'tess of the durbervilles': 90,
  'pere goriot': 90,
  'charterhouse of parma': 90,
  'buddenbrooks': 90,
  'sons and lovers': 90,
  'nostromo': 90,
  'for whom the bell tolls': 90,
  'farewell to arms': 90,
  'east of eden': 90,
  'of mice and men': 90,
  'age of innocence': 90,
  'little prince': 90,
  'in cold blood': 90,
  'silent spring': 90,
  'history of the decline and fall of the roman empire': 90,
  'decline and fall of the roman empire': 90,
  'varieties of religious experience': 90,
  'education of henry adams': 90,
  'brief history of time': 90,
  'adventures of tom sawyer': 90,
  'dracula': 90,
  'hobbit': 90,
  'narrative of the life of frederick douglass': 90,
  'night': 90,
  'invisible cities': 90,
  'left hand of darkness': 90,
  'myth of sisyphus': 90,
  'letters from a stoic': 90,
  'discourses and selected writings': 90,
  'discourses': 90,
  'name of the rose': 89,
  'man without qualities': 89,
  'berlin alexanderplatz': 89,
  'waiting for godot': 89,
  'molloy': 89,
  'under the volcano': 89,
  'pale fire': 89,
  'good soldier': 89,
  'jude the obscure': 89,
  'germinal': 89,
  'hunchback of notre dame': 89,
  'three musketeers': 89,
  'oliver twist': 89,
  'christmas carol': 89,
  'awakening': 89,
  'my antonia': 89,
  'native son': 89,
  'go tell it on the mountain': 89,
  'song of solomon': 89,
  'on the road': 89,
  'clockwork orange': 89,
  'one flew over the cuckoos nest': 89,
  'all quiet on the western front': 89,
  'treasure island': 89,
  'thinking fast and slow': 89,
  'selfish gene': 89,
  'crying of lot 49': 89,
  'white noise': 89,
  'logic of scientific discovery': 89,
  'imitation of christ': 88,
  'panchatantra': 88,
  'homage to catalonia': 88,
  'wizard of earthsea': 88,
  'do androids dream of electric sheep': 88,
  'darkness at noon': 88,
  'prophet': 88,
  'lion the witch and the wardrobe': 88,
  'road to serfdom': 88,
  'blood meridian': 88,
  'handmaids tale': 88,
  'dream of the red chamber': 88,
  'mahabharata': 88,
  'ramayana': 88,
  'beowulf': 88,
  'shahnameh': 88,
  'ethics': 88,
  'meditations on first philosophy': 88,
  'enquiry concerning human understanding': 88,
  'being and time': 88,
  'philosophical investigations': 88,
  'theory of justice': 88,
  'federalist papers': 88,
  'souls of black folk': 88,
  'autobiography of malcolm x': 88,
  'confessions of jean jacques rousseau': 88,
  'doctor zhivago': 88,
  'leopard': 88,
  'charlottes web': 88,

  // 87–80: Major Classics & Highly Acclaimed Modern Works
  'unbearable lightness of being': 87,
  'love in the time of cholera': 87,
  'savage detectives': 87,
  '2666': 87,
  'remains of the day': 87,
  'never let me go': 87,
  'atonement': 87,
  'rebecca': 87,
  'brideshead revisited': 87,
  'secret history': 87,
  'speak memory': 87,
  'foundation': 87,
  'dispossessed': 87,
  'neuromancer': 87,
  'childhoods end': 87,
  'solaris': 87,
  'war of the worlds': 87,
  'twenty thousand leagues under the sea': 87,
  'around the world in eighty days': 87,
  'dolls house': 87,
  'cherry orchard': 87,
  'uncle vanya': 87,
  'seagull': 87,
  'importance of being earnest': 87,
  'cyrano de bergerac': 87,
  'memories dreams reflections': 87,
  'silmarillion': 87,
  'zen and the art of motorcycle maintenance': 86,
  'man and his symbols': 86,
  'mere christianity': 86,
  'guns germs and steel': 86,
  'sapiens a brief history of humankind': 86,
  'sapiens': 86,
  'cosmos': 86,
  'elements of style': 86,
  'art of loving': 86,
  'escape from freedom': 86,
  'denial of death': 86,
  'poverty of historicism': 85,
  'plain tales from the hills': 85,
  'mythical man month': 85,
  'double helix': 85,
  'power of myth': 85,
  'restaurant at the end of the universe': 84,
  'flow psychology of optimal experience': 84,
  'flow': 84,
  'origins and history of consciousness': 83,
  'body keeps the score': 83,
  'finite and infinite games': 82,
  'soul of a new machine': 82,
  'loves executioner and other tales of psychotherapy': 81,
  'loves executioner': 81,
  'power of now': 81,
  'moneyball art of winning an unfair game': 81,
  'moneyball': 81,
  'i am a strange loop': 80,
  'in the realm of hungry ghosts': 80,
  'atomic habits': 80,
  'symbolic species': 80,

  // 79–75: Notable Modern & Specialized Works
  'art of doing science and engineering': 79,
  'inner game of tennis': 79,
  'where wizards stay up late': 78,
  'crucial conversations': 78,
};

const UNIMPORTED_RANK_ORDER: Record<string, number> = Object.fromEntries(
  Object.keys(UNIMPORTED_GREATEST_BOOKS_SCORES).map((key, index) => [key, index])
);

function normalizeTitleForGreatestBooksLookup(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/^(?:the|a|an)\s+/i, '')
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function toKebabSlug(normalizedTitle: string): string {
  return normalizedTitle.replace(/\s+/g, '-');
}

export function getGreatestBooksScore(novelId: string): number | null {
  return Object.prototype.hasOwnProperty.call(GREATEST_BOOKS_SCORES, novelId)
    ? GREATEST_BOOKS_SCORES[novelId]
    : null;
}

export interface GreatestBooksLookupResult {
  score: number | null;
  rank: number;
}

const PERSISTED_DYNAMIC_SCORES_STORAGE_KEY = 'greatest_books_persisted_scores_v1';
const MAX_PERSISTED_DYNAMIC_SCORES = 2500;
const persistedDynamicScores = new Map<string, number>();
let dynamicScoresLoaded = false;

function ensureDynamicScoresLoaded(): void {
  if (dynamicScoresLoaded) return;
  dynamicScoresLoaded = true;
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const raw = window.localStorage.getItem(PERSISTED_DYNAMIC_SCORES_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return;
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      const num = Number(v);
      if (k && Number.isFinite(num) && num >= 1 && num <= 100) {
        persistedDynamicScores.set(k, Math.round(num));
      }
    }
  } catch {
    // Ignore storage read errors
  }
}

function flushDynamicScoresToStorage(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const entries = Array.from(persistedDynamicScores.entries()).slice(
      -MAX_PERSISTED_DYNAMIC_SCORES
    );
    window.localStorage.setItem(
      PERSISTED_DYNAMIC_SCORES_STORAGE_KEY,
      JSON.stringify(Object.fromEntries(entries))
    );
  } catch {
    // Ignore storage write errors
  }
}

const GENERIC_SCORE_AUTHORS = new Set([
  'unknown',
  'anonymous',
  'traditional',
  'various',
  'various authors',
  'multiple authors',
  'ancient vedic sages',
]);

const SCORE_AUTHOR_PARTICLES = new Set([
  'von',
  'van',
  'der',
  'den',
  'del',
  'della',
  'de',
  'la',
  'le',
  'da',
  'di',
  'du',
  'st',
  'saint',
  'jr',
  'sr',
  'ii',
  'iii',
]);

let catalogAuthorByIdCache: Map<string, string> | null = null;

function getCatalogAuthorById(): Map<string, string> {
  if (!catalogAuthorByIdCache) {
    catalogAuthorByIdCache = new Map(NOVELS_METADATA.map((n) => [n.id, n.author]));
  }
  return catalogAuthorByIdCache;
}

function normalizeAuthorForScoreLookup(raw: string): string {
  return raw
    .replace(/\([^)]*\)/g, ' ')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’`.]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function extractScoreAuthorSurnames(raw: string): string[] {
  const cleaned = raw
    .replace(/\([^)]*\)/g, ' ')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  const segments = cleaned.split(/\s*(?:&|,|;|\band\b)\s*/i);
  const surnames: string[] = [];
  for (const segment of segments) {
    const tokens = segment
      .replace(/['’`.]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()
      .split(/\s+/)
      .filter((t) => t.length >= 4 && !SCORE_AUTHOR_PARTICLES.has(t));
    if (tokens.length > 0) surnames.push(tokens[tokens.length - 1]);
  }
  return Array.from(new Set(surnames));
}

function authorsCompatibleForScoreLookup(authorA?: string, authorB?: string): boolean {
  if (!authorA || !authorB) return true;
  const normA = normalizeAuthorForScoreLookup(authorA);
  const normB = normalizeAuthorForScoreLookup(authorB);
  if (!normA || !normB || GENERIC_SCORE_AUTHORS.has(normA) || GENERIC_SCORE_AUTHORS.has(normB)) {
    return true;
  }
  if (normA === normB || normA.includes(normB) || normB.includes(normA)) {
    return true;
  }
  if (normA.replace(/\s+/g, '') === normB.replace(/\s+/g, '')) {
    return true;
  }
  const surnamesA = extractScoreAuthorSurnames(authorA);
  const surnamesB = new Set(extractScoreAuthorSurnames(authorB));
  if (!surnamesA.some((s) => surnamesB.has(s))) {
    return false;
  }
  const tokensA = normA.split(' ').filter(Boolean);
  const tokensB = normB.split(' ').filter(Boolean);
  if (
    tokensA.length >= 2 &&
    tokensB.length >= 2 &&
    !authorA.includes('&') &&
    !authorB.includes('&') &&
    !authorA.includes(',') &&
    !authorB.includes(',')
  ) {
    const firstA = tokensA[0];
    const firstB = tokensB[0];
    if (
      firstA !== firstB &&
      !(firstA.length === 1 && firstB.startsWith(firstA)) &&
      !(firstB.length === 1 && firstA.startsWith(firstB))
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Registers persisted Greatest Books scores discovered via By Author lookups
 * so they remain available across reloads and inside the Import Queue.
 */
export function registerPersistedGreatestBooksScores(
  items: Array<{ title: string; author?: string; greatestBooksScore?: number | null }>
): void {
  ensureDynamicScoresLoaded();
  let changed = false;
  for (const item of items) {
    const rawScore = item.greatestBooksScore;
    if (typeof rawScore !== 'number' || !Number.isFinite(rawScore)) continue;
    const clamped = Math.round(rawScore);
    if (clamped < 1 || clamped > 100) continue;

    const fullNorm = normalizeTitleForGreatestBooksLookup(item.title);
    const beforeSubtitle = normalizeTitleForGreatestBooksLookup(
      item.title.split(/\s*(?::|—|–|\s-\s)\s*/)[0] ?? item.title
    );
    const normAuthor = item.author ? normalizeAuthorForScoreLookup(item.author) : '';
    const useScopedKey = Boolean(normAuthor && !GENERIC_SCORE_AUTHORS.has(normAuthor));

    for (const norm of [fullNorm, beforeSubtitle]) {
      if (!norm) continue;
      const storageKey = useScopedKey ? `${normAuthor}::${norm}` : norm;
      if (persistedDynamicScores.get(storageKey) !== clamped) {
        persistedDynamicScores.set(storageKey, clamped);
        changed = true;
      }
    }
  }
  if (changed) {
    flushDynamicScoresToStorage();
  }
}

/**
 * Resolves a Greatest Books score + canonical tie-break rank for any library or queued book
 * using its imported novel ID (if known) or normalized title (validated against author when provided).
 */
export function lookupGreatestBooksEntry(book: {
  id?: string;
  importedNovelId?: string;
  title: string;
  author?: string;
}): GreatestBooksLookupResult {
  const directIds = [book.importedNovelId, book.id].filter(
    (v): v is string => typeof v === 'string' && v.trim().length > 0
  );
  for (const id of directIds) {
    const score = getGreatestBooksScore(id);
    if (score !== null) {
      return {
        score,
        rank: GREATEST_BOOKS_RANK_ORDER[id] ?? Number.MAX_SAFE_INTEGER,
      };
    }
  }

  const fullNorm = normalizeTitleForGreatestBooksLookup(book.title);
  const beforeSubtitle = normalizeTitleForGreatestBooksLookup(
    book.title.split(/\s*(?::|—|–|\s-\s)\s*/)[0] ?? book.title
  );
  const titleCandidates = Array.from(
    new Set([fullNorm, beforeSubtitle].filter((s) => s.length > 0))
  );
  const catalogAuthors = getCatalogAuthorById();

  for (const norm of titleCandidates) {
    if (Object.prototype.hasOwnProperty.call(UNIMPORTED_GREATEST_BOOKS_SCORES, norm)) {
      return {
        score: UNIMPORTED_GREATEST_BOOKS_SCORES[norm],
        rank: 10000 + (UNIMPORTED_RANK_ORDER[norm] ?? 9999),
      };
    }
    const slug = toKebabSlug(norm);
    const catalogScore = getGreatestBooksScore(slug);
    if (
      catalogScore !== null &&
      authorsCompatibleForScoreLookup(book.author, catalogAuthors.get(slug))
    ) {
      return {
        score: catalogScore,
        rank: GREATEST_BOOKS_RANK_ORDER[slug] ?? Number.MAX_SAFE_INTEGER,
      };
    }
    const theSlug = `the-${slug}`;
    const theCatalogScore = getGreatestBooksScore(theSlug);
    if (
      theCatalogScore !== null &&
      authorsCompatibleForScoreLookup(book.author, catalogAuthors.get(theSlug))
    ) {
      return {
        score: theCatalogScore,
        rank: GREATEST_BOOKS_RANK_ORDER[theSlug] ?? Number.MAX_SAFE_INTEGER,
      };
    }
  }

  ensureDynamicScoresLoaded();
  const normAuthor = book.author ? normalizeAuthorForScoreLookup(book.author) : '';
  const hasSpecificAuthor = Boolean(normAuthor && !GENERIC_SCORE_AUTHORS.has(normAuthor));

  for (const norm of titleCandidates) {
    if (hasSpecificAuthor) {
      const scopedScore = persistedDynamicScores.get(`${normAuthor}::${norm}`);
      if (scopedScore !== undefined) {
        return {
          score: scopedScore,
          rank: 50000,
        };
      }
    }
    // Only fall back to legacy unscoped title key when no author is specified
    // or when the title doesn't collide with a different author's catalog book.
    const dynamicScore = persistedDynamicScores.get(norm);
    if (dynamicScore !== undefined) {
      const slug = toKebabSlug(norm);
      const theSlug = `the-${slug}`;
      const collidesWithOtherCatalogAuthor =
        hasSpecificAuthor &&
        ((catalogAuthors.has(slug) &&
          !authorsCompatibleForScoreLookup(book.author, catalogAuthors.get(slug))) ||
          (catalogAuthors.has(theSlug) &&
            !authorsCompatibleForScoreLookup(book.author, catalogAuthors.get(theSlug))));
      if (!collidesWithOtherCatalogAuthor) {
        return {
          score: dynamicScore,
          rank: 50000,
        };
      }
    }
  }

  return { score: null, rank: Number.MAX_SAFE_INTEGER };
}

export function getGreatestBooksScoreForBook(book: {
  id?: string;
  importedNovelId?: string;
  title: string;
  author?: string;
}): number | null {
  return lookupGreatestBooksEntry(book).score;
}

export function compareByGreatestBooks(
  a: { id?: string; importedNovelId?: string; title: string; author?: string },
  b: { id?: string; importedNovelId?: string; title: string; author?: string }
): number {
  const aEntry = lookupGreatestBooksEntry(a);
  const bEntry = lookupGreatestBooksEntry(b);

  if (aEntry.score !== null && bEntry.score === null) return -1;
  if (aEntry.score === null && bEntry.score !== null) return 1;

  if (aEntry.score !== null && bEntry.score !== null) {
    if (aEntry.score !== bEntry.score) return bEntry.score - aEntry.score;
    if (aEntry.rank !== bEntry.rank) return aEntry.rank - bEntry.rank;
  }

  return a.title.replace(/^The\s+/i, '').localeCompare(b.title.replace(/^The\s+/i, ''));
}
