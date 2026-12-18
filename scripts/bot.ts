// A simulated player that plays the long arc and logs when each goal falls.
// Run: npx esbuild scripts/bot.ts --bundle --platform=node --format=esm --outfile=bot.mjs && node bot.mjs [hours] [seed] [think-seconds]
import { B, BId, STAGES, TECHS } from '../src/data';
import * as S from '../src/sim';

type Act = { kind: 'build'; i: number; b: BId } | { kind: 'up'; i: number };

function value(s: S.State) {
  const pop = s.pop;
  const r0 = S.rates(s);
  const mood = s.mood;
  s.pop = Math.max(pop, r0.housing); // judge a layout by how it runs once it fills up, at the mood it earns
  s.mood = S.rates(s).mood;
  const r = S.rates(s);
  s.pop = pop; s.mood = mood;
  let v = Math.log(r.make.metal + 0.05) + 1.2 * Math.log(r.make.sci + 0.01);
  if (s.techs.terra) v += 1.3 * Math.log(r.make.tf + 0.01);
  v += 0.6 * Math.log(r.housing + 1);
  if (r.d.food < 0) v -= 4 * Math.min(1, -r.d.food / (r.use.food + 1e-9));
  if (r.d.oxy < 0) v -= 4 * Math.min(1, -r.d.oxy / (r.use.oxy + 1e-9));
  if (r.power < 1) v += 4 * Math.log(r.power + 1e-3);
  return v;
}

function bestTile(s: S.State, b: BId) {
  let best = -1, bs = -Infinity;
  for (let i = 0; i < S.N * S.N; i++) {
    const t = s.tiles[i];
    if (t.b || t.f === 'crater' || !S.open(s, i)) continue;
    let sc = 0;
    if (B[b].feat && t.f === B[b].feat) sc += 10;
    else if (t.f !== 'none') sc -= 3; // keep special tiles for what they suit
    if (b === 'smelter') sc += 3 * S.near(i).filter(j => s.tiles[j].b === 'mine' || s.tiles[j].b === 'drill').length;
    if (b === 'mine' || b === 'drill') sc += S.near(i).filter(j => s.tiles[j].b === 'smelter').length * 3;
    if (b === 'farm' || b === 'oxy' || b === 'dome') sc += S.near(i).some(j => s.tiles[j].f === 'crater') ? 2 : 0;
    if (sc > bs) { bs = sc; best = i; }
  }
  return best;
}

function clone(s: S.State): S.State { return { ...s, res: { ...s.res }, tiles: s.tiles.map(t => ({ ...t })), techs: { ...s.techs }, ach: s.ach.slice() }; }

// Megaprojects: buy a segment when it costs at most half of each stock (env NOMEGA=1 turns this off).
function megas(s: S.State, ring: boolean) {
  if (process.env.NOMEGA) return;
  for (const m of S.megaList()) {
    if (m.id === 'ring' && !ring) continue;
    for (let n = 0; n < 3 && !S.canMega(s, m.id); n++) {
      const c = S.megaCost(s, m.id);
      if (!Object.entries(c).every(([r, v]) => v! <= s.res[r as 'metal'] * (m.id === 'ring' ? 1 : 0.5))) break;
      S.buyMega(s, m.id);
    }
  }
}

