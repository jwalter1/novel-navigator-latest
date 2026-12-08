import { Heart, HelpCircle, Shield, Swords, Users } from 'lucide-react';
import { Character } from '../types';

export interface CharacterNode {
  id: string;
  name: string;
  character: Character;
  x: number;
  y: number;
  color: string;
  degree: number;
}

export type ConnectionType = 'love' | 'family' | 'rivalry' | 'friendship' | 'neutral';

export interface RelationshipLink {
  id: string;
  source: string;
  target: string;
  label: string;
  type: ConnectionType;
  description: string;
  sourcePerspective?: string;
  targetPerspective?: string;
  isCanonical?: boolean;
}

export const TYPE_CONFIG: Record<
  ConnectionType,
  { label: string; color: string; border: string; icon: any }
> = {
  love: { label: 'Romantic / Love', color: '#ec4899', border: '#f472b6', icon: Heart },
  family: { label: 'Family / Kinship', color: '#3b82f6', border: '#60a5fa', icon: Shield },
  rivalry: { label: 'Rivalry / Conflict', color: '#ef4444', border: '#f87171', icon: Swords },
  friendship: { label: 'Alliance / Friendship', color: '#10b981', border: '#34d399', icon: Users },
  neutral: { label: 'Social Connection', color: '#8b5cf6', border: '#a78bfa', icon: HelpCircle },
};

export interface CanonicalRelationshipEntry {
  label: string;
  type: ConnectionType;
  description: string;
  /** Perspective belonging to the alphabetically FIRST character ID in `first---second` */
  sourcePerspective?: string;
  /** Perspective belonging to the alphabetically SECOND character ID in `first---second` */
  targetPerspective?: string;
}

/**
 * Curated canonical literary relationship dictionary scoped by novel ID.
 * Keys inside each novel map are sorted alphabetically (`firstId---secondId`),
 * and `sourcePerspective` / `targetPerspective` strictly match `firstId` / `secondId`.
 */
export const CANONICAL_RELATIONSHIPS_BY_NOVEL: Record<
  string,
  Record<string, CanonicalRelationshipEntry>
