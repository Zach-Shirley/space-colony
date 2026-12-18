// Game content: buildings, research, terraforming stages, planets, achievements.

export type Res = 'metal' | 'food' | 'oxy' | 'sci';
export type Out = Res | 'tf';
export type Feat = 'none' | 'ore' | 'ice' | 'crater' | 'vent';
export type BId =
  | 'hq' | 'hab' | 'solar' | 'mine' | 'farm' | 'oxy' | 'lab'
  | 'terra' | 'wind' | 'drill' | 'smelter' | 'dome' | 'reactor' | 'inst' | 'arco' | 'port' | 'park';

export interface BDef {
  id: BId;
  name: string;
  icon: string;
  desc: string;
  cost: number; // metal, for the first one; grows with how many you have
  power: number; // + supplies, - draws (per level)
  crew: number; // workers needed (per level)
  housing?: number;
  out?: Partial<Record<Out, number>>; // per second at level 1
  tech?: string; // research needed first
  stage?: number; // terraforming stage needed first
  unique?: boolean;
  feat?: Feat; // tile feature that doubles it
  comfort?: number; // colonists it keeps cheerful (per level)
}

export const BUILDINGS: BDef[] = [
  { id: 'hq', name: 'Lander', icon: '🛰️', desc: 'Your first base. Makes a little of everything, needs no crew.', cost: 0, power: 4, crew: 0, housing: 4, out: { metal: 0.4, food: 0.12, oxy: 0.12, sci: 0.03 }, unique: true },
  { id: 'solar', name: 'Solar Array', icon: '☀️', desc: 'Power for your buildings.', cost: 20, power: 5, crew: 0 },
  { id: 'mine', name: 'Mine', icon: '⛏️', desc: 'Digs metal. Double on an ore tile ◆.', cost: 30, power: -2, crew: 2, out: { metal: 1.2 }, feat: 'ore' },
  { id: 'oxy', name: 'Oxygen Plant', icon: '🫧', desc: 'Splits ice into air. Double on an ice tile ❄.', cost: 35, power: -2, crew: 1, out: { oxy: 0.5 }, feat: 'ice' },
  { id: 'farm', name: 'Hydro Farm', icon: '🌱', desc: 'Grows food under glass.', cost: 35, power: -2, crew: 2, out: { food: 0.5 } },
  { id: 'hab', name: 'Habitat', icon: '🏠', desc: 'Room for 5 more colonists.', cost: 25, power: -1, crew: 0, housing: 5 },
  { id: 'park', name: 'Commons', icon: '⛲', desc: 'A park and canteen. Keeps colonists cheerful as the colony grows.', cost: 50, power: -1, crew: 1, comfort: 12 },
  { id: 'lab', name: 'Research Lab', icon: '🔬', desc: 'Makes science for research.', cost: 80, power: -3, crew: 3, out: { sci: 0.4 } },
  { id: 'terra', name: 'Air Processor', icon: '🏭', desc: 'Pumps gas into the sky. Terraforms the planet.', cost: 400, power: -8, crew: 4, out: { tf: 1 }, tech: 'terra' },
  { id: 'smelter', name: 'Smelter', icon: '🔥', desc: 'Every mine and drill next to it makes 50% more.', cost: 900, power: -5, crew: 2, tech: 'smelter' },
  { id: 'drill', name: 'Deep Drill', icon: '🪛', desc: 'Heavy metal output. Double on ore ◆.', cost: 1500, power: -8, crew: 4, out: { metal: 9 }, tech: 'drill', feat: 'ore' },
  { id: 'wind', name: 'Wind Turbine', icon: '🌀', desc: 'Big power, once the air is thick enough to blow.', cost: 600, power: 18, crew: 0, tech: 'wind', stage: 2 },
  { id: 'dome', name: 'Biodome', icon: '🌳', desc: 'A garden that makes food and air.', cost: 4000, power: -10, crew: 6, out: { food: 4, oxy: 4 }, tech: 'dome', stage: 3, comfort: 20 },
  { id: 'reactor', name: 'Fusion Plant', icon: '⚛️', desc: 'Huge power. Double on a vent ♨.', cost: 8000, power: 90, crew: 3, tech: 'reactor', feat: 'vent' },
  { id: 'inst', name: 'Institute', icon: '🏛️', desc: 'Serious science.', cost: 12000, power: -14, crew: 8, out: { sci: 6 }, tech: 'inst' },
  { id: 'arco', name: 'Arcology', icon: '🏙️', desc: 'A tower for 40 colonists.', cost: 30000, power: -12, crew: 0, housing: 40, tech: 'arco' },
  { id: 'port', name: 'Spaceport', icon: '🚀', desc: 'Builds the colony ship to the next world.', cost: 400000, power: -40, crew: 20, tech: 'port', stage: 6, unique: true },
];
export const B: Record<BId, BDef> = Object.fromEntries(BUILDINGS.map(b => [b.id, b])) as Record<BId, BDef>;

