// The colony simulation. Pure: no DOM, runs in node for tests and the simulated player.
import { ACHS, B, BId, BUILDINGS, Feat, LEGACY, MEGAS, MG, Out, PLANETS, Res, STAGES, T, TECHS } from './data';

export const N = 9; // the map is N×N; the open area grows 5 → 7 → 9
export const SAVE_VERSION = 1;

export interface Tile { f: Feat; b: BId | null; l: number }

export interface State {
  v: number;
  seed: number;
  world: number; // index into PLANETS (wraps)
  tiles: Tile[];
  res: Record<Res, number>;
  pop: number;
  tf: number;
  techs: Record<string, number>;
  ach: string[];
  legacy: number;
  lbuy: Record<string, number>;
  time: number; // seconds played on this world
  total: number; // seconds played overall
  mined: number; // metal dug on this world
  launches: number;
  best: { pop: number; stage: number };
  goal: number; // first-minute guide step
  seen: number; // stage the player has been shown
  last: number; // wall-clock ms of the last save
  storm: number; // dust storm until this time (s.time)
  nextEvent: number; // s.time of the next weather roll
  trade: Trade | null; // a trader in orbit, until trade.until (s.time)
  mega: Record<string, number>; // megaproject segments built on this world
  mood: number; // 0..100, eases toward what the colony's conditions deserve
  prio: Prio; // which jobs get crew first when there aren't enough colonists
}
export type Prio = '' | 'metal' | 'life' | 'sci' | 'tf';
// Job groups for crew priority.
export const JOB: Partial<Record<BId, Exclude<Prio, ''>>> = { mine: 'metal', drill: 'metal', smelter: 'metal', farm: 'life', oxy: 'life', dome: 'life', park: 'life', lab: 'sci', inst: 'sci', terra: 'tf' };
export const comfortNeed = (pop: number) => 3 * Math.sqrt(Math.max(1, pop));
export const moodMult = (mood: number) => 0.85 + 0.3 * Math.min(100, Math.max(0, mood)) / 100;

export interface Rates {
  d: Record<Res | 'tf', number>; // net per second
  make: Record<Out, number>;
  use: { food: number; oxy: number };
  supply: number;
  demand: number;
  power: number; // 0..1 how well powered
  crew: number;
  staff: number; // 0..1 how well crewed
  housing: number;
  tileOut: Float64Array; // main output per tile (for labels)
  staffBy: Record<string, number>; // staffing per job group ('' = everything else)
  mood: number; // where mood is heading
  moodParts: [string, number][];
  comfort: number;
  by: Partial<Record<BId, { n: number; out: Partial<Record<Out, number>>; power: number; crew: number; housing: number }>>;
  storm: boolean;
}

// Small seeded random, so a world looks the same after reload.
export function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

export const idx = (x: number, y: number) => y * N + x;
export const ring = (i: number) => Math.max(Math.abs((i % N) - 4), Math.abs(Math.floor(i / N) - 4));
export const size = (s: State) => (s.techs.survey2 ? 9 : s.techs.survey1 ? 7 : 5);
export const open = (s: State, i: number) => ring(i) <= (size(s) - 1) / 2;
export const planet = (s: State) => PLANETS[s.world % PLANETS.length];

