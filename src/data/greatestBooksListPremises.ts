import { NOVEL_SHORT_OVERVIEWS } from './novelShortOverviews';
import { normalizeBookComparisonKey } from '../services/importQueueService';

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
 * Concise, spoiler-free high-concept premises for curated Greatest Books list
 * entries not individually covered by NOVEL_SHORT_OVERVIEWS (including
 * individual Hugo & Nebula works grouped under an anthology in the library).
 */
export const GREATEST_BOOKS_LIST_PREMISES: Record<string, string> = {
  'lolita||vladimir nabokov':
    'An eloquent, manipulative scholar recounts a destructive cross-country obsession through dazzling, unreliable prose.',
  'stories of anton chekhov||anton chekhov':
    'Subtle, compassionate short fiction illuminates quiet longing, missed connections, and everyday folly in provincial Russia.',
  'collected fictions||jorge luis borges':
    'Labyrinthine metaphysical tales weave infinite libraries, forked realities, mirrors, and philosophical puzzles.',
  'njals saga||anonymous':
    'A wise Icelandic sage and a proud warrior strive to contain an escalating cycle of blood feuds.',
  'journey to the end of the night||louis ferdinand celine':
    'A disillusioned soldier drifts across war-torn Europe, colonial Africa, and gritty city slums in blisteringly dark prose.',
  'jacques the fatalist||denis diderot':
    'A sharp-tongued servant and his master swap playful stories while debating fate and free will on the road.',
  'hunger||knut hamsun':
    'A proud, starving young writer wanders wintry city streets as deprivation blurs pride, hallucination, and obsession.',
  'way of all flesh||samuel butler':
    'Four generations of a strict Victorian family expose hypocrisy, rigid piety, and a son’s fight for independence.',
  'i claudius||robert graves':
    'A scholarly, underestimated Roman nobleman survives deadly imperial conspiracies by playing the harmless fool.',
  'american tragedy||theodore dreiser':
    'Seduced by wealth and social climbing, a restless young man plots a desperate scheme that leads to trial.',
  'heart is a lonely hunter||carson mccullers':
    'Four isolated townspeople in the Depression-era South pour their private hopes into a gentle deaf-mute confidant.',
  'appointment in samarra||john ohara':
    'Over three festive Christmas days, a prosperous small-town businessman recklessly engineers his own social ruin.',
  'u s a trilogy||john dos passos':
    'Intertwined lives, newsreels, and sharp biographies form a sweeping modernist mosaic of early twentieth-century America.',
  'winesburg ohio||sherwood anderson':
    'Linked vignettes peer behind quiet Midwestern porches to reveal lonely townspeople carrying unspoken dreams.',
  'wings of the dove||henry james':
    'An impoverished London couple plots to win a dying heiress’s fortune, only to be undone by conscience.',
  'ambassadors||henry james':
    'Sent to Paris to retrieve a family heir, an older emissary discovers the liberating allure of lived experience.',
  'tender is the night||f scott fitzgerald':
    'A charismatic psychiatrist’s glamorous Riviera marriage quietly unravels amid wealth, emotional debt, and fading promise.',
  'studs lonigan||james t farrell':
    'A tough young city dreamer wastes his vitality chasing neighborhood status from youth into the Great Depression.',
  'golden bowl||henry james':
    'Two interwoven marriages between American wealth and European nobility fracture under secret betrayal and quiet grace.',
  'sister carrie||theodore dreiser':
    'A country girl arrives in bustling Chicago, rising to theatrical fame as her former benefactor spirals downward.',
  'handful of dust||evelyn waugh':
    'After his aristocratic marriage collapses, a gentle English landowner flees to the Amazon into dark, ironic captivity.',
  'all the kings men||robert penn warren':
    'A cynical journalist chronicles a populist Southern governor’s electrifying rise and corrosive pursuit of power.',
  'bridge of san luis rey||thornton wilder':
    'When a centuries-old rope bridge snaps in colonial Peru, a friar investigates whether fate bound its five victims.',
  'howards end||e m forster':
    'Idealistic sisters, pragmatic capitalists, and a struggling clerk collide over inheritance, class, and the soul of England.',
  'heart of the matter||graham greene':
    'In a humid colonial outpost, a conscientious police officer’s pity leads him into deceit, infidelity, and spiritual crisis.',
  'apology phaedo and crito||plato':
    'Three dramatic dialogues capture a philosopher’s defiant courtroom defense, refusal to flee prison, and final hours.',
  'golden sayings of epictetus||epictetus':
    'Crisp Stoic aphorisms counsel inner freedom, moral clarity, and calm acceptance of everything beyond our control.',
  'essays||francis bacon':
    'Sharp, epigrammatic Renaissance essays distill worldly wisdom on truth, ambition, friendship, power, and human nature.',
  'nine greek dramas oresteia oedipus antigone||aeschylus and sophocles':
    'Foundational Attic tragedies confront fate, royal hubris, moral conscience, and the painful birth of civic justice.',
  'plutarchs lives||plutarch':
    'Paired portraits of eminent Greek and Roman statesmen and generals weigh character, ambition, and moral fortune.',
  'pilgrims progress||john bunyan':
    'An allegorical traveler flees worldly despair through temptations, valleys, and trials toward a distant Celestial City.',
  'i promessi sposi the betrothed||alessandro manzoni':
    'Two young lovers separated by a ruthless baron endure famine, war, and plague across seventeenth-century Lombardy.',
  'voyage of the beagle||charles darwin':
    'A young naturalist’s five-year global sea journal records fossils, islands, and wildlife that sparked evolutionary theory.',
  'utopia||thomas more':
    'A witty Renaissance dialogue imagines a communal island republic to critique European greed, war, and injustice.',
  'two years before the mast||richard henry dana jr':
    'A Harvard student signs on as an ordinary sailor, recording the harsh, exhilarating life aboard a merchant brig.',
  'compleat angler||izaak walton':
    'Gentle riverside dialogues celebrate the contemplative art of fishing alongside pastoral songs, recipes, and quiet contentment.',
  'autobiography of benvenuto cellini||benvenuto cellini':
    'A flamboyant Renaissance goldsmith recounts duels, papal patrons, daring prison escapes, and artistic triumph with infectious bravado.',
  'discourse on method||rene descartes':
    'A clear intellectual autobiography outlines systematic doubt and rational inquiry as the bedrock of modern science.',
  'misanthrope||moliere':
    'A fiercely honest critic of polite hypocrisy falls helplessly for the most sparkling gossip in Parisian society.',
  'lyrical ballads||william wordsworth':
    'Pioneering Romantic poems turn ordinary country lives, memory, and wild landscapes into luminous meditations on nature.',
  'peer gynt||henrik ibsen':
    'A boastful Norwegian dreamer roams trolls’ halls and distant continents fleeing responsibility while searching for his true self.',
  'orlando||virginia woolf':
    'An aristocratic poet lives across four vibrant centuries, changing gender while chasing love, freedom, and artistic voice.',
  'canto general||pablo neruda':
    'A sweeping poetic epic celebrates Latin America’s rivers, ancient peoples, wildlife, and long struggle for liberty.',
  'book of disquiet||fernando pessoa':
    'A solitary Lisbon bookkeeper gathers luminous, melancholic fragments on daydreaming, solitude, urban drift, and fleeting consciousness.',
  'mans fate||andre malraux':
    'Insurgent revolutionaries, idealists, and opportunists confront loyalty, terror, and human dignity during a doomed city uprising.',
  'le grand meaulnes||alain fournier':
    'After stumbling upon a mysterious masked estate party, a schoolboy spends years chasing its vanished enchantment.',
  'froth on the daydream||boris vian':
    'A whimsical jazz-age romance turns surreal and tragic when a deadly water lily begins growing inside a bride’s lung.',
  'being and nothingness||jean paul sartre':
    'A landmark existential treatise explores radical freedom, bad faith, consciousness, and our inescapable responsibility for meaning.',
  'paroles||jacques prevert':
    'Playful, rebellious everyday poems weave Parisian street wit, tender love, and sharp satire against authority.',
  'alcools||guillaume apollinaire':
    'Daring modernist verses blend bustling cityscapes, heartbreak, myth, and punctuation-free rhythm on the eve of war.',
  'tristes tropiques||claude levi strauss':
    'A reflective anthropologist blends travelogue and philosophy while studying vanishing indigenous societies in the Brazilian interior.',
  'counterfeiters||andre gide':
    'Intertwined Parisian youths, a counterfeiting ring, and a novelist writing about them test authenticity against artifice.',
  'horseman on the roof||jean giono':
    'A chivalrous young cavalry officer rides across cholera-stricken Provence, sheltering a fearless noblewoman through chaos.',
  'belle du seigneur||albert cohen':
    'An intense, satirical diplomatic romance traces passionate infatuation from intoxicating heights to claustrophobic disillusionment.',
  'therese desqueyroux||francois mauriac':
    'Suffocated by a loveless provincial marriage among pine forests, a restless wife is driven to a desperate crime.',
  'zazie in the metro||raymond queneau':
    'A foul-mouthed country girl visits Paris determined to ride the subway, turning a transit strike into joyous farce.',
  'confusion of feelings||stefan zweig':
    'An elderly scholar looks back on his passionate, troubling intellectual bond with a brilliant but tormented professor.',
  'wide sargasso sea||jean rhys':
    'A Creole heiress in post-emancipation Jamaica enters a cold arranged marriage that erodes her identity and freedom.',
  'color purple||alice walker':
    'Through fiercely honest letters, a resilient Southern woman claims her voice, love, and independence against brutal oppression.',
  'suitable boy||vikram seth':
    'Four intertwined families navigate romance, politics, and social upheaval in newly independent India as a mother seeks a groom.',
  'god of small things||arundhati roy':
    'Fraternal twins in lush coastal Kerala live with the lifelong fallout of one forbidden summer tragedy.',
  'white teeth||zadie smith':
    'Two unlikely wartime friends and their sprawling multicultural families collide across vibrant late-twentieth-century London.',
  'hound of the baskervilles||arthur conan doyle':
    'A legendary detective investigates a cursed estate on foggy Dartmoor where a spectral beast stalks its heir.',
  'and then there were none||agatha christie':
    'Ten strangers invited to an isolated island are accused of hidden crimes and eliminated one by one.',
  'wolf hall||hilary mantel':
    'A shrewd blacksmith’s son rises through Tudor court intrigue to become the king’s indispensable political fixer.',
  'golden notebook||doris lessing':
    'A novelist splits her political, emotional, and creative life across four color-coded notebooks while fighting personal breakdown.',
  'giovannis room||james baldwin':
    'An expatriate in Paris confronts fear, shame, and forbidden love when an intense affair tests his self-deception.',
  'good earth||pearl s buck':
    'A hardworking peasant farmer rises from poverty to wealth while family pride tests his deep bond to the land.',
  'yearling||marjorie kinnan rawlings':
    'A lonely boy in the Florida scrub adopts an orphaned fawn, learning the bittersweet price of growing up.',
  'caine mutiny||herman wouk':
    'Aboard a battered wartime minesweeper, an erratic captain’s breakdown forces junior officers into a fateful mutiny and court-martial.',
  'death in the family||james agee':
    'Over a few tender days in Tennessee, a young boy and his family absorb the sudden shock of bereavement.',
  'reivers||william faulkner':
    'A mischievous eleven-year-old boy joins two rogues in stealing his grandfather’s car for a rollicking road adventure.',
  'fixer||bernard malamud':
    'A humble Jewish handyman falsely accused of a blood-libel murder endures brutal Tsarist imprisonment with quiet defiance.',
  'confessions of nat turner||william styron':
    'Awaiting execution, an enslaved preacher reflects on faith, fury, and the bloody Virginia rebellion he led.',
  'angle of repose||wallace stegner':
    'A retired historian reconstructs his grandmother’s pioneering Western marriage while confronting the fractures in his own family.',
  'humboldts gift||saul bellow':
    'A successful writer wrestles with fame, hustlers, and the bittersweet legacy of his brilliant, self-destructive poet mentor.',
  'confederacy of dunces||john kennedy toole':
    'A pompous, medieval-obsessed misfit reluctantly hunts for work in New Orleans, sparking gloriously chaotic street farce.',
  'rabbit is rich||john updike':
    'A restless former high-school athlete enjoys middle-aged suburban prosperity while family friction and desire unsettle his peace.',
  'lonesome dove||larry mcmurtry':
    'Two retired frontier rangers lead a perilous cattle drive from dusty Texas to the untamed Montana wilderness.',
  'shipping news||annie proulx':
    'A battered widower retreats with his daughters to ancestral Newfoundland, rebuilding life as a quirky local newspaper reporter.',
  'american pastoral||philip roth':
    'A beloved suburban businessman’s idyllic postwar life shatters when his teenage daughter joins a violent political underground.',
  'hours||michael cunningham':
    'Three women across different decades share one pivotal day linked by a classic modernist novel and fragile longing.',
  'interpreter of maladies||jhumpa lahiri':
    'Graceful, poignant short stories trace love, displacement, and unspoken distance across Indian and Indian-American lives.',
  'amazing adventures of kavalier and clay||michael chabon':
    'Two cousins in wartime New York create a hit superhero comic while trying to rescue family trapped in Europe.',
  'middlesex||jeffrey eugenides':
    'A sweeping three-generation Greek-American saga traces family secrets, migration, and a narrator’s extraordinary journey of identity.',
  'gilead||marilynne robinson':
    'An aging small-town minister writes a luminous letter to his young son, reflecting on grace, forgiveness, and memory.',
  'road||cormac mccarthy':
    'A devoted father and young son push southward across an ash-choked wasteland, guarding love and fragile humanity.',
  'english patient||michael ondaatje':
    'In a ruined Italian villa at war’s end, four scarred strangers gather around a burned pilot’s haunting memories.',
  'disgrace||j m coetzee':
    'A disgraced professor retreats to his daughter’s remote farm, confronting power, guilt, and violent change in post-apartheid South Africa.',
  'life and times of michael k||j m coetzee':
    'During a brutal civil war, a quiet gardener flees camps and checkpoints to tend pumpkins in the arid countryside.',
  'possession||a s byatt':
    'Two modern literary scholars uncover a secret Victorian romance, racing rivals to piece together the poets’ hidden letters.',
  'life of pi||yann martel':
    'After a shipwreck, a resourceful teenager survives months adrift on a Pacific lifeboat alongside a fierce Bengal tiger.',
  'schindlers ark||thomas keneally':
    'A charismatic wartime industrialist risks fortune and life to shelter more than a thousand Jewish workers from genocide.',
  'sea the sea||iris murdoch':
    'A vain retired theater director retreats to a lonely coastal house, only to spiral into obsession over his first love.',
  'rites of passage||william golding':
    'During a long nineteenth-century sea voyage to Australia, a pompous passenger records a shipboard humiliation turning tragic.',
  'siege of krishnapur||j g farrell':
    'Complacent British officials in colonial India cling to Victorian etiquette while besieged inside a crumbling residency.',
  'in a free state||v s naipaul':
    'Linked stories and a tense African road journey probe rootlessness, fragile freedom, and post-colonial alienation.',
  'oscar and lucinda||peter carey':
    'Two eccentric gamblers in colonial Australia strike a wildly improbable wager to transport a glass church upriver.',
  'blind assassin||margaret atwood':
    'An elderly heiress weaves family scandal, a sister’s tragic suicide, and a pulp sci-fi tale into one startling confession.',
  'amsterdam||ian mcewan':
    'Two old friends—an editor and a composer—make a dark euthanasia pact that spirals into spiteful rivalry.',
  'line of beauty||alan hollinghurst':
    'A young esthete moves into a wealthy politician’s London mansion, navigating glamour, class, and love in the 1980s.',
  'white tiger||aravind adiga':
    'A sharp-tongued village driver writes candid letters recounting his ruthless climb from servitude to modern entrepreneurship.',
  'sense of an ending||julian barnes':
    'An unexpected bequest forces a retired man to reexamine a youthful rivalry and the comforting fictions of his memory.',
  'bring up the bodies||hilary mantel':
    'A master strategist at the Tudor court orchestrates the swift, deadly downfall of a once-favored queen.',
  'luminaries||eleanor catton':
    'Twelve men in a rainy gold-rush town untangle a vanished prospector, hidden gold, and an astrologically structured murder mystery.',
  'lincoln in the bardo||george saunders':
    'A grieving president visits his young son’s crypt as a chorus of restless ghosts debates letting go of life.',
  'shuggie bain||douglas stuart':
    'A sensitive boy in bleak post-industrial Glasgow fiercely loves and cares for his glamorous mother battling addiction.',
  'famished road||ben okri':
    'A spirit-child who chooses to remain among the living navigates poverty, politics, and mythic visions in Nigeria.',
  'ringworld||larry niven':
    'An eclectic crew of humans and aliens crash-lands on a colossal artificial ribbon encircling an entire star.',
  'gods themselves||isaac asimov':
    'A miraculous clean-energy pump linked to a parallel universe threatens cosmic catastrophe unless skeptics and aliens intervene.',
  'rendezvous with rama||arthur c clarke':
    'Astronauts board a silent, thirty-mile-long alien cylinder gliding through the solar system, racing to decode its secrets.',
  'forever war||joe haldeman':
    'Relativistic space travel stretches an interstellar soldier’s tour across centuries, turning home into an unrecognizable alien world.',
  'gateway||frederik pohl':
    'Desperate prospectors gamble their lives aboard mysterious alien starships with preset destinations that bring fortune or doom.',
  'enders game||orson scott card':
    'A gifted young strategist is pushed through brutal orbital battle simulations to prepare humanity for an alien war.',
  'speaker for the dead||orson scott card':
    'An itinerant truth-teller travels to a fragile colony world to unravel an alien species’ mysterious ritual killing.',
  'hyperion||dan simmons':
    'Seven pilgrims bound for mysterious Time Tombs share haunting tales of love, war, and a terrifying metallic guardian.',
  'doomsday book||connie willis':
    'A time-traveling historian mistakenly lands in plague-ravaged medieval England while her future colleagues battle a modern epidemic.',
  'fire upon the deep||vernor vinge':
    'When a dormant galactic superintelligence awakens, stranded human children and telepathic pack-creatures hold the only countermeasure.',
  'red mars||kim stanley robinson':
    'The first hundred colonists arrive on Mars, clashing fiercely over whether to terraform the planet or preserve it wild.',
  'diamond age||neal stephenson':
    'A stolen interactive nanotechnology primer falls into a poor girl’s hands, shaping her destiny in a neo-Victorian future.',
  'american gods||neil gaiman':
    'An ex-convict hired by a mysterious wanderer is drawn into a brewing road-trip war between ancient and modern gods.',
  'jonathan strange and mr norrell||susanna clarke':
    'Two rival magicians restore practical magic to Napoleonic England, unleashing dark fairy bargains and dazzling spectacle.',
  'three body problem||cixin liu':
    'A secret Cold War broadcast and a surreal virtual game draw scientists into humanity’s looming first contact.',
  'fifth season||n k jemisin':
    'On a supercontinent racked by recurring apocalypses, a grieving mother searches for her daughter amid seismic magic and oppression.',
  'man in the high castle||philip k dick':
    'In an alternate America occupied by victorious Axis powers, a banned novel hints at a different history.',
  'stranger in a strange land||robert a heinlein':
    'A human raised on Mars returns to Earth, challenging earthly religion, politics, and love with radical alien philosophy.',
  'moon is a harsh mistress||robert a heinlein':
    'Lunar penal colonists team up with a newly sentient supercomputer to wage a witty, calculated revolution against Earth.',
  'canticle for leibowitz||walter m miller jr':
    'Across centuries after nuclear ruin, desert monks preserve scraps of pre-war science as humanity slowly rebuilds and forgets.',
  'demolished man||alfred bester':
    'In a future policed by telepaths, a ruthless tycoon attempts the first premeditated murder in decades.',
  'flowers for algernon||daniel keyes':
    'Experimental surgery lifts a gentle man to astonishing genius, revealing human cruelty before its fragile gains begin to fade.',
  'kindred||octavia e butler':
    'A modern Black woman is repeatedly yanked back in time to an antebellum plantation to safeguard her own ancestry.',
  'ancillary justice||ann leckie':
    'A starship’s shattered artificial intelligence, trapped in a single human body, pursues quiet vengeance across an interstellar empire.',
  'one day in the life of ivan denisovich||aleksandr solzhenitsyn':
    'From freezing reveille to lights-out, a quiet prisoner endures a single grueling day in a Siberian labor camp.',
  'blindness||jose saramago':
    'A sudden epidemic of white blindness plunges an unnamed city into quarantine, breakdown, and one sighted woman’s endurance.',
  'my name is red||orhan pamuk':
    'The murder of an Ottoman master illuminator sparks shifting testimonies on love, art, and tradition in sixteenth-century Istanbul.',
  'snow country||yasunari kawabata':
    'A detached city aesthete visits a remote mountain hot-spring resort, drawn into a fragile, austere romance with a geisha.',
  'palace walk||naguib mahfouz':
    'A strict merchant patriarch’s family navigates tradition, private rebellions, and rising nationalist unrest in early twentieth-century Cairo.',
  'nausea||jean paul sartre':
    'A solitary historian in a seaside town is gripped by eerie dread as ordinary objects lose all reassuring meaning.',
  'adventures of augie march||saul bellow':
    'A buoyant, street-smart Chicago youth drifts through schemes, lovers, and wild enterprises fiercely guarding his independence.',
  'gitanjali||rabindranath tagore':
    'Luminous devotional song-offerings celebrate spiritual longing, nature’s quiet beauty, humility, and joyful surrender.',
  'independent people||halldor laxness':
    'A stubborn Icelandic crofter sacrifices comfort and family happiness in a fierce, tragic quest to own his barren land.',
  'bridge on the drina||ivo andric':
    'Four centuries of empires, floods, neighborly bonds, and violence unfold beside a storied stone bridge in Bosnia.',
  'vegetarian||han kang':
    'After haunting nightmares, a quiet wife stops eating meat, triggering escalating family violence and radical bodily metamorphosis.',
  '2001 a space odyssey||arthur c clarke':
    'Mysterious alien monoliths guide human evolution from prehistoric savannas to a fateful deep-space voyage plagued by a rogue AI.',
  'roadside picnic||arkady and boris strugatsky':
    'Reckless scavengers sneak into a deadly alien-visitation zone hunting miraculous artifacts left behind like cosmic picnic litter.',
  'cats cradle||kurt vonnegut':
    'Researching an atomic scientist’s eccentric family leads a writer to a quirky island religion and a world-freezing invention.',
  'martian chronicles||ray bradbury':
    'Poetic, haunting linked stories follow human settlers colonizing Mars while bringing earthly nostalgia, ambition, and folly.',
  'snow crash||neal stephenson':
    'A katana-wielding hacker and a teenage courier race through cyberspace and corporate enclaves to stop a mind-scrambling virus.',
  'i robot||isaac asimov':
    'Linked sci-fi puzzles test the Three Laws of Robotics as engineers uncover unexpected logic in thinking machines.',
  'lathe of heaven||ursula k le guin':
    'A mild draftsman whose dreams literally rewrite reality is exploited by an ambitious psychiatrist trying to perfect the world.',
  'station eleven||emily st john mandel':
    'Before and after a devastating flu pandemic, a traveling Shakespeare troupe links survivors through art, memory, and fragile hope.',
  'murder of roger ackroyd||agatha christie':
    'A quiet village blackmail case turns into a shocking murder mystery solved by a retired Belgian detective’s sharp eye.',
  'murder on the orient express||agatha christie':
    'When a snowbound luxury train yields a stabbed tycoon, a master detective interrogates twelve passengers hiding shared secrets.',
  'moonstone||wilkie collins':
    'When a cursed Indian diamond vanishes from an English country house, multiple narrators unravel a pioneering detective mystery.',
  'woman in white||wilkie collins':
    'A midnight encounter with a distressed woman in white pulls a drawing master into a sinister inheritance conspiracy.',
  'big sleep||raymond chandler':
    'A wisecracking private eye hired to stop a blackmailer uncovers murder, corruption, and decadent secrets across sun-drenched Los Angeles.',
  'long goodbye||raymond chandler':
    'A weary detective’s loyalty to a troubled war veteran pulls him into wealthy scandals, murder, and quiet betrayal.',
  'maltese falcon||dashiell hammett':
    'A hard-boiled detective navigates liars, double-crosses, and killers all hunting a priceless jeweled statuette in foggy San Francisco.',
  'talented mr ripley||patricia highsmith':
    'Sent to Italy to retrieve a wealthy playboy, an ambitious drifter becomes obsessed with stealing his glamorous life.',
  'spy who came in from the cold||john le carre':
    'A burnt-out Cold War intelligence officer takes one final undercover assignment in East Germany where nobody is trustworthy.',
  'tinker tailor soldier spy||john le carre':
    'A quietly retired spymaster is recalled to hunt a Soviet mole buried at the very top of British intelligence.',
  'turn of the screw||henry james':
    'A young governess at a secluded country estate grows convinced that menacing ghosts are corrupting her two charges.',
  'haunting of hill house||shirley jackson':
    'Four strangers gather inside a notoriously hostile mansion for a paranormal study as the house closes in on one lonely guest.',
  'we have always lived in the castle||shirley jackson':
    'Two eccentric sisters live secluded after an unsolved family poisoning until a greedy cousin arrives to shatter their rituals.',
  'murders in the rue morgue and tales||edgar allan poe':
    'Macabre gothic stories and pioneering locked-room mysteries probe obsession, dread, and razor-sharp analytical deduction.',
  'daughter of time||josephine tey':
    'Bedridden in a hospital, a sharp detective investigates centuries-old portraits and records to test history’s verdict on a villainous king.',
  'bacchae||euripides':
    'When a rigid king denies a returning god’s rites, ecstatic frenzy sweeps the mountains with devastating tragic fury.',
  'poetics||aristotle':
    'A foundational treatise analyzes tragic plot, catharsis, character, and imitation, shaping two millennia of storytelling craft.',
  'on the nature of things||lucretius':
    'A luminous Roman philosophical poem explains atoms, mortal nature, and cosmos to free humanity from fear of death.',
  'golden ass||apuleius':
    'A curious young traveler accidentally transforms himself into a donkey, enduring bawdy misadventures before finding mythic redemption.',
  'tractatus logico philosophicus||ludwig wittgenstein':
    'Seven crystalline, numbered propositions map the logical boundaries between language, thought, world, and what cannot be spoken.',
  'phenomenology of spirit||georg wilhelm friedrich hegel':
    'A monumental philosophical journey traces consciousness evolving from bare sense perception toward self-awareness, history, and absolute reason.',
  'world as will and representation||arthur schopenhauer':
    'A bold metaphysical system argues restless blind will drives existence, finding solace in art, compassion, and quiet detachment.',
  'two treatises of government||john locke':
    'A landmark political treatise grounds legitimate authority in natural rights, property, consent of the governed, and lawful liberty.',
  'pensees||blaise pascal':
    'Incisive aphorisms and fragments probe human frailty, reason’s limits, distraction, and the wager of religious faith.',
  'zhuangzi||zhuang zhou':
    'Playful parables of dreaming butterflies and eccentric sages celebrate spontaneity, perspective, humor, and effortless harmony with nature.',
  'eugene onegin||alexander pushkin':
    'A jaded aristocratic dandy scorns a sincere country girl’s love, only to regret it deeply years too late.',
  'hero of our time||mikhail lermontov':
    'Five linked tales in the rugged Caucasus reveal a charismatic, cynical officer who destroys hearts out of restless boredom.',
  'oblomov||ivan goncharov':
    'A tenderhearted Russian nobleman spends his days in bed debating whether to rise, embodying genial paralysis in a changing age.',
  'life and fate||vasily grossman':
    'Sweeping across the siege of Stalingrad, a family saga confronts totalitarian terror, moral courage, and small acts of kindness.',
  'overcoat and other tales||nikolai gogol':
    'Surreal, darkly comic stories follow humble clerks, runaway noses, and ghostly grievances along wintry St. Petersburg streets.',
  'red cavalry||isaac babel':
    'Terse, haunting dispatches capture a Jewish intellectual riding alongside brutal Cossack troops during a chaotic border war.',
  'and quiet flows the don||mikhail sholokhov':
    'A passionate Cossack farmer is torn between forbidden love and rival factions across war, revolution, and civil strife.',
  'heart of a dog||mikhail bulgakov':
    'When an eccentric surgeon implants human organs into a stray dog, the unruly result lampoons Soviet bureaucracy.',
  'season of migration to the north||tayeb salih':
    'Returning to his Nile village after studies abroad, a narrator uncovers a charismatic stranger’s dark, tangled colonial past.',
  'cairo trilogy palace walk||naguib mahfouz':
    'A strict merchant patriarch’s household weathers private rebellions, generational change, and nationalist upheaval in early twentieth-century Cairo.',
  'hopscotch||julio cortazar':
    'A bohemian intellectual drifts between Paris and Buenos Aires in an inventive novel designed to be read in multiple orders.',
  'house of the spirits||isabel allende':
    'Four generations of visionary women and a volatile patriarch weather love, spirits, and political upheaval in South America.',
  'posthumous memoirs of bras cubas||machado de assis':
    'A witty deceased aristocrat narrates his privileged, aimless life from beyond the grave with playful irony and sharp satire.',
  'dom casmurro||machado de assis':
    'A brooding older narrator recalls his childhood sweetheart and marriage, leaving readers to weigh love against obsessive jealousy.',
  'kokoro||natsume soseki':
    'A university student befriends a reclusive older mentor whose final letter reveals hidden guilt at the turn of modern Japan.',
  'wind up bird chronicle||haruki murakami':
    'Searching for his missing cat and vanished wife, an unemployed man descends into dry wells, dreamlike encounters, and wartime memory.',
  'no longer human||osamu dazai':
    'A haunted young man hides deep alienation behind clownish charm in a stark confession of loneliness and self-destruction.',
  'shadow of the wind||carlos ruiz zafon':
    'After choosing a forgotten novel in a hidden book cemetery, a Barcelona boy uncovers a cursed writer’s dark mystery.',
  'pachinko||min jin lee':
    'Four generations of a resilient Korean immigrant family endure exile, prejudice, and quiet sacrifice across twentieth-century Japan.',
};

const NORMALIZED_SHORT_OVERVIEWS: Map<string, string> = (() => {
  const map = new Map<string, string>();
  for (const [id, text] of Object.entries(NOVEL_SHORT_OVERVIEWS)) {
    map.set(id.replace(/-/g, ' '), text);
  }
  return map;
})();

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

  const fromShort =
    NORMALIZED_SHORT_OVERVIEWS.get(normTitle) ??
    NORMALIZED_SHORT_OVERVIEWS.get(normTitle.replace(/^the /, '')) ??
    NORMALIZED_SHORT_OVERVIEWS.get(`the ${normTitle}`);
  if (fromShort) return fromShort;

  return undefined;
}
