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
  it('formats big numbers', () => {
    expect(fmt(0)).toBe('0'); expect(fmt(0.5)).toBe('0.5'); expect(fmt(999)).toBe('999');
    expect(fmt(1234)).toBe('1.23K'); expect(fmt(12.5e6)).toBe('12.5M'); expect(fmt(1e40)).toMatch(/e40/);
  });
});