export function makeTiles(seed: number, world: number): Tile[] {
  const r = rng(seed * 7919 + world * 104729 + 13), p = PLANETS[world % PLANETS.length];
  const tiles: Tile[] = [];
  for (let i = 0; i < N * N; i++) {
    const v = r(); let f: Feat = 'none', a = 0;
    for (const k of ['ore', 'ice', 'crater', 'vent'] as const) { a += p.feats[k]; if (v < a) { f = k; break; } }
    if (ring(i) <= 1 && (f === 'crater' || f === 'vent')) f = 'none';
    tiles.push({ f, b: null, l: 0 });
  }
  // The starting 5×5 always has some ore and some ice next to the Lander.
  const inner = tiles.map((_, i) => i).filter(i => ring(i) === 1 || ring(i) === 2);
  const want = (f: Feat, n: number) => {
    let have = inner.filter(i => tiles[i].f === f).length;
    for (let k = 0; have < n && k < 50; k++) { const i = inner[Math.floor(r() * inner.length)]; if (tiles[i].f === 'none') { tiles[i].f = f; have++; } }
  };
  want('ore', 2); want('ice', 2);
  // A vent somewhere past the first ring of land.
  if (!tiles.some((t, i) => t.f === 'vent' && ring(i) === 3)) {
    const out = tiles.map((_, i) => i).filter(i => ring(i) === 3 && tiles[i].f === 'none');
    tiles[out[Math.floor(r() * out.length)]].f = 'vent';
  }
  const c = idx(4, 4); tiles[c] = { f: 'none', b: 'hq', l: 1 };
  return tiles;
}

export function newState(seed = Math.floor(Math.random() * 2 ** 31), world = 0, carry?: State): State {
  const s: State = {
    v: SAVE_VERSION, seed, world, tiles: makeTiles(seed, world),
    res: { metal: 80, food: 15, oxy: 15, sci: 0 }, pop: 3, tf: 0, techs: {},
    ach: carry ? carry.ach.slice() : [], legacy: carry ? carry.legacy : 0, lbuy: carry ? { ...carry.lbuy } : {},
    time: 0, total: carry ? carry.total : 0, mined: 0, launches: carry ? carry.launches : 0,
    best: carry ? { ...carry.best } : { pop: 3, stage: 0 }, goal: carry ? 99 : 0, seen: 0, last: Date.now(), storm: 0, nextEvent: 0, trade: null, mega: {}, mood: 60, prio: '',
  };
  s.res.metal *= 10 ** (s.lbuy.l_start ?? 0);
  return s;
}

// Loads any older save, filling in what it lacks.
export function load(raw: unknown): State | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Partial<State>;
  if (!Array.isArray(o.tiles) || o.tiles.length !== N * N) return null;
  const s = newState(typeof o.seed === 'number' ? o.seed : 1, typeof o.world === 'number' ? o.world : 0);
  const num = (v: unknown, d: number) => (typeof v === 'number' && isFinite(v) ? v : d);
  s.tiles = o.tiles.map((t, i) => ({ f: (t && t.f) || s.tiles[i].f, b: t && t.b && B[t.b] ? t.b : null, l: t && t.b && B[t.b] ? Math.max(1, num(t.l, 1)) : 0 }));
  for (const k of ['metal', 'food', 'oxy', 'sci'] as const) s.res[k] = Math.max(0, num(o.res?.[k], s.res[k]));
  s.pop = Math.max(1, num(o.pop, 3)); s.tf = Math.max(0, num(o.tf, 0));
  s.techs = o.techs && typeof o.techs === 'object' ? Object.fromEntries(Object.entries(o.techs).filter(([k]) => T[k])) : {};
  s.ach = Array.isArray(o.ach) ? o.ach.filter(a => ACHS.some(x => x.id === a)) : [];
  s.legacy = num(o.legacy, 0); s.lbuy = o.lbuy && typeof o.lbuy === 'object' ? { ...o.lbuy } : {};
  s.time = num(o.time, 0); s.total = num(o.total, s.time); s.mined = num(o.mined, 0); s.launches = num(o.launches, 0);
  s.best = { pop: num(o.best?.pop, s.pop), stage: num(o.best?.stage, 0) };
  s.goal = num(o.goal, 99); s.seen = num(o.seen, stage(s)); s.last = num(o.last, Date.now());
  s.storm = num(o.storm, 0); s.nextEvent = num(o.nextEvent, 0);
  const tr = o.trade as Trade | null | undefined;
  s.trade = tr && ['food', 'oxy', 'sci'].includes(tr.want) && [tr.get, tr.pay, tr.until].every(v => typeof v === 'number' && isFinite(v)) ? { want: tr.want, get: tr.get, pay: tr.pay, until: tr.until } : null;
  s.mood = Math.min(100, Math.max(0, num(o.mood, 60)));
  s.prio = (['', 'metal', 'life', 'sci', 'tf'] as const).includes(o.prio as Prio) ? o.prio as Prio : '';
  s.mega = o.mega && typeof o.mega === 'object' ? Object.fromEntries(Object.entries(o.mega).filter(([k, v]) => MG[k] && typeof v === 'number').map(([k, v]) => [k, Math.min(MG[k].segs, Math.max(0, Math.floor(v as number)))])) : {};
  // A stage once reached is never lost, even if a later version raised the thresholds:
  // lift terraforming to the start of the highest stage this world has shown or built for.
  let reached = Math.min(STAGES.length - 1, Math.max(0, Math.floor(s.seen)));
  for (const m of MEGAS) if ((s.mega[m.id] ?? 0) > 0) reached = Math.max(reached, m.stage);
  s.seen = reached; s.tf = Math.max(s.tf, stageAt(s, reached));
  return s;
}