> = {
  'great-gatsby': {
    'gatsby---nick': {
      label: 'Neighbors & Confidants',
      type: 'friendship',
      description:
        'Nick lives in the modest cottage adjacent to Gatsby’s extravagant Gothic mansion in West Egg. Gatsby chooses Nick as his trusted confidant to orchestrate his long-awaited reunion with Daisy Buchanan, valuing Nick’s honest integrity and quiet Midwestern discretion. Nick becomes Gatsby’s sole loyal companion, defending his memory when high society abandons him.',
      sourcePerspective:
        'Values Nick as his true, uncorrupted friend and trusted intermediary to reach Daisy after five years of longing.',
      targetPerspective:
        'Gatsby’s next-door neighbor who reserves judgment, arranges the fateful tea reunion, and remains Gatsby’s only loyal friend through to his funeral.',
    },
    'daisy---gatsby': {
      label: 'Past & Rekindled Lovers',
      type: 'love',
      description:
        'Jay Gatsby and Daisy Fay fell passionately in love in Louisville in 1917 before Gatsby was sent overseas to fight in the Great War. Unable to wait for his uncertain return, Daisy married Tom Buchanan for wealth and aristocratic stability. Gatsby spent five years amassing vast fortune and buying a mansion directly across the bay, driven by the obsessive dream of recapturing their lost romance.',
      sourcePerspective:
        'Loved Gatsby in her youth and is swept into an intoxicating affair with him again, yet ultimately retreats into her careless wealth and social security.',
      targetPerspective:
        'Dedicates his entire existence, fortune, and identity to an idealized dream of Daisy, believing they can erase the past five years.',
    },
    'daisy---tom': {
      label: 'Husband & Wife',
      type: 'family',
      description:
        'Daisy and Tom share an aristocratic marriage of old-money prestige and convenience in East Egg. Although burdened by Tom’s habitual infidelities and Daisy’s emotional disillusionment, they are fundamentally tethered by their mutual class privilege, callous self-preservation, and daughter Pammy.',
      sourcePerspective:
        'Married Tom for security and social status; tolerates his crude behavior and affairs while remaining sheltered within his elite protection.',
      targetPerspective:
        'Husband who treats Daisy as a prized possession; fiercely jealous when Gatsby threatens his marital dominion, despite carrying on his own blatant affairs.',
    },
    'daisy---nick': {
      label: 'Second Cousins',
      type: 'family',
      description:
        'Daisy is Nick Carraway’s second cousin once removed. Their familial connection brings Nick into the glamorous orbit of the Buchanan estate in East Egg, where Daisy confides her cynicism and domestic loneliness, while Nick eventually facilitates her reunion with Gatsby.',
      sourcePerspective:
        'Leans on Nick as a comforting, trustworthy relative from the Midwest to whom she can express her melancholy and desire for escape.',
      targetPerspective:
        'Observes Daisy’s magnetic, thrilling voice with fascination, but ultimately recoils from her shallow moral carelessness.',
    },
    'nick---tom': {
      label: 'Yale Acquaintances',
      type: 'neutral',
      description:
        'Nick and Tom knew each other during their collegiate years at Yale, where Tom was a celebrated football star. In New York, Nick is repeatedly unsettled by Tom’s aggressive racial theories, brute physicality, and open hypocrisy, though they maintain social ties.',
      sourcePerspective:
        'Navigates Tom’s overbearing ego with polite reserve; later confronts Tom in New York for his role in Gatsby’s tragic death.',
      targetPerspective:
        'Views Nick as an old college peer from a respectable family, using him as a soundboard for his theories and introducing him to his mistress Myrtle.',
    },
    'gatsby---tom': {
      label: 'Bitter Rivals',
      type: 'rivalry',
      description:
        'Fierce rivals locked in conflict over Daisy. Tom regards Gatsby with aristocratic disdain as a vulgar, newly-rich bootlegger and social impostor, while Gatsby sees Tom as a cruel, unworthy obstacle standing between him and his idealized past with Daisy, culminating in their fiery confrontation at the Plaza Hotel.',
      sourcePerspective:
        'Despises Tom as an arrogant brute who bought Daisy with a string of pearls; attempts to force Daisy to declare she never loved Tom.',
      targetPerspective:
        'Investigates Gatsby’s criminal underworld connections to expose him publicly, ultimately directing George Wilson to Gatsby’s estate.',
    },
    'jordan---nick': {
      label: 'Summer Romance',
      type: 'love',
      description:
        'Nick and Jordan enter into an intimate summer courtship across New York and Long Island. Nick is drawn to her cynical, self-possessed poise and modern athletic coolness, but eventually ends the romance after realizing her pervasive dishonesty and careless disregard for others.',
      sourcePerspective:
        'Enjoys Nick’s Midwestern honesty as a contrast to her social circle, but is surprised when he refuses to be treated carelessly.',
      targetPerspective:
        'Attracted to Jordan’s sleek, cool detachment, but breaks off their connection when he tires of the moral indifference surrounding them.',
    },
    'daisy---jordan': {
      label: 'Lifelong Friends',
      type: 'friendship',
      description:
        'Daisy and Jordan grew up together in Louisville, Kentucky, spending their youth in the same social circles. Jordan knows the secret of Daisy’s emotional collapse on the eve of her wedding to Tom, and serves as the intermediary who first explains Gatsby’s history to Nick.',
      sourcePerspective:
        'Shares a sisterly, intimate camaraderie with Jordan, relying on her constant presence to alleviate the monotony of East Egg.',
      targetPerspective:
        'Daisy’s closest social confidante who understands her emotional history with Gatsby and acts as an ally.',
    },
    'myrtle---tom': {
      label: 'Illicit Lovers',
      type: 'love',
      description:
        'Tom keeps Myrtle Wilson as his mistress, renting an opulent Manhattan apartment for their raucous rendezvous and showering her with gifts. While Myrtle dreams that Tom will leave Daisy to give her a life of luxury, Tom views her as a convenient diversion and violently reminds her of her place.',
      sourcePerspective:
        'Views Tom as her ticket out of the bleak Valley of Ashes, reveling in the illusion of wealth and status he provides.',
      targetPerspective:
        'Uses Myrtle for physical pleasure while exerting complete dominance over her, violently asserting control whenever she mentions Daisy.',
    },
    'george---myrtle': {
      label: 'Unhappy Spouses',
      type: 'family',
      description:
        'George and Myrtle have been married for over a decade, living in an impoverished apartment above their dusty auto garage in the Valley of Ashes. While George loves his wife with quiet devotion, Myrtle despises his poverty and lack of ambition, betraying him with Tom.',
      sourcePerspective:
        'A naive, hard-working husband crushed when he discovers Myrtle’s infidelity; her sudden death drives him into a deranged spiral of vengeance.',
      targetPerspective:
        'Resents George for his weakness and poverty, having realized soon after their wedding that he borrowed the suit he was married in.',
    },
    'gatsby---george': {
      label: 'Tragic Misidentification',
      type: 'rivalry',
      description:
        'After Daisy fatally strikes Myrtle while driving Gatsby’s yellow roadster, Tom Buchanan maliciously redirects a grief-crazed George Wilson to Gatsby’s estate. Believing Gatsby to be both the reckless hit-and-run driver and Myrtle’s secret lover, George shoots Gatsby in his swimming pool before committing suicide.',
      sourcePerspective:
        'Shields Daisy by taking the blame for driving the car that killed Myrtle, unaware that George Wilson has targeted him for murder.',
      targetPerspective:
        'Believes Gatsby to be the wealthy seducer and killer of his wife, executing what he perceives to be divine justice.',
    },
    'george---tom': {
      label: 'Customer & Exploiter',
      type: 'neutral',
      description:
        'Tom strings George Wilson along with false promises of selling him a coupe for repair and resale profit, using his garage visits as cover to arrange trysts with Myrtle. After Myrtle’s death, Tom manipulates George’s fury to eliminate Gatsby while protecting himself and Daisy.',
      sourcePerspective:
        'Relies on Tom for car business and repair jobs, unaware for years that Tom is carrying on an affair with his wife.',
      targetPerspective:
        'Exploits George’s financial desperation to access Myrtle, and later points George with a gun toward Gatsby.',
    },
  },

  'parable-of-the-sower': {
    'lauren---reverend_olamina': {
      label: 'Father & Daughter',
      type: 'family',
      description:
        'Reverend Olamina is Lauren’s father, teacher, and community leader in the walled cul-de-sac of Robledo. While Lauren deeply respects his moral dignity, firearms training, and steadfast courage, she privately rejects his traditional Baptist theology in favor of her revolutionary Earthseed revelation: "God is Change."',
      sourcePerspective:
        'Reveres her father’s moral strength and protective leadership, yet prepares for the inevitable destruction he refuses to fully accept.',
      targetPerspective:
        'Proud of Lauren’s intelligence and strength; teaches her survival skills, unaware of her hyperempathy syndrome and nascent Earthseed faith.',
    },
    'cory---lauren': {
      label: 'Stepmother & Stepdaughter',
      type: 'family',
      description:
        'Cory is Lauren’s stepmother and the mother of her four younger half-brothers. Cory strives to maintain domestic propriety and bourgeois normalcy in Robledo amid scarcity. Although they clash over Cory’s anxious denial of impending danger, Lauren cares for Cory and grieves her loss when Robledo burns.',
      sourcePerspective:
        'Struggles with the pressures of scarcity and fear, sometimes regarding Lauren’s independence and sharp intellect with anxiety.',
      targetPerspective:
        'Respects Cory’s maternal sacrifices for the household, while frustrated by Cory’s refusal to face the neighborhood’s vulnerability.',
    },
    'keith---lauren': {
      label: 'Siblings',
      type: 'family',
      description:
        'Lauren tries to mentor and protect her rebellious younger brother Keith. Chafing against their father’s strict rules, Keith flees Robledo to seek quick money as a street hustler and drug runner, meeting a brutal and agonizing death that validates Lauren’s worst warnings.',
      sourcePerspective:
        'Resents Lauren’s wisdom and his father’s authority, believing he can conquer the street life on his own terms.',
      targetPerspective:
        'Cares for Keith despite his arrogance, mourning his descent into the predatory street culture beyond the walls.',
    },
    'harry---lauren': {
      label: 'Childhood Companions & Allies',
      type: 'friendship',
      description:
        'Harry Balter and Lauren grew up together in the safety of Robledo; Harry was once an earnest suitor. After their community is destroyed in a fiery massacre, they unite as refugees on Highway 101, where Harry becomes a trusted scout, protector, and founding pillar of Earthseed.',
      sourcePerspective:
        'Initially skeptical of Lauren’s Earthseed ideas, he comes to trust her tactical brilliance and moral compass implicitly.',
      targetPerspective:
        'Relies on Harry’s honest integrity and physical bravery on the road, watching him mature into a steadfast Earthseed brother.',
    },
    'lauren---zahra': {
      label: 'Survival Comrades',
      type: 'friendship',
      description:
        'Zahra was rescued from street homelessness into a plural marriage in Robledo before escaping the massacre. On the journey north, Zahra’s sharp street instincts and tactical vigilance combine with Lauren’s strategic foresight to keep their migratory band alive.',
      sourcePerspective:
        'Values Zahra as an indispensable companion whose firsthand knowledge of street predators saves the group repeatedly.',
      targetPerspective:
        'Fiercely loyal to Lauren; teaches Lauren how to disguise herself as a young man and navigate the brutal realities of the highway.',
    },
    'harry---zahra': {
      label: 'Partners & Lovers',
      type: 'love',
      description:
        'Harry and Zahra fall in love during their harrowing journey northward along Highway 101, forming a supportive romantic partnership that offers warmth, tenderness, and mutual resilience amidst continuous peril.',
      sourcePerspective:
        'Deeply in love with Zahra, protective of her safety, and grounded by her practical wisdom.',
      targetPerspective:
        'Finds tenderness, safety, and true partnership with Harry after surviving exploitation in Robledo.',
    },
    'bankole---lauren': {
      label: 'Partners & Earthseed Founders',
      type: 'love',
      description:
        'Taylor Franklin Bankole is a retired physician in his fifties traveling north after losing his family in San Diego. He recognizes Lauren’s extraordinary maturity, hyperempathy, and philosophical brilliance. They form a deep intellectual and romantic bond, and Bankole’s coastal property in Humboldt County becomes Acorn, the sanctuary for Earthseed.',
      sourcePerspective:
        'Captivated by Lauren’s visionary clarity and fierce resilience, dedicating his remaining years and land to her vision.',
      targetPerspective:
        'Finds in Bankole an intellectual equal, loving partner, and steady anchor whose medical skills and land enable Earthseed to take root.',
    },
    'allie---lauren': {
      label: 'Rescued Sentinel & Leader',
      type: 'friendship',
      description:
        'Lauren and her group rescue Allie and her sister Jill after an earthquake collapses a hillside onto their camp. Allie, initially traumatized and guarded from years of abuse, becomes an expert sharpshooter and fiercely protective guardian of the Earthseed family.',
      sourcePerspective:
        'Grateful to Lauren for saving her life and treating her with dignity, becoming one of Earthseed’s most reliable sentries.',
      targetPerspective:
        'Embraces Allie into the group through mutual rescue, respecting her quiet courage and defensive skills.',
    },
    'allie---jill': {
      label: 'Devoted Sisters',
      type: 'family',
      description:
        'Sisters who endured extreme trauma, poverty, and forced prostitution together before escaping northward. Allie is fiercely protective of the gentler Jill; Jill’s death in a roadway skirmish profoundly grieves Allie and deepens her commitment to the sanctuary of Acorn.',
      sourcePerspective:
        'Would sacrifice anything to shield her younger sister from harm; shattered by Jill’s untimely death.',
      targetPerspective:
        'Relies on Allie’s fierce protection and tender sisterhood while finding hope in Earthseed’s message of community.',
    },
    'cory---reverend_olamina': {
      label: 'Husband & Wife',
      type: 'family',
      description:
        'Reverend Olamina and Cory lead the Olamina household and serve as pillars of community strength in Robledo. When the Reverend disappears during his commute and is presumed killed, Cory is shattered, signaling the imminent collapse of their community.',
      sourcePerspective:
        'Devoted to the Reverend and heavily dependent on his strength to maintain the family’s stability.',
      targetPerspective:
        'Protective husband who works tirelessly as a preacher and educator to provide security for Cory and the children.',
    },
  },

  candide: {
    'candide---cunegonde': {
      label: 'Devoted Lovers',
      type: 'love',
      description:
        'Candide’s unwavering love for Lady Cunégonde propels him across continents, through wars, inquisitions, earthquakes, and the golden kingdom of El Dorado. Despite horrific hardships and Cunégonde losing her youthful beauty, Candide fulfills his vow and marries her at the final farm, where they discover the virtue of cultivating their garden.',
      sourcePerspective:
        'Maintains an unshakeable, idealized devotion to Cunégonde across every catastrophe on earth.',
      targetPerspective:
        'Endures harrowing captivity and suffering, finding final refuge and independence alongside Candide.',
    },
    'candide---pangloss': {
      label: 'Pupil & Philosopher Tutor',
      type: 'friendship',
      description:
        'Dr. Pangloss indoctrinates Candide with Leibnizian optimism—that all is for the best in the best of all possible worlds. Despite hangings, disease, and Lisbon’s ruins, Pangloss blindly rationalizes every disaster, while Candide gradually sheds philosophical dogma in favor of practical work.',
      sourcePerspective:
        'Begins as Pangloss’s naive, worshipful pupil, but eventually learns that abstract optimism cannot heal worldly suffering.',
      targetPerspective:
        'Relentlessly lectures Candide that every misfortune is a necessary component of the universal good.',
    },
    'cacambo---candide': {
      label: 'Loyal Valet & Master',
      type: 'friendship',
      description:
        'Cacambo is Candide’s shrewd, resourceful half-Spanish valet who guides him across South America, rescues him from the Oreillons, and manages their fortune from El Dorado. His quick-witted common sense repeatedly saves Candide when philosophical theories fail.',
      sourcePerspective:
        'Devoted servant and true friend who rescues Candide from his own gullibility with street-smart ingenuity.',
      targetPerspective:
        'Relies on Cacambo’s practical intelligence and unswerving loyalty through every mortal danger.',
    },
    'candide---martin': {
      label: 'Travelling Companions & Foils',
      type: 'friendship',
      description:
        'Martin is an honest, destitute Manichean scholar hired by Candide as the most unfortunate man in Surinam. While Pangloss preaches blind optimism, Martin observes that the world is dominated by folly and malice, providing the philosophical counterweight that grounds Candide’s final worldview.',
      sourcePerspective:
        'Engages in constant philosophical debates with Martin, balancing Martin’s bleak realism against Pangloss’s optimism.',
      targetPerspective:
        'Dryly analyzes human folly as they travel through Europe, counseling Candide that honest labor is the only antidote to misery.',
    },
    'cunegonde---old_woman': {
      label: 'Protector & Confidante',
      type: 'friendship',
      description:
        'The daughter of a Pope turned battle-hardened survivor, the Old Woman rescues Cunégonde, tends her wounds, counsels her through adversity, and joins her in running the household at the Turkish farm.',
      sourcePerspective:
        'Trusts the Old Woman as her wisest counselor and constant companion through bondage and exile.',
      targetPerspective:
        'Protects Cunégonde with unsentimental street wisdom born from surviving countless atrocities across the Mediterranean.',
    },
  },

  'the-republic': {
    'glaucon---socrates': {
      label: 'Primary Interlocutor & Mentor',
      type: 'friendship',
      description:
        'Glaucon is Plato’s ambitious older brother and Socrates’ chief interlocutor in the dialogue. By proposing the Ring of Gyges challenge—demanding proof that justice is desirable for its own sake rather than merely its rewards—Glaucon pushes Socrates to formulate the ideal Republic, the tripartite soul, and the Allegory of the Cave.',
      sourcePerspective:
        'Spirited and intellectually fearless student who compels Socrates to construct his deepest proofs for justice.',
      targetPerspective:
        'Guides Glaucon through dialectical inquiry, shaping his spirited ambition toward philosophical wisdom.',
    },
    'adeimantus---socrates': {
      label: 'Pragmatic Inquirer & Mentor',
      type: 'friendship',
      description:
        'Adeimantus presses Socrates on the practical consequences of justice, the rigorous education of guardian rulers, the psychological perils of poetry, and the lifestyle of the philosopher-kings, ensuring the theoretical state is anchored in human reality.',
      sourcePerspective:
        'Demands concrete demonstrations of how philosophical ideals can prevent political corruption in the polis.',
      targetPerspective:
        'Engages Adeimantus’s sober, practical concerns about education, law, and the moral fiber of the citizens.',
    },
    'adeimantus---glaucon': {
      label: 'Brothers & Companions',
      type: 'family',
      description:
        'Brothers of Plato who attend the gathering together at Piraeus. While Glaucon brings spirited passion and philosophical daring, Adeimantus brings grounded practicality and educational scrutiny, together forming the core sounding board for Socrates.',
      sourcePerspective:
        'Partners with Glaucon in challenging Socrates to defend justice against common social cynicism.',
      targetPerspective:
        'Pushes theoretical boundaries while his brother Adeimantus tests the institutional mechanics of the state.',
    },
    'socrates---thrasymachus': {
      label: 'Dialectical Opponents',
      type: 'rivalry',
      description:
        'Thrasymachus violently bursts into the gathering, declaring that "justice is nothing other than the advantage of the stronger." Socrates systematically dismantles his cynical Realpolitik using dialectical refutation, forcing the enraged Sophist into reluctant submission.',
      sourcePerspective:
        'Patiently cross-examines Thrasymachus’s aggressive assertion that power creates morality, revealing internal contradictions.',
      targetPerspective:
        'Aggressively scoffs at traditional moral pieties, asserting that rulers establish laws solely for self-interest.',
    },
    'polemarchus---socrates': {
      label: 'Host & Philosopher',
      type: 'friendship',
      description:
        'Polemarchus takes up the debate after his father Cephalus departs, defending the conventional view that justice consists of "helping friends and harming enemies." Socrates gently deconstructs this warrior ethic, demonstrating that a truly just person harms no one.',
      sourcePerspective:
        'Dutiful host eager to defend his family’s intellectual standing and learn from Socrates’ inquiry.',
      targetPerspective:
        'Refines Polemarchus’s inherited notions of justice, steering him away from tribal hostility toward universal ethics.',
    },
    'cephalus---polemarchus': {
      label: 'Father & Son',
      type: 'family',
      description:
        'Cephalus is the elderly, wealthy patriarch who graciously hosts the philosophical circle at his home in Piraeus before handing over the argument to his son Polemarchus to attend religious sacrifices.',
      sourcePerspective:
        'Contentedly passes the philosophical mantle to his son, satisfied with a life of honest commerce and piety.',
      targetPerspective:
        'Inherits his father’s social standing and traditional moral perspective, stepping forward to defend their family’s honor.',
    },
  },

  'a-tale-of-two-cities': {
    'darnay---lucie': {
      label: 'Husband & Wife',
      type: 'love',
      description:
        'Charles Darnay and Lucie Manette marry out of genuine love in London. Lucie’s gentle purity and devotion redeem Charles from his cursed aristocratic Evrémonde heritage, even when revolutionary terror threatens to claim his life.',
      sourcePerspective:
        'Admires Lucie as the embodiment of compassion and domestic grace, drawing strength from her steadfast love.',
      targetPerspective:
        'Devoted wife whose love recalls both her husband and father to life across the tumult of two nations.',
    },
    'carton---lucie': {
      label: 'Sacred Devotion & Beloved',
      type: 'love',
      description:
        'Sydney Carton, a dissipated lawyer, loves Lucie with selfless, worshipful adoration. Though she cannot return his romantic passion, her kindness inspires Carton’s famous pledge to lay down his life for her and anyone dear to her.',
      sourcePerspective:
        'Finds in Lucie the lost promise of his wasted soul, promising to make the ultimate sacrifice to ensure her happiness.',
      targetPerspective:
        'Regards Carton with deep compassion and intuitive grief, recognizing the noble spirit buried beneath his cynical despair.',
    },
    'carton---darnay': {
      label: 'Physical Doubles & Sacrifice',
      type: 'friendship',
      description:
        'Carton and Darnay share an uncanny physical resemblance. Initially, Carton resents Darnay as a bitter mirror of what he might have been; ultimately, Carton swaps clothes with Darnay in a Paris dungeon and goes to the guillotine so Charles and Lucie can live.',
      sourcePerspective:
        'Trades places with Darnay on the eve of execution, fulfilling his vow to preserve Lucie’s joy through his own death.',
      targetPerspective:
        'Rescued from the guillotine by Carton’s miraculous, selfless exchange, forever naming his own son after Sydney.',
    },
    'doctor_manette---lucie': {
      label: 'Father & Loving Daughter',
      type: 'family',
      description:
        'Lucie travels to Paris to "recall to life" her traumatized father Doctor Alexandre Manette after eighteen years of wrongful imprisonment in the Bastille. Her tender care restores his sanity and binds their family through the terrors of the French Revolution.',
      sourcePerspective:
        'Draws sanity and rebirth from Lucie’s presence, using his status as a Bastille survivor to protect her family in revolutionary France.',
      targetPerspective:
        'Devotes her youth to nurturing her father back to emotional wholeness, serving as the golden thread holding their lives together.',
    },
  },

  'the-castle': {
    'frieda---k': {
      label: 'Fiancés & Tangled Refuge',
      type: 'love',
      description:
        'Frieda leaves her prestigious post as Klamm’s mistress behind the Gentlemen’s Inn bar to throw in her lot with K. Yet K.’s relentless fixation on reaching Klamm gradually corrodes their intimacy, driving Frieda back toward the familiar security of the inn.',
      sourcePerspective:
        'Sacrifices her connection to Klamm in hopes of an ordinary life with K., but grows disillusioned when she suspects K. is merely using her as a stepping stone to the Castle.',
      targetPerspective:
        'Clings to Frieda both out of tenderness and because her past bond with Klamm seems his surest link to Castle recognition.',
    },
    'k---klamm': {
      label: 'Applicant & Elusive Authority',
      type: 'rivalry',
      description:
        'Klamm is the distant Chief of Bureau X whose cryptic letters first summon—or appear to recognize—K. as Land-Surveyor. Throughout the novel K. never exchanges a single direct word with Klamm, glimpsing him only briefly through a taproom peephole.',
      sourcePerspective:
        'Obsessively pursues a direct audience with Klamm as the sole path to validating his existence and work in the village.',
      targetPerspective:
        'Remains wholly detached, inscrutable, and shielded behind layers of secretaries, sleighs, and village reverence.',
    },
    'barnabas---k': {
      label: 'Messenger & Struggling Outsider',
      type: 'friendship',
      description:
        'Barnabas carries Klamm’s letters to K. while secretly yearning for formal recognition himself. K. initially mistakes Barnabas for an insider with Castle access before discovering that Barnabas only waits helplessly in the Castle’s outer offices.',
      sourcePerspective:
        'Turns to K. in hopes that the Land-Surveyor’s persistence might help vindicate his ostracized family.',
      targetPerspective:
        'Depends on Barnabas’s deliveries for hope while slowly realizing how fragile the messenger’s own standing is.',
    },
    'k---olga': {
      label: 'Outsider & Confidante',
      type: 'friendship',
      description:
        'Olga confides the hidden tragedy of her sister Amalia and explains the unwritten machinery of the Castle’s messenger service, becoming K.’s clearest window into the village’s quiet cruelty.',
      sourcePerspective:
        'Listens intently to Olga’s hard-won insights as he tries to decipher how Castle power operates.',
      targetPerspective:
        'Opens her family’s secret wound to K., hoping his outsider defiance may succeed where village submission failed.',
    },
    'amalia---olga': {
      label: 'Devoted Sisters Under Ostracism',
      type: 'family',
      description:
        'When Amalia tore up Sortini’s humiliating summons, the entire Barnabas family fell into silent village exile. Olga shoulders constant humiliation to repair their standing, while Amalia endures in proud, stony silence.',
      sourcePerspective:
        'Endures collective isolation without apology, nursing her aging parents in quiet dignity.',
      targetPerspective:
        'Simultaneously admires Amalia’s courage and tries desperately through the Castle messengers to undo the ruin it brought.',
    },
    'k---landlady': {
      label: 'Adversaries Over Klamm & Frieda',
      type: 'rivalry',
      description:
        'Gardena, the Bridge Inn Landlady, cherishes twenty-year-old relics from her brief audience with Klamm and fiercely opposes K.’s disruptive presence and his engagement to Frieda.',
      sourcePerspective:
        'Views the Landlady’s worship of Klamm as superstitious servitude blocking his direct appeal.',
      targetPerspective:
        'Regards K. as an ignorant intruder whose reckless pride threatens to destroy Frieda’s future.',
    },
    'artur---k': {
      label: 'Playful Assistant & Burdened Surveyor',
      type: 'neutral',
      description:
        'Assigned by the Castle alongside his twin Jeremias, Artur shadows K. with maddening, clownish cheerfulness, spying subtly on every move until K. finally drives both assistants out into the snow.',
      sourcePerspective:
        'Performs exaggerated obedience while quietly reporting K.’s conduct back to Castle authorities.',
      targetPerspective:
        'Treats the assistants as childish spies sent solely to watch and frustrate him.',
    },
  },

  ecclesiastes: {
    'chronicler---preacher': {
      label: 'Scribe & Sage-King',
      type: 'friendship',
      description:
        'The Royal Chronicler preserves and frames Qoheleth’s unsparing meditations—honoring his words as goads and well-fastened nails given by one Shepherd while sealing the scroll with the call to fear God and keep His commandments.',
      sourcePerspective:
        'Reveres the Preacher’s hard-won wisdom and sets his proverbs in order for generations to come.',
      targetPerspective:
        'Entrusts his candid searchings under the sun to the enduring record of Israel’s wisdom.',
    },
    'preacher---seeker': {
      label: 'Aged Mentor & Youthful Listener',
      type: 'friendship',
      description:
        'Addressing the Young Seeker directly in the closing movement of the book, Qoheleth urges youth to rejoice in the sunlight of their years while remembering their Creator before old age dims the windows and looses the silver cord.',
      sourcePerspective:
        'Looks upon youth with tender urgency, hoping to spare the rising generation bitter illusions while encouraging honest joy.',
      targetPerspective:
        'Listens with awe as the aged king strips away worldly vanity to reveal what truly endures.',
    },
    'architect---preacher': {
      label: 'Master Builder & Royal Patron',
      type: 'neutral',
      description:
        'Together they raised great houses, terraced vineyards, and stone water pools around Jerusalem—monuments of splendor that taught Qoheleth that outward magnificence alone cannot quiet the human spirit.',
      sourcePerspective:
        'Marvels at the king’s restless questioning amid the finest gardens and palaces ever built in Judea.',
      targetPerspective:
        'Appreciates the skill of human hands while recognizing that every builder must leave his works to an unknown successor.',
    },
    'elder---preacher': {
      label: 'Fellow Observers at the Gate',
      type: 'friendship',
      description:
        'Sharing watch over the courts of Jerusalem and the sanctuary steps, the Preacher and the Temple Elder reflect on quiet vows, oppressed tears, and the forgotten poor wise man whose counsel outmatched weapons of war.',
      sourcePerspective:
        'Affirms Qoheleth’s warning to approach the house of God with attentive silence rather than rash vows.',
      targetPerspective:
        'Finds in the Elder a sober witness to both human injustice and quiet reverence.',
    },
    'chronicler---seeker': {
      label: 'Teacher & Student of the Scroll',
      type: 'friendship',
      description:
        'At the close of Qoheleth’s discourse, the Chronicler addresses the young student directly ("My son, be admonished..."), distilling endless books and wearisome study into wholehearted reverence before God.',
      sourcePerspective:
        'Guides the young reader past endless speculation toward moral clarity and accountability.',
      targetPerspective: 'Receives the completed scroll as a compass for living wisely under heaven.',
    },
  },

  'the-idiot': {
    'aglaya---myshkin': {
      label: 'Idealized Love & Betrothal',
      type: 'love',
      description:
        'Aglaya Epanchin recognizes Prince Myshkin as the "Poor Knight" of Pushkin’s ballad—pure, fearless, and untouched by Petersburg cynicism. Yet her proud, possessive youth demands exclusive romantic devotion, colliding fatally with Myshkin’s boundless Christ-like pity for Nastasya Filippovna.',
      sourcePerspective:
        'Loves Myshkin fiercely for his moral transparency while mocking him to hide her vulnerability, shattered when he stays beside fainting Nastasya.',
      targetPerspective:
        'Loves Aglaya as light, renewal, and earthly joy, yet cannot abandon Nastasya’s torment when forced to choose between eros and agape.',
    },
    'myshkin---nastasya': {
      label: 'Compassionate Savior & Tormented Soul',
      type: 'love',
      description:
        'From the first moment Prince Myshkin gazes at Nastasya Filippovna’s portrait, he reads immense suffering beneath proud beauty. He proposes marriage out of pure, uncondemning compassion; Nastasya reveres him as the first truly innocent human being she has ever met, yet repeatedly flees to Rogozhin believing she would "ruin a child."',
      sourcePerspective:
        'Loves Nastasya not with carnal possessiveness but with aching, infinite pity—honoring her innate purity despite society’s disgrace.',
      targetPerspective:
        'Worships Myshkin as her conscience and angel of mercy, fleeing from the church steps at the last instant to spare him degradation.',
    },
    'myshkin---rogozhin': {
      label: 'Sworn Cross-Brothers & Doubles',
      type: 'rivalry',
      description:
        'Meeting on the third-class train from Warsaw, the luminous epileptic Prince and the dark, volcanic merchant heir become inseparable doubles—exchanging baptismal crosses in Rogozhin’s gloomy house even moments after Rogozhin stalks Myshkin with a garden knife, and keeping silent vigil side by side over Nastasya’s corpse at the end.',
      sourcePerspective:
        'Embraces Rogozhin as a brother in suffering even while foreseeing his murderous passion, stroking his fevered brow in final collapse.',
      targetPerspective:
        'Torn between murderous jealousy and uncanny reverence for the Prince’s guileless heart, summoning only Myshkin to share his fatal vigil.',
    },
    'nastasya---rogozhin': {
      label: 'Fatal Obsession',
      type: 'love',
      description:
        'Parfyon Rogozhin brings one hundred thousand rubles wrapped in newspaper to bid for Nastasya Filippovna, consumed by an all-devouring passion he knows ends in blood. Nastasya runs to him repeatedly as her executioner, punishing herself for disgrace until his bone-handled knife fulfills what both foresaw.',
      sourcePerspective:
        'Treats Rogozhin’s dark house and blade as the grim penance her wounded pride chooses over undeserved happiness.',
      targetPerspective:
        'Loves Nastasya with suffocating, apocalyptic intensity—feeling she belongs wholly to him only once she lies lifeless behind the silk curtain.',
    },
    'nastasya---totsky': {
      label: 'Exploited Ward & Seducer',
      type: 'rivalry',
      description:
        'Wealthy landowner Afanasy Totsky took orphaned child Nastasya into his country estate, groomed her into a solitary refined beauty, seduced her in adolescence, and five years later offered seventy-five thousand rubles to marry her off respectably so he could wed an Epanchin heiress.',
      sourcePerspective:
        'Burns with unquenchable humiliation and icy contempt toward the polished sensualist who stole her youth and tried to buy his way clean.',
      targetPerspective:
        'Terrified of Nastasya’s volcanic unpredictability and desperate to neutralize the scandal of his own past.',
    },
    'aglaya---nastasya': {
      label: 'Fierce Rivals in Pride & Pain',
      type: 'rivalry',
      description:
        'Nastasya initially writes fevered letters urging Aglaya to marry Prince Myshkin as a sunlit union worthy of him, until Aglaya’s proud, lacerating confrontation at Pavlovsk turns Nastasya’s self-sacrifice into defiant assertion—commanding Myshkin to stay and shattering both women.',
      sourcePerspective:
        'Confronts Nastasya with merciless young pride, accusing her of theatrical vanity while terrified of her hold over Myshkin’s heart.',
      targetPerspective:
        'Longed to yield Myshkin to Aglaya’s unspoiled grace, until Aglaya’s scorn provokes her into claiming the Prince and fainting in collapse.',
    },
    'ganya---nastasya': {
      label: 'Mercenary Suitor & Scornful Prize',
      type: 'rivalry',
      description:
        'Ambitious secretary Ganya Ivolgin agrees to marry Nastasya for Totsky’s seventy-five thousand rubles while inwardly resenting her disgrace. Seeing straight through his humiliated greed, Nastasya hurls Rogozhin’s hundred-thousand-ruble packet into the blazing fireplace and dares Ganya to pull it out bare-handed—whereupon Ganya faints rather than crawl.',
      sourcePerspective:
        'Tormented between wounded vanity, hatred of being bought, and reluctant awe at Nastasya’s terrible grandeur.',
      targetPerspective:
        'Unmasks Ganya’s bourgeois avarice in front of everyone, yet respects him the moment pride stops him from snatching the burning notes.',
    },
    'lizaveta---myshkin': {
      label: 'Kinswoman & Maternal Ally',
      type: 'family',
      description:
        'As the last princess of the ancient Myshkin line, General Epanchin’s wife Lizaveta Prokofyevna welcomes the penniless young Prince with gruff skepticism that instantly melts into fierce, tearful maternal affection—even when his candor and Aglaya’s heartbreak throw her drawing room into chaos.',
      sourcePerspective:
        'Scolds Myshkin one minute and defends him passionately the next, recognizing in him her own childlike Russian sincerity.',
      targetPerspective:
        'Cherishes Lizaveta Prokofyevna’s warm, impulsive heart, grieving deeply at the closing bedside in Switzerland when she weeps Russian tears.',
    },
    'ippolit---myshkin': {
      label: 'Dying Rebel & Gentle Confessor',
      type: 'friendship',
      description:
        'Eighteen-year-old consumptive nihilist Ippolit Terentyev reads his defiant "Necessary Explanation" at Myshkin’s birthday gathering before attempting suicide at dawn. Though resenting Myshkin’s meekness, Ippolit clings to the Prince’s quiet counsel ("Pass us by and forgive us our happiness").',
      sourcePerspective:
        'Mocks and provokes the Prince out of terminal anguish while secretly craving Myshkin’s humane, non-judgmental warmth.',
      targetPerspective:
        'Shelters the dying youth at his Pavlovsk dacha with inexhaustible patience regardless of insults.',
    },
    'kolya---myshkin': {
      label: 'Young Disciple & Mentor',
      type: 'friendship',
      description:
        'Teenaged Kolya Ivolgin recognizes Prince Myshkin’s moral greatness immediately, becoming his loyal confidant, messenger to Aglaya’s "hedgehog" gift, and tender caretaker of his disgraced father and dying friend Ippolit.',
      sourcePerspective:
        'Loves and admires the Prince wholeheartedly, modeling his own honesty and compassion on Myshkin’s example.',
      targetPerspective:
        'Trusts Kolya’s bright, uncorrupted spirit as hope for Russia’s rising generation.',
    },
    'lebedev---myshkin': {
      label: 'Landlord & Patient Tenant',
      type: 'friendship',
      description:
        'Clerk Lukyan Lebedev rents his Pavlovsk dacha to Myshkin, simultaneously scheming behind the Prince’s back, expounding the Apocalypse over tea, and weeping genuine tears of devotion at Myshkin’s feet.',
      sourcePerspective:
        'Swindles small advantages by habit while genuinely adoring the Prince, who sees both his baseness and his praying soul.',
      targetPerspective:
        'Sees cleanly through Lebedev’s theatrical double-dealing yet treats him with affectionate, uncondescending candor.',
    },
    'epanchin---lizaveta': {
      label: 'Worldly General & Matriarch',
      type: 'family',
      description:
        'Self-made financier General Ivan Epanchin owes much of his social standing—and constant domestic alarm—to his aristocratic, volcanic wife Lizaveta Prokofyevna, whom he respects and placates across three daughters’ marital storms.',
      sourcePerspective:
        'Strives for respectable calm and profitable alliances while nervously hiding his foolish infatuation with Nastasya’s pearls from his wife.',
      targetPerspective:
        'Sees right through her husband’s worldly calculations and rules the Epanchin household through sheer moral force.',
    },
    'aglaya---lizaveta': {
      label: 'Daughter & Anxious Mother',
      type: 'family',
      description:
        'Aglaya is the idolized youngest daughter of the Epanchin house—sharing her mother’s proud, impulsive temperament so completely that their clashes over Prince Myshkin echo like mirror images.',
      sourcePerspective:
        'Defies salon conventions and maternal matchmaking, yet inherits all of her mother’s fierce vulnerability.',
      targetPerspective:
        'Trembles day and night over Aglaya’s eccentric idealism, torn between social dread and desperate love for her child’s happiness.',
    },
    'aglaya---evgeny_pavlovich': {
      label: 'Courted Heiress & Lucid Suitor',
      type: 'friendship',
      description:
        'Handsome, wealthy aide-de-camp Evgeny Pavlovich Radomsky courts Aglaya with urbane intelligence; though rejected while she loves Myshkin, he remains her loyal protector after the catastrophe and thoughtfully analyzes Myshkin’s tragedy.',
      sourcePerspective:
        'Respects Evgeny Pavlovich’s wit as a confidant while refusing a conventional society match.',
      targetPerspective:
        'Maintains steadfast, gentlemanly care for Aglaya and the Epanchins even through exile abroad.',
    },
    'ganya---general_ivolgin': {
      label: 'Ashamed Son & Mythomaniac Father',
      type: 'family',
      description:
        'Retired General Ardalion Ivolgin’s drunken fabrications—claiming he served as Napoleon’s childhood page in 1812—mortify his fiercely proud son Ganya in front of high society, culminating in a tragic stroke after Lebedev’s wallet scandal.',
      sourcePerspective:
        'Writhes in humiliation at his father’s absurd tall tales and threadbare poverty, harsh until grief softens him.',
      targetPerspective:
        'Invents grand Napoleonic romances to salvage tattered paternal dignity before his ashamed children.',
    },
    'ganya---varya': {
      label: 'Volatile Siblings',
      type: 'family',
      description:
        'Proud Varvara Ardalionovna fiercely opposes Ganya’s degrading mercenary pursuit of Nastasya Filippovna—even spitting in his face during the family row—yet later works closely with him in Petersburg intrigue.',
      sourcePerspective:
        'Clashes bitterly with Varya’s blunt rebukes while relying on her sharp social intelligence.',
      targetPerspective:
        'Refuses to watch her brother sell himself cheaply, marrying practical Ptitsyn to stabilize the family.',
    },
    'ptitsyn---varya': {
      label: 'Marriage of Stability',
      type: 'family',
      description:
        'Quiet, methodical moneylender Ivan Ptitsyn marries Varya Ivolgina, offering calm bourgeois shelter to the turbulent Ivolgin family.',
      sourcePerspective:
        'Provides steady, unflashy financial refuge and patient counsel amid Ivolgin tempests.',
      targetPerspective:
        'Chooses sober security with Ptitsyn while remaining fiercely protective of her mother and brothers.',
    },
  },

  resurrection: {
    'maslova---nekhludov': {
      label: 'Penitent Nobleman & Wronged Beloved',
      type: 'love',
      description:
        'Ten years after seducing and abandoning his aunts’ young ward Katúsha on an Easter night at Panovo, Prince Dmítri Nekhlúdoff serves on the jury that accidentally condemns her to Siberia. Awakened by crushing guilt, he follows her across Russia and offers marriage, watching her rise from bitterness into self-forgetting dignity before she sets him free.',
      sourcePerspective:
        'Rejects Nekhlúdoff’s early offers as aristocratic self-salvation, yet comes to forgive him deeply—refusing to ruin his future even after receiving her pardon.',
      targetPerspective:
        'Recognizes his crime in court, renounces wealth and society to petition and accompany Katúsha to Siberia, and learns humility through her spiritual rebirth.',
    },
    'maslova---simonson': {
      label: 'Chaste Companions & Betrothed',
      type: 'love',
      description:
        'Idealistic political exile Vladímir Símonson comes to love Katerína Máslova on the Siberian convoy not out of guilt or pity, but in pure reverence for her uncorrupted spirit, offering her a calm partnership of equals.',
      sourcePerspective:
        'Honors Símonson’s gentle decency and accepts his devotion, choosing a dignified new life at his side over binding herself to Nekhlúdoff’s remorse.',
      targetPerspective:
        'Loves Katúsha purely as his equal—asking openly for her hand while treating Nekhlúdoff with forthright candor.',
    },
    'nekhludov---simonson': {
      label: 'Conscientious Rivals in Respect',
      type: 'friendship',
      description:
        'Rather than competing with aristocratic jealousy, Vladímir Símonson confesses his love for Katúsha candidly to Nekhlúdoff beside the convoy campfire, and Nekhlúdoff steps aside in honest gratitude for Katúsha’s freedom.',
      sourcePerspective:
        'Respects Símonson’s unselfish tenderness for Katúsha—acknowledging with quiet humility that Símonson loves her without guilt or condescension.',
      targetPerspective:
        'Speaks to Nekhlúdoff as an honorable equal, unwilling to court Katerína behind her loyal protector’s back.',
    },
    'mary_pavlovna---maslova': {
      label: 'Sisters in the Convoy',
      type: 'friendship',
      description:
        'Highborn revolutionary Mary Pávlovna Stchetínina shields Katúsha in the political prisoners’ company on the Siberian march; her utterly selfless tenderness rekindles Katúsha’s compassion and self-respect.',
      sourcePerspective:
        'Embraces Katúsha without a trace of superiority, gently nurturing the better soul buried beneath years of trauma.',
      targetPerspective:
        'Worships Mary Pávlovna’s purity and finds in her example the courage to live for others rather than bitterness.',
    },
    'missy---nekhludov': {
      label: 'Broken Society Courtship',
      type: 'rivalry',
      description:
        'Before Katúsha’s trial, Nekhlúdoff drifted toward a brilliant match with Moscow heiress Missy Korchágin; afterward, his disgust with drawing-room privilege severs their unspoken engagement forever.',
      sourcePerspective:
        'Waits impatiently for Nekhlúdoff’s proposal before sensing with proud bewilderment that he has passed beyond her world.',
      targetPerspective:
        'Sees the Korchágin salon’s cultivated luxury as complicit in cruelty and quietly breaks off all thought of marriage.',
    },
    'kryltzoff---nekhludov': {
      label: 'Kindred Witnesses on the March',
      type: 'friendship',
      description:
        'Dying of consumption along the Siberian étape road, young revolutionary Anatóli Kryltzóff pours out his horror over state executions to Nekhlúdoff—his serene death deepening Nekhlúdoff’s resolve against human judgment.',
      sourcePerspective:
        'Finds in Nekhlúdoff a rare listener capable of feeling the agony of Russia’s condemned without callous fear.',
      targetPerspective:
        'Listens with grief and moral clarity to Kryltzóff’s confession, standing beside his coffin in the prison mortuary at the end.',
    },
    'nekhludov---selenin': {
      label: 'Estranged University Friends',
      type: 'rivalry',
      description:
        'Once inseparable idealistic students searching for truth, Nekhlúdoff and Senate Assistant Prosecutor Selenín meet across the table in St. Petersburg—where Selenín upholds the procedural technicality denying Máslova’s appeal.',
      sourcePerspective:
        'Confronts Selenín with aching sadness over how official conformity has stifled the purest friend of his youth.',
      targetPerspective:
        'Knows silently in his conscience that Nekhlúdoff is right, yet suppresses his remorse beneath legal formalism.',
    },
    'nekhludov---toporoff': {
      label: 'Petitioner & Iron Bureaucrat',
      type: 'rivalry',
      description:
        'Nekhlúdoff appeals to icy Procurator of the Holy Synod Toporóff on behalf of persecuted sectarians, only to meet cold institutional cynicism treating faith strictly as an instrument of state control.',
      sourcePerspective:
        'Recoils from Toporóff’s soulless composure—seeing clearly how official piety crushes living Christianity.',
      targetPerspective:
        'Dismisses Nekhlúdoff’s humanitarian plea as naïve interference in church-state order.',
    },
    'mariette---nekhludov': {
      label: 'Worldly Temptress & Penitent',
      type: 'rivalry',
      description:
        'Petersburg society beauty Mariette flatters Nekhlúdoff under the pretext of aiding his petitions, briefly tempting him back toward aristocratic vanity until a beggar in the rain breaks the spell.',
      sourcePerspective:
        'Delights in testing her charm against Nekhlúdoff’s austere moral seriousness as a novel social conquest.',
      targetPerspective:
        'Recognizes that Mariette’s glittering charm feeds the very hollowness he is struggling to cast off.',
    },
    'maslova---sophia_ivanovna': {
      label: 'Half-Ward & Wealthy Benefactress',
      type: 'family',
      description:
        'Kind-hearted aunt Sophia Ivánovna educated orphaned Katúsha between lady and servant at Panovo, unintentionally leaving her too refined for village toil yet unprotected against her nephew’s seduction.',
      sourcePerspective:
        'Cherished memories of childhood sweetness alongside bitter awareness that the aunts’ manor offered affection without equality.',
      targetPerspective:
        'Pities and spoils young Katúsha with genuine fondness, blind to how upper-class patronage leaves her vulnerable.',
    },
    'nathalie---nekhludov': {
      label: 'Sister & Reborn Brother',
      type: 'family',
      description:
        'Older sister Nathálie Ivánovna Ragózhinsky loves Dmítri tenderly yet fears for his reputation as he gives away his land and follows a convict to Siberia—secretly shaken by the truth in his eyes.',
      sourcePerspective:
        'Anxiously pleads with Dmítri to spare their family scandal, even while recognizing an unearthly freedom in his face.',
      targetPerspective:
        'Loves Nathálie fondly despite their widening gulf, refusing to compromise his conscience for domestic peace.',
    },
  },

  'what-is-art': {
    'peasant_artist---tolstoy': {
      label: 'Touchstone of Genuine Art',
      type: 'friendship',
      description:
        'Hearing village women singing joyfully after a day’s harvest work moves Tolstoy far more deeply than refined conservatory recitals—grounding his argument that real art infects human hearts effortlessly across class boundaries.',
      sourcePerspective:
        'Voices unpretentious joy, labor, and sorrow in plain songs and stories that unite listeners without scholarly jargon.',
      targetPerspective:
        'Recognizes ordinary working folk as surer judges of artistic sincerity than pampered critics.',
    },
    'professional_critic---tolstoy': {
      label: 'Critic & Aesthetic Dissenter',
      type: 'rivalry',
      description:
        'Tolstoy attacks the guild of professional art critics, academies, and patrons for replacing natural human responsiveness with acquired status taste—while critics dismiss Tolstoy’s brotherhood criterion as philistine.',
      sourcePerspective:
        'Defends trained connoisseurship, complex technique, and avant-garde prestige against peasant simplicity.',
      targetPerspective:
        'Indicts specialized criticism as the chief enabler of “counterfeit art” cut off from shared human life.',
    },
    'tolstoy---wagner': {
      label: 'Aesthetic Critic & Opera Titan',
      type: 'rivalry',
      description:
        'After attending a full production of Wagner’s Siegfried, Tolstoy dissects Wagner’s Ring cycle as the supreme example of counterfeit art: colossal orchestral-theatrical machinery masquerading as authentic human feeling.',
      sourcePerspective:
        'Mocks the cardboard dragons, painted rocks, and relentless leitmotifs as noise and borrowed myth divorced from genuine emotion.',
      targetPerspective:
        'Aims for the monumental Gesamtkunstwerk—fusing myth, orchestra, and stagecraft into a sweeping total drama.',
    },
    'baudelaire---tolstoy': {
      label: 'Moral Realist & Decadent Poet',
      type: 'rivalry',
      description:
        'Quoting extensively from Les Fleurs du mal and Symbolist verse, Tolstoy holds Baudelaire up as the pioneer of deliberate obscurity—art written for a weary, alienated coterie rather than common humanity.',
      sourcePerspective:
        'Exalts melancholy, estrangement, and enigmatic symbols accessible only to initiated modern sensibilities.',
      targetPerspective:
        'Demonstrates that deliberate unintelligibility signals empty feeling rather than depth.',
    },
    'baumgarten---tolstoy': {
      label: 'Philosophical Challenger & Founder of Aesthetics',
      type: 'rivalry',
      description:
        'Tolstoy opens his intellectual survey by tracing two centuries of aesthetic confusion straight back to Alexander Baumgarten, who coined “Aesthetics” around beauty as sensuous pleasure rather than emotional communion.',
      sourcePerspective:
        'Systematizes beauty and taste as an autonomous science of perfection apprehended through the senses.',
      targetPerspective:
        'Exposes Baumgarten’s triad of Truth, Goodness, and Beauty as the root confusion allowing elite art to shed moral responsibility.',
    },
    'schopenhauer---tolstoy': {
      label: 'Moral Theorist & Philosopher of Will',
      type: 'rivalry',
      description:
        'Though deeply familiar with Schopenhauer’s philosophy, Tolstoy critiques his definition of beauty and music as disinterested release from Will—arguing art exists to kindle loving union, not quietist detachment.',
      sourcePerspective:
        'Elevates pure aesthetic contemplation above everyday striving as fleeting liberation from suffering.',
      targetPerspective:
        'Rejects contemplative detachment in favor of an active art uniting all people in shared feeling.',
    },
    'socrates---tolstoy': {
      label: 'Kindred Moralists on Art',
      type: 'friendship',
      description:
        'Tolstoy appeals approvingly to ancient Greek philosophy via Socrates and Plato, recalling that antiquity insisted art serve truth and moral goodness rather than idle sensory pleasure.',
      sourcePerspective:
        'Questions alluring imitations that flatter human appetite without grounding in wisdom.',
      targetPerspective:
        'Honors ancient clarity for refusing to separate “the beautiful” from “the good.”',
    },
    'beethoven---tolstoy': {
      label: 'Iconoclast & Late Master',
      type: 'rivalry',
      description:
        'Testing even Europe’s revered musical canon, Tolstoy controversially challenges late Beethoven works—asking whether the Ninth Symphony truly infects ordinary hearts cleanly compared with folk song.',
      sourcePerspective:
        'Questions whether learned symphonic intricacy narrows emotional infection to an educated circle.',
      targetPerspective:
        'Strives through monumental orchestral architecture toward a cosmic vision of human joy and brotherhood.',
    },
  },

  siddhartha: {
    'govinda---siddhartha': {
      label: 'Lifelong Seekers & Spiritual Foils',
      type: 'friendship',
      description:
        'Raised as brothers in the Brahmin village, Siddhartha and Govinda walk together among the Samanas before taking opposite spiritual paths—Govinda into Gotama’s monastic order of disciplined seeking, Siddhartha into solitary life by the river—reuniting in old age when Govinda beholds timeless unity in Siddhartha’s smile.',
      sourcePerspective:
        'Honors Siddhartha as friend and wonder-teacher whose quiet freedom awakens what years of doctrine could not.',
      targetPerspective:
        'Loves Govinda fondly as an earnest pilgrim, reminding him gently that searching with fixed goals blinds the eyes to what already shines before us.',
    },
    'siddhartha---vasudeva': {
      label: 'Ferryman Mentors & Listeners',
      type: 'friendship',
      description:
        'Aged ferryman Vasudeva welcomes a broken Siddhartha to his bamboo hut, teaching him not through sermons but by rowing oars and listening silently beside the flowing water until Siddhartha hears every voice of life merge inside Om.',
      sourcePerspective:
        'Reveres Vasudeva as his truest teacher and gentle equal beside the river, witnessing the old man walk peacefully into the woods once his lesson is complete.',
      targetPerspective:
        'Receives Siddhartha with quiet patience and joy, waiting calmly for his friend to hear the river’s wholeness for himself.',
    },
    'kamala---siddhartha': {
      label: 'Lovers & Teachers of Awakening',
      type: 'love',
      description:
        'Urban courtesan Kamala initiates ascetic Siddhartha into beauty, tenderness, and sensual joy; though worldly wealth eventually wearies them both, she bears his son in secret and dies serenely in his arms years later beside Vasudeva’s river.',
      sourcePerspective:
        'Recognizes Siddhartha’s inner detachment beneath his merchant silks and finds her final peace seeing his face shining like Gotama’s.',
      targetPerspective:
        'Learns earthly tenderness and human vulnerability through Kamala—and inherits through her death the son who breaks his pride open.',
    },
    'gotama---siddhartha': {
      label: 'Awakened Sage & Independent Seeker',
      type: 'friendship',
      description:
        'In the Jetavana grove, Siddhartha reveres the Buddha’s radiant enlightenment while bowing out of his discipleship—arguing humbly that liberation belongs to direct personal awakening rather than transmitted words.',
      sourcePerspective:
        'Gently warns Siddhartha against clever disputation while wishing him peace on his solitary road beyond doctrine.',
      targetPerspective:
        'Honors Gotama above all teachers, yet refuses any second-hand formula in order to live truth directly.',
    },
    'gotama---govinda': {
      label: 'Illustrious Teacher & Devoted Monk',
      type: 'friendship',
      description:
        'Taking refuge in the Buddha’s yellow robe at Jetavana, Govinda devotes decades of humble study and pilgrimage to Gotama’s Sangha—preserving monastic stillness even while his heart continues longing for final peace.',
      sourcePerspective:
        'Offers refuge, ethical discipline, and calm direction to countless monks seeking liberation from suffering.',
      targetPerspective:
        'Reveres the Illustrious One faithfully across decades of monastic discipline and wandering.',
    },
    'kamaswami---siddhartha': {
      label: 'Merchant Patron & Detached Pupil',
      type: 'neutral',
      description:
        'Rich merchant Kamaswami tutors Siddhartha in rice, timber, and money-lending—baffled at first by his clerk’s tranquil indifference to loss, before both grow tangled in the anxious wheel of Sansara.',
      sourcePerspective:
        'Respects Siddhartha’s keen literacy and charm while growing frustrated by a partner who plays at trade like a game.',
      targetPerspective:
        'Absorbs wealth and worldly skill effortlessly through Kamaswami until seeing how fear of loss cages the spirit.',
    },
    'siddhartha---siddharthas_father': {
      label: 'Father & Departing Son',
      type: 'family',
      description:
        'Siddhartha’s dignified Brahmin father watches silently through a sleepless night rather than force his son to stay, bowing quietly to young Siddhartha’s departure—a silent paternal ache Siddhartha only fully understands decades later with his own boy.',
      sourcePerspective:
        'Leaves his ancestral home with deep reverence to follow the forest call—later grieving his own father’s quiet sorrow when losing his son.',
      targetPerspective:
        'Resists anger beneath silent paternal dignity, letting his son choose the ascetic path while keeping home open in memory.',
    },
    'siddhartha---young_siddhartha': {
      label: 'Father & Rebellious Son',
      type: 'family',
      description:
        'Spoiled by city luxury, eleven-year-old Young Siddhartha despises his gentle father’s austere ferry hut and escapes back into the world—piercing Siddhartha with helpless mortal love that completes his humility.',
      sourcePerspective:
        'Suffers the bitter, humbling ache of loving his defiant son fiercely while learning he cannot force wisdom upon him.',
      targetPerspective:
        'Rebels against meek silence and poverty, shattering the calm oar to claim his own noisy life.',
    },
    'kamala---young_siddhartha': {
      label: 'Mother & Bereaved Son',
      type: 'family',
      description:
        'Raising her sharp-witted boy in fine city comfort after Siddhartha’s disappearance, Kamala leads him toward the river on pilgrimage before dying of a black serpent’s bite.',
      sourcePerspective:
        'Gently brings their son into his father’s orbit before passing calmly by the river.',
      targetPerspective:
        'Loses his spoiled city home and beloved mother overnight, hardening into angry grief beside strangers.',
    },
  },
  steppenwolf: {
    'harry---nephew': {
      label: 'Enigmatic Lodger & Bourgeois Witness',
      type: 'neutral',
      description:
        'Under the quiet roof of his aunt’s respectable house, the orderly clerk watches Harry Haller’s nocturnal habits with suspicion before reluctantly growing fond of him and editing the Steppenwolf’s vanished records after his departure.',
      sourcePerspective:
        'Appreciates the clean, quiet order of the bourgeois house even while feeling wholly alien to its comfortable complacency.',
      targetPerspective:
        'Starts out distrusting his strange, solitary lodger yet preserves and introduces Harry’s manuscripts as a revealing document of their troubled age.',
    },
    'harry---professor': {
      label: 'Former Acquaintance & Cultural Foil',
      type: 'rivalry',
      description:
        'Invited to an awkward evening supper, Harry discovers his old Orientalist colleague casually echoing nationalist slogans against him—triggering Harry’s final, bitter break with polite bourgeois society over a sentimental portrait of Goethe.',
      sourcePerspective:
        'Explodes at the hollow patriotic vanity and tidy parlor worship of culture disguised as respectable scholarship.',
      targetPerspective:
        'Offers polite academic hospitality without suspecting that his guest despises everything his drawing room stands for.',
    },
    'goethe---harry': {
      label: 'Laughing Immortal & Tortured Scholar',
      type: 'friendship',
      description:
        'Revered by Harry as the supreme German spirit yet worshipped too solemnly until Goethe appears in a shimmering dream—teasing Harry’s heavy grief with sparkling youthful laughter and defending Mozart’s eternal joy.',
      sourcePerspective:
        'Venerates Goethe’s vast universality while slowly learning that even the Weimar master wears eternity lightly with humour.',
      targetPerspective:
        'Teases Harry gently out of solemn self-importance, reminding him that the Immortals never take time seriously.',
    },
    'harry---hermine': {
      label: 'Kindred Mirror & Demanding Guide',
      type: 'love',
      description:
        'Meeting Harry on the brink of suicide at the Black Eagle, the boyish-faced courtesan Hermine mirrors his deepest buried soul—teaching him to foxtrot, live, and love while binding him to execute her final enigmatic wish.',
      sourcePerspective:
        'Surrenders his proud isolation to Hermine’s fierce tenderness, only to fulfill her darkest prophecy in the confusion of the Magic Theatre.',
      targetPerspective:
        'Recognizes Harry as her lonely twin spirit of the devil’s intellect and awakens him to life so that he may kill her with love rather than pity.',
    },
    'hermine---pablo': {
      label: 'Twin Mystics of the Magic Theatre',
      type: 'friendship',
      description:
        'Hermine shares an intimate, understated bond with the smiling saxophonist Pablo—relying on his calm hospitality, music, and mystical Magic Theatre to strip away Harry’s intellectual armor.',
      sourcePerspective:
        'Trusts Pablo’s effortless warmth and silent wisdom, bringing Harry into his orbit of jazz, play, and the Masked Ball.',
      targetPerspective:
        'Treats Hermine with gentle, knowing fraternity inside his luminous theatre of endless masks.',
    },
    'harry---pablo': {
      label: 'Brooding Thinker & Smiling Guide',
      type: 'friendship',
      description:
        'At first Harry condescends toward Pablo as a pretty, wordless musician—until Pablo opens his pocket mirror and guides the shattered intellectual through the Magic Theatre’s infinite game of the soul.',
      sourcePerspective:
        'Discovers beneath Pablo’s disarming simplicity a hidden master who heals what philosophy could only dissect.',
      targetPerspective:
        'Watches patiently over Harry’s stiffness until humor melts the Steppenwolf into play.',
    },
    'hermine---maria': {
      label: 'Confidantes & Sisters in Warmth',
      type: 'friendship',
      description:
        'Close friends in the glittering dance-hall demimonde, Hermine and Maria share an affectionate bond through which Hermine gently places sensual, uncomplicated Maria into Harry’s lonely path.',
      sourcePerspective:
        'Enlists Maria’s generous warmth to thaw Harry’s frozen body and teach him unhurried tenderness.',
      targetPerspective:
        'Adores clever Hermine with trusting devotion, willingly welcoming Harry at her friend’s suggestion.',
    },
    'harry---maria': {
      label: 'Tender Lovers Before the Ball',
      type: 'love',
      description:
        'Gifted to Harry through Hermine’s watchful matchmaking, sweet, candid Maria fills the bright weeks before the Masked Ball with fragrance, laughter, and unshadowed bodily grace.',
      sourcePerspective:
        'Rediscovers forgotten youth and simple gratitude beside Maria, free at last from morbid self-loathing.',
      targetPerspective:
        'Loves Harry with warm, unpossessive tenderness before stepping softly aside on the night of the Ball.',
    },
    'gustav---harry': {
      label: 'Boyhood Comrades in Revolt',
      type: 'friendship',
      description:
        'Reunited inside the Magic Theatre’s “Jolly Hunting” room, fiery boyhood friend Gustav arms Harry beside rocky mountain crags to wage comic, apocalyptic guerrilla war on roaring automobiles.',
      sourcePerspective:
        'Unleashes decades of suppressed fury against mechanized modernity beside his fearless childhood friend.',
      targetPerspective:
        'Welcomes Harry back into wild, unrepentant camaraderie with rifle, laughter, and rebellion.',
    },
    'harry---mozart': {
      label: 'Accused Idealist & Cosmic Judge',
      type: 'friendship',
      description:
        'Harry’s lifelong idol Mozart materializes inside the Magic Theatre not on a marble pedestal but turning knobs on a crackling wireless—mocking Harry’s pompous melodrama and sentencing him to live and learn to laugh.',
      sourcePerspective:
        'Horrified at first by Mozart’s irreverent static, Harry gradually hears eternal music shining unbroken beneath human noise.',
      targetPerspective:
        'Scolds and absolves Harry with ice-clear compassion—insisting he stop posturing over suffering and join the divine game.',
    },
    'mozart---pablo': {
      label: 'Master Adepts of Eternal Play',
      type: 'friendship',
      description:
        'In the closing vision of the Magic Theatre, jazz musician Pablo effortlessly transforms into grinning Mozart, revealing modern street rhythm and high baroque genius as twin masks of the same timeless humour.',
      sourcePerspective:
        'Wears contemporary jazz and eternal form with equal ease alongside his earthly avatar Pablo.',
      targetPerspective:
        'Steps seamlessly into Mozart’s luminous shape, proving all genuine music belongs to one playful eternity.',
    },
  },
};

