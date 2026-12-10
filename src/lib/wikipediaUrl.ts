import type { NovelMetadata } from '../types';

const WIKIPEDIA_HOST_RE = /^https?:\/\/([a-z0-9-]+\.)?wikipedia\.org\//i;

/**
 * Direct canonical English Wikipedia article URLs for catalog books whose
 * `homepage` points to a source-text archive (e.g., Project Gutenberg) rather
 * than Wikipedia, especially where titles require disambiguation.
 */
const WIKIPEDIA_URL_OVERRIDES: Record<string, string> = {
  'the-dead': 'https://en.wikipedia.org/wiki/The_Dead_(Joyce_short_story)',
  'great-gatsby': 'https://en.wikipedia.org/wiki/The_Great_Gatsby',
  'pride-prejudice': 'https://en.wikipedia.org/wiki/Pride_and_Prejudice',
  'mansfield-park': 'https://en.wikipedia.org/wiki/Mansfield_Park',
  'romeo-juliet': 'https://en.wikipedia.org/wiki/Romeo_and_Juliet',
  '1984': 'https://en.wikipedia.org/wiki/Nineteen_Eighty-Four',
  'crime-punishment': 'https://en.wikipedia.org/wiki/Crime_and_Punishment',
  'the-trial': 'https://en.wikipedia.org/wiki/The_Trial',
  'aesop-fables': 'https://en.wikipedia.org/wiki/Aesop%27s_Fables',
  'animal-farm': 'https://en.wikipedia.org/wiki/Animal_Farm',
  'alice-wonderland': 'https://en.wikipedia.org/wiki/Alice%27s_Adventures_in_Wonderland',
  genesis: 'https://en.wikipedia.org/wiki/Book_of_Genesis',
  'the-sun-also-rises': 'https://en.wikipedia.org/wiki/The_Sun_Also_Rises',
  'war-and-peace': 'https://en.wikipedia.org/wiki/War_and_Peace',
  'a-tale-of-two-cities': 'https://en.wikipedia.org/wiki/A_Tale_of_Two_Cities',
  laches: 'https://en.wikipedia.org/wiki/Laches_(dialogue)',
  'the-republic': 'https://en.wikipedia.org/wiki/Republic_(Plato)',
  'bhagavad-gita': 'https://en.wikipedia.org/wiki/Bhagavad_Gita',
  'das-kapital': 'https://en.wikipedia.org/wiki/Das_Kapital',
  'huckleberry-finn': 'https://en.wikipedia.org/wiki/Adventures_of_Huckleberry_Finn',
  hamlet: 'https://en.wikipedia.org/wiki/Hamlet',
  gilgamesh: 'https://en.wikipedia.org/wiki/Epic_of_Gilgamesh',
  'moby-dick': 'https://en.wikipedia.org/wiki/Moby-Dick',
  'the-odyssey': 'https://en.wikipedia.org/wiki/Odyssey',
  'the-brothers-karamazov': 'https://en.wikipedia.org/wiki/The_Brothers_Karamazov',
  'great-expectations': 'https://en.wikipedia.org/wiki/Great_Expectations',
  emma: 'https://en.wikipedia.org/wiki/Emma_(novel)',
  'nicomachean-ethics': 'https://en.wikipedia.org/wiki/Nicomachean_Ethics',
  'origin-of-species': 'https://en.wikipedia.org/wiki/On_the_Origin_of_Species',
  'king-lear': 'https://en.wikipedia.org/wiki/King_Lear',
  'grimms-fairy-tales': 'https://en.wikipedia.org/wiki/Grimms%27_Fairy_Tales',
  'jane-eyre': 'https://en.wikipedia.org/wiki/Jane_Eyre',
  'gullivers-travels': 'https://en.wikipedia.org/wiki/Gulliver%27s_Travels',
  'sense-and-sensibility': 'https://en.wikipedia.org/wiki/Sense_and_Sensibility',
  persuasion: 'https://en.wikipedia.org/wiki/Persuasion_(novel)',
  meditations: 'https://en.wikipedia.org/wiki/Meditations',
  'wuthering-heights': 'https://en.wikipedia.org/wiki/Wuthering_Heights',
  'hadji-murad': 'https://en.wikipedia.org/wiki/Hadji_Murat_(novel)',
  'lost-time': 'https://en.wikipedia.org/wiki/In_Search_of_Lost_Time',
  'the-idiot': 'https://en.wikipedia.org/wiki/The_Idiot',
  'the-magic-mountain': 'https://en.wikipedia.org/wiki/The_Magic_Mountain',
  candide: 'https://en.wikipedia.org/wiki/Candide',
  'the-castle': 'https://en.wikipedia.org/wiki/The_Castle_(novel)',
  ecclesiastes: 'https://en.wikipedia.org/wiki/Ecclesiastes',
  'a-confession': 'https://en.wikipedia.org/wiki/A_Confession',
  resurrection: 'https://en.wikipedia.org/wiki/Resurrection_(Tolstoy_novel)',
  'what-is-art': 'https://en.wikipedia.org/wiki/What_Is_Art%3F',
  siddhartha: 'https://en.wikipedia.org/wiki/Siddhartha_(novel)',
  steppenwolf: 'https://en.wikipedia.org/wiki/Steppenwolf_(novel)',
  'don-quixote': 'https://en.wikipedia.org/wiki/Don_Quixote',
  'the-tempest': 'https://en.wikipedia.org/wiki/The_Tempest',
  'andersen-fairy-tales': 'https://en.wikipedia.org/wiki/Hans_Christian_Andersen#Fairy_tales',
  'robinson-crusoe': 'https://en.wikipedia.org/wiki/Robinson_Crusoe',
  'autobiography-of-benjamin-franklin': 'https://en.wikipedia.org/wiki/The_Autobiography_of_Benjamin_Franklin',
  'mrs-dalloway': 'https://en.wikipedia.org/wiki/Mrs_Dalloway',
  'romance-of-the-three-kingdoms': 'https://en.wikipedia.org/wiki/Romance_of_the_Three_Kingdoms',
  'surfaces-and-essences': 'https://en.wikipedia.org/wiki/Surfaces_and_Essences',
  'doctor-faustus': 'https://en.wikipedia.org/wiki/Doctor_Faustus_(play)',
  metamorphoses: 'https://en.wikipedia.org/wiki/Metamorphoses',
  'divine-comedy': 'https://en.wikipedia.org/wiki/Divine_Comedy',
  'leaves-of-grass': 'https://en.wikipedia.org/wiki/Leaves_of_Grass',
  'poems-of-emily-dickinson': 'https://en.wikipedia.org/wiki/Emily_Dickinson',
  'the-invisible-man': 'https://en.wikipedia.org/wiki/The_Invisible_Man',
  'paradise-lost': 'https://en.wikipedia.org/wiki/Paradise_Lost',
  ulysses: 'https://en.wikipedia.org/wiki/Ulysses_(novel)',
  job: 'https://en.wikipedia.org/wiki/Book_of_Job',
  rumi: 'https://en.wikipedia.org/wiki/Rumi',
  'the-story-of-my-life': 'https://en.wikipedia.org/wiki/The_Story_of_My_Life_(biography)',
  'the-sound-and-the-fury': 'https://en.wikipedia.org/wiki/The_Sound_and_the_Fury',
  'as-i-lay-dying': 'https://en.wikipedia.org/wiki/As_I_Lay_Dying',
  'jekyll-and-hyde': 'https://en.wikipedia.org/wiki/Strange_Case_of_Dr_Jekyll_and_Mr_Hyde',
  'the-jungle-book': 'https://en.wikipedia.org/wiki/The_Jungle_Book',
  'the-second-jungle-book': 'https://en.wikipedia.org/wiki/The_Second_Jungle_Book',
  'captains-courageous': 'https://en.wikipedia.org/wiki/Captains_Courageous',
  kim: 'https://en.wikipedia.org/wiki/Kim_(novel)',
  'just-so-stories': 'https://en.wikipedia.org/wiki/Just_So_Stories',
  'the-man-who-would-be-king': 'https://en.wikipedia.org/wiki/The_Man_Who_Would_Be_King',
  'poems-of-rudyard-kipling': 'https://en.wikipedia.org/wiki/Rudyard_Kipling',
  'streams-in-the-desert': 'https://en.wikipedia.org/wiki/Streams_in_the_Desert',
  'hackers-and-painters': 'https://en.wikipedia.org/wiki/Hackers_%26_Painters',
  middlemarch: 'https://en.wikipedia.org/wiki/Middlemarch',
  'the-aeneid': 'https://en.wikipedia.org/wiki/Aeneid',
  'one-thousand-and-one-nights': 'https://en.wikipedia.org/wiki/One_Thousand_and_One_Nights',
  'heart-of-darkness': 'https://en.wikipedia.org/wiki/Heart_of_Darkness',
  'bleak-house': 'https://en.wikipedia.org/wiki/Bleak_House',
  'the-red-and-the-black': 'https://en.wikipedia.org/wiki/The_Red_and_the_Black',
  'tristram-shandy': 'https://en.wikipedia.org/wiki/The_Life_and_Opinions_of_Tristram_Shandy,_Gentleman',
  'gargantua-and-pantagruel': 'https://en.wikipedia.org/wiki/Gargantua_and_Pantagruel',
  'the-tale-of-genji': 'https://en.wikipedia.org/wiki/The_Tale_of_Genji',
  'the-good-soldier': 'https://en.wikipedia.org/wiki/The_Good_Soldier',
  'jude-the-obscure': 'https://en.wikipedia.org/wiki/Jude_the_Obscure',
  'the-history-of-the-decline-and-fall-of-the-roman-empire':
    'https://en.wikipedia.org/wiki/The_History_of_the_Decline_and_Fall_of_the_Roman_Empire',
  'the-varieties-of-religious-experience':
    'https://en.wikipedia.org/wiki/The_Varieties_of_Religious_Experience',
  germinal: 'https://en.wikipedia.org/wiki/Germinal_(novel)',
  'the-hunchback-of-notre-dame': 'https://en.wikipedia.org/wiki/The_Hunchback_of_Notre-Dame',
  'the-three-musketeers': 'https://en.wikipedia.org/wiki/The_Three_Musketeers',
  'oliver-twist': 'https://en.wikipedia.org/wiki/Oliver_Twist',
  'a-christmas-carol': 'https://en.wikipedia.org/wiki/A_Christmas_Carol',
  'the-awakening': 'https://en.wikipedia.org/wiki/The_Awakening_(Chopin_novel)',
  'my-antonia': 'https://en.wikipedia.org/wiki/My_%C3%81ntonia',
  'all-quiet-on-the-western-front': 'https://en.wikipedia.org/wiki/All_Quiet_on_the_Western_Front',
  'dream-of-the-red-chamber': 'https://en.wikipedia.org/wiki/Dream_of_the_Red_Chamber',
  'the-mahabharata': 'https://en.wikipedia.org/wiki/Mahabharata',
  'the-ramayana': 'https://en.wikipedia.org/wiki/Ramayana',
  beowulf: 'https://en.wikipedia.org/wiki/Beowulf',
  'the-shahnameh': 'https://en.wikipedia.org/wiki/Shahnameh',
  ethics: 'https://en.wikipedia.org/wiki/Ethics_(Spinoza_book)',
  'meditations-on-first-philosophy': 'https://en.wikipedia.org/wiki/Meditations_on_First_Philosophy',
  'an-enquiry-concerning-human-understanding':
    'https://en.wikipedia.org/wiki/An_Enquiry_Concerning_Human_Understanding',
  'the-federalist-papers': 'https://en.wikipedia.org/wiki/The_Federalist_Papers',
  'the-souls-of-black-folk': 'https://en.wikipedia.org/wiki/The_Souls_of_Black_Folk',
  'the-confessions-of-jean-jacques-rousseau': 'https://en.wikipedia.org/wiki/Confessions_(Rousseau)',
  'the-elements-of-style': 'https://en.wikipedia.org/wiki/The_Elements_of_Style',
  'the-dream-of-a-ridiculous-man': 'https://en.wikipedia.org/wiki/The_Dream_of_a_Ridiculous_Man',
  'richard-ii': 'https://en.wikipedia.org/wiki/Richard_II_(play)',
  'henry-iv-part-2': 'https://en.wikipedia.org/wiki/Henry_IV,_Part_2',
  'troilus-and-cressida': 'https://en.wikipedia.org/wiki/Troilus_and_Cressida',
  'the-merry-wives-of-windsor': 'https://en.wikipedia.org/wiki/The_Merry_Wives_of_Windsor',
  'king-john': 'https://en.wikipedia.org/wiki/King_John_(play)',
  'alls-well-that-ends-well': 'https://en.wikipedia.org/wiki/All%27s_Well_That_Ends_Well',
  'the-cossacks': 'https://en.wikipedia.org/wiki/The_Cossacks_(novel)',
  'the-house-of-the-dead': 'https://en.wikipedia.org/wiki/The_House_of_the_Dead_(novel)',
  'the-kingdom-of-god-is-within-you': 'https://en.wikipedia.org/wiki/The_Kingdom_of_God_Is_Within_You',
  'poor-folk': 'https://en.wikipedia.org/wiki/Poor_Folk',
  'the-gambler': 'https://en.wikipedia.org/wiki/The_Gambler_(novel)',
  'in-our-time': 'https://en.wikipedia.org/wiki/In_Our_Time_(short_story_collection)',
  'men-without-women': 'https://en.wikipedia.org/wiki/Men_Without_Women_(short_story_collection)',
  'dombey-and-son': 'https://en.wikipedia.org/wiki/Dombey_and_Son',
  'martin-chuzzlewit': 'https://en.wikipedia.org/wiki/Martin_Chuzzlewit',
  'the-old-curiosity-shop': 'https://en.wikipedia.org/wiki/The_Old_Curiosity_Shop',
  'the-double': 'https://en.wikipedia.org/wiki/The_Double_(Dostoevsky_novel)',
  'barnaby-rudge': 'https://en.wikipedia.org/wiki/Barnaby_Rudge',
  'the-mystery-of-edwin-drood': 'https://en.wikipedia.org/wiki/The_Mystery_of_Edwin_Drood',
  'sketches-by-boz': 'https://en.wikipedia.org/wiki/Sketches_by_Boz',
  'father-sergius': 'https://en.wikipedia.org/wiki/Father_Sergius',
  'what-i-believe': 'https://en.wikipedia.org/wiki/What_I_Believe_(Tolstoy_essay)',
  'the-fruits-of-enlightenment': 'https://en.wikipedia.org/wiki/The_Fruits_of_Enlightenment',
  'american-notes': 'https://en.wikipedia.org/wiki/American_Notes',
  'pictures-from-italy': 'https://en.wikipedia.org/wiki/Pictures_from_Italy',
  mosquitoes: 'https://en.wikipedia.org/wiki/Mosquitoes_(novel)',
  'the-chimes': 'https://en.wikipedia.org/wiki/The_Chimes',
  'the-cricket-on-the-hearth': 'https://en.wikipedia.org/wiki/The_Cricket_on_the_Hearth',
  'the-haunted-man-and-the-ghosts-bargain':
    'https://en.wikipedia.org/wiki/The_Haunted_Man_and_the_Ghost%27s_Bargain',
  'the-battle-of-life': 'https://en.wikipedia.org/wiki/The_Battle_of_Life',
  'a-childs-history-of-england': 'https://en.wikipedia.org/wiki/A_Child%27s_History_of_England',
  'netochka-nezvanova': 'https://en.wikipedia.org/wiki/Netochka_Nezvanova',
  'the-village-of-stepanchikovo': 'https://en.wikipedia.org/wiki/The_Village_of_Stepanchikovo',
  'uncles-dream': 'https://en.wikipedia.org/wiki/Uncle%27s_Dream',
};

export function getDirectWikipediaUrl(
  metadata: Pick<NovelMetadata, 'id' | 'homepage' | 'wikipediaUrl'>,
): string | undefined {
  if (metadata.wikipediaUrl && WIKIPEDIA_HOST_RE.test(metadata.wikipediaUrl)) {
    return metadata.wikipediaUrl;
  }
  if (metadata.homepage && WIKIPEDIA_HOST_RE.test(metadata.homepage)) {
    return metadata.homepage;
  }
  return WIKIPEDIA_URL_OVERRIDES[metadata.id];
}

export function getBookWikipediaUrl(
  metadata: Pick<NovelMetadata, 'id' | 'title' | 'author' | 'homepage' | 'wikipediaUrl'>,
): string {
  const direct = getDirectWikipediaUrl(metadata);
  if (direct) {
    return direct;
  }
  const query = metadata.author
    ? `${metadata.title} ${metadata.author}`
    : metadata.title;
  return `https://en.wikipedia.org/wiki/Special:Search?search=${encodeURIComponent(query)}&go=Go`;
}