// Research: a shop. Unlocks are bought once; boosts have tiers that get pricier.
export interface Tech {
  id: string;
  name: string;
  desc: string;
  cost: number; // science, first tier
  grow?: number; // cost multiplier per tier (boosts)
  max?: number; // tiers (1 = a one-off unlock)
  needs?: string;
  stage?: number;
}

export const TECHS: Tech[] = [
  { id: 'survey1', name: 'Orbital Survey', desc: 'Opens a wider ring of land (7×7).', cost: 25 },
  { id: 'terra', name: 'Air Processors', desc: 'Unlocks the Air Processor. The planet starts to change.', cost: 35 },
  { id: 'b_metal', name: 'Better Bits', desc: 'Mines, drills and the Lander make +40% metal.', cost: 20, grow: 4.2, max: 12 },
  { id: 'b_food', name: 'Crop Genetics', desc: '+40% food.', cost: 30, grow: 4.2, max: 10 },
  { id: 'b_oxy', name: 'Catalysts', desc: '+40% oxygen.', cost: 30, grow: 4.2, max: 10 },
  { id: 'b_power', name: 'Thin-Film Cells', desc: '+35% power from every source.', cost: 40, grow: 4.2, max: 10 },
  { id: 'b_sci', name: 'Peer Review', desc: '+40% science.', cost: 50, grow: 4.2, max: 12 },
  { id: 'b_tf', name: 'Greenhouse Gases', desc: '+50% terraforming.', cost: 150, grow: 4.5, max: 12, needs: 'terra' },
  { id: 'b_crew', name: 'Automation', desc: 'Buildings need 20% fewer crew.', cost: 200, grow: 5, max: 4 },
  { id: 'b_hab', name: 'Bunk Design', desc: 'Housing +25%.', cost: 120, grow: 4, max: 5 },
  { id: 'smelter', name: 'Smelting', desc: 'Unlocks the Smelter.', cost: 300 },
  { id: 'drill', name: 'Deep Drilling', desc: 'Unlocks the Deep Drill.', cost: 900 },
  { id: 'wind', name: 'Wind Power', desc: 'Unlocks the Wind Turbine (from the Clouds stage).', cost: 700, needs: 'terra' },
  { id: 'survey2', name: 'Deep Survey', desc: 'Opens the whole map (9×9).', cost: 2500, needs: 'survey1' },
  { id: 'dome', name: 'Biodomes', desc: 'Unlocks the Biodome (from the First Rain stage).', cost: 4000, needs: 'terra' },
  { id: 'reactor', name: 'Fusion', desc: 'Unlocks the Fusion Plant.', cost: 12000, needs: 'drill' },
  { id: 'inst', name: 'Institutes', desc: 'Unlocks the Institute.', cost: 25000 },
  { id: 'arco', name: 'Arcologies', desc: 'Unlocks the Arcology.', cost: 60000, needs: 'b_hab' },
  { id: 'port', name: 'Starflight', desc: 'Unlocks the Spaceport (from the Meadows stage).', cost: 400000, needs: 'reactor' },
];
export const T: Record<string, Tech> = Object.fromEntries(TECHS.map(t => [t.id, t]));

export interface Stage { name: string; at: number; perk: string }
// Terraform points needed for each stage (cumulative).
export const STAGES: Stage[] = [
  { name: 'Barren', at: 0, perk: 'Dust and rock. Colonists breathe from tanks.' },
  { name: 'Thin Air', at: 200, perk: 'Colonists use 15% less oxygen.' },
  { name: 'Clouds', at: 3400, perk: 'Wind Turbines can be built. Solar −15% under cloud.' },
  { name: 'First Rain', at: 20000, perk: 'Farms +50%. Biodomes can be built.' },
  { name: 'Lakes', at: 110000, perk: 'Craters fill into lakes: farms, domes and oxygen plants next to a lake make 30% more.' },
  { name: 'Moss', at: 470000, perk: 'Colonists need another 25% less oxygen and arrive 50% faster.' },
  { name: 'Meadows', at: 2000000, perk: 'Food +50%, housing +25%. The Spaceport can be built.' },
  { name: 'Forests', at: 4700000, perk: 'Oxygen +100%. Everything +25%.' },
  { name: 'Living World', at: 16000000, perk: 'Colonists breathe free air. Everything +50%.' },
];