const TITLE_TO_NOVEL_ID: Record<string, string> = {
  'the great gatsby': 'great-gatsby',
  'parable of the sower': 'parable-of-the-sower',
  candide: 'candide',
  'the republic': 'the-republic',
  'a tale of two cities': 'a-tale-of-two-cities',
  'the castle': 'the-castle',
  ecclesiastes: 'ecclesiastes',
  'the idiot': 'the-idiot',
  resurrection: 'resurrection',
  'what is art?': 'what-is-art',
  siddhartha: 'siddhartha',
  steppenwolf: 'steppenwolf',
};

function resolveCanonicalDict(
  novelId?: string,
  novelTitle?: string,
): Record<string, CanonicalRelationshipEntry> {
  if (novelId && CANONICAL_RELATIONSHIPS_BY_NOVEL[novelId]) {
    return CANONICAL_RELATIONSHIPS_BY_NOVEL[novelId];
  }
  if (novelTitle) {
    const mapped = TITLE_TO_NOVEL_ID[novelTitle.trim().toLowerCase()];
    if (mapped && CANONICAL_RELATIONSHIPS_BY_NOVEL[mapped]) {
      return CANONICAL_RELATIONSHIPS_BY_NOVEL[mapped];
    }
  }
  return {};
}

function normalizeForMatch(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’‘]/g, "'");
}

