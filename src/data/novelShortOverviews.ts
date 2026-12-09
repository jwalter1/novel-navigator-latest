import type { NovelMetadata } from '../types';
import {
  findMatchingLibraryNovel,
  type ImportQueueItem,
} from '../services/importQueueService';

/**
 * Concise, high-concept ~10–15 word overviews for all library books in the
 * same style as the Import Queue (no character names, no author or edition boilerplate).
 */
export const NOVEL_SHORT_OVERVIEWS: Record<string, string> = {
  'the-dead': 'A winter dinner party ends in a quiet epiphany triggered by a wife’s memory of lost love.',
  'great-gatsby': 'A mysterious Jazz Age millionaire throws lavish parties to win back an unattainable former love.',
  'pride-prejudice': 'A spirited young woman and a proud wealthy landowner overcome first impressions to find love.',
  'mansfield-park': 'A shy, impoverished girl raised among wealthy relatives quietly holds to her moral compass.',
  'romeo-juliet': 'Two young lovers from feuding families risk everything in a romance doomed by ancient hatred.',
  'crime-punishment': 'An impoverished former student commits a calculated murder and unravels under guilt and moral torment.',
  'aesop-fables': 'Brief ancient animal fables distill sharp, enduring lessons about human folly, wit, and virtue.',
  'alice-wonderland': 'A curious girl tumbles down a rabbit hole into a surreal world of riddles and absurd royalty.',
  'genesis': 'Ancient narratives trace the creation of the world, early humanity, covenants, and ancestral origins.',
  'war-and-peace': 'Aristocratic families navigate love, loss, and spiritual reckoning amid the upheaval of the Napoleonic Wars.',
  'laches': 'Military commanders and a philosopher debate what true courage means beyond battlefield bravery.',
  'the-republic': 'A sweeping philosophical dialogue asks what justice is by imagining an ideal city and soul.',
  'das-kapital': 'A foundational critique examines commodities, wage labor, surplus value, and the dynamics of capitalism.',
  'hamlet': 'A grieving prince feigns madness to expose and avenge his father’s secret murder.',
  'gilgamesh': 'A proud ancient king mourns his closest companion and quests across the world for immortality.',
  'the-odyssey': 'A cunning war hero endures ten years of monsters, temptations, and shipwrecks trying to reach home.',
  'nicomachean-ethics': 'A classic treatise defines human flourishing through practiced virtue, practical wisdom, and friendship.',
  'origin-of-species': 'A landmark scientific study argues that all life evolves through variation and natural selection.',
  'grimms-fairy-tales': 'Dark and wondrous folk tales follow clever children, wicked stepmothers, curses, and forest trials.',
  'gullivers-travels': 'A ship’s surgeon voyages to fantastical lands that hilariously satirize human pride, politics, and reason.',
  'wuthering-heights': 'Obsessive love and bitter vengeance haunt two neighboring estates across the windswept Yorkshire moors.',
  'hadji-murad': 'A defiant Caucasian mountain warrior is trapped between ruthless imperial powers in his final struggle.',
  'lost-time': 'A sweeping meditation on involuntary memory, jealousy, art, and vanishing aristocratic society.',
  '1984': 'A low-ranking ministry clerk secretly rebels against an all-seeing totalitarian surveillance state.',
  'the-trial': 'A bank clerk is arrested and prosecuted by an impenetrable bureaucracy for an unnamed crime.',
  'animal-farm': 'Rebellious barnyard animals overthrow their farmer only to watch their egalitarian ideal turn into tyranny.',
  'the-sun-also-rises': 'Disillusioned postwar expatriates drift from bohemian cafes to Spanish bullfights searching for meaning.',
  'a-tale-of-two-cities': 'Intertwined lives across two capitals collide in sacrifice and redemption during a bloody revolution.',
  'bhagavad-gita': 'On the eve of a catastrophic war, a reluctant warrior receives spiritual counsel on duty and liberation.',
  'huckleberry-finn': 'A runaway boy and an escaped slave raft down a great river toward freedom and conscience.',
  'moby-dick': 'A monomaniacal whaling captain drives his ship across the oceans in pursuit of a white whale.',
  'the-brothers-karamazov': 'Three starkly different brothers confront faith, doubt, and a shocking patricide in provincial Russia.',
  'great-expectations': 'An orphan rises into gentility through a secret benefactor, learning the true cost of ambition.',
  'emma': 'A wealthy, self-assured young woman meddles in her neighbors’ romances while misreading her own heart.',
  'king-lear': 'An aging monarch divides his kingdom by flattery, unleashing betrayal, madness, and tragic ruin.',
  'jane-eyre': 'An independent young governess guards her integrity amid love and dark secrets at a remote manor.',
  'sense-and-sensibility': 'Two sisters with opposite temperaments navigate financial ruin, heartbreak, and social expectations.',
  'persuasion': 'Years after bowing to family pressure, a woman faces a bittersweet second chance at first love.',
  'meditations': 'A Roman emperor’s private notebooks reflect on duty, mortality, self-discipline, and inner calm.',
  'the-idiot': 'A deeply compassionate, guileless nobleman unsettles a cynical society consumed by passion and greed.',
  'the-magic-mountain': 'A brief visit to an Alpine sanatorium stretches into seven years of illness, debate, and awakening.',
  'gravity-rainbow': 'Spies, scientists, and drifters crisscross wartime Europe in a surreal labyrinth of rockets and paranoia.',
  'atlas-shrugged': 'As visionary industrialists mysteriously vanish, a railroad executive fights to keep a collapsing society running.',
  'thus-spoke-zarathustra': 'A solitary prophet descends from the mountains to proclaim self-overcoming and the creation of new values.',
  'the-screwtape-letters': 'A senior demon coaches his apprentice in subtle temptation through sharp letters on human frailty.',
  'candide': 'A naive young traveler endures absurd global catastrophes that shatter his tutor’s blind optimism.',
  'parable-of-the-sower': 'In a collapsing near-future wasteland, a hyper-empathetic teenager journeys north to build a resilient community.',
  'the-castle': 'A newly arrived land surveyor struggles endlessly for recognition from an unreachable, snowbound authority.',
  'ecclesiastes': 'A weathered sage reflects on vanity, passing seasons, and finding quiet joy beneath an inscrutable sky.',
  'lord-of-the-rings': 'An unlikely band of companions journeys across a threatened realm to destroy a corrupting ring of power.',
  'a-confession': 'At the height of worldly success, a writer confronts existential despair and searches for spiritual truth.',
  'resurrection': 'A nobleman serving on a jury recognizes a prisoner he once wronged and seeks moral redemption.',
  'what-is-art': 'A polemical essay challenges aesthetic elitism, arguing true art unites people through sincere shared emotion.',
  'siddhartha': 'A restless seeker leaves privilege behind in ancient India to find enlightenment through lived experience.',
  'steppenwolf': 'A solitary intellectual torn between bourgeois comfort and wild instinct enters a surreal dreamlike theater.',
  'island': 'A shipwrecked journalist discovers a peaceful island society blending mindfulness, ecology, and humane science.',
  'don-quixote': 'An idealistic country gentleman rides out with a practical squire to revive chivalry in a cynical world.',
  'the-tempest': 'An exiled sorcerer conjures a shipwreck on his enchanted island to confront old traitors and forgive.',
  'essays-of-mark-twain': 'Sharp, humorous essays skewer social hypocrisy, imperialism, and everyday human folly.',
  'collected-short-stories-mark-twain': 'Witty frontier tales and satirical sketches expose human vanity, gullibility, and quiet decency.',
  'synchronicity': 'A psychological inquiry examines meaningful coincidences linking inner mental states with outer events.',
  'andersen-fairy-tales': 'Poignant literary fairy tales blend whimsy, longing, transformation, and quiet emotional depth.',
  'robinson-crusoe': 'A lone castaway survives decades on a remote island through ingenuity, labor, and self-reliance.',
  'ficciones': 'Dazzling metaphysical stories construct infinite libraries, forked timelines, mirrors, and invented worlds.',
  'el-aleph': 'Philosophical tales probe infinity, memory, labyrinths, and a single point containing the entire universe.',
  'autobiography-of-benjamin-franklin': 'A runaway printer chronicles his rise to scientist, diplomat, and relentless architect of self-improvement.',
  'caged-bird-sings': 'A poignant memoir traces a girl’s journey through displacement, prejudice, trauma, and the power of voice.',
  'mrs-dalloway': 'Across one summer day in a bustling capital, party preparations intertwine with memory and wartime trauma.',
  'wherever-you-go': 'A practical guide shows how simple daily mindfulness cultivates stillness amid ordinary routines.',
  'problem-solving-group-therapy': 'A structured handbook guides group members through accountability, emotional insight, and practical recovery.',
  'a-chosen-faith': 'An accessible introduction explores liberal religious history, spiritual freedom, and covenantal community.',
  'romance-of-the-three-kingdoms': 'Rival warlords, oath-bound generals, and master strategists vie for an empire after a dynasty collapses.',
  'incomplete-nature': 'An evolutionary inquiry explains how purpose, life, and conscious mind emerge from physical constraints.',
  'godel-escher-bach': 'Playful dialogues weave mathematics, visual art, and music to illuminate how self-reference sparks consciousness.',
  'surfaces-and-essences': 'A cognitive study argues that analogy is not decoration, but the driving engine of all thought.',
  'harry-potter-philosophers-stone': 'An orphaned boy discovers a hidden magical boarding school and uncovers a dangerous plot within its walls.',
  'harry-potter-chamber-of-secrets': 'Mysterious petrifications terrorize a magical school as students investigate a hidden subterranean legend.',
  'harry-potter-prisoner-of-azkaban': 'An escaped prisoner stalks a magical school, forcing a boy to confront hidden truths about his past.',
  'harry-potter-goblet-of-fire': 'Entered mysteriously into a perilous inter-school tournament, a young wizard faces escalating trials and dark magic.',
  'harry-potter-order-of-the-phoenix': 'Amid official denial of a returning threat, students secretly train to defend themselves against growing darkness.',
  'harry-potter-half-blood-prince': 'Secret memories reveal a dark villain’s origins as open war closes in around a magical school.',
  'harry-potter-deathly-hallows': 'Three young friends go on the run to hunt hidden artifacts before a final battle for survival.',
  'all-the-light-we-cannot-see': 'A blind girl and a reluctant young radio prodigy cross paths inside a besieged coastal town.',
  'synergistic-selection': 'An evolutionary study shows how cooperative synergies drive biological complexity and human civilization.',
  'nonviolent-communication': 'A compassionate communication framework pairs honest needs with empathic listening to resolve conflict.',
  'the-courage-to-be-disliked': 'A lively dialogue applies psychological insight to shed approval-seeking, past determinism, and fear of change.',
  'theory-and-practice-of-group-psychotherapy': 'A foundational clinical text explains how interpersonal dynamics inside therapy groups foster lasting healing.',
  'economy-and-society': 'A sweeping sociological treatise analyzes authority, bureaucracy, law, status, and modern rationalization.',
  'how-to-win-friends-and-influence-people': 'A timeless interpersonal guide shows how empathy, genuine curiosity, and tact win trust and cooperation.',
  'hitchhikers-guide-to-the-galaxy': 'Seconds before Earth is demolished for a cosmic highway, an ordinary man embarks on an absurd space odyssey.',
  'the-hero-with-a-thousand-faces': 'A comparative mythology study uncovers a universal archetypal journey shared across world legends.',
  'doctor-faustus': 'An ambitious scholar sells his soul to a demon in exchange for forbidden knowledge and fleeting power.',
  'metamorphoses': 'A dazzling mythic tapestry links hundreds of classical legends through dramatic physical transformation.',
  'divine-comedy': 'A lost traveler journeys through Hell, Purgatory, and Paradise toward redemption and cosmic order.',
  'leaves-of-grass': 'Expansive free-verse poetry celebrates democracy, nature, bodily joy, and the shared human spirit.',
  'poems-of-emily-dickinson': 'Compressed, luminous lyrics probe solitude, nature, immortality, and the vast landscapes of the inner mind.',
  'maps-of-meaning': 'An interdisciplinary study treats myth, religion, and psychology as navigational maps between order and chaos.',
  'tolstoy-biography': 'An intimate biography traces a towering novelist’s turbulent evolution from aristocrat to radical moral seeker.',
  'infinite-jest': 'A junior tennis academy, a halfway house, and a fatally entertaining film collide in a sprawling satire.',
  'the-invisible-man': 'A brilliant scientist achieves invisibility only to spiral into isolation, megalomania, and terror.',
  'invisible-man': 'An unnamed young man journeys north from the segregated South struggling to be truly seen.',
  'the-bell-jar': 'A gifted young writer spirals into breakdown under the suffocating social expectations of midcentury life.',
  'paradise-lost': 'A majestic verse epic dramatizes angelic rebellion, temptation, and humanity’s expulsion from Eden.',
  'a-wrinkle-in-time': 'Children fold space and time to rescue a missing scientist father from a conformist dark intelligence.',
  'ulysses': 'Three intertwined lives unfold across one ordinary city day in a dazzling stream of consciousness.',
  'the-death-of-the-beautiful-deer': 'Tender autobiographical stories recall riverside childhood joy, wartime courage, and a father’s quiet resilience.',
  'the-drama-of-the-gifted-child': 'A psychoanalytic study shows how sensitive children suppress their authentic feelings to satisfy parental needs.',
  'the-body-never-lies': 'A psychological inquiry examines how denied childhood pain manifests in adult illness and emotional distress.',
  'the-myth-of-normal': 'A medical and cultural critique links chronic stress, disconnection, and trauma to modern illness.',
  'the-symbolic-and-the-real': 'A depth-psychology guide explores personal growth through symbolic imagery, dreams, and inner dialogue.',
  'how-i-came-to-know-fish': 'Lyrical memoir stories celebrate rivers, fishing, childhood wonder, and family warmth amid dark times.',
  'job': 'A blameless sufferer loses everything and fiercely questions divine justice amid an overwhelming cosmos.',
  'ubik': 'After a lunar blast, corporate psychics face a decaying reality where time slips uncontrollably backward.',
  'sophies-world': 'Mysterious letters draw a curious teenager into a brisk, mind-bending journey through philosophical history.',
  'unfuk-yourself': 'Blunt, direct self-coaching challenges defeatist inner chatter and pushes readers toward decisive action.',
  'rumi': 'Ecstatic mystical poems celebrate spiritual longing, surrender, and union beyond the boundaries of ego.',
  'the-addiction-manifesto': 'A candid examination unpacks the psychological roots of compulsion and practical pathways toward lasting recovery.',
  'the-story-of-my-life': 'A deaf-blind girl recounts breaking out of silent isolation through language, education, and determination.',
  'a-calendar-of-wisdom': 'Daily moral reflections gathered from world thinkers offer a yearlong companion for ethical living.',
  'assimilative-memory': 'A classic mental-training handbook teaches sharp attention, association, and disciplined recall.',
  'the-sound-and-the-fury': 'Four fractured perspectives chronicle a once-proud Southern family’s tragic collapse into memory and regret.',
  'as-i-lay-dying': 'An impoverished rural family hauls a mother’s coffin across flooded country amid escalating absurdity.',
  'jekyll-and-hyde': 'A respectable physician unleashes his depraved alter ego through a secret potion in fog-shrouded streets.',
  'the-jungle-book': 'A boy raised by wolves learns the ancient law of the forest alongside fierce animal mentors.',
  'the-second-jungle-book': 'Further tales of a wolf-raised boy’s coming-of-age intertwine with mythic jungle fables.',
  'captains-courageous': 'A spoiled wealthy boy falls overboard and matures through hard labor aboard a fishing schooner.',
  'kim': 'A streetwise orphan wanders colonial highways with a gentle monk while drawn into imperial espionage.',
  'just-so-stories': 'Playful, rhythmic bedtime fables invent whimsical origins for how animals earned their distinctive features.',
  'the-man-who-would-be-king': 'Two audacious adventurers march into a remote mountain kingdom to crown themselves rulers, with fatal hubris.',
  'poems-of-rudyard-kipling': 'Rousing ballads and verse explore duty, soldiers’ lives, distant outposts, and stoic endurance.',
  'streams-in-the-desert': 'Daily devotional readings gather comfort, scripture, and steady hope for seasons of personal hardship.',
  'the-open-society-and-its-enemies': 'A landmark political treatise defends democratic debate and critical reason against authoritarian utopianism.',
  'knowing-the-score': 'Everyday puzzles from competitive sports illuminate ethics, fairness, intention, luck, and human agency.',
  'the-archetypes-and-the-collective-unconscious': 'A depth-psychology classic maps universal symbolic patterns shared across dreams, myths, and cultures.',
  'hackers-and-painters': 'Incisive essays link software craftsmanship, creative taste, startups, and independent thinking.',
  'death-in-venice': 'An acclaimed aging writer succumbs to obsessive longing for beauty in a plague-stricken canal city.',
  'to-the-lighthouse': 'Family summers on a coastal island unfold through shifting consciousness, memory, time, and quiet loss.',
  'the-waste-land': 'A fractured modernist poem channels postwar disillusionment, mythic echoes, and spiritual drought.',
  'the-stranger': 'An emotionally detached clerk commits a senseless killing on a sunlit beach and faces an absurd trial.',
  'brave-new-world': 'A genetically engineered pleasure society confronts an outsider who refuses painless, empty conformity.',
  'my-life-with-the-walter-boys': 'After a family tragedy, a meticulous teenager adjusts to chaotic ranch life with twelve boisterous boys.',
  'the-glass-bead-game': 'A brilliant master rises within an isolated scholarly order before questioning its retreat from real life.',
  'demian': 'A sheltered youth awakens to selfhood through the enigmatic guidance of an older schoolmate.',
  'the-upanishads': 'Ancient philosophical dialogues investigate consciousness, liberation, and the unity of self with ultimate reality.',
  'tao-te-ching': 'Eighty-one poetic verses illuminate harmony, effortless action, humility, and the nameless Way.',
  'modern-man-in-search-of-a-soul': 'Accessible essays introduce dream analysis, personality types, and modern humanity’s hunger for meaning.',
  'the-metamorphosis': 'A dutiful traveling salesman wakes transformed into a giant insect, exposing his family’s quiet cruelty.',
  'notes-from-underground': 'A bitter, isolated clerk rails against rational utopia and exposes the contradictory depths of free will.',
  'the-fountainhead': 'An uncompromising young architect clashes with conformity and envy to defend singular creative vision.',
  'protestant-ethic-spirit-of-capitalism': 'A classic sociological study links disciplined religious vocation to the rise of modern rational capitalism.',
  'canterbury-tales': 'A lively band of medieval pilgrims trade bawdy, pious, and satirical stories along a cathedral road.',
  'master-and-margarita': 'The Devil descends on a bureaucratic capital with a mischievous retinue, unleashing satire and enduring love.',
  'wind-in-the-willows': 'Gentle riverside creatures share boating escapades and reckless misadventures celebrating friendship and home.',
  'call-of-the-wild': 'Stolen from domestic comfort, a sled dog awakens to primal instincts in the brutal northern wilderness.',
  'northanger-abbey': 'An imaginative young reader of Gothic thrillers learns to tell lurid fantasy from real-world deceit.',
  'anna-karenina': 'A passionate affair collides with rigid aristocratic society alongside a landowner’s quiet search for meaning.',
  'david-copperfield': 'A fatherless boy grows from harsh labor to authorship amid eccentric rogues and steadfast friends.',
  'portrait-of-the-artist': 'A sensitive young man breaks with family, church, and country to forge an independent artistic voice.',
  'walden': 'Two years in a hand-built woodland cabin test simplicity, solitude, nature, and deliberate living.',
  'beyond-good-and-evil': 'Sharp aphorisms dismantle dogmatic morality and conventional truth to champion fearless philosophical inquiry.',
  'midsummer-nights-dream': 'Runaway lovers, bumbling artisans, and mischievous woodland spirits tangle under an enchanted moonlit forest.',
  'othello': 'A cunning subordinate poisons a noble general with fabricated jealousy against his innocent wife.',
  'macbeth': 'Spurred by dark prophecy and ambition, a valiant general murders his king and descends into tyranny.',
  'absalom-absalom': 'Conflicting memories piece together a ruthless planter’s doomed dynasty and the haunted legacy of slavery.',
  'les-miserables': 'A former convict seeks redemption while pursued across decades by a relentless police inspector.',
  'the-iliad': 'A proud warrior’s furious withdrawal reshapes the brutal final weeks of a ten-year siege.',
  'frankenstein': 'An ambitious scientist animates a living creature, triggering rejection, vengeance, and tragic hubris.',
  'parable-of-the-talents': 'A fragile visionary community faces religious fanaticism and authoritarian upheaval in a fractured nation.',
  'complete-fairy-tales-wilde': 'Jewel-like literary tales contrast worldly vanity with tenderness, beauty, and quiet self-sacrifice.',
  'beloved': 'An escaped mother is haunted by the painful memories and ghostly return of her lost child.',
  'dune': 'A noble heir navigates imperial betrayal, desert survival, and prophecy on a vital arid planet.',
  'fahrenheit-451': 'A book-burning fireman awakens to memory, dissent, and literature’s power in a numb consumer dystopia.',
  'one-hundred-years-of-solitude': 'Seven generations of one family live out love, war, miracles, and solitude in an isolated town.',
  'slaughterhouse-five': 'Unstuck in time, a bewildered veteran drifts between mundane life, alien captivity, and wartime firebombing.',
  'the-grasshopper': 'A witty philosophical dialogue defines games as the voluntary effort to overcome unnecessary obstacles.',
  'old-man-and-the-sea': 'An aging fisherman battles a giant marlin far offshore in a solitary test of endurance and grace.',
  'death-of-ivan-ilyich': 'A sudden fatal illness strips away a respectable judge’s illusions, awakening belated truth and compassion.',
  'picture-of-dorian-gray': 'A handsome young man remains eternally youthful while his hidden portrait records every moral corruption.',
  'time-machine': 'An inventor travels hundreds of millennia forward to find humanity split into fragile surface-dwellers and predators.',
  'we-zamyatin': 'A loyal mathematician inside a glass-walled totalitarian state begins to awaken after meeting a rebel.',
  'symposium-plato': 'Guests at a torchlit banquet compete in dazzling speeches exploring desire, beauty, and love.',
  'consciousness-explained': 'A cognitive-science treatise dismantles the inner theater model to explain consciousness as distributed brain drafts.',
  'villette': 'A solitary English teacher carves out fierce independence at a haunted foreign boarding school.',
  'through-the-looking-glass': 'A young girl steps through a parlor mirror onto a living chessboard of inverted logic and nonsense.',
  'celestine-prophecy': 'A traveler journeys through mountainous jungles uncovering nine spiritual insights amid strange coincidences.',
  'middlemarch': 'Idealism, mismatched marriages, and quiet moral trials intertwine across a changing provincial town.',
  'the-aeneid': 'A defeated prince flees a burning city across stormy seas to found a destined empire.',
  'one-thousand-and-one-nights': 'A clever storyteller captivates a vengeful ruler night after night with wondrous interwoven tales.',
  'heart-of-darkness': 'A riverboat captain steams deep into a colonial interior toward an enigmatic, unhinged ivory trader.',
  'their-eyes-were-watching-god': 'A determined woman moves through three contrasting marriages to claim independence, love, and her own voice.',
  'origins-of-totalitarianism': 'A monumental political inquiry traces how prejudice, imperialism, and mass terror forged totalitarian regimes.',
  'structure-of-scientific-revolutions': 'A landmark study argues that science advances not smoothly, but through disruptive paradigm shifts.',
  'mans-search-for-meaning': 'A psychiatrist draws on concentration-camp survival to argue that purpose sustains human resilience.',
  'the-hobbit': 'A comfort-loving homebody joins thirteen dwarves on a perilous quest to reclaim a dragon-guarded hoard.',
  'night-elie-wiesel': 'A teenager endures death camps in a searing testimony of loss, survival, and shattered faith.',
  'invisible-cities': 'A traveler conjures fifty-five fantastical, poetic cities for an aging emperor, exploring memory and desire.',
  'left-hand-of-darkness': 'A lone envoy on an icebound alien world forms a fragile bond across gender and political intrigue.',
  'myth-of-sisyphus': 'A philosophical essay confronts life’s absurdity, defending defiant vitality over despair or false solace.',
  'thinking-fast-and-slow': 'A behavioral study contrasts rapid intuition with slow reasoning, exposing systematic biases in human judgment.',
  'the-selfish-gene': 'An evolutionary synthesis reframes natural selection from the gene’s viewpoint, illuminating altruism and cultural transmission.',
  'crying-of-lot-49': 'A woman executing an ex-lover’s estate stumbles into a dizzying underground postal conspiracy.',
  'white-noise': 'A college professor confronts consumer saturation, a chemical disaster, and a haunting dread of mortality.',
  'logic-of-scientific-discovery': 'A foundational philosophy of science argues that falsifiability separates genuine empirical inquiry from dogma.',
  'homage-to-catalonia': 'A volunteer soldier recounts fighting fascism in a civil war and witnessing bitter political betrayal.',
  'wizard-of-earthsea': 'A gifted young apprentice unleashes a nameless shadow through pride and sails across archipelagos to face it.',
  'do-androids-dream-of-electric-sheep': 'A bounty hunter tracks fugitive androids across a dust-choked future Earth, questioning what makes life human.',
  'memories-dreams-reflections': 'A pioneering psychoanalyst reflects on childhood visions, dreams, and the inward journey behind his theories.',
  'the-silmarillion': 'Mythic chronicles recount a world’s creation, stolen radiant jewels, and tragic ancient wars.',
  'man-and-his-symbols': 'An illustrated introduction explains how dreams, archetypes, and symbols speak from the unconscious mind.',
  'poverty-of-historicism': 'A sharp critique rejects grand laws of historical destiny in favor of careful, testable social reform.',
  'power-of-myth': 'Wide-ranging conversations explore how ancient myths illuminate love, heroism, ritual, and modern life.',
  'restaurant-at-end-of-universe': 'Hapless cosmic castaways bounce through time and bureaucracy toward a glittering dining spot at apocalypse’s edge.',
  'flow-psychology-of-optimal-experience': 'A psychological study explores the deeply absorbed state behind peak focus, creativity, and lasting joy.',
  'origins-and-history-of-consciousness': 'A developmental study traces the evolution of human self-awareness through universal mythological stages.',
  'the-body-keeps-the-score': 'A clinical synthesis explains how trauma reshapes brain and body, and how embodied therapies restore safety.',
  'finite-and-infinite-games': 'A concise meditation contrasts games played to win with open-ended games played to keep play alive.',
  'soul-of-a-new-machine': 'A gripping report follows a driven engineering team racing against impossible deadlines to build a new computer.',
  'loves-executioner': 'Ten candid clinical portraits follow therapy patients wrestling with obsession, grief, vanity, and mortality.',
  'the-power-of-now': 'A spiritual guide teaches how stepping beyond anxious thought into present awareness dissolves inner suffering.',
  'in-the-realm-of-hungry-ghosts': 'Frontline medical stories reveal how addiction grows from deep emotional pain rather than moral failure.',
  'atomic-habits': 'A practical framework shows how tiny, consistent behavioral tweaks compound into remarkable lasting change.',
  'crucial-conversations': 'A communication playbook outlines how to navigate high-stakes, emotional disagreements with candor and mutual respect.',
  'essays-montaigne': 'Candid, curious personal reflections test human custom, friendship, mortality, and self-knowledge with warm skepticism.',
  'confessions-augustine': 'A deeply personal spiritual autobiography traces restless youth, philosophical doubt, and heartfelt religious conversion.',
  'wealth-of-nations': 'A founding treatise of economics analyzes division of labor, free exchange, markets, and national prosperity.',
  'book-of-psalms': 'Ancient sacred songs and prayers voice praise, lament, gratitude, and trust across every human season.',
  'scarlet-letter': 'Publicly shamed for an illicit affair, a resolute woman confronts Puritan hypocrisy and hidden guilt.',
  'the-prince': 'A stark political handbook examines how rulers acquire, consolidate, and hold power amid fortune’s shifts.',
  'leviathan': 'A foundational political treatise argues that a mutual social covenant and sovereign order prevent civil chaos.',
  'demons-dostoevsky': 'Radical conspirators ignite manipulation, ideological frenzy, and violence inside a quiet provincial town.',
  'democracy-in-america': 'An incisive traveler’s study examines equality, civic associations, and the hidden tensions of democratic life.',
  'fathers-and-sons': 'A brash young nihilist clashes with older country gentry, testing fierce ideology against love and mortality.',
  'on-liberty': 'A classic philosophical defense champions free thought, individuality, and strict limits on social coercion.',
  'art-of-war': 'Concise ancient maxims distill strategy, adaptability, terrain, and winning conflict with minimal bloodshed.',
  'count-of-monte-cristo': 'A wrongly imprisoned sailor escapes with a hidden fortune to orchestrate an elaborate, methodical revenge.',
  'adventures-of-tom-sawyer': 'A mischievous river-town boy chases buried treasure, caves, and summer freedom along the Mississippi.',
  'dracula': 'An ancient vampire sails to a bustling modern metropolis, where a small band unites to hunt him.',
  'narrative-frederick-douglass': 'An escaped enslaved man recounts brutal bondage, claiming literacy, and forging a path toward abolition.',
  'letters-from-a-stoic': 'Warm, sharp philosophical letters offer practical counsel on resilience, friendship, time, and facing mortality.',
  'discourses-and-enchiridion': 'A former slave teaches Stoic freedom by separating what lies within our control from everything else.',
  'treasure-island': 'A young innkeeper’s son sails for buried pirate gold while matching wits with a charismatic mutineer.',
  'imitation-of-christ': 'Quiet medieval meditations counsel humility, detachment from vanity, and steadfast inward devotion.',
  'panchatantra': 'Nested ancient animal fables teach worldly discernment, friendship, and practical statecraft through lively tales.',
  'the-prophet': 'Before sailing home, a departing sage offers lyrical reflections on love, work, sorrow, and freedom.',
  'plain-tales-from-the-hills': 'Brisk, ironic stories capture colonial hill-station society, soldiers’ predicaments, and quiet human folly.',
  'journey-to-the-west': 'A mischievous monkey sage escorts a devoted monk through mythic perils to retrieve sacred scriptures.',
  'fear-and-trembling': 'A passionate meditation on an ancient test of obedience probes dread, ethics, and the leap of faith.',
  'madame-bovary': 'A restless provincial wife chases romantic illusions into debt, disillusionment, and tragic ruin.',
  'the-catcher-in-the-rye': 'An expelled teenager wanders the city for three days grappling with grief, alienation, and growing up.',
  'to-kill-a-mockingbird': 'A young girl watches her principled lawyer father defend an innocent Black man in a prejudiced town.',
  'the-grapes-of-wrath': 'Drought and dispossession drive a tenant-farming family west in a fierce portrait of dignity and struggle.',
  'faust': 'A restless scholar wagers his soul with a devil for boundless experience, passion, and ceaseless striving.',
  'the-decameron': 'Fleeing a deadly plague, ten young storytellers trade a hundred witty, earthy tales over ten days.',
  'oedipus-rex': 'A determined king hunts a plague-bringing murderer only to uncover the horrifying truth of his own fate.',
  'critique-of-pure-reason': 'A monumental philosophical treatise examines how the mind structures experience and sets the limits of knowledge.',
  'interpretation-of-dreams': 'A pioneering psychoanalytic study decodes dream symbolism to unveil hidden wishes and the unconscious mind.',
  'catch-22': 'A frantic wartime bombardier tries to escape suicidal missions trapped inside absurd military logic.',
  'dead-souls': 'A smooth swindler tours provincial estates buying deceased serfs on paper in a biting social satire.',
  'civilized-to-death': 'A provocative inquiry asks whether agriculture and modern progress truly improved human wellbeing and community.',
  'amusing-ourselves-to-death': 'A media critique warns that entertainment-driven communication erodes serious politics, journalism, and public thought.',
  'bleak-house': 'An endless inheritance lawsuit entangles orphans, aristocrats, and sleuths across fog-shrouded city streets.',
  'the-red-and-the-black': 'An ambitious provincial tutor climbs aristocratic society through passion, pride, and cold calculation.',
  'tristram-shandy': 'An eccentric narrator hilariously digresses through opinions, mishaps, and family quirks before his own birth.',
  'gargantua-and-pantagruel': 'Two exuberant giants romp through bawdy comedy, humanistic learning, and sharp Renaissance satire.',
  'the-tale-of-genji': 'A radiant imperial prince navigates romance, poetry, political exile, and fleeting beauty in courtly Japan.',
  'things-fall-apart': 'A proud village warrior sees his status and traditions fracture as foreign colonial rule arrives.',
  'shakespeares-sonnets': 'Intimate lyric poems meditate on passionate love, rivalry, passing time, and art’s defiance of decay.',
  'twelfth-night': 'A shipwrecked twin disguises herself as a court page, sparking tangled infatuations and festive pranks.',
  'lord-of-the-flies': 'Schoolboys stranded on a deserted island slide from fragile cooperation into tribal fear and savagery.',
  'a-passage-to-india': 'A mysterious incident inside remote caves exposes the deep racial rifts of colonial society.',
  'the-plague': 'When a deadly epidemic seals off a coastal city, ordinary citizens confront fear with quiet solidarity.',
  'the-tin-drum': 'A boy wills himself to stop growing, drumming wildly through wartime fascism and postwar guilt.',
  'midnights-children': 'A child born at the stroke of national independence finds his magical life mirroring turbulent history.',
  'pedro-paramo': 'A son journeys to a desolate ghost town searching for his ruthless father amid whispering spirits.',
  'the-portrait-of-a-lady': 'A spirited young heiress guards her independence before falling into a gilded, manipulative marriage.',
  'sentimental-education': 'An idealistic young man drifts through unfulfilled romance and political upheaval in revolutionary streets.',
  'the-histories': 'An ancient chronicle blends travelers’ wonders with the epic clash between Greek cities and Persia.',
  'history-of-the-peloponnesian-war': 'A stark, analytical chronicle traces power, hubris, and ruin across decades of Greek civil war.',
  'the-analects': 'Crisp conversations between a sage and his disciples illuminate virtue, ritual, family devotion, and leadership.',
  'the-social-contract': 'A political treatise argues that legitimate authority rests solely on collective self-rule and the general will.',
  'if-this-is-a-man': 'A chemist bears lucid, unflinching witness to survival and fragile human dignity inside a death camp.',
  'the-diary-of-a-young-girl': 'Hidden in a secret annex during wartime occupation, a teenager records hope, fear, and fierce honesty.',
  'a-room-of-ones-own': 'A sharp extended essay argues women need financial independence and private space to flourish as writers.',
  'the-second-sex': 'A landmark philosophical study examines how history, myth, and culture construct womanhood as society’s “Other.”',
  'the-oresteia': 'A tragic dramatic trilogy traces blood vengeance within a royal house toward civic trial and justice.',
  'medea': 'Betrayed by her husband for a royal match, a fierce foreign sorceress exacts devastating vengeance.',
  'antigone': 'A defiant sister buries her fallen brother against royal decree, pitting conscience against state law.',
  'politics': 'A foundational inquiry examines citizenship, constitutions, justice, and how communities foster human flourishing.',
  'the-dhammapada': 'Essential ancient verses illuminate mindfulness, self-mastery, compassion, and release from restless craving.',
  'julius-caesar': 'Idealistic conspirators assassinate a rising dictator, plunging a fragile republic into rhetoric and civil war.',
  'the-gulag-archipelago': 'Survivor testimony and historical indictment expose the vast network of forced-labor prison camps.',
  'vanity-fair': 'A sharp-witted social climber schemes through Regency salons alongside a gentle, trusting friend.',
  'tess-of-the-durbervilles': 'A resilient rural woman confronts betrayal, harsh double standards, and tragic fate in countryside England.',
  'pere-goriot': 'An ambitious student learns metropolitan ruthlessness beside an aging father ruined by ungrateful daughters.',
  'the-charterhouse-of-parma': 'A romantic young nobleman navigates battlefields, court intrigue, imprisonment, and forbidden love in Italy.',
  'buddenbrooks': 'Four generations of a proud merchant dynasty gradually decline as artistic sensitivity overtakes commercial drive.',
  'sons-and-lovers': 'A miner’s gifted son struggles to break free from intense maternal devotion and claim his own love.',
  'nostromo': 'A silver mine’s wealth corrupts idealists, revolutionaries, and a once-incorruptible stevedore in a coastal republic.',
  'for-whom-the-bell-tolls': 'A foreign volunteer spends three intense days with mountain guerrillas preparing to blow a vital bridge.',
  'a-farewell-to-arms': 'An ambulance driver and a nurse seek refuge in love amid the mud and chaos of war.',
  'east-of-eden': 'Generational rivalry between two valley families echoes ancient sibling jealousy, inheritance, and moral choice.',
  'of-mice-and-men': 'Two migrant ranch hands cling to a fragile dream of owning land during harsh Depression years.',
  'the-age-of-innocence': 'A gentleman is torn between a conventional high-society engagement and an unconventional, independent countess.',
  'the-little-prince': 'A stranded desert pilot meets a gentle tiny traveler who reveals what truly matters to the heart.',
  'the-merchant-of-venice': 'A perilous pound-of-flesh bond entangles a merchant, a bitter moneylender, and a razor-sharp disguised advocate.',
  'name-of-the-rose': 'A sharp-eyed friar investigates eerie abbey murders amid medieval heresy and a labyrinthine forbidden library.',
  'the-man-without-qualities': 'A detached intellectual observes a dazzling, doomed imperial capital drifting toward modern catastrophe.',
  'berlin-alexanderplatz': 'A newly released ex-convict struggles to stay honest amid the neon chaos and underworld of Weimar streets.',
  'waiting-for-godot': 'Two tramps pass bleak, comic hours beside a bare tree waiting for someone who never arrives.',
  'molloy': 'A wandering vagrant and the detective sent to find him gradually unravel in darkly comic monologues.',
  'under-the-volcano': 'A former diplomat spirals through one feverish Day of the Dead beneath towering Mexican volcanoes.',
  'pale-fire': 'An eccentric neighbor hijacks a dead poet’s final verse with wildly unreliable, darkly comic footnotes.',
  'the-good-soldier': 'A bewildered narrator slowly uncovers years of passion, hypocrisy, and betrayal between two seemingly ideal couples.',
  'jude-the-obscure': 'A self-taught stonemason battles rigid class barriers, convention, and tragic love in provincial towns.',
  'in-cold-blood': 'A chilling nonfiction chronicle reconstructs a brutal farmhouse murder and the haunting aftermath for its killers.',
  'silent-spring': 'A landmark environmental investigation exposes the devastating ecological toll of indiscriminate chemical pesticides.',
  'the-history-of-the-decline-and-fall-of-the-roman-empire': 'A sweeping historical epic traces an ancient empire’s long transformation from imperial height to collapse.',
  'the-varieties-of-religious-experience': 'A classic psychological inquiry explores mysticism, conversion, and personal faith with keen empirical empathy.',
  'a-brief-history-of-time': 'An accessible cosmological tour explains black holes, relativity, the Big Bang, and time’s arrow.',
  'germinal': 'Impoverished coal miners launch a desperate strike against brutal industrial conditions in northern France.',
  'the-hunchback-of-notre-dame': 'A deaf bell-ringer, a street dancer, and an obsessed archdeacon collide beneath a medieval cathedral.',
  'the-three-musketeers': 'A hotheaded young swordsman joins three loyal royal guards in swashbuckling duels and court intrigue.',
  'oliver-twist': 'A gentle orphan escapes a cruel workhouse into a city underworld of pickpockets, searching for belonging.',
  'a-christmas-carol': 'Four nocturnal spirits transform a miserly old man through visions of memory, compassion, and regret.',
  'the-awakening': 'A restless wife awakens to artistic longing, desire, and fierce personal freedom on the Gulf Coast.',
  'my-antonia': 'A man warmly recalls a spirited immigrant girl and enduring resilience on the windswept prairie.',
  'native-son': 'Trapped by poverty and racial terror in a segregated city, a young man faces panic and trial.',
  'go-tell-it-on-the-mountain': 'On his fourteenth birthday, a boy confronts family secrets, faith, and a strict preacher father’s wrath.',
  'song-of-solomon': 'A sheltered young man journeys south to uncover his family’s buried history, pride, and mythic flight.',
  'on-the-road': 'Restless young travelers criss-cross postwar highways chasing jazz, spontaneous freedom, and open horizons.',
  'a-clockwork-orange': 'A violent teenager undergoes brutal state conditioning, raising sharp questions about evil and free will.',
  'one-flew-over-the-cuckoos-nest': 'A rebellious newcomer rallies psychiatric ward patients against a controlling head nurse’s rigid regime.',
  'all-quiet-on-the-western-front': 'Young infantrymen endure mud, shelling, and disillusionment in the trenches of a devastating world war.',
  'darkness-at-noon': 'An imprisoned revolutionary veteran faces ruthless interrogation, confronting the moral cost of ideological terror.',
  'much-ado-about-nothing': 'Sharp-tongued sparring rivals are tricked into admitting love while cruel slander threatens a young wedding.',
  'as-you-like-it': 'A banished noblewoman flees into a woodland in disguise, schooling her devoted suitor in wit and love.',
  'the-lion-the-witch-and-the-wardrobe': 'Four wartime siblings step through an enchanted wardrobe into a frozen land ruled by tyranny.',
  'the-road-to-serfdom': 'A classic economic warning argues that centralized state planning steadily erodes liberty and rule of law.',
  'blood-meridian': 'A runaway teenager rides with ruthless scalp-hunters across a stark, mythic, and violent borderland.',
  'the-handmaids-tale': 'Inside a rigid theocratic regime, a captive woman clings to memory, identity, and quiet defiance.',
  'philosophical-investigations': 'Compact philosophical remarks show how meaning arises from everyday language-games rather than rigid logic.',
  'a-theory-of-justice': 'A thought experiment behind a veil of ignorance derives fair principles for a just society.',
  'dream-of-the-red-chamber': 'A poetic aristocratic clan declines from dazzling imperial splendor toward heartbreak, impermanence, and awakening.',
  'the-mahabharata': 'Rival royal cousins clash in a vast ancient epic of duty, kinship, devotion, and cosmic war.',
  'the-ramayana': 'An exiled prince and loyal allies battle a demon king to rescue his abducted wife.',
  'beowulf': 'A heroic warrior sails across the sea to battle a hall-stalking monster and a final dragon.',
  'the-shahnameh': 'A sweeping national verse epic weaves mythic kings, tragic champions, and centuries of Persian legend.',
  'ethics': 'A geometric philosophical treatise argues that God and Nature are one, guiding reason toward serene freedom.',
  'meditations-on-first-philosophy': 'Six solitary days of radical doubt beside a hearth test perception, thought, and certainty of knowledge.',
  'an-enquiry-concerning-human-understanding': 'A lucid Enlightenment inquiry questions cause, habit, testimony, and the empirical foundations of belief.',
  'being-and-time': 'A dense ontological treatise investigates authentic human existence through care, time, and awareness of mortality.',
  'the-federalist-papers': 'Persuasive political essays argue for constitutional union, separated powers, and balanced representative government.',
  'the-souls-of-black-folk': 'Lyrical essays and sorrow songs illuminate racial injustice, double-consciousness, and cultural resilience.',
  'the-autobiography-of-malcolm-x': 'A fiery memoir charts a transformation from street hustler to outspoken civil-rights leader and pilgrim.',
  'henry-iv-part-1': 'A wayward royal heir carouses in taverns before proving his mettle against a fiery rebel.',
  'henry-v': 'A newly crowned king rallies outnumbered soldiers across the Channel to a decisive, hard-won victory.',
  'the-savage-detectives': 'Two young poets search for a vanished avant-garde founder across decades of shifting eyewitness accounts.',
  'the-remains-of-the-day': 'An aging English butler takes a countryside drive, slowly confronting decades of blind duty and missed love.',
  'never-let-me-go': 'Former boarding-school friends gradually uncover the haunting purpose behind their sheltered, peculiar upbringing.',
  'atonement': 'A child’s false accusation shatters two lovers’ lives, echoing from a country estate through wartime evacuation.',
  'rebecca': 'A shy young bride arrives at a mist-shrouded coastal estate haunted by a glamorous late wife.',
  'brideshead-revisited': 'A painter recalls his intoxicating youth entwined with a charismatic, declining aristocratic family.',
  'the-secret-history': 'An insular circle of college classics students crosses a fatal line, unraveling into guilt and paranoia.',
  'the-confessions-of-jean-jacques-rousseau': 'An unsparing personal autobiography lays bare flaws, passions, and restless wanderings with radical candor.',
  'doctor-zhivago': 'A poet-physician’s love endures across revolution, civil war, and snowy Siberian upheaval.',
  'the-leopard': 'An aging Sicilian prince watches his aristocratic world yield to rising nineteenth-century political unification.',
  'charlottes-web': 'A clever barn spider weaves words into her web to save a gentle young pig’s life.',
  '2666': 'Five interconnected narratives converge on a border city haunted by violence and a reclusive novelist.',
  'the-unbearable-lightness-of-being': 'Lovers in an occupied capital weigh fidelity, exile, and fleeting choices under political repression.',
  'love-in-the-time-of-cholera': 'A patient romantic waits more than fifty years for a second chance with his first love.',
  'speak-memory': 'Luminous autobiographical chapters evoke a vanished aristocratic childhood, butterfly hunting, and European exile.',
  'foundation': 'A visionary mathematician establishes a distant outpost to shorten a galactic empire’s looming dark age.',
  'the-dispossessed': 'An anarchist physicist crosses between two rival worlds seeking scientific unity and genuine freedom.',
  'neuromancer': 'A washed-up data thief is hired for one last cyberspace heist in a neon-lit future.',
  'childhoods-end': 'Benevolent alien overseers bring peace to Earth while guiding humanity toward an astonishing evolutionary leap.',
  'solaris': 'Scientists orbiting an enigmatic ocean planet confront haunting embodiments of their deepest memories and guilt.',
  'the-elements-of-style': 'A compact writing manual distills timeless rules for clear, vigorous, and economical English prose.',
  'the-dream-of-a-ridiculous-man': 'A despairing man dreams of an unspoiled world and wakes transformed with urgent love for humanity.',
  'the-rebel': 'A philosophical essay traces artistic and political revolt, separating humane solidarity from murderous ideology.',
  'eichmann-in-jerusalem': 'A trial report examines how thoughtless bureaucratic conformity enables staggering state terror.',
  'the-human-condition': 'A political philosophy distinguishes labor, creative work, and public civic action in modern life.',
  'the-winters-tale': 'A king’s sudden jealousy shatters his family until sixteen years later brings unexpected grace and rebirth.',
  'measure-for-measure': 'A puritanical deputy left in charge abuses his power, forcing a novice nun into a harrowing dilemma.',
  'the-taming-of-the-shrew': 'Disguises, dowries, and fierce verbal duels collide during a tempestuous courtship in Renaissance Italy.',
  'richard-ii': 'A willful king’s seizure of noble lands sparks a bloodless coup that shatters belief in sacred kingship.',
  'henry-iv-part-2': 'An aging monarch and a reckless tavern companion face rebellion as a wild prince assumes the crown.',
  'troilus-and-cressida': 'Young wartime romance and heroic pride crumble alike into cynical disillusionment during a prolonged siege.',
  'richard-iii': 'A charismatic, ruthless duke schemes and murders his way onto the throne until his final battlefield reckoning.',
  'antony-and-cleopatra': 'A legendary Roman general and an Egyptian queen risk empire itself for a grand, consuming passion.',
  'coriolanus': 'A proud war hero scorns public politics, turning bitter exile into a vengeful march against his homeland.',
  'cymbeline': 'A faithful princess endures slander, poison, and disguise across war-torn kingdoms toward surprising reconciliation.',
  'the-comedy-of-errors': 'Two pairs of long-lost identical twins trigger frantic mistaken-identity chaos across one wild day.',
  'loves-labours-lost': 'Four aristocratic scholars swear off romance for study, only to crumble instantly in sparkling duels of wit.',
  'titus-andronicus': 'A returning general triggers an escalating cycle of horrific vengeance with a captive rival queen.',
  'timon-of-athens': 'A lavishly generous nobleman gives away his fortune, turning bitterly misanthropic when fair-weather friends vanish.',
  'pericles-prince-of-tyre': 'A shipwrecked prince loses and miraculously regains his family across perilous Mediterranean voyages.',
  'the-merry-wives-of-windsor': 'Clever townswomen outwit a boastful, broke knight using laundry baskets, disguises, and midnight pranks.',
  'king-john': 'Rival royal claims, religious pressure, and shifting alliances test a monarch’s precarious grip on the throne.',
  'alls-well-that-ends-well': 'A resourceful physician’s daughter heals a king and solves impossible riddles to win a reluctant husband.',
  'venus-and-adonis': 'A love goddess passionately pursues a reluctant mortal hunter in a lush mythic narrative poem.',
  'the-rape-of-lucrece': 'A royal prince’s brutal crime against a noblewoman sparks grief, resolve, and a kingdom’s downfall.',
  'little-dorrit': 'A devoted daughter born inside a debtors’ prison navigates hypocrisy, bureaucracy, and hidden family fortunes.',
  'hard-times': 'A rigid factory town built solely on cold facts crushes imagination, family bonds, and workers’ lives.',
  'our-mutual-friend': 'A disputed riverside fortune entangles scavengers, social climbers, and secret identities across foggy Victorian London.',
  'the-pickwick-papers': 'A club of eccentric gentlemen rambles across England, stumbling into comic misadventures, rivalries, and courtroom farce.',
  'nicholas-nickleby': 'A penniless young man battles a ruthless uncle and a brutal boarding school to protect his family.',
  'the-cossacks': 'A disillusioned young aristocrat flees high society for a rugged frontier outpost, questioning love and freedom.',
  'the-house-of-the-dead': 'A nobleman sentenced to Siberian hard labor observes brutality, resilience, and hidden humanity among fellow convicts.',
  'the-kingdom-of-god-is-within-you': 'A radical spiritual treatise argues for nonviolent resistance, moral conscience, and rejecting institutional coercion.',
  'poor-folk': 'An aging, impoverished clerk and a vulnerable young neighbor exchange tender letters amid crushing urban poverty.',
  'the-gambler': 'A desperate tutor at a European spa town spirals into reckless obsession at the roulette table.',
  'in-our-time': 'Spare, stark stories and wartime vignettes trace coming of age, trauma, and emotional restraint.',
  'men-without-women': 'Terse modernist stories explore stoic endurance, quiet heartbreak, and unspoken tension among solitary men.',
  'in-the-penal-colony': 'An officer demonstrates an elaborate, brutal execution machine to a visiting traveler.',
  'amerika': 'A banished teenage immigrant wanders a surreal, bustling new world through bizarre jobs and comic misunderstandings.',
  'a-hunger-artist': 'A devoted fasting performer starves in a traveling cage as fickle crowds lose interest in his art.',
  'dombey-and-son': 'A cold shipping magnate’s obsession with his male heir blinds him to his devoted daughter’s love.',
  'martin-chuzzlewit': 'Greedy relatives scheme for an aging patriarch’s fortune while a selfish youth learns humility abroad.',
  'the-old-curiosity-shop': 'A devoted young girl and her ruined grandfather flee a vicious moneylender across the English countryside.',
  'the-double': 'An anxious petty clerk descends into paranoia when an identical, charming rival usurps his life.',
  'the-judgment': 'A quiet conversation with an aging father spirals into an abrupt, devastating verdict of guilt.',
  'barnaby-rudge': 'Old murder secrets, forbidden romance, and religious fanaticism collide amid violent riots in Georgian London.',
  'the-mystery-of-edwin-drood': 'A cathedral choirmaster’s obsessive jealousy shadows a young nephew’s sudden disappearance in an unfinished mystery.',
  'sketches-by-boz': 'Lively vignettes capture the bustling streets, eccentric characters, shops, and hidden drama of Victorian London.',
  'the-second-common-reader': 'Luminous literary essays celebrate classic writers, forgotten diaries, and the intimate art of attentive reading.',
  'father-sergius': 'A proud aristocrat becomes a famous hermit monk, struggling against vanity, temptation, and true humility.',
  'what-i-believe': 'A candid spiritual confession rejects institutional dogma in favor of radical nonviolence, conscience, and compassion.',
  'the-fruits-of-enlightenment': 'Clever servants stage a fake séance to outwit gullible aristocrats and secure desperately needed farmland.',
  'a-writers-diary': 'Passionate essays, reflections, and short stories probe Russian society, justice, faith, and modern upheaval.',
  'winter-notes-on-summer-impressions': 'Sharp travel reflections dissect Western European capitalism, bourgeois complacency, and the illusory promise of progress.',
  'letter-to-his-father': 'An unsparing, unsent personal letter confronts lifelong fear, guilt, and the shadow of a domineering parent.',
  'a-country-doctor': 'A rural physician answers a wintry midnight house call that spirals into a haunting nightmare.',
  'letters-to-milena': 'Intense, vulnerable letters trace longing, anxiety, self-doubt, and impossible intimacy across a correspondence.',
  'the-great-wall-of-china': 'Enigmatic parables meditate on vast empires, distant emperors, fragmentary labor, and unknowable human laws.',
  'the-common-reader': 'Witty, perceptive essays explore literature across centuries through the curious gaze of an ordinary reader.',
  'moments-of-being': 'Luminous autobiographical sketches recall childhood summers, sudden epiphanies, family ghosts, and the texture of memory.',
  'white-nights': 'A lonely dreamer meets a heartbroken young woman over four luminous nights along quiet canals.',
  'humiliated-and-insulted': 'A struggling writer champions wounded, impoverished souls caught in the schemes of a ruthless aristocrat.',
  'the-eternal-husband': 'A grieving widower unexpectedly resurfaces to torment his late wife’s former lover in an eerie duel.',
  'the-adolescent': 'An illegitimate youth obsessed with wealth and power navigates aristocratic intrigue and a volatile father.',
  'a-gentle-creature': 'A haunted pawnbroker paces beside his young wife’s body, piecing together his own fatal pride.',
  'american-notes': 'Vivid, candid travel dispatches chronicle bustling cities, frontier railroads, prisons, and slavery across young America.',
  'pictures-from-italy': 'Colorful travel sketches capture crumbling palaces, carnivals, ruins, and lively street life across nineteenth-century Italy.',
  'mosquitoes': 'Eccentric artists, gossips, and socialites clash humorously aboard a stalled yacht drifting through steamy swamps.',
  'contemplation': 'Brief, lyrical prose pieces capture fleeting urban observations, quiet alienation, and uncanny moments of reflection.',
  'the-chimes': 'On New Year’s Eve, haunted belfry bells show a weary messenger bleak visions of despair and hope.',
  'the-cricket-on-the-hearth': 'A cozy domestic hearth’s chirping cricket presides over secret disguises, suspected betrayal, and joyful reconciliation.',
  'the-haunted-man-and-the-ghosts-bargain': 'A bitter chemist trades away painful memories, discovering that erasing sorrow also destroys human sympathy.',
  'the-battle-of-life': 'A devoted sister makes a mysterious sacrifice to test love, patience, and quiet courage.',
  'a-childs-history-of-england': 'Lively, opinionated historical storytelling sweeps from ancient tribes through kings, rebellions, and shifting English crowns.',
  'netochka-nezvanova': 'A sensitive orphan girl endures a volatile musical household before finding refuge in aristocratic drama.',
  'the-village-of-stepanchikovo': 'A pompous, manipulative parasite tyrannizes a gullible country estate until a visiting nephew challenges him.',
  'uncles-dream': 'An ambitious provincial mother schemes to marry her proud daughter to a wealthy, senile prince.',
  'the-stoker': 'An exiled teenage traveler arrives in a bustling harbor and impulsively defends a mistreated ship’s stoker.',
  'cosmos': 'A luminous voyage across galaxies, ancient libraries, and stellar fire traces humanity’s place in the universe.',
  'the-art-of-loving': 'A humanistic inquiry reframes mature love not as passive emotion, but as an active, disciplined art.',
  'escape-from-freedom': 'An urgent psychological study asks why anxious modern citizens surrender hard-won liberty to authoritarianism and conformity.',
  'the-denial-of-death': 'A penetrating psychological treatise explores how mortality anxiety fuels human heroism, cultural illusions, and destructive ambition.',
  'zen-and-the-art-of-motorcycle-maintenance': 'A father and son ride westward across America, searching for harmony between technology, sanity, and Quality.',
  'mere-christianity': 'Wartime talks explore moral law, free will, virtue, and grace to illuminate shared Christian belief.',
  'guns-germs-and-steel': 'A sweeping inquiry shows how geography, crops, livestock, and microbes shaped diverging human civilizations.',
  'sapiens-a-brief-history-of-humankind': 'A grand history traces how shared fictions, farming, money, and science transformed Homo sapiens.',
  'the-war-of-the-worlds': 'Martian tripods invade Victorian England, unleashing heat-rays and chaos until Earth’s humblest organisms seal their doom.',
  'twenty-thousand-leagues-under-the-sea': 'Castaways aboard a renegade captain’s electric submarine explore sunken ruins, polar ice, and the abyssal oceans.',
  'around-the-world-in-eighty-days': 'An unflappable Victorian gentleman wagers his fortune to circle the globe in eighty days while pursued.',
  'a-dolls-house': 'When a secret forgery unravels her marriage, a sheltered wife sheds domestic illusions for freedom.',
  'cyrano-de-bergerac': 'A brilliant, self-conscious swordsman-poet secretly lends his eloquence to a handsome rival to woo his beloved.',
  'the-cherry-orchard': 'An indebted aristocratic family watches helplessly as their cherished Russian cherry orchard faces auction and social change.',
  'uncle-vanya': 'An elderly professor’s visit ignites unrequited longing, quiet despair, and upheaval on a rural Russian estate.',
  'the-seagull': 'Four tangled artists confront fame, creative disillusionment, and unrequited love beside a moonlit Russian lake.',
  'the-importance-of-being-earnest': 'Two witty Victorian bachelors spin absurd double identities to win love while dodging a formidable matriarch.',
  'the-education-of-henry-adams': 'A skeptical scion of presidents traces his lifelong education from tradition into the bewildering machine age.',
  'creative-evolution': 'A visionary philosophical treatise reimagines evolution as an unceasing vital impulse unfolding through lived time.',
  'the-poisonwood-bible': 'A zealous missionary drags his wife and four daughters into postcolonial Congo with devastating, lasting fallout.',
  'history-of-the-american-frontier': 'A sweeping history traces thirteen decades of westward settlement from Appalachian passes to the frontier’s close.',
  'collected-poems-of-robert-frost': 'Spare New England poems turn stone walls, snowy woods, and country dialogues into quiet philosophical meditations.',
  'uncle-toms-cabin': 'Steadfast faith and desperate flight across frozen rivers expose the brutal moral horror of American slavery.',
  'gone-with-the-wind': 'A willful Southern belle fights through war, ruin, and ruthless bargains to keep her family’s land.',
  'henderson-the-rain-king': 'A boisterous millionaire journeys deep into remote Africa seeking courage, genuine meaning, and inner peace.',
  'the-problems-of-philosophy': 'A lucid philosophical inquiry moves from doubting a simple table to knowledge, truth, and wonder.',
  'the-world-crisis': 'An eyewitness history chronicles the naval rivalries, fateful gambles, and upheaval of the First World War.',
  'the-adventures-of-sherlock-holmes': 'A razor-sharp detective and his loyal physician unravel twelve baffling mysteries across fog-draped Victorian London.',
  'a-room-with-a-view': 'Sunlit Florence awakens a sheltered young Englishwoman, forcing a choice between polite convention and honest passion.',
  'the-yellow-wallpaper': 'Confined to an attic nursery, a restless woman descends into haunting obsession with shifting yellow wallpaper.',
  'little-women': 'Four spirited New England sisters navigate wartime hardship, artistic dreams, heartbreak, and enduring family love.',
  'the-legend-of-sleepy-hollow': 'A superstitious country schoolmaster courts a wealthy heiress until a midnight phantom chases him from the glen.',
  'the-blue-castle': 'Convinced she has one year to live, a repressed woman defies her family for wilderness love.',
  'a-modest-proposal': 'A deadpan economic pamphlet exposes brutal colonial indifference toward Irish poverty through shocking ironic logic.',
  'the-enchiridion': 'A concise Stoic manual teaches how to separate inner freedom from fortune and meet adversity calmly.',
  'lysistrata': 'Exhausted by endless war, Greek women seize the citadel and launch a comic strike for peace.',
  'the-everlasting': 'A scarred historian slips into a repeating time loop to save a legendary knight from propaganda.',
  'the-tainted-cup': 'An eccentric blindfolded detective and her memory-enhanced assistant hunt a botanical killer threatening imperial sea walls.',
  'someone-you-can-build-a-nest-in': 'A shapeshifting woodland monster falls for a kind healer whose cruel noble family hunts her down.',
  'a-desolation-called-peace': 'Two diplomats risk everything at the imperial frontier to communicate with an incomprehensible alien hive armada.',
  'network-effect': 'A sarcastic rogue security construct races across a wormhole to rescue its hijacked sentient starship friend.',
  'foundation-and-empire': 'After surviving the decaying Empire’s last great general, the galactic sanctuary confronts an unforeseeable mutant conqueror.',
  'second-foundation': 'A secret order of mental scientists outwits a psychic warlord and hides its refuge in plain sight.',
  'foundations-edge': 'An exiled councilman and a scholar discover a living planetary consciousness and decide humanity’s galactic future.',
  'foundation-and-earth': 'Three voyagers cross forgotten ancient worlds searching for lost Earth and the hidden truth behind galactic unity.',
  'prelude-to-foundation': 'Fleeing imperial agents across a sprawling planet-city, a young mathematician discovers how to calculate human history.',
  'forward-the-foundation': 'Through political storms and personal loss, an aging mathematician completes his grand equation to shorten galactic darkness.',
  'the-conquest-of-happiness': 'Diagnosing everyday misery in envy and self-absorption, a candid guide charts practical paths to joy.',
  'exhalation': 'Nine luminous speculative stories probe time, entropy, digital personhood, memory, and free will.',
  'three-moments-of-an-explosion': 'Surreal stories unveil floating London icebergs, spectral oil rigs, arcane card suits, and eerie wonder.',
  'hugo-and-nebula-masters': 'Ninety-nine landmark science fiction and fantasy tales journey across star empires, mythic cities, and living worlds.',
};

