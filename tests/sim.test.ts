import { describe, expect, it } from 'vitest';
import { fmt } from '../src/fmt';
import * as S from '../src/sim';

describe('colony sim', () => {
  it('starts with a Lander in the middle and ore and ice nearby', () => {
    const s = S.newState(42);
    expect(s.tiles[S.idx(4, 4)].b).toBe('hq');
    const inner = s.tiles.filter((_, i) => S.open(s, i));
    expect(inner.filter(t => t.f === 'ore').length).toBeGreaterThanOrEqual(2);
    expect(inner.filter(t => t.f === 'ice').length).toBeGreaterThanOrEqual(2);
    expect(S.size(s)).toBe(5);
  });
  it('builds, pays, and doubles a mine on ore', () => {
    const s = S.newState(42), ore = s.tiles.findIndex((t, i) => t.f === 'ore' && S.open(s, i));
    const plain = s.tiles.findIndex((t, i) => t.f === 'none' && !t.b && S.open(s, i));
    expect(S.build(s, ore, 'mine')).toBeNull();
    expect(s.res.metal).toBeCloseTo(50);
    const a = S.rates(s).tileOut[ore];
    s.res.metal = 1000; S.build(s, plain, 'mine'); s.pop = 50; S.build(s, plain + 0, 'mine');
    const b = S.rates(s); expect(b.staff).toBe(1);
    expect(b.tileOut[plain] * 2).toBeCloseTo(b.tileOut[ore], 5); expect(a).toBeGreaterThan(0);
    expect(S.build(s, ore, 'mine')).toBe('Already built');
  });
  it('can\'t build outside the surveyed land or in craters', () => {
    const s = S.newState(42); s.res.metal = 1e6;
    expect(S.build(s, S.idx(0, 0), 'solar')).toMatch(/surveyed/);
    const cr = s.tiles.findIndex(t => t.f === 'crater'); s.techs.survey1 = 1; s.techs.survey2 = 1;
    if (cr >= 0) expect(S.build(s, cr, 'solar')).toMatch(/crater/);
  });
  it('colonists leave when air runs out, but never below 2', () => {
    const s = S.newState(1); s.pop = 30; s.res.oxy = 0; s.res.food = 100;
    for (let i = 0; i < 600; i++) S.tick(s, 1);
    expect(s.pop).toBeGreaterThanOrEqual(2); expect(s.pop).toBeLessThan(5);
  });
  it('offline progress is capped and runs at quarter speed', () => {
    const a = S.newState(5), b = S.newState(5);
    const r1 = S.offline(a, 3600);
    expect(r1.sim).toBeCloseTo(900);
    const r2 = S.offline(b, 1e9);
    expect(r2.secs).toBe(8 * 3600);
  });
  it('loads old or partial saves and rejects junk', () => {
    expect(S.load(null)).toBeNull(); expect(S.load({ tiles: [1, 2] })).toBeNull();
    const s = S.newState(9); s.res.metal = 1234; s.techs.terra = 1;
    const raw = JSON.parse(JSON.stringify(s)); delete raw.lbuy; delete raw.best; delete raw.ach; raw.techs.bogus = 3;
    const l = S.load(raw)!;
    expect(l.res.metal).toBe(1234); expect(l.techs.terra).toBe(1); expect(l.techs.bogus).toBeUndefined(); expect(l.ach).toEqual([]);
  });
  it('terraforming moves through stages and launch carries legacy', () => {
    const s = S.newState(3); s.tf = S.stageAt(s, 8); expect(S.stage(s)).toBe(8);
    expect(S.canLaunch(s)).toMatch(/Spaceport/);
    s.techs.survey1 = 1; const free = s.tiles.findIndex((t, i) => !t.b && t.f !== 'crater' && S.open(s, i));
    s.tiles[free].b = 'port'; s.tiles[free].l = 1; s.res = { metal: 1e12, food: 1e12, oxy: 10, sci: 1e12 };
    expect(S.canLaunch(s)).toBeNull();
    const n = S.launch(s)!;
    expect(n.world).toBe(1); expect(n.legacy).toBeGreaterThan(0); expect(n.ach).toContain('launch');
    expect(S.stageAt(n, 1)).toBeGreaterThan(S.stageAt(s, 1));
  });
  it('dust storms cut solar; meteors bring metal and ore', () => {
    const s = S.newState(4); s.res.metal = 1000; const free = s.tiles.findIndex((t, i) => !t.b && t.f === 'none' && S.open(s, i));
    S.build(s, free, 'solar'); const a = S.rates(s).supply;
    s.storm = s.time + 10; const b = S.rates(s); expect(b.storm).toBe(true); expect(b.supply).toBeLessThan(a);
    s.storm = 0; s.time = 200; s.nextEvent = 1; const ores = s.tiles.filter(t => t.f === 'ore').length;
    let hits = 0; for (let n = 0; n < 40; n++) { s.nextEvent = 1; const ev = S.tick(s, 0.01); hits += ev.filter(e => e.t === 'meteor').length; }
    expect(hits).toBeGreaterThan(0); expect(s.tiles.filter(t => t.f === 'ore').length).toBeGreaterThan(ores);
  });
  it('housing grows a bit less than linearly with level', () => {
    const s = S.newState(4); s.res.metal = 1e9; const free = s.tiles.findIndex((t, i) => !t.b && t.f === 'none' && S.open(s, i));
    const h0 = S.rates(s).housing; S.build(s, free, 'hab'); const h1 = S.rates(s).housing - h0;
    for (let n = 0; n < 9; n++) S.upgrade(s, free);
    const h10 = S.rates(s).housing - h0; expect(h10).toBeLessThan(h1 * 10); expect(h10).toBeGreaterThan(h1 * 5);
  });
  it('old saves without weather load fine', () => {
    const raw = JSON.parse(JSON.stringify(S.newState(2))); delete raw.storm; delete raw.nextEvent;
    const l = S.load(raw)!; expect(l.storm).toBe(0); expect(() => S.tick(l, 1)).not.toThrow();
  });
  it('megaprojects: stage-gated, paid from stocks, boost the world and reset on launch', () => {
    const s = S.newState(42); s.res = { metal: 1e12, food: 1e12, oxy: 1e12, sci: 1e12 };
    expect(S.canMega(s, 'mirror')).toMatch(/Clouds/);
    s.tf = S.stageAt(s, 2); s.techs.terra = 1; s.tiles[S.idx(3, 4)] = { f: 'none', b: 'solar', l: 1 };
    const pw0 = S.rates(s).supply, c = S.megaCost(s, 'mirror');
    expect(S.buyMega(s, 'mirror')).toBeNull();
    expect(s.res.metal).toBeCloseTo(1e12 - c.metal!); expect(S.mg(s, 'mirror')).toBe(1);
    expect(S.megaCost(s, 'mirror').metal).toBeCloseTo(c.metal! * 3.5);
    expect(S.rates(s).supply).toBeGreaterThan(pw0);
    s.tf = S.stageAt(s, 8);
    const ship0 = S.shipCost(s).metal, leg0 = S.legacyGain(s);
    for (let i = 0; i < 5; i++) expect(S.buyMega(s, 'elevator')).toBeNull();
    expect(S.buyMega(s, 'elevator')).toBe('Done');
    expect(S.shipCost(s).metal).toBeCloseTo(ship0 * 0.4);
    expect(S.legacyGain(s)).toBe(Math.floor(leg0 * 1.5));
    expect(s.ach).toContain('mega');
    const g0 = S.globalMult(s); S.buyMega(s, 'ring'); expect(S.globalMult(s) / g0).toBeCloseTo(1.1);
    const back = S.load(JSON.parse(JSON.stringify(s)))!; expect(back.mega).toEqual(s.mega);
    s.tiles[S.idx(4, 3)] = { f: 'none', b: 'port', l: 1 };
    const n = S.launch(s)!; expect(n.mega).toEqual({});
    const old = JSON.parse(JSON.stringify(s)); delete old.mega; expect(S.load(old)!.mega).toEqual({});
  });
  it('mood follows conditions, scales output, and parks cheer people up', () => {
    const s = S.newState(42); s.pop = 400; s.res.food = s.res.oxy = 1e6;
    const r0 = S.rates(s); expect(r0.mood).toBeLessThan(50);
    s.res.metal = 1e9; const free = s.tiles.map((t, i) => i).filter(i => !s.tiles[i].b && s.tiles[i].f === 'none' && S.open(s, i));
    S.build(s, free[0], 'park'); s.tiles[free[0]].l = 10; S.build(s, free[1], 'solar'); s.tiles[free[1]].l = 5;
    const r1 = S.rates(s); expect(r1.mood).toBeGreaterThan(r0.mood + 20);
    s.mood = 0; const lo = S.rates(s).make.metal; s.mood = 100; const hi = S.rates(s).make.metal;
    expect(hi / lo).toBeCloseTo(1.15 / 0.85);
    s.mood = 10; for (let i = 0; i < 400; i++) S.tick(s, 1); expect(s.mood).toBeGreaterThan(50);
    const back = S.load(JSON.parse(JSON.stringify({ ...s, mood: undefined, prio: undefined })))!; expect(back.mood).toBe(60); expect(back.prio).toBe('');
  });
  it('crew priority staffs the chosen job group first', () => {
    const s = S.newState(42); s.res.metal = 1e9;
    const free = s.tiles.map((t, i) => i).filter(i => !s.tiles[i].b && s.tiles[i].f === 'none' && S.open(s, i));
    S.build(s, free[0], 'mine'); S.build(s, free[1], 'lab'); S.build(s, free[2], 'solar'); S.build(s, free[3], 'solar');
    s.pop = 2; // mine needs 2, lab needs 3
    const even = S.rates(s); expect(even.staffBy.metal).toBeCloseTo(0.4);
    s.prio = 'metal'; const pm = S.rates(s); expect(pm.staffBy.metal).toBe(1); expect(pm.staffBy.sci).toBe(0);
    expect(pm.tileOut[free[0]]).toBeGreaterThan(even.tileOut[free[0]]);
  });
  it('old saves never lose a stage they already reached', () => {
    const s = S.newState(5);
    // A v1.4 save: stage 4 shown, but its terraforming is now below the raised stage-4 threshold.
    const old = JSON.parse(JSON.stringify({ ...s, tf: S.stageAt(s, 4) * 0.8, seen: 4 }));
    const l = S.load(old)!;
    expect(S.stage(l)).toBe(4); expect(l.tf).toBe(S.stageAt(l, 4));
    // A megaproject built implies its stage, even with no 'seen' recorded.
    const o2 = JSON.parse(JSON.stringify({ ...s, tf: 10, mega: { comet: 1 } })); delete o2.seen;
    expect(S.stage(S.load(o2)!)).toBe(4);
    // Terraforming above the threshold is kept as it is.
    const o3 = JSON.parse(JSON.stringify({ ...s, tf: S.stageAt(s, 2) * 1.5, seen: 2 }));
    expect(S.load(o3)!.tf).toBe(S.stageAt(s, 2) * 1.5);
  });
  it('traders: offered mid-game, sell for metal, expire, and old saves load without them', () => {
    const s = S.newState(4); s.tf = S.stageAt(s, 2); s.time = 500; s.nextEvent = 1;
    const orig = Math.random; Math.random = () => 0.999; // the roll lands on the trader
    const ev = S.tick(s, 1); Math.random = orig;
    expect(ev.some(e => e.t === 'trade')).toBe(true); expect(S.tradeOpen(s)).toBe(true);
    const tr = s.trade!; expect(tr.want).toBe('sci');
    s.res.metal = tr.pay - 1; expect(S.acceptTrade(s)).toBe('Not enough metal');
    s.res.metal = tr.pay + 10; const sci = s.res.sci;
    expect(S.acceptTrade(s)).toBeNull(); expect(s.res.metal).toBeCloseTo(10); expect(s.res.sci).toBeCloseTo(sci + tr.get);
    expect(s.trade).toBeNull(); expect(s.ach).toContain('trade');
    s.trade = { want: 'oxy', get: 5, pay: 5, until: s.time + 2 }; S.tick(s, 3); expect(S.canTrade(s)).toBe('The ship has gone');
    const o = JSON.parse(JSON.stringify(s)); delete o.trade; expect(S.load(o)!.trade).toBeNull();
    // Before Clouds there are no traders.
    const e = S.newState(4); e.time = 500; e.nextEvent = 1; Math.random = () => 0.999; S.tick(e, 1); Math.random = orig; expect(e.trade).toBeNull();
  });
  it('formats big numbers', () => {
    expect(fmt(0)).toBe('0'); expect(fmt(0.5)).toBe('0.5'); expect(fmt(999)).toBe('999');
    expect(fmt(1234)).toBe('1.23K'); expect(fmt(12.5e6)).toBe('12.5M'); expect(fmt(1e40)).toMatch(/e40/);
  });
});
