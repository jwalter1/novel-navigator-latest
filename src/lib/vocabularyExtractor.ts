import { Character, Novel } from '../types';
import type { SupportedLanguage } from '../i18n/translations';
import { isCommonEnglishWord } from './top10000CommonWords';
import { MEMORY_BUDGET } from './memoryBudget';

export type VocabDifficulty = 'Elevated' | 'Literary' | 'Arcane';
export type VocabStudyStatus = 'unreviewed' | 'learning' | 'mastered';

export interface VocabContextLine {
  speakerName: string;
  speakerId?: string;
  text: string;
  dialogueIndex: number;
}

export interface VocabOccurrence {
  chapterIndex: number;
  chapterTitle: string;
  sceneIndex: number;
  sceneTitle: string;
  dialogueIndex: number;
  speakerId: string;
  speakerName: string;
  lineText: string;
  matchedForm: string;
  matchStart: number;
  matchEnd: number;
  prevLines: VocabContextLine[];
  nextLines: VocabContextLine[];
  background?: string;
}

export interface VocabEntry {
  id: string;
  word: string;
  language?: SupportedLanguage;
  partOfSpeech?: string;
  phonetic?: string;
  difficulty?: VocabDifficulty;
  definition?: string;
  contextualNuance?: string;
  etymology?: string;
  synonyms?: string[];
  exampleSentence?: string;
  status: VocabStudyStatus;
  isSaved: boolean;
  isCustom?: boolean;
  enrichedByAi: boolean;
  note?: string;
  frequency: number;
  occurrences: VocabOccurrence[];
  createdAt: number;
  updatedAt: number;
}

export interface VocabCandidate {
  id: string;
  word: string;
  score: number;
  frequency: number;
  occurrences: VocabOccurrence[];
}