export function stage(s: State) {
  let k = 0;
  for (let i = 0; i < STAGES.length; i++) if (s.tf >= STAGES[i].at * tfScale(s)) k = i;
  return k;
}
// Later worlds need more terraforming.
export const tfScale = (s: State) => 2.5 ** s.world;
export const stageAt = (s: State, k: number) => STAGES[Math.min(k, STAGES.length - 1)].at * tfScale(s);

export function count(s: State, b: BId) { let n = 0; for (const t of s.tiles) if (t.b === b) n++; return n; }

export function buildCost(s: State, b: BId) {
  const d = B[b];
  return d.cost * 1.2 ** count(s, b) * 0.85 ** (s.lbuy.l_cheap ?? 0);
}
export function upCost(s: State, i: number) {
  const t = s.tiles[i]; if (!t.b) return Infinity;
  const base = t.b === 'hq' ? 40 : B[t.b].cost;
  return base * 2.4 * 1.75 ** (t.l - 1) * 0.85 ** (s.lbuy.l_cheap ?? 0);
}
export const MAX_LEVEL = 30;

export function techCost(s: State, id: string) {
  const t = T[id]; const n = s.techs[id] ?? 0;
  return t.cost * (t.grow ?? 1) ** n;
}
export const techMax = (id: string) => T[id].max ?? 1;

export function canBuild(s: State, b: BId): string | null {
  const d = B[b];
  if (d.id === 'hq') return 'no';
  if (d.tech && !s.techs[d.tech]) return `Research ${T[d.tech].name}`;
  if (d.stage && stage(s) < d.stage) return `Needs ${STAGES[d.stage].name}`;
  if (d.unique && count(s, b) > 0) return 'Only one';
  return null;
}

export function canTech(s: State, id: string): string | null {
  const t = T[id];
  if ((s.techs[id] ?? 0) >= techMax(id)) return 'Done';
  if (t.needs && !s.techs[t.needs]) return `Needs ${T[t.needs].name}`;
  return null;
}

const near = (i: number) => {
  const x = i % N, y = Math.floor(i / N), out: number[] = [];
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const nx = x + dx, ny = y + dy;
    if (nx >= 0 && ny >= 0 && nx < N && ny < N) out.push(idx(nx, ny));
  }
  return out;
};
export { near };

// Multipliers that act on everything.
export function globalMult(s: State) {
  const k = stage(s);
  return (1 + 0.02 * s.ach.length) * 1.25 ** (s.lbuy.l_all ?? 0) * (k >= 7 ? 1.25 : 1) * (k >= 8 ? 1.5 : 1) * (1 + 0.1 * mg(s, 'ring'));
}

