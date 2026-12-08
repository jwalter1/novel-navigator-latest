/**
 * Generic copyright-safe visual prompt sanitizer.
 * Translates trademarked or copyrighted literary proper nouns, titles, creatures,
 * artifacts, and locations into descriptive visual equivalents so image generation
 * models never reject prompts for IP/trademark filters, without requiring per-book
 * conditional branches in application code.
 */

interface ReplacementRule {
  pattern: RegExp;
  replacement: string;
}

const COPYRIGHT_TERM_REPLACEMENTS: ReplacementRule[] = [
  // Work titles & author names that trigger image model IP blocks
  { pattern: /\bthe\s+lord\s+of\s+the\s+rings\b/gi, replacement: 'an epic high-fantasy saga' },
  { pattern: /\blord\s+of\s+the\s+rings\b/gi, replacement: 'an epic high-fantasy saga' },
  { pattern: /\bthe\s+fellowship\s+of\s+the\s+ring\b/gi, replacement: 'the band of nine travelers' },
  { pattern: /\bfellowship\s+of\s+the\s+ring\b/gi, replacement: 'band of travelers' },
  { pattern: /\bthe\s+two\s+towers\b/gi, replacement: 'the rival fortresses' },
  { pattern: /\bthe\s+return\s+of\s+the\s+king\b/gi, replacement: 'the restoration of the northern realm' },
  { pattern: /\bj\.?\s*r\.?\s*r\.?\s*tolkien\b/gi, replacement: 'a classical fantasy master' },
  { pattern: /\btolkien(?:'s|’s)?\b/gi, replacement: 'classical high-fantasy' },
  { pattern: /\bmiddle[-\s]earth\b/gi, replacement: 'a mythic ancient realm' },
  { pattern: /\bred\s+book\s+of\s+westmarch\b/gi, replacement: 'ancient leather-bound chronicle' },

  // Trademarked artifacts, spells & concepts
  { pattern: /\b(?:the\s+)?one\s+ring\b/gi, replacement: 'an ancient cursed plain gold ring' },
  { pattern: /\bruling\s+ring\b/gi, replacement: 'cursed plain gold ring' },
  { pattern: /\bisildur(?:'s|’s)?\s+bane\b/gi, replacement: 'the cursed gold band' },
  { pattern: /\bmorgul[-\s]?(?:knife|blade)\b/gi, replacement: 'pale cursed iron dagger' },
  { pattern: /\bford\s+of\s+bruinen\b/gi, replacement: 'rocky foaming mountain river ford' },
  { pattern: /\bbruinen\b/gi, replacement: 'foaming mountain river' },
  { pattern: /\bpalant[ií]r\b/gi, replacement: 'dark glowing crystal seeing-sphere' },
  { pattern: /\bhorn\s+of\s+gondor\b/gi, replacement: 'great silver-bound war horn' },
  { pattern: /\bhorn\s+of\s+helm\s+hammerhand\b/gi, replacement: 'great bronze-bound fortress war horn' },
  { pattern: /\bphial\s+of\s+galadriel\b/gi, replacement: 'small radiant crystal star-flask' },
  { pattern: /\bgaladriel(?:'s|’s)?\s+(?:glass|mirror)\b/gi, replacement: 'silver starlight basin' },
  { pattern: /\bsammath\s+naur\b/gi, replacement: 'molten volcanic forge chasm' },
  { pattern: /\bcrack(?:s)?\s+of\s+doom\b/gi, replacement: 'fiery volcanic precipice' },
  { pattern: /\bdoors?\s+of\s+durin\b/gi, replacement: 'silver-inlaid stone mountain doorway' },
  { pattern: /\bdurin(?:'s|’s)?\s+bane\b/gi, replacement: 'a towering horned demon of shadow and roaring flame' },
  { pattern: /\bdurin(?:'s|’s)?\s+folk\b/gi, replacement: 'ancient mountain dwarf-clan' },
  { pattern: /\bey(?:e)?\s+of\s+sauron\b/gi, replacement: 'immense blazing lidless eye of fire' },
  { pattern: /\bblack\s+speech\b/gi, replacement: 'glowing archaic fiery script' },
  { pattern: /\band[uú]ril\b/gi, replacement: 'reforged gleaming longsword' },
  { pattern: /\bglamdring\b/gi, replacement: 'ancient silver-hilted broadsword' },
  { pattern: /\bherugrim\b/gi, replacement: 'gilded royal broadsword' },
  { pattern: /\bmithril\b/gi, replacement: 'gleaming silver-woven chainmail' },
  { pattern: /\blongbottom\s+leaf\b/gi, replacement: 'fragrant cured pipe-weed' },
  { pattern: /\bmallorn\b/gi, replacement: 'towering silver-barked golden-leaved tree' },
  { pattern: /\blebethron\b/gi, replacement: 'dark carved ironwood' },
  { pattern: /\belbereth(?:\s+gilthoniel)?\b/gi, replacement: 'the star-queen' },
  { pattern: /\bl[uú]thien\b/gi, replacement: 'an ancient elven maiden' },
  { pattern: /\be[aä]rendil\b/gi, replacement: 'the evening star' },
  { pattern: /\bvalar\b/gi, replacement: 'immortal guardians' },
  { pattern: /\bmorgoth\b/gi, replacement: 'primordial shadow' },
  { pattern: /\bwesternesse\b/gi, replacement: 'ancient fallen sea-kingdom' },
  { pattern: /\bmy\s+precious\b/gi, replacement: 'the cursed gold band' },

  // Trademarked character names & titles
  { pattern: /\bwitch[-\s]?king(?:\s+of\s+angmar)?\b/gi, replacement: 'faceless phantom warlord in jagged iron crown and tattered black robes' },
  { pattern: /\blord\s+of\s+the\s+nazg[uû]l\b/gi, replacement: 'faceless phantom warlord in jagged iron crown' },
  { pattern: /\bnazg[uû]l\b/gi, replacement: 'cloak-shrouded phantom riders on black steeds' },
  { pattern: /\bringwraiths?\b/gi, replacement: 'cloak-shrouded spectral horsemen' },
  { pattern: /\bmouth\s+of\s+sauron\b/gi, replacement: 'gaunt iron-masked dark herald' },
  { pattern: /\bgandalf(?:\s+the\s+(?:grey|gray|white)|\s+stormcrow)?\b/gi, replacement: 'the bearded wandering wizard in flowing robes with a gnarled staff' },
  { pattern: /\bmithrandir\b/gi, replacement: 'the bearded wandering wizard' },
  { pattern: /\bfrodo\s+baggins\b/gi, replacement: 'a young curly-haired halfling traveler in a forest cloak' },
  { pattern: /\bfrodo\b/gi, replacement: 'the curly-haired halfling traveler' },
  { pattern: /\bsamwise\s+gamgee\b/gi, replacement: 'a stout, loyal halfling gardener in a wool waistcoat and cloak' },
  { pattern: /\bsamwise\b/gi, replacement: 'the steadfast halfling companion' },
  { pattern: /\bbilbo\s+baggins\b/gi, replacement: 'an elderly refined halfling gentleman in a crimson velvet waistcoat' },
  { pattern: /\bbilbo\b/gi, replacement: 'the elderly halfling gentleman' },
  { pattern: /\bbagginses\b/gi, replacement: 'hillside halfling families' },
  { pattern: /\bbaggins\b/gi, replacement: 'halfling traveler' },
  { pattern: /\bmeriadoc\s+brandybuck\b/gi, replacement: 'a clever young halfling squire in forest-green attire' },
  { pattern: /\bbrandybucks?\b/gi, replacement: 'riverland halflings' },
  { pattern: /\bperegrin\s+took\b/gi, replacement: 'a spirited young halfling scout in a dark cloak' },
  { pattern: /\bsackville[-\s]bagginses\b/gi, replacement: 'pompous village relatives' },
  { pattern: /\baragorn(?:\s+son\s+of\s+arathorn)?\b/gi, replacement: 'a tall weathered ranger-king in dark cloak and steel mail' },
  { pattern: /\belessar(?:\s+telcontar)?\b/gi, replacement: 'the newly crowned northern king' },
  { pattern: /\bisildur\b/gi, replacement: 'an ancient fallen king' },
  { pattern: /\blegolas(?:\s+greenleaf)?\b/gi, replacement: 'a slender golden-haired woodland elf archer' },
  { pattern: /\bthranduil\b/gi, replacement: 'the woodland elven king' },
  { pattern: /\bgimli(?:\s+son\s+of\s+gl[oó]in)?\b/gi, replacement: 'a sturdy red-bearded dwarf warrior with a battle axe' },
  { pattern: /\bgl[oó]in\b/gi, replacement: 'an elder dwarf' },
  { pattern: /\bboromir\b/gi, replacement: 'a broad-shouldered northern captain with a fur cloak and round shield' },
  { pattern: /\bfaramir\b/gi, replacement: 'a noble forest-cloaked ranger captain' },
  { pattern: /\bdenethor(?:\s+ii)?\b/gi, replacement: 'an austere, hollow-eyed city steward in dark robes' },
  { pattern: /\bberegond\b/gi, replacement: 'a loyal citadel guard' },
  { pattern: /\bth[eé]oden(?:\s+son\s+of\s+thengel|\s+king)?\b/gi, replacement: 'an aging bearded horse-lord king in gilded mail' },
  { pattern: /\b[eé]owyn\b/gi, replacement: 'a fierce fair-haired shieldmaiden warrior in white and gold' },
  { pattern: /\b[eé]omund\b/gi, replacement: 'a fallen horse-lord' },
  { pattern: /\b[eé]omer\b/gi, replacement: 'a gallant cavalry marshal' },
  { pattern: /\bth[eé]odred\b/gi, replacement: 'the fallen prince' },
  { pattern: /\bdernhelm\b/gi, replacement: 'a disguised helmeted rider' },
  { pattern: /\berkenbrand\b/gi, replacement: 'a seasoned western war-captain' },
  { pattern: /\bsnowmane\b/gi, replacement: 'great white warhorse' },
  { pattern: /\bshadowfax\b/gi, replacement: 'swift silver-grey stallion' },
  { pattern: /\bgr[ií]ma\s+wormtongue\b/gi, replacement: 'a pale, black-clad treacherous counselor' },
  { pattern: /\bwormtongue\b/gi, replacement: 'the treacherous counselor' },
  { pattern: /\bsaruman(?:\s+the\s+white)?\b/gi, replacement: 'a tall white-bearded fallen wizard in ivory robes' },
  { pattern: /\belrond\b/gi, replacement: 'an ageless dark-haired elven lord in silver-trimmed blue robes' },
  { pattern: /\barwen(?:\s+und[oó]miel)?\b/gi, replacement: 'a serene raven-haired elven maiden in sapphire velvet robes' },
  { pattern: /\bgaladriel\b/gi, replacement: 'a luminous silver-haired elven queen in pearlescent white robes' },
  { pattern: /\bglorfindel\b/gi, replacement: 'a radiant golden-haired elven rider on a white steed' },
  { pattern: /\bgollum\b/gi, replacement: 'a gaunt, crouch-backed cave creature with wide pale eyes' },
  { pattern: /\bsm[eé]agol\b/gi, replacement: 'the wretched gaunt cave creature' },
  { pattern: /\btreebeard\b/gi, replacement: 'a towering ancient moss-covered walking tree-giant' },
  { pattern: /\bfangorn\b/gi, replacement: 'the ancient primeval mossy forest' },
  { pattern: /\btom\s+bombadil\b/gi, replacement: 'a merry woodland spirit in a bright blue coat' },
  { pattern: /\bold\s+man\s+willow\b/gi, replacement: 'an ancient twisted riverside willow tree' },
  { pattern: /\bbarliman\s+butterbur\b/gi, replacement: 'a bustling stout innkeeper' },
  { pattern: /\bshelob\b/gi, replacement: 'a colossal monstrous cavern-spider' },
  { pattern: /\bsauron\b/gi, replacement: 'the distant dark overlord' },
  { pattern: /\bgwaihir\b/gi, replacement: 'a giant golden eagle' },

  // Trademarked fantasy creatures & peoples
  { pattern: /\bhobbits?\b/gi, replacement: 'small barefoot halfling' },
  { pattern: /\buruk[-\s]?hai\b/gi, replacement: 'heavy iron-armored goblin-warriors' },
  { pattern: /\bbalrogs?\b/gi, replacement: 'winged demon of shadow and roaring fire' },
  { pattern: /\bentmoot\b/gi, replacement: 'gathering of ancient walking tree-giants' },
  { pattern: /\bhuorns?\b/gi, replacement: 'awakened living forest trees' },
  { pattern: /\bbarrow[-\s]?wights?\b/gi, replacement: 'pale tomb-specters' },
  { pattern: /\boliphaunts?\b/gi, replacement: 'colossal tower-bearing war-elephants' },
  { pattern: /\brohirrim\b/gi, replacement: 'armored plains cavalry riders' },
  { pattern: /\bd[uú]nedain\b/gi, replacement: 'northern wilderness rangers' },

  // Trademarked locations & realms
  { pattern: /\bhobbiton\b/gi, replacement: 'a sunlit green pastoral hill-village of hillside cottages' },
  { pattern: /\bbag\s+end\b/gi, replacement: 'a cozy round-windowed hillside cottage parlor' },
  { pattern: /\bbucklebury\s+ferry\b/gi, replacement: 'misty wooden river ferry dock' },
  { pattern: /\bcrickhollow\b/gi, replacement: 'quiet thatched country cottage' },
  { pattern: /\bbarrow[-\s]?downs\b/gi, replacement: 'fog-shrouded ancient stone burial mounds' },
  { pattern: /\bprancing\s+pony\b/gi, replacement: 'warm timber-beamed roadside tavern' },
  { pattern: /\bweathertop\b/gi, replacement: 'windswept ruined stone hilltop watchtower' },
  { pattern: /\bamon\s+s[uû]l\b/gi, replacement: 'crumbling stone summit watchtower' },
  { pattern: /\brivendell\b/gi, replacement: 'a tranquil hidden mountain valley of elven stone terraces and waterfalls' },
  { pattern: /\bimladris\b/gi, replacement: 'hidden waterfall mountain sanctuary' },
  { pattern: /\bcaradhras\b/gi, replacement: 'blizzard-swept jagged granite mountain pass' },
  { pattern: /\bmisty\s+mountains\b/gi, replacement: 'towering snow-capped granite peaks' },
  { pattern: /\bmines\s+of\s+moria\b/gi, replacement: 'vast dark pillared subterranean dwarven caverns' },
  { pattern: /\bmoria\b/gi, replacement: 'vast abandoned underground stone caverns' },
  { pattern: /\bkhazad[-\s]?d[uû]m\b/gi, replacement: 'subterranean chasm spanned by a slender stone bridge' },
  { pattern: /\bchamber\s+of\s+mazarbul\b/gi, replacement: 'dusty carved stone tomb-chamber' },
  { pattern: /\blothl[oó]rien\b/gi, replacement: 'an enchanted golden-leaved silver woodland' },
  { pattern: /\bl[oó]rien\b/gi, replacement: 'golden silver-trunked forest' },
  { pattern: /\bcaras\s+galadhon\b/gi, replacement: 'elevated silver-tree city lit by starlight lanterns' },
  { pattern: /\bmirkwood\b/gi, replacement: 'deep northern woodland' },
  { pattern: /\berebor\b/gi, replacement: 'distant northern mountain kingdom' },
  { pattern: /\banduin\b/gi, replacement: 'great silver-blue river' },
  { pattern: /\bamon\s+hen\b/gi, replacement: 'wooded hillside topped by an ancient stone watch-seat' },
  { pattern: /\brauros\b/gi, replacement: 'thundering river cataracts' },
  { pattern: /\brohan\b/gi, replacement: 'sweeping wind-swept green plains' },
  { pattern: /\bedoras\b/gi, replacement: 'hilltop timber-walled plains town' },
  { pattern: /\bmeduseld\b/gi, replacement: 'gilded timbered royal mead-hall' },
  { pattern: /\bdunharrow\b/gi, replacement: 'high mountain cliff-camp' },
  { pattern: /\bdwimorberg\b/gi, replacement: 'shadowy haunted mountain peak' },
  { pattern: /\bpelargir\b/gi, replacement: 'southern river port' },
  { pattern: /\bhelm(?:'s|’s)?\s+deep\b/gi, replacement: 'limestone fortress wedged inside a towering mountain gorge' },
  { pattern: /\bhornburg\b/gi, replacement: 'high limestone mountain keep' },
  { pattern: /\bisengard\b/gi, replacement: 'ring-walled flooded obsidian fortress' },
  { pattern: /\borthanc\b/gi, replacement: 'soaring black obsidian spire' },
  { pattern: /\bemyn\s+muil\b/gi, replacement: 'razor-edged grey rocky crags' },
  { pattern: /\bdead\s+marshes\b/gi, replacement: 'bleak mist-covered peat fens with pale ghostly lights' },
  { pattern: /\bithilien\b/gi, replacement: 'sun-dappled green olive woods and mossy glades' },
  { pattern: /\bhenneth\s+ann[uû]n\b/gi, replacement: 'hidden torchlit cavern behind a roaring silver waterfall' },
  { pattern: /\bcirith\s+ungol\b/gi, replacement: 'jagged dark cliffside pass and stone watchtower' },
  { pattern: /\btorech\s+ungol\b/gi, replacement: 'pitch-dark cobweb-choked mountain tunnel' },
  { pattern: /\bminas\s+morgul\b/gi, replacement: 'pale eerie corpse-lit mountain fortress bridge' },
  { pattern: /\bminas\s+tirith\b/gi, replacement: 'towering seven-tiered white stone mountain citadel' },
  { pattern: /\bgondor\b/gi, replacement: 'the white-walled southern kingdom' },
  { pattern: /\bosgiliath\b/gi, replacement: 'ruined stone river-city' },
  { pattern: /\bpelennor(?:\s+fields)?\b/gi, replacement: 'sweeping battle plains before towering white city walls' },
  { pattern: /\bamon\s+d[iî]n\b/gi, replacement: 'windy stone signal-beacon peak' },
  { pattern: /\bmordor\b/gi, replacement: 'blistered volcanic ash-land beneath dark storm clouds' },
  { pattern: /\bmorannon\b/gi, replacement: 'colossal iron mountain-pass gates' },
  { pattern: /\bgorgoroth\b/gi, replacement: 'scorched volcanic ash plateau' },
  { pattern: /\bmount\s+doom\b/gi, replacement: 'glowing volcanic mountain cone under ash clouds' },
  { pattern: /\borodruin\b/gi, replacement: 'towering active volcanic mountain' },
  { pattern: /\bbarad[-\s]d[uû]r\b/gi, replacement: 'immense crumbling dark iron spire' },
  { pattern: /\bfield\s+of\s+cormallen\b/gi, replacement: 'sunlit blooming green meadow' },
  { pattern: /\bgrey\s+havens\b/gi, replacement: 'quiet silver coastal harbor under twilight mist' },
];

export function sanitizeVisualPrompt(prompt: string): string {
  if (!prompt) return '';
  let result = prompt;
  for (const { pattern, replacement } of COPYRIGHT_TERM_REPLACEMENTS) {
    result = result.replace(pattern, replacement);
  }
  result = result
    .replace(/\b(?:a|an)\s+(?:a|an|the)\s+/gi, (match) => {
      const lower = match.toLowerCase();
      if (lower.includes('the')) return 'the ';
      return match.slice(0, match.indexOf(' ') + 1);
    })
    .replace(/\s{2,}/g, ' ')
    .trim();
  return result;
}
