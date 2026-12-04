// The 24 discoveries hidden in every Ember Reach sector: their names, rarity, survey value,
// where they are found (an orbital scan or a rover site on the surface) and what each one
// changes about the next move. Rarer finds sit further from Beacon Hollow. The wonders that pay
// only in survey data carry a lead instead (effect.lead): a bearing to the next unread wonder.

export const RARITY = {
  common: { label: 'COMMON', color: '#c9c2a8', wonder: false, rank: 0 },
  uncommon: { label: 'UNCOMMON', color: '#7fe0a8', wonder: false, rank: 1 },
  rare: { label: 'RARE', color: '#72c4ff', wonder: true, rank: 2 },
  legendary: { label: 'LEGENDARY', color: '#ffb84d', wonder: true, rank: 3 },
};

// host: the kind of body that carries it. tier: 0 near home .. 3 beyond the Veil.
// effect keys: fuel, hull, maxFuel, scanRange, reveal (bodies charted), unlockVeil, days.
export const DISCOVERIES = [
  { id: 'comet-ice', name: 'Water-Ice Comet Core', rarity: 'common', host: 'comet', tier: 0, where: 'orbit', value: 20,
    effect: { fuel: 30 }, effectText: 'FUEL CACHE +30 fuel: range ring grows', note: 'A dirty snowball shedding a bright tail. The LARK skims its ice into the tanks.' },
  { id: 'ore-tug', name: 'Abandoned Ore Tug', rarity: 'common', host: 'derelict', tier: 0, where: 'orbit', value: 25,
    effect: { hull: 20 }, effectText: 'SALVAGE +20 hull plating', note: 'Its crew left the lights on. Its armour plates fit the LARK.' },
  { id: 'methane-seas', name: 'Frozen Methane Seas', rarity: 'common', host: 'ice', tier: 0, where: 'orbit', value: 35,
    effect: {}, effectText: 'Survey data +35 credits', note: 'Black lakes under a white crust, glinting in a weak sun.' },
  { id: 'storm-belts', name: 'Banded Storm Belts', rarity: 'common', host: 'gas', tier: 0, where: 'orbit', value: 30,
    effect: {}, effectText: 'Survey data +30 credits', note: 'Storms the size of worlds, combed into stripes by the spin.' },
  { id: 'dust-plains', name: 'Iron-Red Dust Plains', rarity: 'common', host: 'rocky', tier: 0, where: 'surface', value: 40,
    effect: { fuel: 10 }, effectText: 'Rover cracks oxidiser: +10 fuel', note: 'Rust dunes that sing when the rover crosses them.' },
  { id: 'fossil-riverbeds', name: 'Fossil Riverbeds', rarity: 'common', host: 'rocky', tier: 1, where: 'surface', value: 45,
    effect: {}, effectText: 'Survey data +45 credits', note: 'Dry channels that once carried water, braided like rope.' },
  { id: 'tidal-springs', name: 'Tidal Hot Springs', rarity: 'common', host: 'ocean', tier: 1, where: 'surface', value: 45,
    effect: { fuel: 15 }, effectText: 'Rover taps steam: +15 fuel', note: 'Geysers keep time with the moon overhead.' },

  { id: 'survey-buoy', name: 'Lost Survey Buoy', rarity: 'uncommon', host: 'buoy', tier: 1, where: 'orbit', value: 50,
    effect: { reveal: 5 }, effectText: 'MAP FRAGMENT: 5 hidden bodies charted', note: 'A buoy from an older expedition, still broadcasting its chart.' },
  { id: 'skimming-lane', name: 'Hydrogen Skimming Lane', rarity: 'uncommon', host: 'gas', tier: 1, where: 'orbit', value: 45,
    effect: { fuel: 40 }, effectText: 'FUEL SKIM +40 fuel: range ring grows', note: 'A calm band in the upper cloud deck, rich and thin enough to scoop.' },
  { id: 'glass-rain', name: 'Glass Rain Storms', rarity: 'uncommon', host: 'hot', tier: 1, where: 'orbit', value: 65,
    effect: {}, effectText: 'Survey data +65 credits', note: 'Silicate clouds that rain molten glass sideways.' },
  { id: 'ring-shards', name: 'Singing Ring Shards', rarity: 'uncommon', host: 'gas', tier: 1, where: 'orbit', value: 70,
    effect: { scanRange: 60 }, effectText: 'Resonance tunes the scanner: +60 scan range', note: 'Ring ice that rings like a bell in the radio band.' },
  { id: 'kelp-shallows', name: 'Kelp-Forest Shallows', rarity: 'uncommon', host: 'ocean', tier: 1, where: 'surface', value: 85,
    effect: {}, effectText: 'LIFE: survey data +85 credits', note: 'Living forests sway in a warm, shallow sea. First life on the chart.' },
  { id: 'basalt-spires', name: 'Basalt Spire Fields', rarity: 'uncommon', host: 'rocky', tier: 2, where: 'surface', value: 60,
    effect: { hull: 10 }, effectText: 'Rover hauls basalt: +10 hull', note: 'Hexagonal columns taller than towers.' },
  { id: 'time-eddy', name: 'Slow-Time Eddy', rarity: 'uncommon', host: 'eddy', tier: 1, where: 'orbit', value: 55,
    effect: { days: -2 }, effectText: 'TIME SLIP: the clock runs back 2 days', note: 'Inside the eddy the chronometer runs slow. Two days come back.' },

  { id: 'veil-lens', name: 'Veil Lens Relic', rarity: 'rare', host: 'spindle', tier: 2, where: 'orbit', value: 120,
    effect: { unlockVeil: true }, effectText: 'UNLOCKS THE VEIL: safe passage to the Outer Reach', note: 'A crystal spindle that bends the nebula light. With it the Veil parts.' },
  { id: 'crystal-caverns', name: 'Crystal Lattice Caverns', rarity: 'rare', host: 'rocky', tier: 2, where: 'surface', value: 130,
    effect: { scanRange: 90 }, effectText: 'Lattice optics: +90 scan range', note: 'Caverns of clear crystal that focus starlight into beams.' },
  { id: 'ark-patience', name: "Derelict Ark 'Patience'", rarity: 'rare', host: 'derelict', tier: 2, where: 'orbit', value: 140,
    effect: { hull: 30, reveal: 6 }, effectText: 'SALVAGE +30 hull, ark logs chart 6 bodies', note: 'A seed ark that never arrived. Its logs still hold a map.' },
  { id: 'glow-ocean', name: 'Bioluminescent Ocean', rarity: 'rare', host: 'ocean', tier: 2, where: 'orbit', value: 150,
    effect: { lead: true }, effectText: 'LIFE: +150 credits and a lead to a wonder', note: 'The night side glows blue where the tides stir it.' },
  { id: 'auroral-crown', name: 'Auroral Crown', rarity: 'rare', host: 'ice', tier: 2, where: 'orbit', value: 125,
    effect: { lead: true }, effectText: '+125 credits and a lead to a wonder', note: 'Green and violet curtains ring both poles at once.' },
  { id: 'ember-rogue', name: 'Wandering Ember World', rarity: 'rare', host: 'rogue', tier: 2, where: 'orbit', value: 145,
    effect: { lead: true }, effectText: '+145 credits and a lead to a wonder', note: 'A sunless world, still warm from within, drifting between stars.' },

  { id: 'lantern-pulsar', name: 'The Lantern Pulsar', rarity: 'legendary', host: 'pulsar', tier: 3, where: 'orbit', value: 300,
    effect: { lead: true }, effectText: 'WONDER: its beams sweep across the next one', note: 'Twin beams sweep the Reach thirty times a second. A lighthouse with no keeper.' },
  { id: 'sleeping-engine', name: 'The Sleeping Engine', rarity: 'legendary', host: 'engine', tier: 3, where: 'orbit', value: 260,
    effect: { maxFuel: 40, fuel: 60 }, effectText: 'TANK +40 capacity and +60 fuel', note: 'A drive the size of a moon, idling. It fills the LARK without being asked.' },
  { id: 'first-orrery', name: 'Orrery of the First Cartographers', rarity: 'legendary', host: 'orrery', tier: 3, where: 'orbit', value: 320,
    effect: { reveal: 99 }, effectText: 'THE WHOLE REACH CHARTED', note: 'Brass-bright rings that model every orbit in the Reach.' },
  { id: 'diamond-rain', name: 'Diamond-Rain Giant', rarity: 'legendary', host: 'gas', tier: 3, where: 'orbit', value: 280,
    effect: { lead: true }, effectText: 'WONDER: +280 credits and a lead to the next', note: 'Carbon storms crush soot into diamonds that fall for days.' },
];

export const DISCOVERY_COUNT = DISCOVERIES.length;
export const CONTRACT_WONDERS = 6;

export function discoveryById(id) {
  return DISCOVERIES.find((d) => d.id === id) ?? null;
}

export function isWonder(discovery) {
  return Boolean(discovery && RARITY[discovery.rarity].wonder);
}

/** What a scan says about a body that carries no discovery: the survey still pays a little. */
export const PLAIN_READINGS = {
  star: ['Main-sequence star, stable output', 'Flare-prone red dwarf', 'Hot blue giant, fierce wind', 'Dense white dwarf'],
  rocky: ['Cratered rock, thin air', 'Airless basalt plain', 'Cold iron world'],
  ice: ['Ice shell over a dark sea', 'Nitrogen frost world'],
  gas: ['Pale hydrogen giant', 'Ammonia-cloud giant'],
  ocean: ['Shallow ocean world', 'Cloud-wrapped water world'],
  hot: ['Molten surface, sodium sky', 'Scorched, tidally locked'],
  moon: ['Barren moon, old impacts', 'Tidal-locked icy moon'],
  station: ['Station: fuel and repairs on offer'],
  default: ['Nothing of note'],
};