export function rates(s: State): Rates {
  const p = planet(s), k = stage(s), tech = (id: string) => s.techs[id] ?? 0;
  const make: Record<Out, number> = { metal: 0, food: 0, oxy: 0, sci: 0, tf: 0 };
  const tileOut = new Float64Array(N * N);
  const by: Rates['by'] = {}, storm = s.time < s.storm;
  const rec = (b: BId) => (by[b] ??= { n: 0, out: {}, power: 0, crew: 0, housing: 0 });
  let supply = 0, demand = 0, crew = 0, housing = 0, comfort = 0;
  const crewG: Record<string, number> = { '': 0, metal: 0, life: 0, sci: 0, tf: 0 };
  const crewMult = 0.8 ** tech('b_crew');
  const housMult = 1.25 ** tech('b_hab') * (k >= 6 ? 1.25 : 1);
  const powMult = 1.35 ** tech('b_power');
  for (let i = 0; i < N * N; i++) {
    const t = s.tiles[i]; if (!t.b || !open(s, i)) continue;
    const d = B[t.b], L = t.l;
    if (d.power > 0) {
      let m = d.power * L * powMult * (d.feat && t.f === d.feat ? 2 : 1);
      if (t.b === 'solar') m *= p.solar * (k >= 2 ? 0.85 : 1) * (storm ? 0.35 : 1) * (1 + 0.3 * mg(s, 'mirror'));
      if (t.b === 'wind' && storm) m *= 1.5;
      supply += m; rec(t.b).power += m;
    } else { demand -= d.power * L; rec(t.b).power += d.power * L; }
    crew += d.crew * L * crewMult; rec(t.b).crew += d.crew * L * crewMult; rec(t.b).n++;
    crewG[JOB[t.b] ?? ''] += d.crew * L * crewMult;
    comfort += (d.comfort ?? 0) * L ** 0.8;
    // Big buildings house a bit less per level, so late colonies don't balloon.
    const hs = (d.housing ?? 0) * L ** 0.8 * housMult; housing += hs; rec(t.b).housing += hs;
  }
  const power = demand > 0 ? Math.min(1, supply / demand) : 1;
  const staff = crew > 0 ? Math.min(1, s.pop / crew) : 1;
  // With a priority, that job group is crewed first and the rest share who's left.
  const staffBy: Record<string, number> = {};
  if (s.prio && crewG[s.prio] > 0) {
    const pc = crewG[s.prio], left = Math.max(0, s.pop - pc), rest = crew - pc;
    for (const gk in crewG) staffBy[gk] = gk === s.prio ? Math.min(1, s.pop / pc) : rest > 0 ? Math.min(1, left / rest) : 1;
  } else for (const gk in crewG) staffBy[gk] = staff;
  // Mood: what the colony's conditions deserve. Output follows s.mood, which eases toward it.
  const moodParts: [string, number][] = [['Settlers\' hope', 50]];
  const pop = Math.max(1, s.pop);
  moodParts.push(['Crowding', -Math.round(9 * Math.log10(pop))]);
  if (comfort > 0) moodParts.push(['Parks and gardens', Math.round(30 * Math.min(1, comfort / comfortNeed(pop)))]);
  if (k >= 5) moodParts.push(['Green outside', k >= 8 ? 15 : k >= 6 ? 10 : 5]);
  if (power < 0.999 && demand > 0) moodParts.push(['Power cuts', -Math.round(5 + 25 * (1 - power))]);
  if (storm) moodParts.push(['Dust storm', -5]);
  const g = globalMult(s);
  const outMult: Record<Out, number> = {
    metal: 1.4 ** tech('b_metal'),
    food: 1.4 ** tech('b_food') * p.food * (k >= 3 ? 1.5 : 1) * (k >= 6 ? 1.5 : 1),
    oxy: 1.4 ** tech('b_oxy') * (k >= 4 ? 1.25 : 1) * (k >= 7 ? 2 : 1) * (1 + 0.25 * mg(s, 'comet')),
    sci: 1.4 ** tech('b_sci') * p.sci * 1.4 ** (s.lbuy.l_sci ?? 0),
    tf: 1.5 ** tech('b_tf') * p.tf * 1.4 ** (s.lbuy.l_tf ?? 0) * (1 + 0.1 * mg(s, 'comet')),
  };
  for (let i = 0; i < N * N; i++) {
    const t = s.tiles[i]; if (!t.b || !open(s, i)) continue;
    const d = B[t.b]; if (!d.out) continue;
    const L = t.l;
    let m = L ** 1.25 * g * (d.crew ? staffBy[JOB[t.b] ?? ''] : 1) * (d.power < 0 ? power : 1) * (t.b === 'terra' ? 1 : moodMult(s.mood)); // mood moves the economy, not the sky
    if (d.feat && t.f === d.feat) m *= 2;
    if (t.b === 'mine' || t.b === 'drill') for (const j of near(i)) if (s.tiles[j].b === 'smelter' && open(s, j)) m *= 1.5;
    if (k >= lakeStage(s) && (t.b === 'farm' || t.b === 'dome' || t.b === 'oxy') && near(i).some(j => s.tiles[j].f === 'crater')) m *= 1.3;
    let main = 0;
    for (const r in d.out) {
      const v = d.out[r as Out]! * m * outMult[r as Out];
      make[r as Out] += v; if (v > main) main = v;
      const o = rec(t.b).out; o[r as Out] = (o[r as Out] ?? 0) + v;
    }
    tileOut[i] = main;
  }
  let oxyUse = 0.04 * p.oxyUse * (k >= 1 ? 0.85 : 1) * (k >= 5 ? 0.75 : 1);
  if (k >= 8) oxyUse = 0;
  const use = { food: s.pop * 0.04 * p.foodUse, oxy: s.pop * oxyUse };
  const short = (have: number, net: number) => have <= 0.5 && net < 0;
  if (short(s.res.food, make.food - use.food)) moodParts.push(['Hungry', -25]);
  else if (make.food >= use.food && s.res.food > 0.5) moodParts.push(['Full plates', 5]);
  if (short(s.res.oxy, make.oxy - use.oxy)) moodParts.push(['Gasping', -30]);
  else if (make.oxy >= use.oxy && s.res.oxy > 0.5) moodParts.push(['Fresh air', 5]);
  const mood = Math.min(100, Math.max(0, moodParts.reduce((a, x) => a + x[1], 0)));
  return {
    d: { metal: make.metal, food: make.food - use.food, oxy: make.oxy - use.oxy, sci: make.sci, tf: make.tf },
    make, use, supply, demand, power, crew, staff, housing, tileOut, by, storm, staffBy, mood, moodParts, comfort,
  };
}