const BOILERPLATE_QUEUE_NOTE_RE =
  /^(?:public domain\b|post-1930 copyrighted\b|copyrighted (?:classic|work)\b|original \d{4}\b|requires original dramatized\b|project gutenberg\b|verbatim public-domain\b|an original (?:dramatized|transformative)\b|the complete verbatim\b|\d{4}\s+(?:pulitzer|nobel|hugo|nebula|booker|national book)\b|(?:pulitzer|nobel|hugo|nebula|booker|national book|modern library|oprah book club)\b|classic\s+[\w-]+\s+(?:novel|work|classic)\s+by\b)/i;

const RELATED_TO_PREFIX_RE =
  /^related\s+to\s+(?:"[^"]*"|“[^”]*”|'[^']*'|[^—–:\n]+?)\s*(?:\([^)]*\)\s*)*(?:[—–:\-]\s*|\.\s+)/i;

const RELATED_TO_ONLY_RE = /^related\s+to\b/i;

const TRAILING_RELATED_TO_RE =
  /\s*(?:\(\s*related\s+to\b[^)]*\)|[—–\-]\s*related\s+to\b.*)$/i;

/**
 * Strips leading or trailing "Related to <Book> (<reason>) — " annotations from
 * Import Queue notes so only the standalone book premise remains.
 */