export function buildUnicodeWordRegex(word: string, flags = 'giu'): RegExp {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![\\p{L}\\p{M}])(${escaped})(?![\\p{L}\\p{M}])`, flags);
}

export function sanitizeVocabWordId(raw: string, language?: SupportedLanguage): string {
  const rawTrimmed = (raw || '').trim();
  const safeLang =
    language && language !== 'en' ? language.trim().toLowerCase().slice(0, 8) : '';
  const alreadyPrefixed =
    safeLang && rawTrimmed.toLowerCase().startsWith(`${safeLang}__`);

  const normalized = rawTrimmed
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const baseId = (normalized || `word_${Math.abs(hashStringSimple(rawTrimmed))}`).slice(
    0,
    safeLang && !alreadyPrefixed ? 96 - (safeLang.length + 2) : 96,
  );
  if (safeLang && !alreadyPrefixed) {
    return `${safeLang}__${baseId}`.slice(0, 96);
  }
  return baseId;
}

/**
 * Extracts a single clean vocabulary word from highlighted/selected text.
 * Supports Latin/accented (Spanish, French, German, etc.), Cyrillic, Greek, Arabic, Hebrew, and CJK.
 * Returns null when selection is empty, contains multiple words, or is not a valid word.
 */
export function extractSingleVocabWord(rawText: string): string | null {
  const trimmed = (rawText || '').trim();
  if (!trimmed || /\s/.test(trimmed)) return null;
  const stripped = trimmed
    .replace(/^[^\p{L}\p{M}]+|[^\p{L}\p{M}]+$/gu, '')
    .replace(/['’]s$/i, '');
  if (!stripped) return null;
  const hasCjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(
    stripped,
  );
  if (!hasCjk && stripped.length < 2) return null;
  if (!/^[\p{L}\p{M}]+(?:['’-][\p{L}\p{M}]+)*$/u.test(stripped)) {
    return null;
  }
  return stripped.normalize('NFC').toLowerCase();
}

function hashStringSimple(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// High-frequency everyday English words + simple inflections & literary structural words to skip
const COMMON_WORDS = new Set([
  'the', 'be', 'to', 'of', 'and', 'a', 'in', 'that', 'have', 'i', 'it', 'for', 'not', 'on', 'with',
  'he', 'as', 'you', 'do', 'at', 'this', 'but', 'his', 'by', 'from', 'they', 'we', 'say', 'her',
  'she', 'or', 'an', 'will', 'my', 'one', 'all', 'would', 'there', 'their', 'what', 'so', 'up',
  'out', 'if', 'about', 'who', 'get', 'which', 'go', 'me', 'when', 'make', 'can', 'like', 'time',
  'no', 'just', 'him', 'know', 'take', 'people', 'into', 'year', 'your', 'good', 'some', 'could',
  'them', 'see', 'other', 'than', 'then', 'now', 'look', 'only', 'come', 'its', 'over', 'think',
  'also', 'back', 'after', 'use', 'two', 'how', 'our', 'work', 'first', 'well', 'way', 'even',
  'new', 'want', 'because', 'any', 'these', 'give', 'day', 'most', 'us', 'is', 'are', 'was',
  'were', 'been', 'being', 'has', 'had', 'having', 'does', 'did', 'doing', 'done', 'said',
  'says', 'saying', 'went', 'gone', 'going', 'goes', 'got', 'gotten', 'getting', 'made', 'making',
  'makes', 'knew', 'known', 'knowing', 'knows', 'took', 'taken', 'taking', 'takes', 'saw', 'seen',
  'seeing', 'sees', 'came', 'coming', 'comes', 'thought', 'thinking', 'thinks', 'looked', 'looking',
  'looks', 'used', 'using', 'uses', 'found', 'finding', 'finds', 'find', 'gave', 'given', 'giving',
  'gives', 'told', 'telling', 'tells', 'tell', 'asked', 'asking', 'asks', 'ask', 'called', 'calling',
  'calls', 'call', 'tried', 'trying', 'tries', 'try', 'needed', 'needing', 'needs', 'need', 'felt',
  'feeling', 'feels', 'feel', 'became', 'become', 'becomes', 'becoming', 'left', 'leaving', 'leaves',
  'leave', 'put', 'putting', 'puts', 'meant', 'meaning', 'means', 'mean', 'kept', 'keeping', 'keeps',
  'keep', 'let', 'letting', 'lets', 'began', 'begin', 'begins', 'beginning', 'begun', 'seemed',
  'seeming', 'seems', 'seem', 'helped', 'helping', 'helps', 'help', 'talked', 'talking', 'talks',
  'talk', 'turned', 'turning', 'turns', 'turn', 'started', 'starting', 'starts', 'start', 'showed',
  'shown', 'showing', 'shows', 'show', 'heard', 'hearing', 'hears', 'hear', 'played', 'playing',
  'plays', 'play', 'ran', 'running', 'runs', 'run', 'moved', 'moving', 'moves', 'move', 'lived',
  'living', 'lives', 'live', 'believed', 'believing', 'believes', 'believe', 'held', 'holding',
  'holds', 'hold', 'brought', 'bringing', 'brings', 'bring', 'happened', 'happening', 'happens',
  'happen', 'wrote', 'written', 'writing', 'writes', 'write', 'sat', 'sitting', 'sits', 'sit',
  'stood', 'standing', 'stands', 'stand', 'lost', 'losing', 'loses', 'lose', 'paid', 'paying',
  'pays', 'pay', 'met', 'meeting', 'meets', 'meet', 'included', 'including', 'includes', 'include',
  'continued', 'continuing', 'continues', 'continue', 'set', 'setting', 'sets', 'learned', 'learning',
  'learns', 'learn', 'changed', 'changing', 'changes', 'change', 'led', 'leading', 'leads', 'lead',
  'understood', 'understand', 'understands', 'understanding', 'watched', 'watching', 'watches', 'watch',
  'followed', 'following', 'follows', 'follow', 'stopped', 'stopping', 'stops', 'stop', 'created',
  'creating', 'creates', 'create', 'spoke', 'spoken', 'speaking', 'speaks', 'speak', 'read', 'reading',
  'reads', 'allowed', 'allowing', 'allows', 'allow', 'added', 'adding', 'adds', 'add', 'spent',
  'spending', 'spends', 'spend', 'grew', 'grown', 'growing', 'grows', 'grow', 'opened', 'opening',
  'opens', 'open', 'walked', 'walking', 'walks', 'walk', 'won', 'winning', 'wins', 'win', 'offered',
  'offering', 'offers', 'offer', 'remembered', 'remembering', 'remembers', 'remember', 'loved',
  'loving', 'loves', 'love', 'considered', 'considering', 'considers', 'consider', 'appeared',
  'appearing', 'appears', 'appear', 'bought', 'buying', 'buys', 'buy', 'waited', 'waiting', 'waits',
  'wait', 'served', 'serving', 'serves', 'serve', 'died', 'dying', 'dies', 'die', 'sent', 'sending',
  'sends', 'send', 'expected', 'expecting', 'expects', 'expect', 'built', 'building', 'builds',
  'build', 'stayed', 'staying', 'stays', 'stay', 'fell', 'fallen', 'falling', 'falls', 'fall', 'cut',
  'cutting', 'cuts', 'reached', 'reaching', 'reaches', 'reach', 'killed', 'killing', 'kills', 'kill',
  'remained', 'remaining', 'remains', 'remain', 'suggested', 'suggesting', 'suggests', 'suggest',
  'raised', 'raising', 'raises', 'raise', 'passed', 'passing', 'passes', 'pass', 'sold', 'selling',
  'sells', 'sell', 'required', 'requiring', 'requires', 'require', 'reported', 'reporting', 'reports',
  'report', 'decided', 'deciding', 'decides', 'decide', 'pulled', 'pulling', 'pulls', 'pull',
  'about', 'above', 'across', 'actually', 'almost', 'alone', 'along', 'already', 'although',
  'always', 'among', 'animal', 'animals', 'another', 'answer', 'answered', 'anyone', 'anything',
  'anywhere', 'around', 'arrive', 'arrived', 'away', 'beautiful', 'because', 'before', 'behind',
  'below', 'beneath', 'beside', 'besides', 'between', 'beyond', 'black', 'blood', 'board', 'body',
  'books', 'bottom', 'box', 'boy', 'boys', 'bread', 'break', 'breath', 'bridge', 'bright', 'broken',
  'brother', 'brothers', 'brown', 'building', 'buildings', 'burned', 'burning', 'business', 'cannot',
  'captain', 'carried', 'carry', 'carrying', 'case', 'caught', 'cause', 'center', 'certain',
  'certainly', 'chair', 'chance', 'chapter', 'character', 'characters', 'check', 'chest', 'child',
  'children', 'church', 'circle', 'city', 'class', 'clean', 'clear', 'clearly', 'clock', 'close',
  'closed', 'closer', 'clothes', 'cloud', 'clouds', 'coffee', 'cold', 'college', 'color', 'colors',
  'common', 'company', 'complete', 'completely', 'corner', 'could', 'country', 'course', 'cover',
  'covered', 'cross', 'crossed', 'crowd', 'cried', 'crying', 'dance', 'dancing', 'danger', 'dark',
  'darkness', 'daughter', 'dead', 'deal', 'dear', 'death', 'deep', 'deeply', 'different', 'dinner',
  'direction', 'distance', 'doctor', 'does', 'doing', 'dollar', 'dollars', 'door', 'doors', 'double',
  'doubt', 'down', 'drawn', 'dream', 'dreams', 'dress', 'dressed', 'drink', 'drinking', 'drive',
  'driven', 'driving', 'drop', 'dropped', 'during', 'each', 'early', 'earth', 'east', 'easy', 'eat',
  'eating', 'edge', 'either', 'else', 'empty', 'ended', 'ending', 'energy', 'england', 'english',
  'enough', 'enter', 'entered', 'entire', 'escape', 'especially', 'evening', 'ever', 'every',
  'everybody', 'everyone', 'everything', 'everywhere', 'exact', 'exactly', 'example', 'except',
  'excited', 'excuse', 'existence', 'explain', 'explained', 'eyes', 'face', 'faces', 'fact',
  'facts', 'failed', 'fair', 'faith', 'familiar', 'family', 'famous', 'farther', 'fast', 'father',
  'fathers', 'fear', 'feared', 'feeling', 'feelings', 'feet', 'fellow', 'female', 'field', 'fields',
  'fifteen', 'fifth', 'fifty', 'fight', 'fighting', 'figure', 'figures', 'filled', 'final', 'finally',
  'fine', 'finger', 'fingers', 'finish', 'finished', 'fire', 'fires', 'firm', 'fish', 'five',
  'floor', 'flower', 'flowers', 'flying', 'follow', 'food', 'foot', 'force', 'forced', 'forest',
  'forever', 'forget', 'forgot', 'forgotten', 'form', 'former', 'forth', 'forty', 'forward', 'four',
  'fourth', 'france', 'free', 'freedom', 'french', 'fresh', 'friend', 'friends', 'front', 'full',
  'fully', 'funny', 'further', 'future', 'game', 'games', 'garden', 'gate', 'gather', 'gathered',
  'general', 'gentle', 'gentleman', 'gentlemen', 'girl', 'girls', 'glass', 'glasses', 'gold',
  'golden', 'goodness', 'government', 'grass', 'grave', 'gray', 'great', 'greater', 'greatest',
  'greatly', 'green', 'grey', 'ground', 'group', 'groups', 'guard', 'guess', 'guest', 'guests',
  'guide', 'hair', 'half', 'hall', 'hand', 'hands', 'hang', 'hanging', 'happen', 'happened', 'happy',
  'hard', 'hardly', 'hat', 'head', 'heads', 'health', 'heart', 'hearts', 'heat', 'heaven', 'heavy',
  'height', 'held', 'hello', 'help', 'herself', 'high', 'higher', 'highest', 'hill', 'hills',
  'himself', 'history', 'holding', 'hole', 'home', 'honest', 'honor', 'hope', 'hoped', 'hopes',
  'horse', 'horses', 'hospital', 'hot', 'hotel', 'hour', 'hours', 'house', 'houses', 'however',
  'huge', 'human', 'hundred', 'hungry', 'hurry', 'hurt', 'husband', 'idea', 'ideas', 'image',
  'imagine', 'imagined', 'immediately', 'important', 'impossible', 'inches', 'indeed', 'inside',
  'instead', 'interest', 'interested', 'interesting', 'island', 'itself', 'jacket', 'journey',
  'judge', 'jump', 'jumped', 'justice', 'keep', 'keeper', 'kept', 'key', 'kill', 'kind', 'king',
  'kitchen', 'knee', 'knees', 'knew', 'knife', 'knight', 'knock', 'knocked', 'knowing', 'knowledge',
  'known', 'knows', 'lady', 'ladies', 'lake', 'land', 'lands', 'language', 'large', 'larger',
  'largest', 'last', 'late', 'later', 'laugh', 'laughed', 'laughing', 'laughter', 'law', 'laws',
  'lay', 'laying', 'lead', 'leader', 'leaned', 'learn', 'least', 'leather', 'leave', 'leaves',
  'left', 'leg', 'legs', 'less', 'lesson', 'letter', 'letters', 'level', 'library', 'lies', 'life',
  'lift', 'lifted', 'light', 'lights', 'liked', 'likely', 'line', 'lines', 'lips', 'list', 'listen',
  'listened', 'listening', 'little', 'lived', 'lives', 'living', 'local', 'locked', 'london',
  'lonely', 'long', 'longer', 'looked', 'looking', 'lord', 'losing', 'loss', 'lost', 'loud',
  'loudly', 'loved', 'lovely', 'lover', 'loves', 'low', 'lower', 'luck', 'lucky', 'lunch',
  'machine', 'madam', 'made', 'magic', 'main', 'mainly', 'major', 'makes', 'making', 'man',
  'managed', 'manner', 'many', 'march', 'mark', 'marked', 'market', 'marriage', 'married', 'marry',
  'master', 'match', 'material', 'matter', 'matters', 'maybe', 'meal', 'mean', 'meaning', 'means',
  'meant', 'measure', 'meat', 'meet', 'meeting', 'member', 'members', 'memory', 'mentioned', 'merely',
  'message', 'metal', 'middle', 'might', 'mile', 'miles', 'milk', 'million', 'mind', 'minds', 'mine',
  'minute', 'minutes', 'mirror', 'miss', 'missed', 'mistake', 'mixed', 'modern', 'moment',
  'moments', 'money', 'month', 'months', 'moon', 'more', 'morning', 'mornings', 'most', 'mostly',
  'mother', 'mothers', 'motion', 'mountain', 'mountains', 'mouth', 'moved', 'movement', 'moving',
  'much', 'murder', 'music', 'must', 'myself', 'name', 'named', 'names', 'narrow', 'nation',
  'natural', 'naturally', 'nature', 'near', 'nearly', 'necessary', 'neck', 'need', 'needed', 'needs',
  'neither', 'nervous', 'never', 'nevertheless', 'news', 'newspaper', 'next', 'nice', 'night',
  'nights', 'nine', 'nineteen', 'nobody', 'noise', 'none', 'noon', 'nor', 'normal', 'north',
  'nose', 'note', 'noted', 'notes', 'nothing', 'notice', 'noticed', 'number', 'numbers', 'object',
  'objects', 'obviously', 'occasion', 'ocean', 'offer', 'offered', 'office', 'officer', 'often',
  'older', 'oldest', 'once', 'ones', 'only', 'onto', 'open', 'opened', 'opening', 'opinion',
  'opposite', 'order', 'ordered', 'orders', 'ordinary', 'original', 'other', 'others', 'otherwise',
  'ought', 'ourselves', 'outside', 'over', 'owned', 'owner', 'page', 'pages', 'paid', 'pain',
  'paint', 'painted', 'pair', 'palace', 'pale', 'paper', 'papers', 'parents', 'paris', 'park',
  'part', 'particular', 'particularly', 'parts', 'party', 'pass', 'passage', 'passed', 'passing',
  'past', 'path', 'patient', 'pause', 'paused', 'pay', 'paying', 'peace', 'people', 'perhaps',
  'period', 'person', 'personal', 'persons', 'phone', 'phrase', 'pick', 'picked', 'picture',
  'pictures', 'piece', 'pieces', 'place', 'placed', 'places', 'plain', 'plan', 'plane', 'planet',
  'plans', 'plant', 'plants', 'play', 'played', 'playing', 'pleasant', 'please', 'pleased',
  'pleasure', 'plenty', 'pocket', 'poem', 'poems', 'poet', 'poetry', 'point', 'pointed', 'points',
  'police', 'political', 'poor', 'popular', 'position', 'possible', 'possibly', 'post', 'pounds',
  'power', 'powerful', 'practice', 'prepare', 'prepared', 'presence', 'present', 'presented',
  'presently', 'president', 'press', 'pressed', 'pressure', 'pretty', 'prevent', 'previous',
  'price', 'pride', 'priest', 'prince', 'princess', 'principal', 'print', 'printed', 'prison',
  'prisoner', 'private', 'probably', 'problem', 'problems', 'produce', 'produced', 'promise',
  'promised', 'proper', 'properly', 'property', 'protect', 'proud', 'prove', 'proved', 'provide',
  'provided', 'public', 'pull', 'pulled', 'pure', 'purpose', 'push', 'pushed', 'puts', 'putting',
  'quality', 'quarter', 'queen', 'question', 'questions', 'quick', 'quickly', 'quiet', 'quietly',
  'quite', 'race', 'rain', 'raise', 'raised', 'ran', 'range', 'rapidly', 'rare', 'rather', 'reach',
  'reached', 'reaches', 'read', 'reader', 'reading', 'ready', 'real', 'realize', 'realized',
  'really', 'reason', 'reasons', 'recall', 'receive', 'received', 'recent', 'recently', 'recognize',
  'recognized', 'record', 'records', 'red', 'refuse', 'refused', 'regard', 'region', 'regular',
  'relation', 'relations', 'remain', 'remained', 'remains', 'remark', 'remember', 'remembered',
  'repeated', 'replied', 'reply', 'report', 'reported', 'respect', 'rest', 'rested', 'result',
  'results', 'return', 'returned', 'returning', 'rich', 'ride', 'riding', 'right', 'rights', 'ring',
  'rise', 'risen', 'rising', 'river', 'road', 'roads', 'rock', 'rocks', 'rode', 'roll', 'rolled',
  'roof', 'room', 'rooms', 'rose', 'round', 'royal', 'rule', 'rules', 'running', 'runs', 'rush',
  'rushed', 'russian', 'sad', 'safe', 'safety', 'said', 'sail', 'saint', 'sake', 'same', 'sand',
  'sang', 'sat', 'satisfied', 'save', 'saved', 'saying', 'says', 'scene', 'scenes', 'school',
  'science', 'sea', 'search', 'season', 'seat', 'second', 'seconds', 'secret', 'secrets', 'section',
  'seeing', 'seek', 'seem', 'seemed', 'seems', 'seen', 'sees', 'seldom', 'self', 'sell', 'send',
  'sending', 'sense', 'senses', 'sent', 'sentence', 'separate', 'serious', 'seriously', 'servant',
  'servants', 'serve', 'served', 'service', 'sets', 'setting', 'settled', 'seven', 'several',
  'shade', 'shadow', 'shadows', 'shake', 'shaking', 'shall', 'shape', 'share', 'sharp', 'sheet',
  'ship', 'ships', 'shirt', 'shoes', 'shook', 'shoot', 'shop', 'shore', 'short', 'shortly', 'shot',
  'should', 'shoulder', 'shoulders', 'shout', 'shouted', 'show', 'showed', 'shown', 'shows', 'shut',
  'sick', 'side', 'sides', 'sight', 'sign', 'signed', 'signs', 'silence', 'silent', 'silently',
  'silk', 'silver', 'similar', 'simple', 'simply', 'since', 'sing', 'single', 'sister', 'sisters',
  'sit', 'sitting', 'situation', 'six', 'size', 'skin', 'sky', 'sleep', 'sleeping', 'slept',
  'slight', 'slightly', 'slow', 'slowly', 'small', 'smaller', 'smell', 'smile', 'smiled', 'smiling',
  'smoke', 'smooth', 'snow', 'social', 'society', 'soft', 'softly', 'soil', 'sold', 'soldier',
  'soldiers', 'solid', 'somebody', 'somehow', 'someone', 'something', 'sometimes', 'somewhat',
  'somewhere', 'son', 'song', 'songs', 'sons', 'soon', 'sorry', 'sort', 'soul', 'souls', 'sound',
  'sounded', 'sounds', 'south', 'space', 'spain', 'spanish', 'speak', 'speaking', 'speaks',
  'special', 'speech', 'speed', 'spend', 'spent', 'spirit', 'spirits', 'spoke', 'spoken', 'spot',
  'spread', 'spring', 'square', 'stage', 'stairs', 'stand', 'standing', 'stands', 'star', 'stared',
  'staring', 'stars', 'start', 'started', 'starting', 'state', 'stated', 'statement', 'states',
  'station', 'stay', 'stayed', 'steady', 'steam', 'steel', 'step', 'stepped', 'steps', 'stick',
  'still', 'stone', 'stones', 'stood', 'stop', 'stopped', 'store', 'stories', 'storm', 'story',
  'straight', 'strange', 'stranger', 'street', 'streets', 'strength', 'stretched', 'strike',
  'string', 'strong', 'strongly', 'struck', 'struggle', 'student', 'studied', 'study', 'stuff',
  'subject', 'such', 'sudden', 'suddenly', 'suffer', 'suffered', 'suffering', 'sugar', 'suggest',
  'suggested', 'suit', 'summer', 'sun', 'sunday', 'sunlight', 'supper', 'supply', 'support',
  'suppose', 'supposed', 'sure', 'surely', 'surface', 'surprise', 'surprised', 'sweet', 'swim',
  'system', 'table', 'tables', 'tail', 'taken', 'takes', 'taking', 'tale', 'tales', 'talk',
  'talked', 'talking', 'talks', 'tall', 'taste', 'tea', 'teach', 'teacher', 'tears', 'teeth', 'tell',
  'telling', 'tells', 'ten', 'terms', 'terrible', 'test', 'text', 'than', 'thank', 'thanked',
  'thanks', 'that', 'their', 'theirs', 'them', 'themselves', 'then', 'there', 'therefore', 'these',
  'they', 'thick', 'thin', 'thing', 'things', 'think', 'thinking', 'thinks', 'third', 'thirty',
  'this', 'those', 'though', 'thought', 'thoughts', 'thousand', 'thousands', 'three', 'threw',
  'throat', 'through', 'throughout', 'throw', 'thrown', 'thus', 'tide', 'tied', 'till', 'time',
  'times', 'tiny', 'tired', 'title', 'today', 'together', 'told', 'tomorrow', 'tone', 'tongue',
  'tonight', 'took', 'tooth', 'top', 'total', 'touch', 'touched', 'toward', 'towards', 'tower',
  'town', 'track', 'trade', 'train', 'travel', 'traveled', 'tree', 'trees', 'tried', 'tries', 'trip',
  'trouble', 'true', 'truly', 'trust', 'truth', 'trying', 'turn', 'turned', 'turning', 'turns',
  'twelve', 'twenty', 'twice', 'two', 'type', 'uncle', 'under', 'understand', 'understood',
  'unless', 'until', 'upon', 'upper', 'used', 'useful', 'using', 'usual', 'usually', 'valley',
  'value', 'various', 'vast', 'very', 'vessel', 'view', 'village', 'visit', 'visited', 'voice',
  'voices', 'wait', 'waited', 'waiting', 'wake', 'walk', 'walked', 'walking', 'walks', 'wall',
  'walls', 'want', 'wanted', 'wanting', 'wants', 'war', 'warm', 'warned', 'was', 'wash', 'washed',
  'watch', 'watched', 'watching', 'water', 'waters', 'wave', 'waves', 'ways', 'weak', 'wealth',
  'weapon', 'wear', 'wearing', 'weather', 'week', 'weeks', 'weight', 'welcome', 'well', 'went',
  'were', 'west', 'western', 'what', 'whatever', 'wheel', 'when', 'whenever', 'where', 'whereas',
  'wherever', 'whether', 'which', 'while', 'whisper', 'whispered', 'white', 'who', 'whoever',
  'whole', 'whom', 'whose', 'why', 'wide', 'widely', 'wife', 'wild', 'will', 'willing', 'wind',
  'window', 'windows', 'winds', 'wine', 'wing', 'wings', 'winter', 'wire', 'wise', 'wish', 'wished',
  'wishes', 'with', 'within', 'without', 'witness', 'woman', 'women', 'wonder', 'wondered',
  'wonderful', 'wondering', 'wood', 'wooden', 'woods', 'word', 'words', 'wore', 'work', 'worked',
  'workers', 'working', 'works', 'world', 'worlds', 'worn', 'worried', 'worry', 'worse', 'worst',
  'worth', 'would', 'wound', 'write', 'writer', 'writing', 'written', 'wrong', 'wrote', 'yard',
  'yards', 'year', 'years', 'yellow', 'yes', 'yesterday', 'yet', 'yield', 'young', 'younger',
  'your', 'yours', 'yourself', 'yourselves', 'youth',
  // Common archaic / dramatic pronouns & Shakespearean staples so they don't dominate Shakespeare plays
  'thou', 'thee', 'thy', 'thine', 'thyself', 'ye', 'art', 'hast', 'hath', 'doth', 'dost', 'shalt',
  'wilt', 'canst', 'shouldst', 'wouldst', 'couldst', 'mayst', 'mightst', 'ere', 'whence', 'whither',
  'thither', 'hither', 'wherefore', 'prithee', 'marry', 'alas', 'forsooth', 'methinks', 'nay', 'aye',
  'yea', 'sirrah', 'madam', 'mistress', 'goodly', 'fairly', 'verily', 'perchance', 'haply',
  // Contraction fragments & editorial boilerplate
  'don', 'didn', 'doesn', 'won', 'wouldn', 'couldn', 'shouldn', 'isn', 'aren', 'wasn', 'weren',
  'hasn', 'haven', 'hadn', 'can', 'couldn', 'shan', 'ain', 'tis', 'twas', 'twere', 'oer', 'neer',
  'editorial', 'adaptation', 'dramatized', 'dramatization', 'prologue', 'epilogue', 'chapter',
  'narrator', 'speaker',
]);

// Curated short literary/archaic words (4 chars) that are genuinely advanced/uncommon vocabulary
const SHORT_LITERARY_WHITELIST = new Set([
  'abysm', 'acme', 'aegis', 'agog', 'ague', 'alack', 'amity', 'anent', 'apace', 'ardor',
  'argot', 'aver', 'avow', 'balk', 'balm', 'bane', 'bask', 'bide', 'bode', 'boon',
  'boor', 'braze', 'cabal', 'cairn', 'calyx', 'canto', 'cavil', 'chafe', 'chasm', 'chide',
  'churl', 'clime', 'cloy', 'codex', 'cogent', 'copse', 'covet', 'cower', 'crass', 'cull',
  'curt', 'cusp', 'daft', 'dank', 'deem', 'deft', 'deign', 'demur', 'dirge', 'ditty',
  'dolor', 'dolt', 'dour', 'douse', 'dregs', 'droll', 'dross', 'ducat', 'dupe', 'edict',
  'elide', 'elude', 'ennui', 'ergo', 'fain', 'fakir', 'fane', 'faux', 'fiat', 'flux',
  'foist', 'folio', 'foray', 'fray', 'fusty', 'gaffe', 'gait', 'garb', 'gaud', 'gibe',
  'gird', 'glib', 'goad', 'grail', 'guile', 'guise', 'gusto', 'gyre', 'haply', 'harpy',
  'heft', 'helot', 'hoary', 'hubris', 'idyl', 'idyll', 'inane', 'inapt', 'inept', 'inert',
  'irk', 'jibe', 'jilt', 'joust', 'knave', 'knell', 'knoll', 'kudos', 'lair', 'lank',
  'laud', 'lave', 'lax', 'leach', 'leery', 'lethe', 'lewd', 'liege', 'limn', 'lithe',
  'loam', 'loath', 'lode', 'lore', 'lout', 'lucre', 'lurid', 'lyre', 'magus', 'maim',
  'meed', 'meek', 'meld', 'melee', 'mien', 'mirth', 'moat', 'monad', 'moot', 'mores',
  'mufti', 'mulct', 'murk', 'nadir', 'nape', 'nave', 'nigh', 'noose', 'oaf', 'odium',
  'offal', 'ogle', 'omen', 'onus', 'ooze', 'opine', 'opus', 'oriel', 'oust', 'outre',
  'overt', 'paean', 'pall', 'pang', 'parch', 'pare', 'parry', 'pate', 'pelf', 'peon',
  'pica', 'pique', 'pith', 'plait', 'plash', 'plod', 'plumb', 'poesy', 'poise', 'prate',
  'preen', 'prig', 'prim', 'prow', 'pule', 'puny', 'purl', 'pyre', 'quaff', 'quag',
  'quail', 'qualm', 'quash', 'quay', 'quell', 'quip', 'quoin', 'quoth', 'rabid', 'racy',
  'rapt', 'raze', 'reave', 'rebus', 'rebut', 'reck', 'rend', 'ribald', 'rife', 'rift',
  'rile', 'rime', 'rive', 'roil', 'romp', 'rood', 'rostrum', 'rote', 'rout', 'rove',
  'rue', 'rune', 'ruse', 'sable', 'sally', 'sate', 'scant', 'scoff', 'scud', 'sear',
  'sere', 'serf', 'shun', 'sibyl', 'sift', 'skiff', 'skimp', 'slain', 'slake', 'slew',
  'sloth', 'smite', 'smote', 'snide', 'snub', 'sough', 'spurn', 'staid', 'stave', 'stint',
  'strew', 'sully', 'sward', 'swath', 'swoon', 'sybil', 'tact', 'taint', 'taut', 'teem',
  'terse', 'thane', 'thew', 'throe', 'thrum', 'tome', 'tout', 'troth', 'trow', 'tryst',
  'tyro', 'umber', 'unapt', 'undue', 'usurp', 'usury', 'vale', 'vapid', 'vaunt', 'veer',
  'venal', 'verge', 'verve', 'vex', 'vie', 'vile', 'vim', 'wail', 'waif', 'waive',
  'wan', 'wane', 'wary', 'weal', 'wean', 'ween', 'weir', 'wench', 'wend', 'whelm',
  'whet', 'whiff', 'whim', 'whit', 'wight', 'wile', 'wily', 'wince', 'wisp', 'woad',
  'woe', 'wont', 'wrest', 'writ', 'wroth', 'wry', 'yawl', 'yore', 'zany', 'zeal',
  'zest', 'zounds',
]);

// Literary bonus words boost ranking above other uncommon words (still gated by !isCommonEnglishWord)
const LITERARY_BONUS_WORDS = new Set([
  'aberration', 'abhorrent', 'abnegation', 'abstruse', 'acrimony', 'acumen', 'adamant',
  'admonish', 'adulation', 'aegis', 'aesthetic', 'affable', 'alacrity', 'alchemy', 'allegory',
  'altruism', 'amalgamate', 'ambiguous', 'ambivalent', 'ameliorate', 'amiable', 'amorphous',
  'anachronism', 'anathema', 'ancillary', 'animosity', 'anomaly', 'antediluvian', 'antipathy',
  'apathy', 'aphorism', 'apocryphal', 'apotheosis', 'appease', 'apprehensive', 'approbation',
  'arbitrary', 'arcane', 'archaic', 'arduous', 'argot', 'aristocratic', 'ascetic', 'asperity',
  'assiduous', 'assuage', 'astute', 'atavistic', 'audacious', 'augury', 'august', 'austere',
  'avarice', 'aversion', 'banal', 'bastion', 'beatific', 'behemoth', 'belabor', 'bellicose',
  'belligerent', 'benevolent', 'benign', 'bequeath', 'bereavement', 'bereft', 'beseech',
  'bifurcate', 'blasphemy', 'blatant', 'bleak', 'blight', 'blithe', 'boisterous', 'bombastic',
  'bourgeois', 'brevity', 'bucolic', 'burgeon', 'burnish', 'cabal', 'cacophony', 'cadaverous',
  'cadence', 'cajole', 'callous', 'calumny', 'candor', 'cantankerous', 'capricious', 'captious',
  'caricature', 'castigate', 'cataclysm', 'catharsis', 'caustic', 'cavalier', 'celerity',
  'celestial', 'censure', 'chagrin', 'charlatan', 'chastise', 'chicanery', 'chimerical',
  'chivalrous', 'choleric', 'circumlocution', 'circumscribe', 'circumspect', 'clairvoyant',
  'clandestine', 'clemency', 'coalesce', 'cogent', 'cognizant', 'colloquial', 'collusion',
  'commensurate', 'compendium', 'complacent', 'complicity', 'compunction', 'conciliatory',
  'concomitant', 'concord', 'condescend', 'conflagration', 'congenial', 'conjecture',
  'connivance', 'consecrate', 'consign', 'consternation', 'constrain', 'consummate',
  'contemptuous', 'contentious', 'contrite', 'conundrum', 'convivial', 'copious', 'coquette',
  'corporeal', 'corroborate', 'corrosive', 'cosmopolitan', 'countenance', 'counterfeit',
  'covetous', 'craven', 'credulous', 'crepuscular', 'cryptic', 'culpable', 'cursory',
  'curtail', 'cynical', 'dalliance', 'dauntless', 'dearth', 'debacle', 'debauchery',
  'debilitate', 'decadence', 'decorum', 'decrepit', 'deference', 'defiance', 'defile',
  'deft', 'deign', 'deleterious', 'delineate', 'deluge', 'demagogue', 'demeanor', 'demise',
  'demur', 'denigrate', 'denizen', 'denouement', 'deplore', 'depravity', 'deprecate',
  'deride', 'derision', 'derivative', 'desecrate', 'desiccate', 'desolate', 'despondent',
  'despotism', 'destitute', 'desultory', 'deterrent', 'detriment', 'devious', 'diabolical',
  'diaphanous', 'diatribe', 'dichotomy', 'dictum', 'didactic', 'diffident', 'dilapidated',
  'dilatory', 'dilettante', 'diligent', 'diminutive', 'dirge', 'discerning', 'discomfit',
  'disconsolate', 'discordant', 'discretion', 'discursive', 'disdain', 'disingenuous',
  'disparage', 'disparate', 'dispassionate', 'dissemble', 'disseminate', 'dissent',
  'dissipate', 'dissolute', 'dissonance', 'distend', 'divergent', 'divest', 'divine',
  'docile', 'doctrinaire', 'dogmatic', 'dolorous', 'dour', 'draconian', 'droll', 'dubious',
  'duplicity', 'ebullient', 'eccentric', 'eclectic', 'edifice', 'edify', 'efface',
  'effervescent', 'efficacious', 'effigy', 'effrontery', 'effusive', 'egalitarian',
  'egregious', 'elegy', 'elicit', 'eloquent', 'elucidate', 'elusive', 'emaciated',
  'emanate', 'emancipate', 'embellish', 'embezzle', 'emblematic', 'eminent', 'emollient',
  'empirical', 'emulate', 'encomium', 'encroach', 'endemic', 'enervate', 'engender',
  'enigma', 'enigmatic', 'enmity', 'ennui', 'enormity', 'ensconce', 'enthrall', 'entreat',
  'ephemeral', 'epicurean', 'epigram', 'epiphany', 'epitaph', 'epithet', 'epitome',
  'equanimity', 'equitable', 'equivocal', 'equivocate', 'eradicate', 'erratic', 'erudite',
  'eschew', 'esoteric', 'ethereal', 'eulogy', 'euphemism', 'euphoria', 'evanescent',
  'evince', 'evocative', 'exacerbate', 'exalt', 'exasperate', 'excoriate', 'exculpate',
  'execrable', 'exemplary', 'exhort', 'exigency', 'exiguous', 'exonerate', 'exorbitant',
  'expatriate', 'expedient', 'expiate', 'explicate', 'explicit', 'expound', 'extant',
  'extemporaneous', 'extenuate', 'extirpate', 'extol', 'extraneous', 'extricate', 'exuberant',
  'exude', 'exultant', 'facetious', 'facile', 'factious', 'fallacious', 'fallible', 'fastidious',
  'fatalistic', 'fatuous', 'fawn', 'fealty', 'febrile', 'fecund', 'feigned', 'felicitous',
  'felicity', 'fervent', 'fervid', 'fervor', 'fetid', 'fetter', 'fiasco', 'fickle',
  'fidelity', 'figment', 'filial', 'finesse', 'flagrant', 'flamboyant', 'flippant',
  'florid', 'flout', 'fluctuate', 'flummox', 'foil', 'foment', 'forbearance', 'forbidding',
  'ford', 'foreboding', 'forlorn', 'formidable', 'forsake', 'fortitude', 'fortuitous',
  'fractious', 'fraternal', 'fraught', 'frenetic', 'frivolous', 'frugal', 'fulminate',
  'fulsome', 'furtive', 'futile', 'gambit', 'garrulous', 'gauche', 'gaudy', 'gaunt',
  'genial', 'genteel', 'germane', 'ghastly', 'gibe', 'glacial', 'glean', 'glib',
  'glower', 'gluttony', 'goad', 'gossamer', 'grandiloquent', 'grandiose', 'gratuitous',
  'gregarious', 'grievous', 'grotesque', 'guile', 'guileless', 'gullible', 'gustatory',
  'hackneyed', 'haggard', 'halcyon', 'hallowed', 'hapless', 'harangue', 'harbinger',
  'hardihood', 'harrowing', 'haughty', 'heinous', 'heresy', 'heretic', 'hermetic',
  'heterogeneous', 'hiatus', 'histrionic', 'hoary', 'homage', 'homogeneous', 'hubris',
  'humility', 'hyperbole', 'hypocrisy', 'iconoclast', 'ideology', 'idiosyncrasy',
  'ignoble', 'ignominious', 'ignominy', 'illicit', 'illusory', 'imbue', 'immaculate',
  'imminent', 'immutable', 'impair', 'impassive', 'impecunious', 'impede', 'impending',
  'imperious', 'impermeable', 'impertinent', 'impervious', 'impetuous', 'impious',
  'implacable', 'implicit', 'implore', 'importune', 'impregnable', 'impromptu', 'impudent',
  'impugn', 'impunity', 'inadvertent', 'inane', 'incandescent', 'incantation', 'incarnate',
  'incendiary', 'incessant', 'inchoate', 'incisive', 'inclement', 'incognito', 'incongruous',
  'inconsolable', 'incontinent', 'incorrigible', 'incredulous', 'inculcate', 'incumbent',
  'indefatigable', 'indelible', 'indifferent', 'indigent', 'indignant', 'indolent',
  'indomitable', 'indubitable', 'indulgent', 'ineffable', 'inept', 'inert', 'inexorable',
  'inextricable', 'infallible', 'infamy', 'infatuated', 'infernal', 'infidel', 'infinitesimal',
  'infirmity', 'inflame', 'ingenious', 'ingenuous', 'ingrate', 'ingratiate', 'inherent',
  'inimical', 'inimitable', 'iniquity', 'innate', 'innocuous', 'inordinate', 'inscrutable',
  'insidious', 'insinuate', 'insipid', 'insolent', 'insouciant', 'instigate', 'insular',
  'insuperable', 'insurgent', 'intangible', 'integral', 'integrity', 'intemperate',
  'interdict', 'interminable', 'intermittent', 'intractable', 'intransigent', 'intrepid',
  'intricate', 'intrinsic', 'inundate', 'inure', 'invective', 'inveigle', 'inveterate',
  'invidious', 'inviolable', 'irascible', 'ire', 'irksome', 'ironic', 'irrational',
  'irreconcilable', 'irrefutable', 'irreproachable', 'irresolute', 'irreverent',
  'irrevocable', 'itinerant', 'jaded', 'jargon', 'jaundiced', 'jaunty', 'jeopardize',
  'jocular', 'jovial', 'jubilant', 'judicious', 'juncture', 'juxtapose', 'keen',
  'knavish', 'labyrinth', 'labyrinthine', 'lachrymose', 'laconic', 'laggard', 'lament',
  'lampoon', 'languid', 'languish', 'languor', 'lascivious', 'lassitude', 'latent',
  'laudable', 'lavish', 'laxity', 'leery', 'lethargic', 'lethargy', 'levity', 'lewd',
  'lexicon', 'libertine', 'licentious', 'limpid', 'lineage', 'linger', 'lionize',
  'litany', 'literal', 'lithe', 'litigious', 'livid', 'loath', 'loathe', 'lofty',
  'loquacious', 'loutish', 'lucid', 'lucrative', 'ludicrous', 'lugubrious', 'luminous',
  'lurid', 'luster', 'lustrous', 'luxuriant', 'macabre', 'machiavellian', 'machination',
  'maelstrom', 'magnanimous', 'magnate', 'maim', 'maladroit', 'malady', 'malaise',
  'malediction', 'malefactor', 'malevolent', 'malice', 'malign', 'malignant', 'malleable',
  'mandate', 'manifest', 'manifold', 'marred', 'martial', 'martyrdom', 'masochist',
  'maudlin', 'maverick', 'mawkish', 'meager', 'meander', 'meddlesome', 'melancholy',
  'mellifluous', 'mendacious', 'mendicant', 'mercenary', 'mercurial', 'meretricious',
  'mesmerize', 'metamorphosis', 'metaphysical', 'meticulous', 'mettle', 'miasma',
  'microcosm', 'mien', 'militate', 'minatory', 'mirth', 'misanthrope', 'misconstrue',
  'miscreant', 'miserly', 'misgiving', 'misnomer', 'missal', 'mitigate', 'modicum',
  'mollify', 'monolithic', 'monotony', 'morass', 'morbid', 'mordant', 'mores', 'moribund',
  'morose', 'mortify', 'motley', 'mournful', 'mulish', 'multifarious', 'mundane',
  'munificent', 'murky', 'mutable', 'myriad', 'nadir', 'narcissism', 'nascent',
  'nebulous', 'nectar', 'nefarious', 'negligent', 'neologism', 'neophyte', 'nepotism',
  'nettle', 'nexus', 'nihilism', 'nimble', 'nirvana', 'nocturnal', 'noisome', 'nomadic',
  'nominal', 'nonchalant', 'nonplussed', 'nostalgia', 'notoriety', 'novelty', 'noxious',
  'nuance', 'nugatory', 'nuptial', 'obdurate', 'obedient', 'obeisance', 'obfuscate',
  'oblique', 'oblivion', 'oblivious', 'obloquy', 'obnoxious', 'obscure', 'obsequious',
  'obstinate', 'obstreperous', 'obtrusive', 'obtuse', 'obviate', 'occlude', 'occult',
  'odious', 'odium', 'officious', 'ominous', 'omnipotent', 'omniscient', 'onerous',
  'opaque', 'opprobrium', 'opulent', 'oracular', 'oration', 'oratory', 'ordain',
  'ornate', 'orthodox', 'oscillate', 'ossify', 'ostensible', 'ostentatious', 'ostracize',
  'oust', 'overbearing', 'overt', 'overweening', 'pacify', 'paean', 'palatable',
  'palatial', 'palaver', 'pall', 'palliate', 'pallid', 'palpable', 'paltry', 'panacea',
  'panache', 'pandemonium', 'panegyric', 'paradigm', 'paradox', 'paragon', 'paramount',
  'paranoia', 'pariah', 'parody', 'paroxysm', 'parsimonious', 'parsimony', 'partisan',
  'pastoral', 'patent', 'pathos', 'patrician', 'patronize', 'paucity', 'peccadillo',
  'pecuniary', 'pedagogue', 'pedantic', 'pedant', 'pedestrian', 'pejorative', 'pellucid',
  'penchant', 'penitent', 'penurious', 'penury', 'perdition', 'peregrination', 'peremptory',
  'perennial', 'perfidious', 'perfidy', 'perfunctory', 'perilous', 'peripatetic', 'perjure',
  'pernicious', 'perpetual', 'perquisite', 'perspicacious', 'perspicuous', 'pertinacious',
  'pertinent', 'perturb', 'peruse', 'pervade', 'pervasive', 'perverse', 'pessimism',
  'pestilence', 'petulant', 'phantasm', 'philanthropy', 'philistine', 'phlegmatic',
  'picaresque', 'piety', 'pillage', 'pious', 'piquant', 'pique', 'pitfall', 'pithy',
  'pittance', 'placate', 'placebo', 'placid', 'plaintive', 'platitude', 'plausible',
  'plebeian', 'plenary', 'plethora', 'pliable', 'pliant', 'plight', 'plumb', 'plummet',
  'plunder', 'poignant', 'polemic', 'politic', 'pompous', 'ponderous', 'pontificate',
  'portend', 'portent', 'portentous', 'portly', 'posterity', 'posthumous', 'postulate',
  'potent', 'potentate', 'pragmatic', 'prattle', 'precarious', 'precedent', 'precept',
  'precipitate', 'precipitous', 'preclude', 'precocious', 'precursor', 'predatory',
  'predecessor', 'predilection', 'predominant', 'preeminent', 'preempt', 'prehensile',
  'prelude', 'premonition', 'preponderance', 'prerogative', 'presage', 'prescient',
  'prescribe', 'presumptuous', 'pretense', 'pretentious', 'preternatural', 'pretext',
  'prevail', 'prevalent', 'prevaricate', 'primal', 'primordial', 'pristine', 'privy',
  'probity', 'proclivity', 'procrastinate', 'prodigal', 'prodigious', 'profane',
  'profligate', 'profound', 'profuse', 'progenitor', 'progeny', 'prognosis', 'prohibit',
  'prolific', 'prolix', 'prologue', 'prominent', 'promiscuous', 'promulgate', 'prone',
  'propagate', 'propensity', 'prophetic', 'propitiate', 'propitious', 'proponent',
  'propriety', 'prosaic', 'proscribe', 'proselytize', 'prostrate', 'protagonist',
  'protean', 'protuberance', 'provenance', 'proverbial', 'provident', 'provincial',
  'provisional', 'provocative', 'prowess', 'prowl', 'proximity', 'prudent', 'prurient',
  'pseudonym', 'puerile', 'pugnacious', 'puissant', 'pulchritude', 'punctilious',
  'pungent', 'punitive', 'purgatory', 'purloin', 'purport', 'pusillanimous', 'putrid',
  'quagmire', 'quail', 'quaint', 'qualified', 'qualm', 'quandary', 'quarry', 'quash',
  'quell', 'querulous', 'quibble', 'quiescent', 'quintessential', 'quixotic', 'quotidian',
  'rabid', 'raconteur', 'raiment', 'rakish', 'ramification', 'rampant', 'rancid',
  'rancor', 'rapacious', 'rapprochement', 'rapt', 'rapture', 'rarefied', 'ratiocination',
  'rationale', 'raucous', 'ravage', 'ravenous', 'raze', 'rebuke', 'recalcitrant',
  'recant', 'recapitulate', 'receptive', 'reclusive', 'reconcile', 'recondite',
  'reconnoiter', 'recourse', 'recreant', 'recrimination', 'rectitude', 'recumbent',
  'redolent', 'redoubtable', 'redress', 'redundant', 'refract', 'refractory', 'refulgent',
  'refute', 'regale', 'regime', 'regress', 'reiterate', 'rejoinder', 'rejuvenate',
  'relegate', 'relentless', 'relish', 'reluctant', 'remiss', 'remnant', 'remonstrate',
  'remorse', 'remunerate', 'rend', 'render', 'renegade', 'renege', 'renounce', 'renown',
  'reparable', 'repartee', 'repast', 'repatriate', 'repeal', 'repentant', 'repercussion',
  'repertoire', 'repine', 'replete', 'repose', 'reprehend', 'reprehensible', 'repress',
  'reprieve', 'reprimand', 'reprisal', 'reproach', 'reprobate', 'reprove', 'repudiate',
  'repugnant', 'repulse', 'repute', 'requiem', 'requisite', 'requite', 'rescind',
  'resentment', 'reserve', 'resilient', 'resolute', 'resonant', 'respite', 'resplendent',
  'restive', 'restrained', 'resurgent', 'resuscitate', 'retaliate', 'reticent',
  'retinue', 'retort', 'retract', 'retrench', 'retribution', 'retrograde', 'retrospect',
  'revelry', 'revere', 'reverence', 'reverie', 'revile', 'revulsion', 'rhapsody',
  'rhetoric', 'ribald', 'rife', 'rift', 'rigorous', 'risible', 'robust', 'roil',
  'rookie', 'roster', 'rotund', 'rouse', 'routine', 'rubric', 'rudimentary', 'rueful',
  'ruminate', 'rupture', 'ruse', 'rustic', 'ruthless', 'sacrilege', 'sacrosanct',
  'sagacious', 'sagacity', 'sage', 'salacious', 'salient', 'sallow', 'salubrious',
  'salutary', 'salvage', 'sanctimonious', 'sanction', 'sanctuary', 'sanguine',
  'sapient', 'sardonic', 'sartorial', 'sate', 'satirical', 'saturnine', 'saunter',
  'savant', 'savor', 'scabbard', 'scant', 'scathing', 'schism', 'scintilla',
  'scintillating', 'scoff', 'scorn', 'scourge', 'scrupulous', 'scrutinize', 'scurrilous',
  'scurry', 'scuttle', 'secede', 'secluded', 'sectarian', 'secular', 'sedate',
  'sedentary', 'sedition', 'seditious', 'sedulous', 'seemly', 'seethe', 'semblance',
  'senile', 'sensuous', 'sententious', 'sentient', 'sentinel', 'sepulchral',
  'sequester', 'serendipity', 'serene', 'serpentine', 'servile', 'shackle', 'sham',
  'shambles', 'shibboleth', 'shiftless', 'shrewd', 'shroud', 'shun', 'sibylline',
  'sidereal', 'simian', 'similitude', 'simper', 'simulate', 'simultaneous', 'sinecure',
  'singular', 'sinister', 'sinuous', 'skeptic', 'skittish', 'skulk', 'slacken', 'slake',
  'slander', 'slatternly', 'sleight', 'sloth', 'slothful', 'slovenly', 'sluggard',
  'slumber', 'smattering', 'smirch', 'smite', 'smolder', 'smug', 'snare', 'sneer',
  'snide', 'sobriety', 'sobriquet', 'socialize', 'sodden', 'sojourn', 'solace',
  'solecism', 'solemn', 'solicit', 'solicitous', 'solicitude', 'solidarity', 'soliloquy',
  'solipsism', 'solitary', 'solitude', 'solvent', 'somatic', 'somber', 'somnolent',
  'sonorous', 'sophism', 'sophisticated', 'sophistry', 'soporific', 'sordid',
  'sovereign', 'spartan', 'spasmodic', 'spate', 'specious', 'specter', 'spectral',
  'spectrum', 'spendthrift', 'splenetic', 'spontaneous', 'sporadic', 'spurious',
  'spurn', 'squalid', 'squalor', 'squander', 'staid', 'stalemate', 'stalwart',
  'stamina', 'stanch', 'stanza', 'stark', 'static', 'stature', 'staunch', 'steadfast',
  'stealthy', 'stem', 'stentorian', 'stigma', 'stigmatize', 'stilted', 'stint',
  'stipend', 'stipulate', 'stoic', 'stolid', 'strait', 'stratagem', 'stratum',
  'strenuous', 'stricture', 'strident', 'strife', 'stringent', 'stupendous', 'stupor',
  'stymie', 'suave', 'subaltern', 'subdue', 'subjugate', 'sublimate', 'sublime',
  'submissive', 'subordinate', 'suborn', 'subpoena', 'subsequent', 'subservient',
  'subside', 'subsidiary', 'substantiate', 'subterfuge', 'subtle', 'subversive',
  'subvert', 'succinct', 'succor', 'succulent', 'succumb', 'suffrage', 'suffuse',
  'sullen', 'sully', 'sultry', 'summarily', 'sumptuous', 'sunder', 'sundry',
  'supercilious', 'superficial', 'superfluous', 'supernal', 'supernumerary',
  'supersede', 'supine', 'supplant', 'supple', 'suppliant', 'supplicate', 'suppress',
  'surfeit', 'surly', 'surmise', 'surmount', 'surpass', 'surreptitious', 'surrogate',
  'susceptible', 'suspend', 'sustain', 'svelte', 'swarthy', 'swathe', 'sybarite',
  'sycophant', 'syllogism', 'sylvan', 'symmetry', 'symposium', 'synchronicity',
  'synopsis', 'synthesis', 'taboo', 'tacit', 'taciturn', 'tactile', 'taint',
  'talisman', 'tangential', 'tangible', 'tantalize', 'tantamount', 'taper',
  'tarnish', 'tarry', 'taunt', 'taut', 'tautological', 'tawdry', 'teeming',
  'temerity', 'temper', 'temperament', 'temperance', 'tempest', 'tempestuous',
  'temporal', 'tenacious', 'tenacity', 'tendentious', 'tenet', 'tentative',
  'tenuous', 'tenure', 'tepid', 'tergiversate', 'termagant', 'terminology',
  'terrestrial', 'terse', 'testament', 'testy', 'tether', 'thematic', 'theocracy',
  'theoretical', 'therapeutic', 'thermal', 'thesaurus', 'thesis', 'thespian',
  'thrall', 'threadbare', 'threnody', 'thrifty', 'thrive', 'throes', 'throng',
  'thwart', 'timorous', 'tincture', 'tinge', 'tirade', 'titillate', 'titular',
  'toady', 'tocsin', 'toil', 'tolerant', 'tome', 'tonal', 'torpid', 'torpor',
  'torrent', 'torrid', 'tortuous', 'totalitarian', 'totter', 'touchstone', 'tout',
  'toxic', 'tractable', 'traduce', 'tragicomic', 'traitorous', 'trammel',
  'tranquil', 'transcend', 'transcribe', 'transgress', 'transient', 'transitory',
  'translucent', 'transmute', 'transparent', 'transpire', 'travail', 'traverse',
  'travesty', 'treacherous', 'treachery', 'tread', 'treason', 'treatise',
  'tremulous', 'trenchant', 'trepidation', 'tribulation', 'tributary', 'trite',
  'trivial', 'trope', 'truant', 'truculent', 'trudge', 'truism', 'truncate',
  'tryst', 'tumid', 'tumult', 'tumultuous', 'turbid', 'turbulent', 'turgid',
  'turmoil', 'turpitude', 'tutelage', 'tyranny', 'tyro', 'ubiquitous', 'ulterior',
  'ultimate', 'umbrage', 'unanimous', 'unassailable', 'unbridled', 'uncanny',
  'unconscionable', 'uncouth', 'unction', 'unctuous', 'undermine', 'underscore',
  'underwrite', 'undulate', 'unearth', 'unequivocal', 'unerring', 'unfathomable',
  'unfeigned', 'unfetter', 'ungainly', 'unilateral', 'unimpeachable', 'unison',
  'unmitigated', 'unobtrusive', 'unprecedented', 'unpretentious', 'unravel',
  'unremitting', 'unrequited', 'unruly', 'unscathed', 'unscrupulous', 'unseemly',
  'unsullied', 'untoward', 'unwarranted', 'unwieldy', 'unwitting', 'unwonted',
  'upbraid', 'upheaval', 'uproarious', 'urbane', 'usurp', 'usury', 'utilitarian',
  'utopian', 'uxorious', 'vacillate', 'vacuous', 'vagabond', 'vagary', 'vagrant',
  'vainglorious', 'valediction', 'valiant', 'validate', 'valor', 'vanguard',
  'vanquish', 'vantage', 'vapid', 'variegated', 'vassal', 'vaunt', 'vehement',
  'venal', 'vendetta', 'veneer', 'venerable', 'venerate', 'vengeance', 'venial',
  'venomous', 'venturesome', 'veracious', 'veracity', 'verbatim', 'verbiage',
  'verbose', 'verdant', 'verge', 'verisimilitude', 'veritable', 'verity',
  'vernacular', 'vernal', 'versatile', 'vertex', 'vertiginous', 'vertigo', 'verve',
  'vestige', 'vestigial', 'vex', 'vexation', 'viable', 'viaduct', 'vicarious',
  'vicissitude', 'victimize', 'vie', 'vigilant', 'vignette', 'vilify', 'villainous',
  'vindicate', 'vindictive', 'virago', 'virile', 'virtuoso', 'virulent', 'visage',
  'visceral', 'viscid', 'viscous', 'visionary', 'vitality', 'vitiate', 'vitriolic',
  'vituperate', 'vivacious', 'vivid', 'vociferous', 'vogue', 'volatile', 'volition',
  'voluble', 'voluminous', 'voluptuous', 'voracious', 'vortex', 'votary', 'vouchsafe',
  'vulgar', 'vulnerable', 'vulpine', 'waffle', 'waft', 'waif', 'wail', 'waive',
  'wallow', 'wan', 'wane', 'wanton', 'ward', 'wary', 'wastrel', 'watershed',
  'wax', 'waylay', 'wayward', 'wean', 'weary', 'weather', 'weld', 'welter',
  'wend', 'wheedle', 'whelm', 'whet', 'whimsical', 'whimsy', 'whittle', 'whorl',
  'wield', 'wile', 'willful', 'wily', 'wince', 'winnow', 'winsome', 'wistful',
  'wither', 'withhold', 'withstand', 'witticism', 'wizened', 'woe', 'woeful',
  'wont', 'wonted', 'worldly', 'wraith', 'wrangle', 'wrath', 'wreak', 'wrench',
  'wrest', 'wretched', 'writhe', 'wrought', 'wry', 'xenophobia', 'yoke', 'yore',
  'zeal', 'zealot', 'zealous', 'zenith', 'zephyr'
]);

const COMPLEX_SUFFIX_REGEX =
  /(?:escence|escent|itude|tude|loquy|loquence|mancy|phobia|cracy|archy|esque|itious|aceous|aneous|acious|iferous|arious|orious|uous|eous|ious|osis|asis|ism|ist|ity|ment|ence|ance|ary|ory|ical|ize|ise|ate|ify|able|ible|less|ness|ward|fold)$/i;

const SPANISH_COMPLEX_SUFFIX_REGEX =
  /(?:ción|sión|miento|dad|tad|eza|anza|encia|ancia|ismo|ista|ible|able|oso|osa|ivo|iva|ario|aria|orio|oria|tud|umbre|esco|esca|íaco|íaca)$/iu;

const SPANISH_COMMON_WORDS = new Set([
  'el', 'la', 'los', 'las', 'un', 'una', 'unos', 'unas', 'de', 'del', 'al', 'en', 'y', 'o',
  'que', 'es', 'por', 'para', 'con', 'sin', 'sobre', 'entre', 'hasta', 'desde', 'hacia', 'bajo',
  'contra', 'según', 'durante', 'mediante', 'como', 'más', 'menos', 'muy', 'mucho', 'mucha',
  'muchos', 'muchas', 'poco', 'poca', 'pocos', 'pocas', 'todo', 'toda', 'todos', 'todas',
  'otro', 'otra', 'otros', 'otras', 'mismo', 'misma', 'mismos', 'mismas', 'tanto', 'tanta',
  'tantos', 'tantas', 'pero', 'sino', 'aunque', 'porque', 'pues', 'entonces', 'mientras',
  'cuando', 'donde', 'quien', 'quienes', 'cual', 'cuales', 'cuyo', 'cuya', 'cuanto', 'cuanta',
  'este', 'esta', 'estos', 'estas', 'ese', 'esa', 'esos', 'esas', 'aquel', 'aquella', 'aquellos',
  'aquellas', 'esto', 'eso', 'aquello', 'mi', 'tu', 'su', 'mis', 'tus', 'sus', 'nuestro',
  'nuestra', 'nuestros', 'nuestras', 'vuestro', 'vuestra', 'yo', 'tú', 'él', 'ella', 'nosotros',
  'vosotros', 'ellos', 'ellas', 'usted', 'ustedes', 'me', 'te', 'se', 'nos', 'os', 'le', 'les',
  'lo', 'sí', 'no', 'ni', 'ya', 'aún', 'todavía', 'siempre', 'nunca', 'jamás', 'también',
  'tampoco', 'solo', 'sólo', 'aquí', 'allí', 'allá', 'ahí', 'ahora', 'antes', 'después',
  'luego', 'pronto', 'tarde', 'temprano', 'ayer', 'hoy', 'mañana', 'bien', 'mal', 'mejor',
  'peor', 'casi', 'quizá', 'quizás', 'tal', 'vez', 'acaso', 'demasiado', 'bastante', 'algo',
  'nada', 'alguien', 'nadie', 'alguno', 'alguna', 'algunos', 'algunas', 'ninguno', 'ninguna',
  'cada', 'ambos', 'ambas', 'ser', 'estar', 'haber', 'tener', 'hacer', 'poder', 'decir', 'ir',
  'ver', 'dar', 'saber', 'querer', 'llegar', 'pasar', 'deber', 'poner', 'parecer', 'quedar',
  'creer', 'hablar', 'llevar', 'dejar', 'seguir', 'encontrar', 'llamar', 'venir', 'pensar',
  'salir', 'volver', 'tomar', 'conocer', 'vivir', 'sentir', 'tratar', 'mirar', 'contar',
  'empezar', 'esperar', 'buscar', 'existir', 'entrar', 'trabajar', 'escribir', 'perder',
  'entender', 'pedir', 'recibir', 'recordar', 'terminar', 'permitir', 'aparecer', 'conseguir',
  'comenzar', 'servir', 'sacar', 'necesitar', 'mantener', 'resultar', 'leer', 'caer', 'cambiar',
  'era', 'eran', 'fue', 'fueron', 'sido', 'siendo', 'soy', 'eres', 'somos', 'son', 'sea',
  'estaba', 'estaban', 'estuvo', 'están', 'está', 'estoy', 'estamos', 'esté', 'había', 'habían',
  'hubo', 'hay', 'habrá', 'tenía', 'tenían', 'tuvo', 'tiene', 'tienen', 'tengo', 'teniendo',
  'hablando', 'dicho', 'dijo', 'dijeron', 'dice', 'dicen', 'digo', 'hacía', 'hizo', 'hace',
  'hacen', 'hecho', 'puede', 'pueden', 'podía', 'pudo', 'quiere', 'quieren', 'quería', 'quiso',
  'sabe', 'saben', 'sabía', 'supo', 'va', 'van', 'iba', 'iban', 'fui', 'fue', 'viene', 'vienen',
  'venía', 'vino', 'vio', 'vieron', 'veía', 'verá', 'dio', 'dieron', 'daba', 'pasa', 'pasó',
  'parece', 'parecía', 'pareció', 'queda', 'quedó', 'quedaba', 'cree', 'creía', 'creyó',
  'grande', 'grandes', 'gran', 'pequeño', 'pequeña', 'pequeños', 'pequeñas', 'bueno', 'buena',
  'buenos', 'buenas', 'buen', 'malo', 'mala', 'malos', 'malas', 'nuevo', 'nueva', 'nuevos',
  'nuevas', 'viejo', 'vieja', 'viejos', 'viejas', 'largo', 'larga', 'corto', 'corta', 'alto',
  'alta', 'bajo', 'baja', 'joven', 'jóvenes', 'primer', 'primero', 'primera', 'segundo',
  'segunda', 'último', 'última', 'propio', 'propia', 'cierto', 'cierta', 'mayor', 'menor',
  'igual', 'diferente', 'hombre', 'hombres', 'mujer', 'mujeres', 'niño', 'niña', 'casa',
  'casas', 'vida', 'tiempo', 'años', 'día', 'días', 'noche', 'noches', 'mano', 'manos', 'ojos',
  'cara', 'cabeza', 'corazón', 'mundo', 'país', 'ciudad', 'parte', 'cosa', 'cosas', 'forma',
  'caso', 'lugar', 'hora', 'horas', 'momento', 'manera', 'punto', 'palabra', 'palabras',
  'nombre', 'señor', 'señora', 'padre', 'madre', 'hijo', 'hija', 'hermano', 'hermana', 'amigo',
  'amiga', 'gente', 'pueblo', 'agua', 'fuego', 'tierra', 'cielo', 'libro', 'puerta', 'camino',
  'voz', 'voces', 'dinero', 'verdad', 'razón', 'modo', 'hecho', 'historia', 'grupo', 'número',
]);

function buildExcludedProperNouns(characters: Record<string, Character>): Set<string> {
  const excluded = new Set<string>();
  Object.values(characters || {}).forEach((char) => {
    if (!char?.name) return;
    const parts = char.name
      .toLowerCase()
      .replace(/[()“”"']/g, ' ')
      .split(/\s+/)
      .filter((p) => p.length >= 2);
    parts.forEach((p) => {
      if (!LITERARY_BONUS_WORDS.has(p)) {
        excluded.add(p);
      }
    });
  });
  return excluded;
}

function normalizeToken(raw: string): string {
  return raw
    .replace(/^[“"‘'(`\[—–-]+/, '')
    .replace(/[”"’'`),.\];:!?—–-]+$/, '')
    .replace(/’s$|'s$/i, '');
}

function getSpeakerName(
  characterId: string | undefined,
  characters: Record<string, Character>,
): string {
  if (!characterId || characterId === 'narrator') return 'Narrator';
  return characters[characterId]?.name || characterId;
}

/**
 * Deterministically scans the exact book text (every chapter, scene, and dialogue line)
 * to extract candidate advanced/literary vocabulary words along with full surrounding scene context.
 */
export function extractBookVocabularyCandidates(
  novel: Novel,
  options?: {
    maxCandidates?: number;
    maxOccurrencesPerWord?: number;
    language?: SupportedLanguage;
    resolveLineText?: (text: string) => string | null;
  },
): {
  totalBookWords: number;
  candidates: VocabCandidate[];
  extractedLanguage: SupportedLanguage;
} {
  const maxCandidates = options?.maxCandidates ?? 140;
  const maxOccurrencesPerWord = options?.maxOccurrencesPerWord ?? 20;
  const targetLanguage: SupportedLanguage = options?.language ?? 'en';
  const resolveLineText = options?.resolveLineText;
  const properNouns = buildExcludedProperNouns(novel.characters);

  const scanPass = (scanLang: SupportedLanguage, useResolvedText: boolean) => {
    interface WordAccum {
      word: string;
      lowercaseHits: number;
      capitalizedHits: number;
      totalHits: number;
      occurrences: VocabOccurrence[];
    }

    const wordMap = new Map<string, WordAccum>();
    let totalBookWords = 0;
    const isEnglishScan = scanLang === 'en';
    const isSpanishScan = scanLang === 'es';
    const idLang = targetLanguage !== 'en' ? targetLanguage : undefined;

    novel.chapters.forEach((chapter, cIdx) => {
      const chapterTitle = chapter.title || `Chapter ${cIdx + 1}`;
      chapter.scenes.forEach((scene, sIdx) => {
        const sceneTitle = scene.title || `Scene ${sIdx + 1}`;
        const dialogue = scene.dialogue || [];

        dialogue.forEach((line, dIdx) => {
          const originalText = line.text || '';
          if (!originalText) return;
          let text = originalText;
          if (useResolvedText && resolveLineText) {
            const resolved = resolveLineText(originalText);
            if (!resolved || !resolved.trim()) return;
            text = resolved;
          }

          const rawWords = text.trim().split(/\s+/).filter(Boolean);
          totalBookWords += rawWords.length;

          const tokenRegex = /[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)?/gu;
          let match: RegExpExecArray | null;
          const seenInLine = new Set<string>();

          while ((match = tokenRegex.exec(text)) !== null) {
            const rawToken = match[0];
            const cleaned = normalizeToken(rawToken);
            if (!cleaned) continue;
            const hasCjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(cleaned);
            if (!hasCjk && cleaned.length < 4) continue;
            if (/['’]/.test(cleaned) || /^[IVXLCDM]+$/.test(cleaned) || /^[A-Z]{2,}$/.test(cleaned)) {
              continue;
            }

            const lower = cleaned.normalize('NFC').toLowerCase();
            if (properNouns.has(lower)) continue;
            if (isEnglishScan) {
              if (COMMON_WORDS.has(lower) || isCommonEnglishWord(lower)) continue;
              const isWhitelisted =
                LITERARY_BONUS_WORDS.has(lower) || SHORT_LITERARY_WHITELIST.has(lower);
              if (!isWhitelisted && lower.length < 5) continue;
            } else if (isSpanishScan) {
              if (SPANISH_COMMON_WORDS.has(lower) || COMMON_WORDS.has(lower)) continue;
              if (lower.length < 5) continue;
            } else if (!hasCjk && lower.length < 5) {
              continue;
            }

            const beforeText = text.slice(0, match.index).trimEnd();
            const atSentenceStart =
              beforeText.length === 0 || /[.!?…"“'’\n:—–¿¡-]$/.test(beforeText);
            const startsUppercase = /^\p{Lu}/u.test(cleaned);

            let entry = wordMap.get(lower);
            if (!entry) {
              entry = {
                word: lower,
                lowercaseHits: 0,
                capitalizedHits: 0,
                totalHits: 0,
                occurrences: [],
              };
              wordMap.set(lower, entry);
            }

            entry.totalHits += 1;
            if (!startsUppercase) {
              entry.lowercaseHits += 1;
            } else if (!atSentenceStart) {
              entry.capitalizedHits += 1;
            }

            if (!seenInLine.has(lower) && entry.occurrences.length < maxOccurrencesPerWord) {
              seenInLine.add(lower);
              const prevLines: VocabContextLine[] = [];
              for (let p = Math.max(0, dIdx - 2); p < dIdx; p++) {
                const pl = dialogue[p];
                if (pl?.text) {
                  prevLines.push({
                    speakerName: getSpeakerName(pl.characterId, novel.characters),
                    speakerId: pl.characterId,
                    text: (useResolvedText && resolveLineText?.(pl.text)) || pl.text,
                    dialogueIndex: p,
                  });
                }
              }

              const nextLines: VocabContextLine[] = [];
              for (let n = dIdx + 1; n <= Math.min(dialogue.length - 1, dIdx + 2); n++) {
                const nl = dialogue[n];
                if (nl?.text) {
                  nextLines.push({
                    speakerName: getSpeakerName(nl.characterId, novel.characters),
                    speakerId: nl.characterId,
                    text: (useResolvedText && resolveLineText?.(nl.text)) || nl.text,
                    dialogueIndex: n,
                  });
                }
              }

              entry.occurrences.push({
                chapterIndex: cIdx,
                chapterTitle,
                sceneIndex: sIdx,
                sceneTitle,
                dialogueIndex: dIdx,
                speakerId: line.characterId || 'narrator',
                speakerName: getSpeakerName(line.characterId, novel.characters),
                lineText: text,
                matchedForm: cleaned,
                matchStart: match.index,
                matchEnd: match.index + cleaned.length,
                prevLines,
                nextLines,
                background: scene.background,
              });
            }
          }
        });
      });
    });

    const scored: VocabCandidate[] = [];
    wordMap.forEach((acc, lower) => {
      if (acc.occurrences.length === 0) return;
      if (isEnglishScan && isCommonEnglishWord(lower)) return;

      const isWhitelisted =
        isEnglishScan &&
        (LITERARY_BONUS_WORDS.has(lower) || SHORT_LITERARY_WHITELIST.has(lower));
      if (acc.lowercaseHits === 0 && acc.capitalizedHits > 0 && !isWhitelisted) {
        return;
      }

      let score = 0;
      if (isEnglishScan) {
        if (LITERARY_BONUS_WORDS.has(lower)) score += 30;
        else if (SHORT_LITERARY_WHITELIST.has(lower)) score += 18;
      }

      if (lower.length >= 11) score += 16;
      else if (lower.length >= 9) score += 12;
      else if (lower.length >= 7) score += 8;
      else if (lower.length >= 5) score += 4;
      else score += 2;

      if (isEnglishScan && COMPLEX_SUFFIX_REGEX.test(lower)) score += 8;
      if (isSpanishScan && SPANISH_COMPLEX_SUFFIX_REGEX.test(lower)) score += 10;

      if (acc.totalHits >= 2 && acc.totalHits <= 8) score += 5;
      else if (acc.totalHits > 8) score += 2;

      if (isEnglishScan && !isWhitelisted && /(?:ing|ed|ly|ers|ies|ings)$/i.test(lower)) {
        score -= 3;
      }
      if (isSpanishScan && /(?:mente|ando|iendo|aron|ieron)$/iu.test(lower)) {
        score -= 2;
      }

      if (score < 1) return;

      scored.push({
        id: sanitizeVocabWordId(lower, idLang),
        word: lower,
        score,
        frequency: acc.totalHits,
        occurrences: acc.occurrences,
      });
    });

    scored.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (b.frequency !== a.frequency) return b.frequency - a.frequency;
      return a.word.localeCompare(b.word);
    });

    return {
      totalBookWords,
      candidates: scored.slice(0, maxCandidates),
    };
  };

  if (targetLanguage !== 'en' && resolveLineText) {
    const nativePass = scanPass(targetLanguage, true);
    if (nativePass.candidates.length >= 8) {
      return {
        ...nativePass,
        extractedLanguage: targetLanguage,
      };
    }
  }

  const fallbackPass = scanPass('en', false);
  return {
    ...fallbackPass,
    extractedLanguage: 'en',
  };
}

/**
 * Searches the exact text of the novel for any user-specified word (exact or prefix/inflection)
 * and builds its full verbatim occurrences + surrounding scene context.
 */
export function findWordContextsInNovel(
  novel: Novel,
  queryWord: string,
  maxOccurrences = 20,
  resolveLineText?: (text: string) => string | null,
): {
  frequency: number;
  occurrences: VocabOccurrence[];
  matchedHeadword: string;
  matchedInResolvedText?: boolean;
} {
  const cleanQuery = normalizeToken(queryWord.trim()).normalize('NFC').toLowerCase();
  if (!cleanQuery) {
    return { frequency: 0, occurrences: [], matchedHeadword: '' };
  }

  const exactRegex = buildUnicodeWordRegex(cleanQuery, 'giu');
  const stem = cleanQuery.length >= 5 ? cleanQuery.slice(0, Math.max(4, cleanQuery.length - 1)) : cleanQuery;
  const stemEscaped = stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const looseRegex = new RegExp(`(?<![\\p{L}\\p{M}])(${stemEscaped}[\\p{L}\\p{M}]{0,5})(?![\\p{L}\\p{M}])`, 'giu');

  const runSearchPass = (useResolved: boolean) => {
    const exactOccurrences: VocabOccurrence[] = [];
    const looseOccurrences: VocabOccurrence[] = [];
    let exactFreq = 0;
    let looseFreq = 0;

    novel.chapters.forEach((chapter, cIdx) => {
      const chapterTitle = chapter.title || `Chapter ${cIdx + 1}`;
      chapter.scenes.forEach((scene, sIdx) => {
        const sceneTitle = scene.title || `Scene ${sIdx + 1}`;
        const dialogue = scene.dialogue || [];

        dialogue.forEach((line, dIdx) => {
          const rawText = line.text || '';
          if (!rawText) return;
          const text = useResolved && resolveLineText ? resolveLineText(rawText) || '' : rawText;
          if (!text) return;

          const buildContext = (matchedForm: string, matchStart: number): VocabOccurrence => {
            const prevLines: VocabContextLine[] = [];
            for (let p = Math.max(0, dIdx - 2); p < dIdx; p++) {
              const pl = dialogue[p];
              if (pl?.text) {
                prevLines.push({
                  speakerName: getSpeakerName(pl.characterId, novel.characters),
                  speakerId: pl.characterId,
                  text: (useResolved && resolveLineText?.(pl.text)) || pl.text,
                  dialogueIndex: p,
                });
              }
            }
            const nextLines: VocabContextLine[] = [];
            for (let n = dIdx + 1; n <= Math.min(dialogue.length - 1, dIdx + 2); n++) {
              const nl = dialogue[n];
              if (nl?.text) {
                nextLines.push({
                  speakerName: getSpeakerName(nl.characterId, novel.characters),
                  speakerId: nl.characterId,
                  text: (useResolved && resolveLineText?.(nl.text)) || nl.text,
                  dialogueIndex: n,
                });
              }
            }
            return {
              chapterIndex: cIdx,
              chapterTitle,
              sceneIndex: sIdx,
              sceneTitle,
              dialogueIndex: dIdx,
              speakerId: line.characterId || 'narrator',
              speakerName: getSpeakerName(line.characterId, novel.characters),
              lineText: text,
              matchedForm,
              matchStart,
              matchEnd: matchStart + matchedForm.length,
              prevLines,
              nextLines,
              background: scene.background,
            };
          };

          exactRegex.lastIndex = 0;
          let mExact: RegExpExecArray | null;
          let lineHadExact = false;
          while ((mExact = exactRegex.exec(text)) !== null) {
            exactFreq += 1;
            if (!lineHadExact && exactOccurrences.length < maxOccurrences) {
              lineHadExact = true;
              exactOccurrences.push(buildContext(mExact[1], mExact.index));
            }
          }

          if (!lineHadExact) {
            looseRegex.lastIndex = 0;
            let mLoose: RegExpExecArray | null;
            let lineHadLoose = false;
            while ((mLoose = looseRegex.exec(text)) !== null) {
              looseFreq += 1;
              if (!lineHadLoose && looseOccurrences.length < maxOccurrences) {
                lineHadLoose = true;
                looseOccurrences.push(buildContext(mLoose[1], mLoose.index));
              }
            }
          }
        });
      });
    });

    if (exactOccurrences.length > 0) {
      return {
        frequency: exactFreq,
        occurrences: exactOccurrences,
        matchedHeadword: cleanQuery,
        matchedInResolvedText: useResolved,
      };
    }

    return {
      frequency: looseFreq,
      occurrences: looseOccurrences,
      matchedHeadword: looseOccurrences[0]?.matchedForm?.normalize('NFC').toLowerCase() || cleanQuery,
      matchedInResolvedText: useResolved,
    };
  };

  if (resolveLineText) {
    const resolvedResult = runSearchPass(true);
    if (resolvedResult.occurrences.length > 0) {
      return resolvedResult;
    }
  }

  return runSearchPass(false);
}

export interface ReaderVocabLookup {
  byId: Map<string, VocabEntry>;
  byForm: Map<string, VocabEntry>;
}

export function buildReaderVocabLookup(entries: VocabEntry[]): ReaderVocabLookup {
  const byId = new Map<string, VocabEntry>();
  const byForm = new Map<string, VocabEntry>();

  const scorePriority = (e: VocabEntry) =>
    (e.isSaved ? 4 : 0) +
    (e.definition?.trim() ? 2 : 0) +
    (e.synonyms && e.synonyms.length > 0 ? 1 : 0);

  const registerForm = (rawForm: string | undefined, entry: VocabEntry) => {
    const clean = (rawForm || '').trim().normalize('NFC').toLowerCase();
    if (!clean) return;
    const hasCjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(clean);
    if (!hasCjk && clean.length < 2) return;
    const existing = byForm.get(clean);
    if (!existing || scorePriority(entry) > scorePriority(existing)) {
      byForm.set(clean, entry);
    }
  };

  for (const entry of entries) {
    const hasDef = Boolean(entry.definition?.trim());
    const hasSyns = Boolean(entry.synonyms && entry.synonyms.length > 0);
    if (!hasDef && !hasSyns) continue;

    byId.set(entry.id, entry);
    registerForm(entry.word, entry);
    if (Array.isArray(entry.occurrences)) {
      for (const occ of entry.occurrences) {
        registerForm(occ.matchedForm, entry);
      }
    }
  }

  return { byId, byForm };
}

const READER_WORD_TOKEN_RE = /[\p{L}\p{M}]+(?:['’-][\p{L}\p{M}]+)*/gu;

type VocabTextInterval = { start: number; end: number; vocabId: string };
const MAX_VOCAB_INTERVAL_CACHE_PER_LOOKUP = MEMORY_BUDGET.maxVocabIntervalEntries;
const VOCAB_INTERVAL_CACHE = new WeakMap<
  ReaderVocabLookup,
  Map<string, VocabTextInterval[]>
>();

export function findVocabIntervalsInText(
  text: string,
  lookup?: ReaderVocabLookup | null,
): VocabTextInterval[] {
  if (!text || !lookup || lookup.byForm.size === 0) return [];

  let perLookupCache = VOCAB_INTERVAL_CACHE.get(lookup);
  if (perLookupCache) {
    const cached = perLookupCache.get(text);
    if (cached) {
      return cached;
    }
  } else {
    perLookupCache = new Map<string, VocabTextInterval[]>();
    VOCAB_INTERVAL_CACHE.set(lookup, perLookupCache);
  }

  const results: VocabTextInterval[] = [];
  READER_WORD_TOKEN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = READER_WORD_TOKEN_RE.exec(text)) !== null) {
    const rawToken = match[0];
    if (rawToken.length < 2) continue;

    const hasPossessive = /['’]s$/i.test(rawToken);
    const tokenWithoutPossessive = hasPossessive ? rawToken.slice(0, -2) : rawToken;
    const lower = tokenWithoutPossessive.normalize('NFC').toLowerCase();
    if (lower.length < 2) continue;

    let entry = lookup.byForm.get(lower);
    if (!entry && lower.length >= 5 && lower.endsWith('es')) {
      entry = lookup.byForm.get(lower.slice(0, -2));
    }
    if (!entry && lower.length >= 5 && lower.endsWith('s') && !lower.endsWith('ss')) {
      entry = lookup.byForm.get(lower.slice(0, -1));
    }

    if (entry) {
      results.push({
        start: match.index,
        end: match.index + tokenWithoutPossessive.length,
        vocabId: entry.id,
      });
    }
  }

  if (perLookupCache.size >= MAX_VOCAB_INTERVAL_CACHE_PER_LOOKUP) {
    const oldestKey = perLookupCache.keys().next().value;
    if (oldestKey !== undefined) {
      perLookupCache.delete(oldestKey);
    }
  }
  perLookupCache.set(text, results);

  return results;
}