// A passing trade ship sells what you're short of (or science) for metal, for a minute.
export interface Trade { want: 'food' | 'oxy' | 'sci'; get: number; pay: number; until: number }

export type Ev =
  | { t: 'stage'; k: number }
  | { t: 'ach'; id: string }
  | { t: 'leave' }
  | { t: 'storm' }
  | { t: 'meteor'; i: number; metal: number }
  | { t: 'trade' };

// Advance the world by dt seconds. Returns things worth telling the player.
export function tick(s: State, dt: number, ev: Ev[] = []): Ev[] {
  const r = rates(s), k0 = stage(s);
  s.res.metal += r.d.metal * dt; s.mined += r.d.metal * dt;
  s.res.sci += r.d.sci * dt;
  s.res.food = Math.max(0, s.res.food + r.d.food * dt);
  s.res.oxy = Math.max(0, s.res.oxy + r.d.oxy * dt);
  s.tf += r.d.tf * dt;
  const starving = (s.res.food <= 0 && r.d.food < 0) || (s.res.oxy <= 0 && r.d.oxy < 0);
  if (starving) {
    const before = Math.floor(s.pop);
    s.pop = Math.max(2, s.pop - dt * (0.3 + s.pop * 0.02));
    if (Math.floor(s.pop) < before) ev.push({ t: 'leave' });
  } else if (s.pop < r.housing && s.res.food > 0.5 && s.res.oxy > 0.5 && s.mood >= 25) {
    const grow = (0.25 + s.pop * 0.02) * (stage(s) >= 5 ? 1.5 : 1);
    s.pop = Math.min(r.housing, s.pop + dt * grow);
  } else if (s.pop > r.housing + 0.01) s.pop = Math.max(r.housing, s.pop - dt * 0.5);
  s.mood += (r.mood - s.mood) * Math.min(1, dt / 40);
  s.time += dt; s.total += dt;
  weather(s, r, ev);
  const k = stage(s);
  if (k > k0) for (let j = k0 + 1; j <= k; j++) ev.push({ t: 'stage', k: j });
  s.best.pop = Math.max(s.best.pop, s.pop); s.best.stage = Math.max(s.best.stage, k);
  if (r.power < 0.999 && r.demand > 0) award(s, 'blackout', ev);
  checkAch(s, ev);
  return ev;
}