export function cleanImportQueueNote(note?: string | null): string {
  if (!note) return '';
  let cleaned = note.trim().replace(/\s+/g, ' ');
  if (!cleaned) return '';

  let prev = '';
  while (cleaned !== prev) {
    prev = cleaned;
    cleaned = cleaned.replace(RELATED_TO_PREFIX_RE, '').trim();
  }

  if (RELATED_TO_ONLY_RE.test(cleaned)) {
    return '';
  }

  cleaned = cleaned.replace(TRAILING_RELATED_TO_RE, '').trim();
  return cleaned;
}

/**
 * Returns true when an Import Queue note is a genuine book overview rather than
 * technical import/copyright seed boilerplate (e.g., "Public domain (Project Gutenberg).").
 */
export function isMeaningfulImportQueueNote(note?: string | null): boolean {
  const cleaned = cleanImportQueueNote(note);
  if (cleaned.length < 14) return false;
  return !BOILERPLATE_QUEUE_NOTE_RE.test(cleaned);
}

const ABBREVIATION_BEFORE_PERIOD_RE =
  /(?:^|[\s(])(?:Mr|Mrs|Ms|Dr|St|Prof|Rev|Sr|Jr|Gen|Col|Lt|Sgt|Capt|Hon|Vol|No|Ch|Fig|Eq|vs|etc|ca|c|p|pp|e\.g|i\.e|U\.S|U\.K|B\.C|A\.D|B\.C\.E|C\.E|[A-Z])$/i;

function extractFirstSentence(text: string): string {
  const cleaned = text.trim().replace(/\s+/g, ' ');
  if (!cleaned) return '';

  const sentenceEndRe = /([.!?])(?:["'”’)\]]*)(?=\s|$)/g;
  let match: RegExpExecArray | null;
  while ((match = sentenceEndRe.exec(cleaned)) !== null) {
    const punct = match[1];
    const punctIndex = match.index;
    if (punct === '.') {
      const before = cleaned.slice(0, punctIndex);
      if (ABBREVIATION_BEFORE_PERIOD_RE.test(before)) continue;
      if (cleaned[punctIndex + 1] === '.' || cleaned[punctIndex - 1] === '.') continue;
    }
    return cleaned.slice(0, match.index + match[0].length).trim();
  }
  return cleaned;
}

/**
 * Returns a crisp ~10–15 word quick overview for a library book, matching the Import Queue style.
 * Priority:
 *   1. Curated character-name-free high-concept overview in NOVEL_SHORT_OVERVIEWS.
 *   2. Exact non-boilerplate note from the user's Import Queue or By-Author cache (if provided).
 *   3. Clean fallback condenser for any newly imported books.
 */
export function getQuickBookOverview(
  novelId: string,
  fallbackDescription?: string,
  importQueueNote?: string | null,
): string {
  const curated = NOVEL_SHORT_OVERVIEWS[novelId];
  if (curated) return curated;

  const cleanedQueueNote = cleanImportQueueNote(importQueueNote);
  if (isMeaningfulImportQueueNote(cleanedQueueNote)) {
    return cleanedQueueNote;
  }

  if (!fallbackDescription) return '';

  let cleaned = fallbackDescription
    .replace(
      /\s*\((?:not verbatim copyrighted text|Copyrighted work:[^)]*|Project Gutenberg[^)]*|public domain[^)]*)\)\.?/gi,
      '',
    )
    .replace(/\s+/g, ' ')
    .trim();

  cleaned = extractFirstSentence(cleaned);
  const words = cleaned.split(' ');
  if (words.length <= 18) return cleaned;

  const dashIdx = cleaned.indexOf('—');
  if (dashIdx > 24) {
    const beforeDash = cleaned.slice(0, dashIdx).trim();
    const beforeWords = beforeDash.split(' ');
    if (beforeWords.length >= 8 && beforeWords.length <= 20) {
      return /[.!?]$/.test(beforeDash) ? beforeDash : `${beforeDash}.`;
    }
  }

  return `${words.slice(0, 15).join(' ').replace(/[,;:\-–—]+$/, '')}…`;
}