const HONORIFIC_RE =
  /\b(Mr|Mrs|Ms|Dr|St|Jr|Sr|Prof|Rev|Gen|Col|Capt|Lt|Mme|Mlle|M|vs)\./gi;
const INITIAL_RE = /\b([A-Z])\./g;

function splitIntoSentences(text: string): string[] {
  const masked = text
    .replace(HONORIFIC_RE, '$1\u0000')
    .replace(INITIAL_RE, '$1\u0000');
  return masked
    .split(/;|\.(?=["”'’]?(?:\s|$))/)
    .map(s => s.replace(/\u0000/g, '.').replace(/^[,\s]+|[.\s]+$/g, '').trim())
    .filter(Boolean);
}

const GENERIC_SINGLE_WORDS = new Set([
  'the', 'of', 'and', 'in', 'to', 'at', 'by', 'on', 'for', 'with', 'from',
  'mr', 'mrs', 'miss', 'ms', 'dr', 'doctor', 'st', 'saint', 'sir', 'lady', 'lord',
  'madame', 'monsieur', 'mademoiselle', 'monseigneur', 'master', 'mistress',
  'count', 'countess', 'prince', 'princess', 'king', 'queen', 'emperor', 'empress',
  'duke', 'duchess', 'marquis', 'baron', 'baroness', 'earl', 'viscount',
  'general', 'colonel', 'major', 'captain', 'lieutenant', 'sergeant', 'admiral', 'corporal',
  'father', 'mother', 'brother', 'sister', 'uncle', 'aunt', 'cousin', 'son', 'daughter',
  'husband', 'wife', 'widow', 'bride', 'bridegroom', 'stepmother', 'stepsister', 'stepdaughter',
  'old', 'young', 'little', 'poor', 'rich', 'eldest', 'youngest', 'chief', 'great', 'higher',
  'first', 'second', 'third', 'fourth', 'fifth', 'seventh', 'twelfth', 'thirteenth',
  'white', 'black', 'red', 'green', 'blue', 'golden', 'iron', 'wooden', 'lazy', 'wise',
  'servant', 'servants', 'maid', 'maids', 'man', 'men', 'woman', 'women', 'boy', 'boys', 'girl', 'girls',
  'child', 'children', 'baby', 'infant',
  'family', 'sons', 'daughters', 'brothers', 'sisters', 'kids', 'doves', 'people', 'peasants',
  'attendant', 'messenger', 'messengers', 'steward', 'guard', 'guards', 'soldier', 'soldiers',
  'shepherd', 'peasant', 'merchant', 'miller', 'tailor', 'huntsman', 'fisherman', 'horseman',
  'witch', 'fairy', 'giant', 'dwarf', 'ghost', 'angel', 'stranger', 'traveler', 'friend', 'elder',
  'wolf', 'fox', 'lion', 'mouse', 'frog', 'crow', 'hare', 'bear', 'ass', 'dog', 'cat', 'oak',
  'reed', 'goose', 'swallow', 'doe', 'pot', 'crab', 'ant', 'bee', 'cock', 'hen', 'dove', 'raven',
  'cook', 'nurse', 'priest', 'chaplain', 'judge', 'lawyer', 'physician', 'painter', 'student',
  'narrator', 'chronicler', 'speaker', 'chorus', 'voice',
]);

const HONORIFIC_PREFIXES = new Set([
  'mr', 'mr.', 'mrs', 'mrs.', 'miss', 'ms', 'ms.', 'dr', 'dr.', 'doctor',
  'sir', 'lady', 'lord', 'madame', 'monsieur', 'prince', 'princess',
  'king', 'queen', 'count', 'countess', 'general', 'captain', 'admiral',
  'colonel', 'major', 'lieutenant', 'reverend', 'father', 'mother', 'aunt', 'uncle', 'emperor',
]);

interface AliasPattern {
  charId: string;
  phrase: string;
  normPhrase: string;
  regex: RegExp;
  tier: 1 | 2;
  caseSensitive: boolean;
  relationshipsOnly: boolean;
}

function buildBoundaryRegex(normPhrase: string, caseSensitive: boolean): RegExp {
  const escaped = normPhrase
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    .replace(/\s+/g, '\\s+');
  const startsWord = /^[\p{L}\p{N}]/u.test(normPhrase);
  const endsWord = /[\p{L}\p{N}]$/u.test(normPhrase);
  const left = startsWord ? '(?<![\\p{L}\\p{N}-])' : '';
  const right = endsWord ? '(?![\\p{L}\\p{N}-])' : '';
  return new RegExp(`${left}${escaped}${right}`, caseSensitive ? 'gu' : 'giu');
}

function buildCharacterAliases(chars: Character[]): AliasPattern[] {
  const tokenOwners = new Map<string, string[]>();
  for (const c of chars) {
    const clean = normalizeForMatch(c.name).replace(/[()“”"/]/g, ' ');
    const toks = new Set(
      clean
        .split(/\s+/)
        .map(t => t.replace(/\.$/, '').toLowerCase())
        .filter(Boolean),
    );
    for (const t of toks) {
      if (!tokenOwners.has(t)) tokenOwners.set(t, []);
      tokenOwners.get(t)!.push(c.id);
    }
  }

  const rawAliases: Array<{
    charId: string;
    phrase: string;
    tier: 1 | 2;
    caseSensitive: boolean;
    relationshipsOnly: boolean;
  }> = [];

  for (const c of chars) {
    const baseName = c.name.trim();
    const variants = new Set<string>([baseName]);
    if (baseName.includes('/')) {
      baseName
        .split('/')
        .map(s => s.trim())
        .filter(Boolean)
        .forEach(v => variants.add(v));
    }
    const parenMatch = baseName.match(/^(.+?)\s*\((.+?)\)$/);
    if (parenMatch) {
      variants.add(parenMatch[1].trim());
      variants.add(parenMatch[2].trim());
    }

    for (const v of variants) {
      const strippedThe = v.replace(/^The\s+/i, '').trim();
      const lowerFull = normalizeForMatch(v).replace(/\.$/, '').toLowerCase();
      const lowerNoThe = normalizeForMatch(strippedThe).replace(/\.$/, '').toLowerCase();
      const isGenericRole =
        GENERIC_SINGLE_WORDS.has(lowerFull) || GENERIC_SINGLE_WORDS.has(lowerNoThe);

      rawAliases.push({
        charId: c.id,
        phrase: v,
        tier: 1,
        caseSensitive: isGenericRole || v.length <= 3,
        relationshipsOnly: isGenericRole,
      });

      if (strippedThe !== v && strippedThe.length >= 3) {
        const ownersOfStripped = tokenOwners.get(lowerNoThe) || [];
        if (
          ownersOfStripped.length <= 1 ||
          normalizeForMatch(c.id).toLowerCase() === lowerNoThe
        ) {
          rawAliases.push({
            charId: c.id,
            phrase: strippedThe,
            tier: 1,
            caseSensitive: true,
            relationshipsOnly: isGenericRole,
          });
          if (
            isGenericRole &&
            ownersOfStripped.length <= 1 &&
            !strippedThe.endsWith('s')
          ) {
            rawAliases.push({
              charId: c.id,
              phrase: `${strippedThe}s`,
              tier: 2,
              caseSensitive: true,
              relationshipsOnly: true,
            });
          }
        }
      }
    }

    const words = baseName.replace(/[()“”"]/g, '').split(/\s+/).filter(Boolean);
    if (words.length >= 3 && HONORIFIC_PREFIXES.has(words[0].toLowerCase())) {
      rawAliases.push({
        charId: c.id,
        phrase: `${words[0]} ${words[words.length - 1]}`,
        tier: 1,
        caseSensitive: false,
        relationshipsOnly: false,
      });
      if (words[0].toLowerCase() === 'doctor') {
        rawAliases.push({
          charId: c.id,
          phrase: `Dr. ${words[words.length - 1]}`,
          tier: 1,
          caseSensitive: false,
          relationshipsOnly: false,
        });
      }
      if (
        [
          'prince', 'princess', 'king', 'queen', 'general', 'captain',
          'count', 'countess', 'lord', 'lady', 'aunt', 'uncle',
        ].includes(words[0].toLowerCase())
      ) {
        rawAliases.push({
          charId: c.id,
          phrase: `${words[0]} ${words[1]}`,
          tier: 1,
          caseSensitive: false,
          relationshipsOnly: false,
        });
      }
    }

    const idNorm = c.id.toLowerCase();
    if (idNorm === 'samwise') {
      rawAliases.push({
        charId: c.id,
        phrase: 'Sam',
        tier: 1,
        caseSensitive: true,
        relationshipsOnly: false,
      });
    }
    if (idNorm === 'lazydaughter') {
      rawAliases.push({
        charId: c.id,
        phrase: 'Lazy Daughter',
        tier: 1,
        caseSensitive: false,
        relationshipsOnly: false,
      });
    }
    if (/^(mr|mrs|ms|dr|miss)[_-][a-z]+$/i.test(c.id)) {
      const [h, rest] = c.id.split(/[_-]/);
      const dot = /^miss$/i.test(h) ? '' : '.';
      rawAliases.push({
        charId: c.id,
        phrase: `${h[0].toUpperCase()}${h.slice(1).toLowerCase()}${dot} ${rest[0].toUpperCase()}${rest.slice(1)}`,
        tier: 1,
        caseSensitive: false,
        relationshipsOnly: false,
      });
    } else if (/^[a-z]{4,}$/i.test(c.id) && !GENERIC_SINGLE_WORDS.has(idNorm)) {
      rawAliases.push({
        charId: c.id,
        phrase: `${c.id[0].toUpperCase()}${c.id.slice(1)}`,
        tier: 2,
        caseSensitive: true,
        relationshipsOnly: false,
      });
    }

    const preEpithet = baseName.replace(/\s+the\s+[A-Z][\w-]+$/i, '');
    const nameTokens = preEpithet.replace(/[()“”"/]/g, ' ').split(/\s+/).filter(Boolean);
    for (const tok of nameTokens) {
      const cleanTok = tok.replace(/\.$/, '');
      const normTok = normalizeForMatch(cleanTok).toLowerCase();
      if (
        normTok.length < 3 ||
        GENERIC_SINGLE_WORDS.has(normTok) ||
        HONORIFIC_PREFIXES.has(normTok)
      ) {
        continue;
      }
      const owners = tokenOwners.get(normTok) || [];
      if (owners.length === 1 || normalizeForMatch(c.id).toLowerCase() === normTok) {
        rawAliases.push({
          charId: c.id,
          phrase: cleanTok,
          tier: 2,
          caseSensitive: true,
          relationshipsOnly: false,
        });
      }
    }
  }

  const phraseOwners = new Map<string, Set<string>>();
  for (const a of rawAliases) {
    const key = `${a.tier}::${normalizeForMatch(a.phrase).toLowerCase()}`;
    if (!phraseOwners.has(key)) phraseOwners.set(key, new Set());
    phraseOwners.get(key)!.add(a.charId);
  }

  const finalAliases: AliasPattern[] = [];
  const seenPerChar = new Set<string>();
  for (const a of rawAliases) {
    const normPhrase = normalizeForMatch(a.phrase);
    const key = `${a.tier}::${normPhrase.toLowerCase()}`;
    if ((phraseOwners.get(key)?.size || 0) > 1) continue;
    const charKey = `${a.charId}::${normPhrase.toLowerCase()}::${a.caseSensitive}`;
    if (seenPerChar.has(charKey)) continue;
    seenPerChar.add(charKey);
    finalAliases.push({
      ...a,
      normPhrase,
      regex: buildBoundaryRegex(normPhrase, a.caseSensitive),
    });
  }

  finalAliases.sort((a, b) => {
    if (b.normPhrase.length !== a.normPhrase.length) {
      return b.normPhrase.length - a.normPhrase.length;
    }
    return a.tier - b.tier;
  });
  return finalAliases;
}

const RELATIONAL_KEYWORD_RE =
  /\b(husband|wife|married|marries|spouses|bride|groom|betrothed|fianc[eé]+|engaged|lover|loves|beloved|romance|suitor|pursuer|admirer|mistress|elopes|courts|courted|father|mother|son|daughter|brother|sister|sibling|twin|cousin|uncle|aunt|nephew|niece|grandfather|grandmother|grandson|granddaughter|stepmother|stepsister|stepdaughter|in-law|heir|adoptive|foster|ancestor|descendant|rival|enemy|adversary|antagonist|opponent|foil|nemesis|rejects|rejected|deceives|dupes|outwits|betrays|betrayer|kills|slays|slain|murders|murderer|assassin|hunts|hunted|thwarts|thwarted|opposes|foils|hates|hating|despises|entrapped|tortured|arrests|accuser|tormentor|prey|captor|prisoner|friend|ally|companion|comrade|confidant|confidante|protector|defender|rescuer|rescued|healer|mentor|tutor|teacher|pupil|student|disciple|counselor|advisor|interlocutor|partner|colleague|neighbor|host|hostess|guest|patron|patroness|master|servant|valet|steward|guardian|messenger|agent|lieutenant|employs|employer|guide|guided|spares|freed|tests|confesses|shares|converses|interacts|bows|watches)\b/i;

/**
 * Isolates the specific sub-clause describing `matchSpan` when a sentence chains
 * distinct actions/roles for different characters (e.g., "Rejects Mr. Collins,
 * sees through Mr. Wickham, and marries Fitzwilliam Darcy"), while keeping the
 * full sentence when characters share a coordinate list ("Mother of Jane, Elizabeth, and Lydia").
 */
function extractFocusedSubclause(sentence: string, matchSpan: [number, number]): string {
  const [mStart, mEnd] = matchSpan;

  // Split candidate segments around ", " or coordinating conjunctions (" while ", " whereas ", " before ", " and later ", " and eventually ", " and ")
  const splitRegex =
    /,\s+(?:and\s+)?|\s+(?:while|whereas|before|after|though|yet)\s+|\s+and\s+(?:eventually|later|ultimately|secretly|jealously|bitterly|reluctantly|also)?\s*/gi;

  const segments: Array<{ start: number; end: number; text: string }> = [];
  let lastIdx = 0;
  let m: RegExpExecArray | null;
  while ((m = splitRegex.exec(sentence)) !== null) {
    if (m.index > lastIdx) {
      segments.push({
        start: lastIdx,
        end: m.index,
        text: sentence.slice(lastIdx, m.index).trim(),
      });
    }
    lastIdx = m.index + m[0].length;
  }
  if (lastIdx < sentence.length) {
    segments.push({
      start: lastIdx,
      end: sentence.length,
      text: sentence.slice(lastIdx).trim(),
    });
  }

  if (segments.length > 1) {
    const seg = segments.find(s => mStart >= s.start && mEnd <= s.end);
    if (seg && RELATIONAL_KEYWORD_RE.test(seg.text) && seg.text.split(/\s+/).length >= 2) {
      const cleanedSeg = seg.text
        .replace(/^(and|also|later|eventually|ultimately|while|who|is)\s+/i, '')
        .trim();
      if (cleanedSeg) {
        return cleanedSeg.charAt(0).toUpperCase() + cleanedSeg.slice(1);
      }
    }
  }

  const cleaned = sentence
    .replace(/^(and|also|later|while|who|is|a|an)\s+/i, '')
    .trim();
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

interface ExtractedMention {
  fullSentence: string;
  focusedClause: string;
}

function findMentionsInText(
  sourceCharId: string,
  text: string,
  aliases: AliasPattern[],
  isDescription: boolean,
): Map<string, ExtractedMention> {
  const result = new Map<string, ExtractedMention>();
  const sentences = splitIntoSentences(text);

  for (const sentence of sentences) {
    const maskedQuotes = sentence.replace(/“[^”]*”/g, m => ' '.repeat(m.length));
    const normSentence = normalizeForMatch(maskedQuotes);
    if (normSentence.length !== sentence.length) continue;

    const claimed: Array<[number, number]> = [];
    const matchedInSentence = new Map<string, [number, number]>();

    for (const alias of aliases) {
      if (isDescription && alias.relationshipsOnly) continue;
      alias.regex.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = alias.regex.exec(normSentence)) !== null) {
        const start = m.index;
        const end = start + m[0].length;
        if (claimed.some(([cs, ce]) => start < ce && end > cs)) continue;
        claimed.push([start, end]);
        if (alias.charId !== sourceCharId && !matchedInSentence.has(alias.charId)) {
          matchedInSentence.set(alias.charId, [start, end]);
        }
      }
    }

    const cleanedFull = sentence
      .replace(/^(and|also|later|while|who|is|a|an)\s+/i, '')
      .trim();
    const formattedFull = cleanedFull
      ? cleanedFull.charAt(0).toUpperCase() + cleanedFull.slice(1)
      : sentence;

    for (const [targetId, span] of matchedInSentence.entries()) {
      if (!result.has(targetId)) {
        result.set(targetId, {
          fullSentence: formattedFull,
          focusedClause: extractFocusedSubclause(sentence, span),
        });
      }
    }
  }

  return result;
}

export function inferRelationshipType(clauseText: string): ConnectionType {
  const l = clauseText.toLowerCase();

  // Explicit hostility / rejection / deception takes priority over words like "suitor" or "loving Big Brother"
  if (
    /\b(unsuccessful suitor|rejects|rejected by|jealous rival|rival|enemy|adversary|antagonist|opponent|nemesis|foil|foils|murder|murderer|assassin|kills|slays|slain|betrays|betrayer|deceives|dupes|outwits|entrapped|tortured|tormentor|thwarts|thwarted|hates|hating|despises|accuser)\b/.test(
      l,
    )
  ) {
    return 'rivalry';
  }

  if (
    /\b(love|lover|loves|wife|husband|married|marries|spouses|bride|groom|betrothed|fianc[eé]+|engaged|romance|suitor|pursuer|beloved|admirer|mistress|elopes|wins)\b/.test(
      l,
    )
  ) {
    return 'love';
  }

  if (
    /\b(father|mother|son|daughter|brother|sister|sibling|twin|cousin|uncle|aunt|nephew|niece|grandfather|grandmother|grandson|granddaughter|family|kin|kinsman|kinswoman|kinsmen|child|parent|stepdaughter|stepmother|stepsister|stepfather|in-law|adoptive|foster)\b/.test(
      l,
    )
  ) {
    return 'family';
  }

  if (
    /\b(friend|ally|companion|comrade|valet|partner|confidant|confidante|disciple|pupil|student|tutor|mentor|teacher|protector|defender|rescuer|rescued|healer|counselor|advisor|interlocutor|loyal|spares|freed|aided)\b/.test(
      l,
    )
  ) {
    return 'friendship';
  }

  return 'neutral';
}

export function inferConciseLabel(combinedFocusedText: string, type: ConnectionType): string {
  const l = combinedFocusedText.toLowerCase();

  if (/\b(unsuccessful suitor|rejects|rejected by)\b/.test(l)) return 'Rejected Suitor';
  if (/\belopes\b/.test(l)) return 'Elopement & Marriage';
  if (/\b(husband|wife|married|marries|spouses|bride|groom)\b/.test(l)) return 'Husband & Wife';
  if (/\b(betrothed|fianc[eé]+|engaged)\b/.test(l)) return 'Betrothed';
  if (/\b(secret.*lover|illicit|mistress|affair)\b/.test(l)) return 'Secret Lovers';
  if (/\b(unrequited|admirer|pursuer|suitor|courts)\b/.test(l)) return 'Courtship & Pursuit';
  if (/\b(lover|loves|beloved|romance|wins)\b/.test(l)) return 'Romantic Bond';

  if (/\bin-law\b/.test(l)) return 'In-Laws';
  if (/\b(stepmother|stepfather|stepdaughter|stepson|stepsister|stepbrother)\b/.test(l)) {
    return 'Stepfamily';
  }
  if (/\b(adoptive|foster|adopted heir|guardian)\b/.test(l)) return 'Guardian & Ward';
  if (/\b(grandfather|grandmother|grandson|granddaughter|ancestor|descendant)\b/.test(l)) {
    return 'Ancestral Kin';
  }
  if (/\b(father|mother|daughter|son|parent|child)\b/.test(l)) return 'Parent & Child';
  if (/\b(brother|sister|sibling|twin)\b/.test(l)) return 'Siblings';
  if (/\bcousin\b/.test(l)) return 'Cousins';
  if (/\b(uncle|aunt|nephew|niece)\b/.test(l)) return 'Extended Kin';

  if (/\b(murder|murderer|assassin|kills|slays|slain|execution|tortured)\b/.test(l)) {
    return 'Mortal Conflict';
  }
  if (/\b(betrays|betrayer|deceives|dupes|outwits|entrapped)\b/.test(l)) {
    return 'Deception & Betrayal';
  }
  if (/\b(rival|enemy|adversary|antagonist|opponent|nemesis|foil|foils|thwarts|thwarted|hates|hating|despises|accuser)\b/.test(l)) {
    return 'Rivals & Foils';
  }

  if (/\b(mentor|tutor|teacher|pupil|student|disciple|counselor|advisor)\b/.test(l)) {
    return 'Mentor & Counsel';
  }
  if (/\b(rescuer|rescued|protector|defender|spares|freed|healer|dies defending)\b/.test(l)) {
    return 'Protector & Ally';
  }
  if (/\b(interlocutor|dialectic|debates|converses)\b/.test(l)) {
    return 'Dialogue Partners';
  }
  if (/\b(friend|companion|comrade|confidant|confidante|ally|partner|loyal)\b/.test(l)) {
    return 'Friends & Allies';
  }

  if (/\b(master|servant|valet|steward|maid|housekeeper|employer|patron|patroness|agent)\b/.test(l)) {
    return 'Patron & Service';
  }
  if (/\b(neighbor|host|hostess|guest|colleague)\b/.test(l)) {
    return 'Social Circle';
  }
  if (/\b(messenger|tidings|herald)\b/.test(l)) {
    return 'Messenger & Envoy';
  }
  if (/\bshares key scenes\b/.test(l)) {
    return 'Scene Companions';
  }

  switch (type) {
    case 'love':
      return 'Romantic Bond';
    case 'family':
      return 'Family Bond';
    case 'rivalry':
      return 'Conflict & Tension';
    case 'friendship':
      return 'Allies & Friends';
    default:
      return 'Story Connection';
  }
}

const ACTIVE_VERB_START_RE =
  /^(marries|loves|saves|rescues|guides|mentors|teaches|serves|betrays|opposes|kills|slays|murders|hunts|outwits|deceives|dupes|spares|frees|tests|counsels|advises|hosts|buries|confronts|challenges|defends|protects|aids|supports|admires|worships|fears|resents|despises|hates|manipulates|exploits|employs|courts|pursues|rejects|abandons|releases|awakens|introduces|accompanies|converses|interacts|shares|debates|questions|warns|blesses|comforts|shelters|hires|tricks|captivates|inspires|redeems|thwarts|rules|commands|leads|follows|foils|rents|carries|reports|negotiates|bows|watches|wakes|sustains|appears|presides|resembles|dies|both\s+despises)\b/i;

const PARTICIPLE_OR_ADJ_START_RE =
  /^(beloved|loved|guided|taught|mentored|raised|shaped|introduced|befriended|rescued|saved|protected|guarded|aided|served|thwarted|hunted|deceived|duped|outwitted|spared|slain|killed|betrayed|feared|engaged|married|betrothed|sworn|connected|bound|allied|estranged|consoled|captured|summoned|tested|chided|warmed|petitioned|entrapped|tempted|envied|rebuked|robbed|associated|cautious|loyal|faithful|grateful|devoted\s+to|hostile\s+to|bitterly)\b/i;

const DEFINITE_ROLE_START_RE =
  /^(husband|wife|father|mother|son|daughter|eldest|youngest|older|younger|elder|chief|supreme|sole|first|second|third|adoptive|foster|former\s+master|head)\b/i;

function lowerFirstIfCommonWord(clause: string, knownProperWords: Set<string>): string {
  const trimmed = clause.trim();
  if (!trimmed) return trimmed;
  const firstWordMatch = trimmed.match(/^([\p{L}'’-]+)/u);
  if (!firstWordMatch) return trimmed;
  const firstWord = firstWordMatch[1];
  const normFirst = normalizeForMatch(firstWord).replace(/\.$/, '').toLowerCase();
  if (
    knownProperWords.has(normFirst) ||
    /^(mr|mrs|ms|dr|st|lord|lady|king|queen|prince|princess|sir|madame|monsieur|saint)$/i.test(
      firstWord,
    )
  ) {
    return trimmed;
  }
  return trimmed.charAt(0).toLowerCase() + trimmed.slice(1);
}

function buildClauseSentence(
  subjectName: string,
  rawClause: string,
  knownProperWords: Set<string>,
): string {
  const clause = rawClause.replace(/[.;,\s]+$/, '').trim();
  if (!clause) return '';

  // If the clause already starts with the subject's name, return as a complete sentence
  if (
    normalizeForMatch(clause)
      .toLowerCase()
      .startsWith(normalizeForMatch(subjectName).toLowerCase())
  ) {
    return `${clause}.`;
  }

  const lowered = lowerFirstIfCommonWord(clause, knownProperWords);

  if (ACTIVE_VERB_START_RE.test(clause)) {
    return `${subjectName} ${lowered}.`;
  }

  if (PARTICIPLE_OR_ADJ_START_RE.test(clause)) {
    return `${subjectName} is ${lowered}.`;
  }

  if (/^(the|a|an|one|his|her|their)\s+/i.test(clause)) {
    return `${subjectName} is ${lowered}.`;
  }

  if (DEFINITE_ROLE_START_RE.test(clause)) {
    return `${subjectName} is the ${lowered}.`;
  }

  const startsVowel = /^[aeiou]/i.test(lowered);
  return `${subjectName} is ${startsVowel ? 'an' : 'a'} ${lowered}.`;
}

function synthesizeRelationshipDescription(
  firstChar: Character,
  secondChar: Character,
  firstMention: ExtractedMention | undefined,
  secondMention: ExtractedMention | undefined,
  novelTitle: string,
  knownProperWords: Set<string>,
): string {
  const s1 = firstMention
    ? buildClauseSentence(firstChar.name, firstMention.focusedClause, knownProperWords)
    : '';
  const s2 = secondMention
    ? buildClauseSentence(secondChar.name, secondMention.focusedClause, knownProperWords)
    : '';

  if (s1 && s2) {
    return `${s1} Conversely, ${s2} Together, their dynamic shapes key turning points in ${novelTitle}.`;
  }
  if (s1) {
    return `${s1} This bond links ${firstChar.name} and ${secondChar.name} within ${novelTitle}.`;
  }
  if (s2) {
    return `${s2} This bond links ${secondChar.name} and ${firstChar.name} within ${novelTitle}.`;
  }
  return `${firstChar.name} and ${secondChar.name} are connected figures in ${novelTitle}.`;
}

export function buildRelationshipLinks(
  characters: Record<string, Character>,
  novelTitle: string,
  novelId?: string,
): RelationshipLink[] {
  const characterList = Object.values(characters).filter(c => c.id !== 'narrator');
  if (characterList.length < 2) return [];

  const canonicalDict = resolveCanonicalDict(novelId, novelTitle);
  const aliases = buildCharacterAliases(characterList);

  // Collect proper name tokens across cast so we never lowercase proper names at clause start
  const knownProperWords = new Set<string>();
  for (const c of characterList) {
    const words = normalizeForMatch(c.name)
      .replace(/[()“”"/]/g, ' ')
      .split(/\s+/)
      .map(w => w.replace(/\.$/, '').toLowerCase())
      .filter(w => w.length >= 2 && !GENERIC_SINGLE_WORDS.has(w));
    words.forEach(w => knownProperWords.add(w));
  }
  if (novelTitle) {
    normalizeForMatch(novelTitle)
      .split(/\s+/)
      .map(w => w.replace(/[^a-z0-9]/gi, '').toLowerCase())
      .filter(w => w.length >= 3 && !GENERIC_SINGLE_WORDS.has(w))
      .forEach(w => knownProperWords.add(w));
  }

  const mentionsByChar = new Map<string, Map<string, ExtractedMention>>();
  for (const c of characterList) {
    const relMentions = findMentionsInText(c.id, c.relationships || '', aliases, false);
    const descMentions = findMentionsInText(c.id, c.description || '', aliases, true);
    const merged = new Map(relMentions);
    for (const [k, v] of descMentions.entries()) {
      if (!merged.has(k)) merged.set(k, v);
    }
    mentionsByChar.set(c.id, merged);
  }

  const edgeList: RelationshipLink[] = [];
  const addedPairs = new Set<string>();

  for (let i = 0; i < characterList.length; i++) {
    for (let j = i + 1; j < characterList.length; j++) {
      const [firstChar, secondChar] =
        characterList[i].id < characterList[j].id
          ? [characterList[i], characterList[j]]
          : [characterList[j], characterList[i]];

      const pairKey = `${firstChar.id}---${secondChar.id}`;
      if (addedPairs.has(pairKey)) continue;

      const canonical = canonicalDict[pairKey];
      if (canonical) {
        addedPairs.add(pairKey);
        edgeList.push({
          id: pairKey,
          source: firstChar.id,
          target: secondChar.id,
          label: canonical.label,
          type: canonical.type,
          description: canonical.description,
          sourcePerspective: canonical.sourcePerspective,
          targetPerspective: canonical.targetPerspective,
          isCanonical: true,
        });
        continue;
      }

      const firstMention = mentionsByChar.get(firstChar.id)?.get(secondChar.id);
      const secondMention = mentionsByChar.get(secondChar.id)?.get(firstChar.id);

      if (firstMention || secondMention) {
        addedPairs.add(pairKey);
        const combinedFocused = `${firstMention?.focusedClause || ''} ; ${secondMention?.focusedClause || ''}`;
        const inferredType = inferRelationshipType(combinedFocused);
        const label = inferConciseLabel(combinedFocused, inferredType);
        const description = synthesizeRelationshipDescription(
          firstChar,
          secondChar,
          firstMention,
          secondMention,
          novelTitle || 'this work',
          knownProperWords,
        );

        edgeList.push({
          id: pairKey,
          source: firstChar.id,
          target: secondChar.id,
          label,
          type: inferredType,
          description,
          sourcePerspective: firstMention?.fullSentence,
          targetPerspective: secondMention?.fullSentence,
          isCanonical: false,
        });
      }
    }
  }

  return edgeList;
}

export function getCharacterInitials(name: string): string {
  const cleaned = name.replace(/[()“”"']/g, '').trim();
  if (!cleaned) return 'CH';

  // Strip leading article ("The Wolf" -> "Wolf", "The Tightrope Walker" -> "Tightrope Walker")
  const withoutArticle = cleaned.replace(/^(?:The|A|An)\s+/i, '').trim() || cleaned;
  const words = withoutArticle.split(/\s+/).filter(Boolean);

  if (words.length === 0) return 'CH';
  if (words.length === 1) {
    return words[0].replace(/\.$/, '').slice(0, 2).toUpperCase();
  }

  // Distinguish "Mr. Bennet" vs "Mrs. Bennet" vs "Mary Bennet"
  if (words.length === 2) {
    const firstLower = words[0].toLowerCase();
    const lastInit = words[1][0]?.toUpperCase() || '';
    if (firstLower === 'mrs.' || firstLower === 'mrs') return `Ms${lastInit}`;
    if (firstLower === 'mr.' || firstLower === 'mr') return `Mr${lastInit}`;
    if (firstLower === 'dr.' || firstLower === 'dr' || firstLower === 'doctor') {
      return `Dr${lastInit}`;
    }
  }

  // If 3+ words starting with honorific ("Doctor Alexandre Manette"), use Given + Surname initials ("AM")
  if (words.length >= 3 && HONORIFIC_PREFIXES.has(words[0].toLowerCase())) {
    return `${words[1][0]}${words[words.length - 1][0]}`.toUpperCase();
  }

  return `${words[0][0]}${words[words.length - 1][0]}`.toUpperCase();
}