export function award(s: State, id: string, ev?: Ev[]) {
  if (s.ach.includes(id)) return false;
  s.ach.push(id); ev?.push({ t: 'ach', id }); return true;
}

function checkAch(s: State, ev: Ev[]) {
  const k = stage(s), techN = Object.values(s.techs).reduce((a, b) => a + b, 0);
  const maxL = Math.max(...s.tiles.map(t => (t.b && t.b !== 'hq' ? t.l : 0)));
  const has = (c: boolean, id: string) => { if (c) award(s, id, ev); };
  has(s.pop >= 10, 'pop10'); has(s.pop >= 50, 'pop50'); has(s.pop >= 250, 'pop250'); has(s.pop >= 1000, 'pop1000');
  has(techN >= 5, 'tech5'); has(techN >= 25, 'tech25');
  has(maxL >= 5, 'lvl5'); has(maxL >= 15, 'lvl15');
  has(k >= 1, 'air'); has(k >= 3, 'rain'); has(k >= 4, 'lakes'); has(k >= 7, 'forest'); has(k >= 8, 'living');
  has(s.mined >= 1e6, 'metal1m'); has(s.mood >= 70 && s.pop >= 100, 'happy');
}

// Player actions. Each returns null on success or a reason it can't happen.
export function build(s: State, i: number, b: BId, ev: Ev[] = []): string | null {
  const t = s.tiles[i];
  if (!open(s, i)) return 'That land isn\'t surveyed yet';
  if (t.b) return 'Already built';
  if (t.f === 'crater') return 'Can\'t build in a crater';
  const why = canBuild(s, b); if (why) return why;
  const c = buildCost(s, b); if (s.res.metal < c) return 'Not enough metal';
  s.res.metal -= c; t.b = b; t.l = 1;
  if (b === 'mine') { award(s, 'mine', ev); if (t.f === 'ore') award(s, 'ore', ev); }
  smeltCheck(s, ev);
  if (size(s) === 9 && s.tiles.every((x, j) => x.b || x.f === 'crater' || !open(s, j))) award(s, 'full', ev);
  return null;
}

function smeltCheck(s: State, ev: Ev[]) {
  s.tiles.forEach((t, i) => {
    if (t.b === 'smelter' && near(i).filter(j => s.tiles[j].b === 'mine' || s.tiles[j].b === 'drill').length >= 4) award(s, 'smelt', ev);
  });
}

export function upgrade(s: State, i: number): string | null {
  const t = s.tiles[i];
  if (!t.b) return 'Nothing here';
  if (t.l >= MAX_LEVEL) return 'Max level';
  if (B[t.b].unique && t.b === 'port') return 'Can\'t upgrade';
  const c = upCost(s, i); if (s.res.metal < c) return 'Not enough metal';
  s.res.metal -= c; t.l++;
  return null;
}