export function wrapTooltipTwoLines(text: string): string {
  const cleaned = text.trim().replace(/\s+/g, ' ');
  if (cleaned.length < 36) return cleaned;

  const words = cleaned.split(' ');
  if (words.length < 4) return cleaned;

  const half = cleaned.length / 2;
  let bestSplitIdx = -1;
  let bestDiff = Infinity;
  let runningLen = 0;

  for (let i = 0; i < words.length - 1; i++) {
    runningLen += (i > 0 ? 1 : 0) + words[i].length;
    const diff = Math.abs(runningLen - half);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestSplitIdx = i + 1;
    }
  }

  if (bestSplitIdx <= 0 || bestSplitIdx >= words.length) return cleaned;
  return `${words.slice(0, bestSplitIdx).join(' ')}\n${words.slice(bestSplitIdx).join(' ')}`;
}

const AUTHOR_CACHE_STORAGE_KEY = 'author_bibliographies_cache_v2';

/**
 * Builds a map of novel.id -> exact description note from the user's Import Queue
 * and cached Import Queue "By Author" bibliographies (without pulling heavy catalog modules).
 */
export function buildImportQueueNotesByNovelId(
  novels: NovelMetadata[],
  queueItems: ImportQueueItem[],
): Record<string, string> {
  const result: Record<string, string> = {};
  if (novels.length === 0) return result;

  const novelById = new Map<string, NovelMetadata>();
  for (const n of novels) novelById.set(n.id, n);

  // 1. Read cached Import Queue "By Author" works from localStorage (if present)
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const raw = window.localStorage.getItem(AUTHOR_CACHE_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          for (const entry of Object.values(parsed as Record<string, any>)) {
            if (
              !entry ||
              typeof entry !== 'object' ||
              typeof entry.canonicalAuthor !== 'string' ||
              !Array.isArray(entry.works)
            ) {
              continue;
            }
            const canonicalAuthor = entry.canonicalAuthor.trim();
            for (const work of entry.works) {
              if (!work || typeof work !== 'object') continue;
              const title = typeof work.title === 'string' ? work.title.trim() : '';
              const notes = typeof work.notes === 'string' ? cleanImportQueueNote(work.notes) : '';
              if (!title || !isMeaningfulImportQueueNote(notes)) continue;
              const matched = findMatchingLibraryNovel(title, canonicalAuthor, novels);
              if (matched && !result[matched.id]) {
                result[matched.id] = notes;
              }
            }
          }
        }
      }
    } catch {
      // Ignore storage read / JSON errors
    }
  }

  // 2. Explicit Import Queue items take highest precedence
  for (const item of queueItems) {
    const cleaned = cleanImportQueueNote(item.notes);
    if (!isMeaningfulImportQueueNote(cleaned)) continue;
    const matched =
      (item.importedNovelId ? novelById.get(item.importedNovelId) ?? null : null) ??
      findMatchingLibraryNovel(item.title, item.author, novels);
    if (matched && matched.id !== 'hugo-and-nebula-masters') {
      result[matched.id] = cleaned;
    }
  }

  return result;
}