export function think(s: S.State, sloppy = false, ring = false) {
  // A trader in orbit: take the deal whenever we can pay (env NOTRADE=1 turns this off).
  if (!process.env.NOTRADE && !S.canTrade(s) && s.trade!.pay <= s.res.metal) { S.acceptTrade(s); (globalThis as { __trades?: number }).__trades = ((globalThis as { __trades?: number }).__trades ?? 0) + 1; }
  // Like a player: stop spending and save up if the offer can be paid before the ship leaves.
  if (!process.env.NOTRADE && S.tradeOpen(s) && s.trade!.pay > s.res.metal && s.res.metal + S.rates(s).make.metal * (s.trade!.until - s.time - 3) >= s.trade!.pay) return;
  // Once the Spaceport stands on a finished world, save everything for the ship (or the ring, if we're building one).
  if (S.count(s, 'port') && S.stage(s) >= 8) { if (ring) megas(s, true); return; }
  megas(s, false);
  // No room for the Spaceport? Knock down the smallest building.
  if (!S.canBuild(s, 'port') && bestTile(s, 'port') < 0 && s.res.metal >= S.buildCost(s, 'port')) {
    let lo = -1; s.tiles.forEach((t, i) => { if (t.b && t.b !== 'hq' && S.open(s, i) && (lo < 0 || t.l < s.tiles[lo].l)) lo = i; });
    if (lo >= 0) { S.demolish(s, lo); S.build(s, lo, 'port'); }
  }
  // Research: buy the cheapest useful thing we can afford, a few at a time.
  for (let n = 0; n < 5; n++) {
    const opts = TECHS.filter(t => !S.canTech(s, t.id)).sort((a, b) => S.techCost(s, a.id) - S.techCost(s, b.id));
    const afford = opts.filter(t => S.techCost(s, t.id) <= s.res.sci);
    // A person buys whatever catches their eye, not always the cheapest.
    const t = sloppy ? afford[Math.floor(Math.random() * afford.length)] : opts[0]; if (!t || S.techCost(s, t.id) > s.res.sci) break;
    S.buyTech(s, t.id);
  }
  for (let n = 0; n < 12; n++) {
    const base = value(s), r = S.rates(s), mr = Math.max(0.05, r.make.metal);
    const cands: { a: Act; cost: number }[] = [];
    for (const b of S.ALL_B) if (!S.canBuild(s, b)) { const i = bestTile(s, b); if (i >= 0) cands.push({ a: { kind: 'build', i, b }, cost: S.buildCost(s, b) }); }
    s.tiles.forEach((t, i) => { if (t.b && t.b !== 'port' && t.l < S.MAX_LEVEL && S.open(s, i)) cands.push({ a: { kind: 'up', i }, cost: S.upCost(s, i) }); });
    let best: { a: Act; cost: number; sc: number } | null = null;
    const top: { a: Act; cost: number; sc: number }[] = [];
    for (const c of cands) {
      const x = clone(s); x.res.metal = Infinity;
      if (c.a.kind === 'build') S.build(x, c.a.i, c.a.b); else S.upgrade(x, c.a.i);
      let gain = value(x) - base;
      if (c.a.kind === 'build' && c.a.b === 'port') gain = S.stage(s) >= 6 ? 50 : 0;
      const sc = gain / (c.cost / mr + 20);
      if (gain > 1e-4 && (!best || sc > best.sc)) best = { ...c, sc };
      if (gain > 1e-4 && c.cost <= s.res.metal) top.push({ ...c, sc });
    }
    if (sloppy && top.length) { top.sort((a, b) => b.sc - a.sc); best = top[Math.floor(Math.random() * Math.min(3, top.length))]; }
    if (!best) break;
    if (best.cost > s.res.metal) break; // save up for it
    if (best.a.kind === 'build') S.build(s, best.a.i, best.a.b); else S.upgrade(s, best.a.i);
  }
}