export function demolish(s: State, i: number): string | null {
  const t = s.tiles[i];
  if (!t.b) return 'Nothing here';
  if (t.b === 'hq') return 'The Lander stays';
  t.b = null; t.l = 0; // no refund: keeps choices meaningful
  return null;
}

export function buyTech(s: State, id: string): string | null {
  const why = canTech(s, id); if (why) return why;
  const c = techCost(s, id); if (s.res.sci < c) return 'Not enough science';
  s.res.sci -= c; s.techs[id] = (s.techs[id] ?? 0) + 1;
  return null;
}

// The colony ship: needs a Spaceport, a Meadows-or-better world and a payload.
export function shipCost(s: State) {
  const m = tfScale(s) * (1 - 0.12 * mg(s, 'elevator'));
  return { metal: 2e7 * m, food: 2e5 * m, sci: 1e6 * m };
}
export function legacyGain(s: State) {
  const k = stage(s);
  if (k < 6) return 0;
  const base = [0, 0, 0, 0, 0, 0, 4, 8, 16][k] + Math.floor(Math.log10(Math.max(1, s.pop)) * 2) + s.world + 2 * mg(s, 'ring');
  return mg(s, 'elevator') >= MG.elevator.segs ? Math.floor(base * 1.5) : base;
}
export function canLaunch(s: State): string | null {
  if (!count(s, 'port')) return 'Build a Spaceport first';
  if (stage(s) < 6) return 'Reach Meadows first';
  const c = shipCost(s);
  if (s.res.metal < c.metal || s.res.food < c.food || s.res.sci < c.sci) return 'Not enough cargo';
  return null;
}
export function launch(s: State): State | null {
  if (canLaunch(s)) return null;
  const gain = legacyGain(s);
  const n = newState(Math.floor(rng(s.seed + s.world)() * 2 ** 31), s.world + 1, s);
  n.legacy += gain; n.launches++;
  award(n, 'launch'); if (n.world >= 2) award(n, 'world3');
  return n;
}

export function legacyCost(s: State, id: string) {
  const l = LEGACY.find(x => x.id === id)!;
  return Math.round(l.cost * l.grow ** (s.lbuy[id] ?? 0));
}
export function buyLegacy(s: State, id: string): string | null {
  const l = LEGACY.find(x => x.id === id); if (!l) return 'No such thing';
  if ((s.lbuy[id] ?? 0) >= l.max) return 'Maxed';
  const c = legacyCost(s, id); if (s.legacy < c) return 'Not enough legacy';
  s.legacy -= c; s.lbuy[id] = (s.lbuy[id] ?? 0) + 1;
  return null;
}

// Offline progress: capped, at a reduced rate. Returns what changed.
export const offlineCap = (s: State) => (8 + 4 * (s.lbuy.l_off ?? 0)) * 3600;
export const offlineRate = (s: State) => 0.25 + 0.05 * (s.lbuy.l_off ?? 0);
export function offline(s: State, seconds: number) {
  const secs = Math.min(Math.max(0, seconds), offlineCap(s));
  const before = { ...s.res, pop: s.pop, tf: s.tf, k: stage(s) };
  const sim = secs * offlineRate(s);
  const ev: Ev[] = [];
  // Coarse steps are fine: rates only change when stocks run dry or stages tick over.
  const step = Math.max(1, sim / 4000);
  for (let t = 0; t < sim; t += step) tick(s, Math.min(step, sim - t), ev);
  return { secs, sim, gain: { metal: s.res.metal - before.metal, food: s.res.food - before.food, oxy: s.res.oxy - before.oxy, sci: s.res.sci - before.sci, tf: s.tf - before.tf, pop: s.pop - before.pop }, stages: stage(s) - before.k, ev };
}