export interface Planet {
  name: string;
  trait: string;
  feats: { ore: number; ice: number; crater: number; vent: number };
  solar: number; // solar multiplier
  oxyUse: number; // oxygen use multiplier
  sci: number; // science multiplier
  tf: number; // terraform multiplier
  foodUse: number; // food eaten per colonist multiplier
  food: number; // farm output multiplier
  storms: number; // how often dust storms come (relative)
  meteors: number; // how often meteors fall (relative)
  lake: number; // stage at which craters fill into lakes
  ground: [number, number, number]; // barren ground colour
  sky: [number, number, number];
}

export const PLANETS: Planet[] = [
  { name: 'Ruddock', trait: 'A rusty world, nothing special. A good place to learn.', feats: { ore: 0.12, ice: 0.1, crater: 0.1, vent: 0.03 }, solar: 1, oxyUse: 1, sci: 1, tf: 1, foodUse: 1, food: 1, storms: 1, meteors: 1, lake: 4, ground: [150, 72, 44], sky: [196, 120, 80] },
  { name: 'Hoarfell', trait: 'Frozen. Ice everywhere, but the sun is weak (solar −30%), crops grow slowly (−20%) and lakes wait for Moss. Few storms.', feats: { ore: 0.08, ice: 0.3, crater: 0.08, vent: 0.04 }, solar: 0.7, oxyUse: 1, sci: 1, tf: 1.2, foodUse: 1, food: 0.8, storms: 0.4, meteors: 1, lake: 5, ground: [150, 165, 185], sky: [150, 170, 200] },
  { name: 'Sabulon', trait: 'Desert. Rich ore and a hot sun (solar +40%), almost no ice, and dust storms all the time.', feats: { ore: 0.25, ice: 0.03, crater: 0.12, vent: 0.03 }, solar: 1.4, oxyUse: 1, sci: 1, tf: 0.85, foodUse: 1, food: 1, storms: 2.5, meteors: 1, lake: 4, ground: [196, 150, 82], sky: [220, 180, 120] },
  { name: 'Miasma', trait: 'A choking world. Oxygen use +50%, but strange chemistry: science +60%.', feats: { ore: 0.12, ice: 0.12, crater: 0.1, vent: 0.08 }, solar: 0.9, oxyUse: 1.5, sci: 1.6, tf: 0.9, foodUse: 1, food: 1, storms: 1.2, meteors: 0.8, lake: 4, ground: [110, 120, 60], sky: [150, 160, 80] },
  { name: 'Thalass', trait: 'Craters everywhere. They fill into lakes early, at First Rain.', feats: { ore: 0.1, ice: 0.15, crater: 0.25, vent: 0.05 }, solar: 1, oxyUse: 1, sci: 1.1, tf: 1.1, foodUse: 1, food: 1.1, storms: 0.6, meteors: 1, lake: 3, ground: [90, 80, 110], sky: [130, 110, 160] },
  { name: 'Verdance', trait: 'Old life clings on here: farms make 50% more and science +20%, but colonists eat 30% more.', feats: { ore: 0.1, ice: 0.12, crater: 0.12, vent: 0.03 }, solar: 1, oxyUse: 1, sci: 1.2, tf: 1, foodUse: 1.3, food: 1.5, storms: 0.8, meteors: 0.8, lake: 4, ground: [120, 105, 70], sky: [170, 160, 110] },
  { name: 'Ferrum', trait: 'An iron world: ore on a third of the land and frequent meteors, but thin sun (solar −15%) and slow terraforming (−15%).', feats: { ore: 0.33, ice: 0.1, crater: 0.1, vent: 0.06 }, solar: 0.85, oxyUse: 1, sci: 1, tf: 0.85, foodUse: 1, food: 1, storms: 0.8, meteors: 3, lake: 4, ground: [95, 95, 105], sky: [140, 140, 160] },
];

// Legacy shop: permanent upgrades bought with legacy from launched ships.
export interface LegacyItem { id: string; name: string; desc: string; cost: number; grow: number; max: number }
export const LEGACY: LegacyItem[] = [
  { id: 'l_all', name: 'Founders\' Knowledge', desc: 'Everything +25% on every world.', cost: 3, grow: 2.2, max: 20 },
  { id: 'l_start', name: 'Cargo Hold', desc: 'Start each world with 10× more metal.', cost: 2, grow: 3, max: 5 },
  { id: 'l_tf', name: 'Seed Banks', desc: 'Terraforming +40%.', cost: 4, grow: 2.2, max: 15 },
  { id: 'l_sci', name: 'Archives', desc: 'Science +40%.', cost: 4, grow: 2.2, max: 15 },
  { id: 'l_off', name: 'Night Shift', desc: 'Offline progress: +4 hours cap and +5% speed.', cost: 3, grow: 2, max: 5 },
  { id: 'l_cheap', name: 'Prefab Kits', desc: 'Buildings cost 15% less.', cost: 5, grow: 2.5, max: 5 },
];