if (process.argv[1] && process.argv[1].includes('bot')) {
  const hours = +(process.argv[2] ?? 4), seed = +(process.argv[3] ?? 7), every = +(process.argv[4] ?? 5);
  let s = S.newState(seed, 0);
  // Lines print as they happen, so a capped or killed run still shows its progress.
  const log = { push: (l: string) => console.log(l) }, seen = new Set<string>();
  const t0 = Date.now(), cap = +(process.env.MAXWALL ?? 0) * 1000; // MAXWALL=seconds of real time
  const mark = (what: string) => { if (!seen.has(what)) { seen.add(what); const w = (globalThis as { __when?: () => string }).__when; log.push(`${w ? w() : (s.total / 60).toFixed(1).padStart(6) + ' min'}  ${what}`); } };
  let next = 0;
  // HUMAN=active minutes,hours away: plays in sessions, picks among the top few moves, and is away (offline) between sessions.
  const human = process.env.HUMAN ? process.env.HUMAN.split(',').map(Number) : null;
  let wall = 0, active = 0, inSession = 0, offers = 0;
  const when = () => human ? `day ${Math.floor(wall / 86400) + 1} ${String(Math.floor(wall % 86400 / 3600)).padStart(2)}h, active ${Math.round(active / 60)} min` : `${(s.total / 60).toFixed(1).padStart(6)} min`;
  if (human) (globalThis as { __when?: () => string }).__when = when;
  for (let t = 0; t < hours * 3600; t += 1) {
    if (human && inSession >= human[0] * 60) {
      const away = human[1] * 3600; const res = S.offline(s, away); wall += away; inSession = 0; next = 0;
      for (const e of res.ev) if (e.t === 'stage') mark(`stage ${e.k} ${STAGES[e.k].name} (while away)`);
    }
    wall++; active++; inSession++;
    // RING=minutes: how long to stay on a living world building the Orbital Ring before launching.
    const ringMin = +(process.env.RING ?? 0), at8 = (s as { at8?: number }).at8;
    const ringing = ringMin > 0 && S.stage(s) >= 8 && S.mg(s, 'ring') < 10 && (at8 === undefined || s.time - at8 < ringMin * 60);
    if (S.stage(s) >= 8 && at8 === undefined) (s as { at8?: number }).at8 = s.time;
    if (t >= next) { think(s, !!human, ringing); next = t + every; }
    const ev = S.tick(s, 1);
    for (const e of ev) {
      if (e.t === 'stage') mark(`stage ${e.k} ${STAGES[e.k].name}  (pop ${Math.floor(s.pop)})` + (process.env.PROBE ? `  stock m ${s.res.metal.toExponential(1)} f ${s.res.food.toExponential(1)} o ${s.res.oxy.toExponential(1)} s ${s.res.sci.toExponential(1)} | +m ${S.rates(s).make.metal.toExponential(1)} f ${S.rates(s).d.food.toExponential(1)} o ${S.rates(s).d.oxy.toExponential(1)} s ${S.rates(s).make.sci.toExponential(1)} mega ${JSON.stringify(s.mega)}` : ''));
      if (e.t === 'ach') mark(`achievement ${e.id}`);
      if (e.t === 'trade') offers++;
    }
    for (const b of S.ALL_B) if (S.count(s, b)) mark(`first ${B[b].name}`);
    if (S.size(s) > 5) mark(`map ${S.size(s)}x${S.size(s)}`);
    if (!S.canLaunch(s) && S.stage(s) >= 8 && !ringing) {
      const w = s.world; seen.forEach(x => { if (x.startsWith('stage')) seen.delete(x); }); const had = s.legacy, megs = JSON.stringify(s.mega), n = S.launch(s)!; mark(`LAUNCH from world ${w} (legacy +${n.legacy - had}, mega ${megs}, traders offered ${offers}, accepted ${(globalThis as { __trades?: number }).__trades ?? 0} so far)`); s = n;
      if (process.env.STOP1) break; // STOP1=1: stop after the first world
      // spend legacy
      for (let k = 0; k < 20; k++) { const ids = ['l_all', 'l_tf', 'l_sci', 'l_cheap', 'l_start', 'l_off']; if (!ids.some(id => !S.buyLegacy(s, id))) break; }
      next = 0;
    }
    if (cap && t % 600 === 0 && Date.now() - t0 > cap) { log.push(`(stopped: wall-time cap after ${(t / 60).toFixed(0)} active min)`); break; }
    if (t % 1800 === 0 && t) {
      const r = S.rates(s);
      log.push(`   [${t / 60} min] pop ${s.pop.toFixed(0)}/${r.housing.toFixed(0)} metal ${s.res.metal.toExponential(1)} +${r.make.metal.toExponential(1)}/s sci +${r.make.sci.toExponential(1)}/s tf +${r.make.tf.toExponential(1)}/s (${s.tf.toExponential(1)}) power ${(r.power * 100).toFixed(0)}% staff ${(r.staff * 100).toFixed(0)}% techs ${Object.values(s.techs).reduce((a, b) => a + b, 0)} built ${s.tiles.filter(t => t.b).length}`);
    }
  }
  console.log(`achievements ${s.ach.length}: ${s.ach.join(' ')}`);
  console.log(`traders offered ${offers}, accepted ${(globalThis as { __trades?: number }).__trades ?? 0}`);
}