export const ALL_B = BUILDINGS.filter(b => b.id !== 'hq').map(b => b.id);
export const techList = () => TECHS;

export const lakeStage = (s: State) => planet(s).lake;

// ---------- megaprojects ----------
export const mg = (s: State, id: string) => s.mega?.[id] ?? 0;
export function megaCost(s: State, id: string): Partial<Record<Res, number>> {
  const m = MG[id], n = mg(s, id), f = m.grow ** n * tfScale(s);
  return Object.fromEntries(Object.entries(m.cost).map(([r, v]) => [r, v! * f]));
}
export function canMega(s: State, id: string): string | null {
  const m = MG[id];
  if (mg(s, id) >= m.segs) return 'Done';
  if (stage(s) < m.stage) return `Needs ${STAGES[m.stage].name}`;
  const c = megaCost(s, id);
  for (const r in c) if (s.res[r as Res] < c[r as Res]!) return 'Not enough';
  return null;
}
export function buyMega(s: State, id: string, ev: Ev[] = []): string | null {
  const why = canMega(s, id); if (why) return why;
  const c = megaCost(s, id);
  for (const r in c) s.res[r as Res] -= c[r as Res]!;
  s.mega[id] = mg(s, id) + 1;
  if (s.mega[id] >= MG[id].segs) { award(s, 'mega', ev); if (id === 'ring') award(s, 'ring', ev); }
  return null;
}
export const megaList = () => MEGAS;

// ---------- traders ----------
export const tradeOpen = (s: State) => !!s.trade && s.time < s.trade.until;
export function canTrade(s: State): string | null {
  if (!tradeOpen(s)) return 'The ship has gone';
  return s.res.metal < s.trade!.pay ? 'Not enough metal' : null;
}
export function acceptTrade(s: State, ev: Ev[] = []): string | null {
  const why = canTrade(s); if (why) return why;
  const t = s.trade!; s.res.metal -= t.pay; s.res[t.want] += t.get; s.trade = null;
  award(s, 'trade', ev);
  return null;
}

// Weather: dust storms dim solar until the ground is wet; meteors bring metal and fresh ore.
function weather(s: State, r: Rates, ev: Ev[]) {
  if (s.trade && s.time >= s.trade.until) s.trade = null;
  if (!s.nextEvent) s.nextEvent = s.time + 240;
  if (s.time < s.nextEvent) return;
  const p = planet(s), traders = stage(s) >= 2 ? 1 : 0, roll = Math.random() * (p.storms + p.meteors + traders);
  s.nextEvent = s.time + 150 + Math.random() * 180;
  if (s.time < 90) return;
  if (roll >= p.storms + p.meteors) {
    // A trader: sells 4 minutes' worth of food or air if a stock is running low, else science, for a minute of metal.
    const use = (k: 'food' | 'oxy') => Math.max(r.use[k], 0.01);
    const want = s.res.oxy < use('oxy') * 120 ? 'oxy' : s.res.food < use('food') * 120 ? 'food' : 'sci';
    const make = want === 'sci' ? r.make.sci : Math.max(r.make[want], r.use[want]);
    s.trade = { want, get: Math.max(40, make * 240), pay: Math.max(100, r.make.metal * 60), until: s.time + 60 };
    ev.push({ t: 'trade' });
  } else if (roll < p.storms) {
    if (stage(s) >= lakeStage(s)) return; // wet ground: no more dust
    s.storm = s.time + 45; ev.push({ t: 'storm' });
  } else {
    const spots = s.tiles.map((t, i) => i).filter(i => open(s, i) && !s.tiles[i].b && s.tiles[i].f === 'none');
    if (!spots.length) return;
    const i = spots[Math.floor(Math.random() * spots.length)];
    s.tiles[i].f = 'ore';
    const metal = Math.max(60, r.make.metal * 45);
    s.res.metal += metal; s.mined += metal;
    ev.push({ t: 'meteor', i, metal });
  }
}