export interface Ach { id: string; name: string; desc: string }
export const ACHS: Ach[] = [
  { id: 'mine', name: 'Breaking Ground', desc: 'Build a mine.' },
  { id: 'ore', name: 'Prospector', desc: 'Build a mine on an ore tile.' },
  { id: 'pop10', name: 'Settlement', desc: 'Reach 10 colonists.' },
  { id: 'pop50', name: 'Town', desc: 'Reach 50 colonists.' },
  { id: 'pop250', name: 'City', desc: 'Reach 250 colonists.' },
  { id: 'pop1000', name: 'Metropolis', desc: 'Reach 1,000 colonists.' },
  { id: 'tech5', name: 'Curious', desc: 'Buy 5 research items.' },
  { id: 'tech25', name: 'Scholars', desc: 'Buy 25 research items.' },
  { id: 'lvl5', name: 'Renovator', desc: 'Upgrade a building to level 5.' },
  { id: 'lvl15', name: 'Megastructure', desc: 'Upgrade a building to level 15.' },
  { id: 'air', name: 'First Breath', desc: 'Reach the Thin Air stage.' },
  { id: 'rain', name: 'Petrichor', desc: 'Reach the First Rain stage.' },
  { id: 'lakes', name: 'Still Waters', desc: 'Reach the Lakes stage.' },
  { id: 'forest', name: 'Canopy', desc: 'Reach the Forests stage.' },
  { id: 'living', name: 'Living World', desc: 'Finish terraforming a planet.' },
  { id: 'full', name: 'No Vacancy', desc: 'Fill every open tile on the 9×9 map.' },
  { id: 'metal1m', name: 'Heavy Industry', desc: 'Dig 1 million metal on one world.' },
  { id: 'smelt', name: 'Forge Ring', desc: 'Put a smelter next to 4 mines or drills.' },
  { id: 'away', name: 'Welcome Back', desc: 'Come back to offline progress.' },
  { id: 'launch', name: 'Exodus', desc: 'Launch a colony ship.' },
  { id: 'world3', name: 'Wanderers', desc: 'Settle a third world.' },
  { id: 'blackout', name: 'Lights Out', desc: 'Run short of power. Everyone does once.' },
  { id: 'mega', name: 'Grand Design', desc: 'Finish a megaproject.' },
  { id: 'ring', name: 'Ringworld', desc: 'Close an Orbital Ring around a planet.' },
  { id: 'happy', name: 'Good Spirits', desc: 'Get colony mood to 70 with 100 or more colonists.' },
  { id: 'trade', name: 'Open Market', desc: 'Trade with a passing ship.' },
];

// Megaprojects: world-scale builds paid in stockpiles, one segment at a time. They stay with the world they were built on.
export interface Mega { id: string; name: string; icon: string; desc: string; stage: number; segs: number; cost: Partial<Record<Res, number>>; grow: number }
export const MEGAS: Mega[] = [
  { id: 'mirror', name: 'Sun Mirrors', icon: '🪞', desc: 'Mirrors in orbit bounce extra sunlight down. Each: solar +30%.', stage: 2, segs: 5, cost: { metal: 5000, oxy: 800 }, grow: 3.5 },
  { id: 'comet', name: 'Comet Tugs', icon: '☄️', desc: 'Steer icy comets into the planet. Each: terraforming +10% and oxygen +25%.', stage: 4, segs: 5, cost: { metal: 2e5, food: 1e4 }, grow: 3.5 },
  { id: 'elevator', name: 'Space Elevator', icon: '🗼', desc: 'A cable to orbit. Each section: colony ship cargo −12%. Finished: launching earns +50% legacy.', stage: 6, segs: 5, cost: { metal: 2e6, sci: 1e5 }, grow: 2.2 },
  { id: 'ring', name: 'Orbital Ring', icon: '💫', desc: 'The last word in building. Each segment: everything +10% and +2 legacy when you launch.', stage: 8, segs: 10, cost: { metal: 2e6, food: 5e3, oxy: 5e3, sci: 4e4 }, grow: 1.45 },
];
export const MG: Record<string, Mega> = Object.fromEntries(MEGAS.map(m => [m.id, m]));
