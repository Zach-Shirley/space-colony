// Drawing: the colony map seen from above, and a little globe of the whole planet.
import { B, BId, STAGES } from './data';
import * as S from './sim';

type RGB = [number, number, number];
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const css = (c: RGB, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
const smooth = (x: number, a: number, b: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const GREEN: RGB = [78, 138, 64], BLUE: RGB = [120, 185, 255], WATER: RGB = [40, 110, 190];

// How far along terraforming is, 0..1, smooth between stages.
export function progress(s: S.State) {
  const k = S.stage(s); if (k >= STAGES.length - 1) return 1;
  const a = S.stageAt(s, k), b = S.stageAt(s, k + 1);
  return (k + Math.min(1, (s.tf - a) / (b - a))) / (STAGES.length - 1);
}

function hash(n: number) { n = Math.imul(n ^ (n >>> 16), 0x45d9f3b); n = Math.imul(n ^ (n >>> 16), 0x45d9f3b); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; }

// Pad colours by job, so buildings read apart at a glance.
const ROLE: Partial<Record<BId, string>> = {
  mine: '#b58c6c', drill: '#b58c6c', smelter: '#b58c6c',
  solar: '#d9c26a', wind: '#d9c26a', reactor: '#d9c26a',
  farm: '#7fbf9a', oxy: '#7fbf9a', dome: '#7fbf9a',
  lab: '#8fb0e0', inst: '#8fb0e0',
  hab: '#c9c2cc', arco: '#c9c2cc',
  terra: '#b79ad9', port: '#e0a080', park: '#9fd48a',
};

interface Walker { x: number; y: number; tx: number; ty: number; sp: number; c: number }

export class View {
  ctx: CanvasRenderingContext2D;
  w = 0; h = 0; dpr = 1;
  ts = 40; cx = 0; cy = 0; zoom = 0; // zoom eases toward the open map size
  walkers: Walker[] = [];
  meteors: { i: number; t0: number }[] = [];
  clock = 0;
  globeCv = document.createElement('canvas');
  globeKey = '';
  bg = document.createElement('canvas');
  bgKey = '';
  height: Float32Array | null = null;
  heightSeed = -1;
  avoid: { x: number; y: number; w: number; h: number } | null = null; // the trade offer pill; the ship keeps clear of it

  constructor(public cv: HTMLCanvasElement) { this.ctx = cv.getContext('2d')!; }

  resize() {
    const r = this.cv.getBoundingClientRect();
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.w = r.width; this.h = r.height;
    this.cv.width = Math.round(r.width * this.dpr); this.cv.height = Math.round(r.height * this.dpr);
  }

  layout(s: S.State, dt: number) {
    const target = S.size(s) + 0.7;
    this.zoom = this.zoom ? this.zoom + (target - this.zoom) * Math.min(1, dt * 3) : target;
    this.ts = Math.min(110, this.w / this.zoom, (this.h - 76) / this.zoom);
    this.cx = this.w / 2; this.cy = 34 + (this.h - 76) / 2;
  }

  tileAt(px: number, py: number) {
    const x = Math.floor((px - this.cx) / this.ts + 4.5), y = Math.floor((py - this.cy) / this.ts + 4.5);
    if (x < 0 || y < 0 || x >= S.N || y >= S.N) return -1;
    return S.idx(x, y);
  }

  draw(s: S.State, r: S.Rates, ui: { sel: number; mode: BId | null; t: number; dt: number }) {
    const c = this.ctx, p = S.planet(s), u = progress(s), k = S.stage(s), t = ui.t;
    this.clock = t;
    const fk = k >= p.lake ? Math.max(k, 4) : Math.min(k, 3); // when craters show water
    this.layout(s, ui.dt);
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const ground = mix(mix(p.ground, [p.ground[0] * 0.8, p.ground[1] * 0.75, p.ground[2] * 0.75], smooth(u, 0.3, 0.45)), GREEN, smooth(u, 0.55, 0.95));
    const ts = this.ts, ox = this.cx - 4.5 * ts, oy = this.cy - 4.5 * ts;
    // The ground, features, plants and grid only change now and then: draw them once into a cached layer.
    const key = `${this.w}|${this.h}|${this.dpr}|${ts.toFixed(2)}|${fk}|${k}|${Math.round(u * 200)}|${S.size(s)}|${s.seed}|${s.world}|` + s.tiles.map(x => x.f[0] + (x.b ? 1 : 0)).join('');
    if (key !== this.bgKey) {
      this.bgKey = key;
      this.bg.width = this.cv.width; this.bg.height = this.cv.height;
      const main = this.ctx; this.ctx = this.bg.getContext('2d')!; this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      const c = this.ctx;
      // The land beyond the colony.
      c.fillStyle = css(mix(ground, [0, 0, 0], 0.35)); c.fillRect(0, 0, this.w, this.h);
      // Speckled terrain outside the grid.
      const spk = Math.ceil(this.w / ts) + 2;
      for (let gy = -3; gy < spk + 3; gy++) for (let gx = -3; gx < spk + 3; gx++) {
        const h = hash(gx * 733 + gy * 9151 + s.seed);
        if (h < 0.55) continue;
        const x = ox + (gx - 3) * ts + h * ts, y = oy + (gy - 3) * ts + hash(h * 1e6) * ts;
        c.fillStyle = css(mix(ground, k >= 7 && h > 0.8 ? [40, 90, 45] : [0, 0, 0], 0.45), 0.6);
        c.beginPath(); c.arc(x, y, ts * (0.06 + h * 0.12), 0, 7); c.fill();
      }
      // Tiles.
      for (let i = 0; i < S.N * S.N; i++) {
        const tx = ox + (i % S.N) * ts, ty = oy + Math.floor(i / S.N) * ts, tile = s.tiles[i], open = S.open(s, i);
        const h = hash(i * 31 + s.seed);
        c.fillStyle = css(mix(ground, [255, 255, 255], (h - 0.5) * 0.08));
        c.fillRect(tx + 0.5, ty + 0.5, ts - 1, ts - 1);
        this.feature(tile.f, tx, ty, ts, fk, t, h, false);
        if (!tile.b && tile.f === 'none') this.plants(tx, ty, ts, k, h);
        if (!open) { c.fillStyle = 'rgba(10,6,12,0.55)'; c.fillRect(tx, ty, ts, ts); }
      }
      // Grid lines and the edge of the surveyed land.
      c.strokeStyle = 'rgba(0,0,0,0.18)'; c.lineWidth = 1;
      for (let j = 0; j <= S.N; j++) { c.beginPath(); c.moveTo(ox + j * ts, oy); c.lineTo(ox + j * ts, oy + S.N * ts); c.moveTo(ox, oy + j * ts); c.lineTo(ox + S.N * ts, oy + j * ts); c.stroke(); }
      const half = (S.size(s) - 1) / 2;
      c.strokeStyle = 'rgba(255,220,180,0.45)'; c.setLineDash([6, 5]); c.lineWidth = 1.5;
      c.strokeRect(ox + (4 - half) * ts, oy + (4 - half) * ts, (half * 2 + 1) * ts, (half * 2 + 1) * ts); c.setLineDash([]);
      this.ctx = main;
    }
    c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(this.bg, 0, 0); c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    for (let i = 0; i < S.N * S.N; i++) {
      const tile = s.tiles[i], tx = ox + (i % S.N) * ts, ty = oy + Math.floor(i / S.N) * ts;
      if (tile.f !== 'none' && tile.f !== 'ice' && S.open(s, i)) this.feature(tile.f, tx, ty, ts, fk, t, hash(i * 31 + s.seed), true);
      if (tile.b) this.building(tile.b, tile.l, tx, ty, ts, t, r, i, s);
    }
    this.people(s, ox, oy, ts, ui.dt);
    this.ambient(s, ox, oy, ts, t, r);
    this.megaFx(s, ox, oy, ts, t);
    if (S.tradeOpen(s)) this.trader(s, t);
    // Build mode: show where it can go, glow where it fits best.
    if (ui.mode) {
      const feat = B[ui.mode].feat, a = 0.35 + 0.25 * Math.sin(t * 5);
      for (let i = 0; i < S.N * S.N; i++) {
        const tile = s.tiles[i]; if (tile.b || tile.f === 'crater' || !S.open(s, i)) continue;
        const tx = ox + (i % S.N) * ts, ty = oy + Math.floor(i / S.N) * ts;
        c.strokeStyle = feat && tile.f === feat ? `rgba(255,214,106,${a + 0.3})` : `rgba(255,255,255,${a})`;
        c.lineWidth = feat && tile.f === feat ? 3 : 1.5; c.strokeRect(tx + 3, ty + 3, ts - 6, ts - 6);
      }
    }
    if (ui.sel >= 0) {
      const tx = ox + (ui.sel % S.N) * ts, ty = oy + Math.floor(ui.sel / S.N) * ts;
      c.strokeStyle = '#ffd46a'; c.lineWidth = 3; c.strokeRect(tx + 1.5, ty + 1.5, ts - 3, ts - 3);
    }
    // Weather: cloud shadows and rain once the sky has some air.
    if (k >= 2) {
      c.fillStyle = `rgba(0,0,0,${0.08 + 0.05 * smooth(u, 0.25, 0.5)})`;
      for (let j = 0; j < 4; j++) {
        const x = ((t * 12 + j * 397) % (this.w + 400)) - 200, y = (hash(j + 7) * this.h);
        c.beginPath(); c.ellipse(x, y, 120, 50, 0.3, 0, 7); c.fill();
      }
    }
    if (k >= 3 && Math.sin(t * 0.07) > 0.55) {
      c.strokeStyle = 'rgba(190,220,255,0.35)'; c.lineWidth = 1;
      for (let j = 0; j < 60; j++) {
        const x = (hash(j * 13) * this.w + t * 90) % this.w, y = (hash(j * 29) * this.h + t * 500 * (0.8 + hash(j) * 0.4)) % this.h;
        c.beginPath(); c.moveTo(x, y); c.lineTo(x - 3, y + 10); c.stroke();
      }
    }
    // Meteors: a streak, then a flash where it lands.
    this.meteors = this.meteors.filter(m => t - m.t0 < 2.2);
    for (const m of this.meteors) {
      const a = t - m.t0, mx = ox + (m.i % S.N + 0.5) * ts, my = oy + (Math.floor(m.i / S.N) + 0.5) * ts;
      if (a < 0.8) {
        const q = a / 0.8, sx = mx + (1 - q) * this.w * 0.6, sy = my - (1 - q) * this.h * 0.8;
        c.strokeStyle = 'rgba(255,210,150,0.9)'; c.lineWidth = 3; c.beginPath(); c.moveTo(sx, sy); c.lineTo(sx + 40, sy - 55); c.stroke();
        c.fillStyle = '#fff4d0'; c.beginPath(); c.arc(sx, sy, 4, 0, 7); c.fill();
      } else {
        const q = (a - 0.8) / 1.4;
        c.fillStyle = `rgba(255,190,110,${0.7 * (1 - q)})`; c.beginPath(); c.arc(mx, my, ts * (0.3 + q * 0.9), 0, 7); c.fill();
      }
    }
    // Dust storm: an orange haze and blowing grit.
    if (r.storm) {
      c.fillStyle = 'rgba(190,110,60,0.35)'; c.fillRect(0, 0, this.w, this.h);
      c.fillStyle = 'rgba(230,170,120,0.55)';
      for (let j = 0; j < 90; j++) {
        const x = (hash(j * 17) * this.w + t * (260 + hash(j) * 200)) % this.w, y = (hash(j * 41) * this.h + Math.sin(t * 2 + j) * 8);
        c.fillRect(x, y, 6, 1.5);
      }
    }
    // Haze at the top: dusty at first, blue later.
    const sky = mix(p.sky, BLUE, smooth(u, 0.2, 0.9));
    const g = c.createLinearGradient(0, 0, 0, this.h * 0.35);
    g.addColorStop(0, css(sky, 0.55)); g.addColorStop(1, css(sky, 0));
    c.fillStyle = g; c.fillRect(0, 0, this.w, this.h * 0.35);
    // The globe in the corner.
    const gs = Math.max(52, Math.min(110, this.w * 0.11));
    this.globe(s, t, 64);
    this.globeExtras(c, s, 8, 8, gs, t, true);
    c.drawImage(this.globeCv, 8, 8, gs, gs);
    this.globeExtras(c, s, 8, 8, gs, t);
  }

  // Megaprojects seen from the ground: mirrors glint, comets fly over, the elevator cable climbs, the ring arcs across the sky.
  megaFx(s: S.State, ox: number, oy: number, ts: number, t: number) {
    const c = this.ctx, hq = 4 * S.N + 4, hx = ox + (hq % S.N + 0.5) * ts, hy = oy + (Math.floor(hq / S.N) + 0.5) * ts;
    const ring = S.mg(s, 'ring'), mir = S.mg(s, 'mirror'), com = S.mg(s, 'comet'), el = S.mg(s, 'elevator');
    if (ring) {
      // A wide band across the sky, built segment by segment from the left.
      const cx = this.w / 2, cy = this.h * 1.25, rx = this.w * 0.9, ry = this.h * 1.12, a0 = Math.PI * 1.08, a1 = a0 + (Math.PI * 0.84) * ring / 10;
      c.lineCap = 'round';
      c.strokeStyle = 'rgba(220,230,255,0.10)'; c.lineWidth = 14; c.beginPath(); c.ellipse(cx, cy, rx, ry, 0, a0, a1); c.stroke();
      c.strokeStyle = 'rgba(235,240,255,0.45)'; c.lineWidth = 2.5; c.beginPath(); c.ellipse(cx, cy, rx, ry, 0, a0, a1); c.stroke();
      for (let j = 0; j < ring * 6; j++) {
        const a = a0 + (a1 - a0) * (j + 0.5) / (ring * 6);
        if (Math.sin(t * 2 + j * 1.7) > 0.6) { c.fillStyle = '#fff6d8'; c.fillRect(cx + Math.cos(a) * rx - 1, cy + Math.sin(a) * ry - 1, 2.5, 2.5); }
      }
      c.lineCap = 'butt';
    }
    if (mir) {
      for (let j = 0; j < mir * 2; j++) {
        const x = ((hash(j * 7 + 3) * this.w + t * (6 + j)) % (this.w + 40)) - 20, y = 40 + hash(j * 11) * this.h * 0.14;
        const tw = 0.5 + 0.5 * Math.sin(t * 3 + j * 2.1), z = 3 + tw * 2;
        c.fillStyle = `rgba(255,248,215,${0.5 + 0.5 * tw})`;
        c.beginPath(); c.moveTo(x, y - z); c.lineTo(x + z * 0.6, y); c.lineTo(x, y + z); c.lineTo(x - z * 0.6, y); c.closePath(); c.fill();
      }
      c.fillStyle = `rgba(255,236,170,${0.03 * mir})`; c.fillRect(0, 0, this.w, this.h); // a warmer light over everything
    }
    if (com) {
      // A comet every so often, more of them with more tugs.
      const cyc = 34 - com * 4, ph = (t + 7) % cyc;
      if (ph < 3) {
        const q = ph / 3, j = Math.floor((t + 7) / cyc), y0 = 30 + hash(j * 5) * this.h * 0.2;
        const x = -60 + q * (this.w + 120), y = y0 + q * this.h * 0.18;
        const g = c.createLinearGradient(x, y, x - 110, y - 22);
        g.addColorStop(0, 'rgba(210,240,255,0.9)'); g.addColorStop(1, 'rgba(160,210,255,0)');
        c.strokeStyle = g; c.lineWidth = 4; c.lineCap = 'round'; c.beginPath(); c.moveTo(x, y); c.lineTo(x - 110, y - 22); c.stroke(); c.lineCap = 'butt';
        c.fillStyle = '#f4fbff'; c.beginPath(); c.arc(x, y, 3.5, 0, 7); c.fill();
      }
    }
    if (el) {
      // The cable rises from the Lander; it reaches the top of the sky when finished.
      const top = hy - (hy + 10) * el / 5, z = ts / 40;
      // See-through where it crosses the colony, so the buildings under it stay readable.
      c.save(); c.globalAlpha = 0.45; c.beginPath(); c.rect(0, oy, this.w, this.h); c.clip(); this.cable(hx, hy, top, z); c.restore();
      c.save(); c.beginPath(); c.rect(0, 0, this.w, oy); c.clip(); this.cable(hx, hy, top, z); c.restore();
      if (el < 5) { c.fillStyle = '#ffb35c'; c.fillRect(hx - 4 * z, top - 2 * z, 8 * z, 3 * z); if (Math.sin(t * 6) > 0) { c.fillStyle = '#fff'; c.fillRect(hx - 1, top - 4 * z, 2, 2); } }
      const q = (Math.sin(t * 0.35) + 1) / 2, cyy = hy - (hy - top) * q;
      c.fillStyle = '#f2f0f4'; c.fillRect(hx - 3.5 * z, cyy - 5 * z, 7 * z, 10 * z);
      c.fillStyle = '#6fd3c7'; c.fillRect(hx - 2 * z, cyy - 3 * z, 4 * z, 2 * z);
    }
  }

  // A trade ship parked high in the sky, blinking, while its offer lasts.
  private trader(s: S.State, t: number) {
    const c = this.ctx, left = s.trade!.until - s.time, arrive = Math.min(1, (60 - left) / 3), leave = Math.min(1, left / 3);
    const x = this.w * 0.8 + (1 - arrive) * this.w * 0.3 - (1 - leave) * this.w * 0.3, z = Math.max(0.8, Math.min(1.4, this.w / 700));
    let y0 = 70;
    // Keep clear of the offer pill: if the ship would overlap it, park just below it.
    const a = this.avoid, hw = 24 * z, hh = 14 * z;
    if (a && x + hw > a.x - 6 && x - hw < a.x + a.w + 6 && y0 + hh + 4 > a.y - 6 && y0 - hh - 4 < a.y + a.h + 6) y0 = a.y + a.h + hh + 12;
    const y = y0 + Math.sin(t * 1.3) * 4;
    c.save(); c.translate(x, y); c.scale(z, z);
    c.fillStyle = 'rgba(255,190,110,0.25)'; c.beginPath(); c.ellipse(-22, 0, 10 + Math.sin(t * 20) * 2, 3, 0, 0, 7); c.fill();
    c.fillStyle = '#d9d4e6'; c.beginPath(); c.moveTo(18, 0); c.lineTo(6, -7); c.lineTo(-14, -7); c.lineTo(-18, 0); c.lineTo(-14, 7); c.lineTo(6, 7); c.closePath(); c.fill();
    c.fillStyle = '#8f86b0'; c.fillRect(-10, -12, 10, 5); c.fillRect(-10, 7, 10, 5);
    c.fillStyle = '#6fd3c7'; c.fillRect(4, -3, 6, 4);
    if (Math.sin(t * 5) > 0) { c.fillStyle = '#ffd27a'; c.beginPath(); c.arc(-14, -9, 1.8, 0, 7); c.fill(); }
    c.restore();
  }

  private cable(hx: number, hy: number, top: number, z: number) {
    const c = this.ctx;
    c.strokeStyle = 'rgba(0,0,0,0.25)'; c.lineWidth = 3 * z; c.beginPath(); c.moveTo(hx + 4, hy + 4); c.lineTo(hx + 4 + (hy - top) * 0.05, top + 4); c.stroke();
    c.strokeStyle = '#d8dce6'; c.lineWidth = 2.2 * z; c.beginPath(); c.moveTo(hx, hy); c.lineTo(hx, top); c.stroke();
    c.strokeStyle = 'rgba(255,255,255,0.6)'; c.lineWidth = 0.8 * z; c.beginPath(); c.moveTo(hx - 0.6 * z, hy); c.lineTo(hx - 0.6 * z, top); c.stroke();
  }

  // Ring and mirrors around a drawn globe (corner globe and the World tab's).
  globeExtras(c: CanvasRenderingContext2D, s: S.State, x: number, y: number, size: number, t: number, back = false) {
    const ring = S.mg(s, 'ring'), mir = S.mg(s, 'mirror'), cx = x + size / 2, cy = y + size / 2, R = size / 2;
    if (back) {
      if (ring > 5) { c.strokeStyle = 'rgba(235,240,255,0.6)'; c.lineWidth = Math.max(1.5, size * 0.03); c.beginPath(); c.ellipse(cx, cy, R * 1.3, R * 0.32, -0.25, Math.PI, Math.PI * 2 * ring / 10); c.stroke(); }
      return;
    }
    if (mir) for (let j = 0; j < mir; j++) {
      const a = t * 0.4 + j * Math.PI * 2 / mir, px = cx + Math.cos(a) * R * 1.12, py = cy + Math.sin(a) * R * 0.35;
      if (Math.sin(a) < 0 && Math.hypot(px - cx, py - cy) < R) continue; // behind the planet
      c.fillStyle = '#fff3c4'; c.fillRect(px - 1.5, py - 1.5, 3, 3);
    }
    if (ring) {
      const a1 = Math.PI * 2 * ring / 10;
      c.strokeStyle = 'rgba(235,240,255,0.85)'; c.lineWidth = Math.max(1.5, size * 0.03);
      c.beginPath(); c.ellipse(cx, cy, R * 1.3, R * 0.32, -0.25, 0, Math.min(a1, Math.PI)); c.stroke(); // the near half sits in front
    }
  }

  feature(f: string, x: number, y: number, ts: number, k: number, t: number, h: number, anim: boolean) {
    const c = this.ctx, mx = x + ts / 2, my = y + ts / 2;
    if (anim) {
      if (f === 'ore' && Math.sin(t * 3 + h * 40) > 0.96) { c.fillStyle = '#fff'; c.fillRect(mx - 1, my - ts * 0.2, 2, 2); }
      if (f === 'crater' && k >= 4) { c.strokeStyle = 'rgba(255,255,255,0.35)'; c.lineWidth = 1; c.beginPath(); c.arc(mx, my, ts * (0.1 + ((t * 0.3 + h) % 1) * 0.28), 0, 7); c.stroke(); }
      if (f === 'vent') for (let j = 0; j < 3; j++) {
        const ph = (t * 0.6 + j / 3) % 1;
        c.fillStyle = `rgba(230,230,230,${0.35 * (1 - ph)})`;
        c.beginPath(); c.arc(mx + Math.sin(ph * 6 + j) * ts * 0.06, my - ph * ts * 0.45, ts * (0.08 + ph * 0.1), 0, 7); c.fill();
      }
      return;
    }
    if (f === 'ore') {
      for (let j = 0; j < 3; j++) {
        const a = x + ts * (0.25 + 0.25 * j), b = y + ts * (0.35 + 0.3 * hash(j + h * 99)), r = ts * 0.11;
        c.fillStyle = j === 1 ? '#8fe3e0' : '#b48cff';
        c.beginPath(); c.moveTo(a, b - r * 1.6); c.lineTo(a + r, b); c.lineTo(a, b + r); c.lineTo(a - r, b); c.closePath(); c.fill();
      }
    } else if (f === 'ice') {
      c.fillStyle = k >= 4 ? 'rgba(120,190,240,0.85)' : 'rgba(225,240,255,0.85)';
      c.beginPath(); c.ellipse(mx - ts * 0.1, my, ts * 0.28, ts * 0.18, 0.4, 0, 7); c.fill();
      c.beginPath(); c.ellipse(mx + ts * 0.18, my + ts * 0.15, ts * 0.14, ts * 0.1, -0.3, 0, 7); c.fill();
    } else if (f === 'crater') {
      if (k >= 4) {
        if (k >= 5) { c.fillStyle = 'rgba(90,150,70,0.9)'; c.beginPath(); c.arc(mx, my, ts * 0.46, 0, 7); c.fill(); }
        c.fillStyle = css(WATER); c.beginPath(); c.arc(mx, my, ts * 0.4, 0, 7); c.fill();
      } else {
        const g = c.createRadialGradient(mx, my, ts * 0.05, mx, my, ts * 0.45);
        g.addColorStop(0, 'rgba(0,0,0,0.55)'); g.addColorStop(0.8, 'rgba(0,0,0,0.25)'); g.addColorStop(1, 'rgba(255,255,255,0.12)');
        c.fillStyle = g; c.beginPath(); c.arc(mx, my, ts * 0.45, 0, 7); c.fill();
      }
    } else if (f === 'vent') {
      c.fillStyle = '#3b3036'; c.beginPath(); c.arc(mx, my, ts * 0.22, 0, 7); c.fill();
      c.fillStyle = '#ff8a4c'; c.beginPath(); c.arc(mx, my, ts * 0.08, 0, 7); c.fill();
    }
  }

  plants(x: number, y: number, ts: number, k: number, h: number) {
    if (k < 5) return;
    const c = this.ctx;
    const n = k >= 7 ? 3 : k >= 6 ? 5 : 4;
    for (let j = 0; j < n; j++) {
      const a = x + ts * (0.15 + 0.7 * hash(j * 7 + h * 1e5)), b = y + ts * (0.15 + 0.7 * hash(j * 11 + h * 3e5));
      if (k >= 7) {
        c.fillStyle = 'rgba(0,0,0,0.25)'; c.beginPath(); c.arc(a + 2, b + 2, ts * 0.13, 0, 7); c.fill();
        c.fillStyle = j % 2 ? '#2f6b34' : '#3f8a3c'; c.beginPath(); c.arc(a, b, ts * 0.13, 0, 7); c.fill();
      } else {
        c.fillStyle = k >= 6 ? '#6cab4c' : 'rgba(120,160,80,0.7)';
        c.beginPath(); c.arc(a, b, ts * (k >= 6 ? 0.06 : 0.04), 0, 7); c.fill();
      }
    }
  }

  building(b: BId, L: number, x: number, y: number, ts: number, t: number, r: S.Rates, i: number, s: S.State) {
    const c = this.ctx, mx = x + ts / 2, my = y + ts / 2, z = ts / 40;
    const d = B[b], dark = d.power < 0 && r.power < 0.999 && Math.sin(t * 6 + i) > 0;
    // Pad.
    c.fillStyle = 'rgba(0,0,0,0.28)'; this.rr(x + 4 * z, y + 5 * z, ts - 6 * z, ts - 6 * z, 5 * z); c.fill();
    c.fillStyle = dark ? '#4a4248' : '#8d8590'; this.rr(x + 3 * z, y + 3 * z, ts - 6 * z, ts - 6 * z, 5 * z); c.fill();
    c.fillStyle = dark ? '#5a5258' : ROLE[b] ?? '#a69ea9'; this.rr(x + 4 * z, y + 4 * z, ts - 8 * z, ts - 9 * z, 4 * z); c.fill();
    const circ = (ax: number, ay: number, rad: number, col: string) => { c.fillStyle = col; c.beginPath(); c.arc(ax, ay, rad, 0, 7); c.fill(); };
    const on = !dark;
    switch (b) {
      case 'hq': {
        circ(mx, my, 13 * z, '#d9d3dc'); circ(mx, my, 9 * z, '#b5adb9');
        for (let j = 0; j < 4; j++) { const a = j * Math.PI / 2 + Math.PI / 4; c.strokeStyle = '#6c6470'; c.lineWidth = 2 * z; c.beginPath(); c.moveTo(mx + Math.cos(a) * 12 * z, my + Math.sin(a) * 12 * z); c.lineTo(mx + Math.cos(a) * 17 * z, my + Math.sin(a) * 17 * z); c.stroke(); }
        circ(mx, my, 3 * z, Math.sin(t * 3) > 0 ? '#ff9a5c' : '#7a4a30'); break;
      }
      case 'solar': {
        c.fillStyle = '#1f3c78'; c.fillRect(mx - 13 * z, my - 10 * z, 26 * z, 20 * z);
        c.strokeStyle = '#6f9be0'; c.lineWidth = 1;
        for (let j = 1; j < 4; j++) { c.beginPath(); c.moveTo(mx - 13 * z + j * 6.5 * z, my - 10 * z); c.lineTo(mx - 13 * z + j * 6.5 * z, my + 10 * z); c.stroke(); }
        c.beginPath(); c.moveTo(mx - 13 * z, my); c.lineTo(mx + 13 * z, my); c.stroke();
        c.fillStyle = `rgba(255,255,255,${0.15 + 0.1 * Math.sin(t + i)})`; c.fillRect(mx - 13 * z, my - 10 * z, 10 * z, 20 * z); break;
      }
      case 'mine': {
        circ(mx, my + 3 * z, 11 * z, '#4a3528'); circ(mx, my + 3 * z, 7 * z, '#2a1d16');
        c.strokeStyle = '#d8b06a'; c.lineWidth = 2 * z; c.beginPath(); c.moveTo(mx - 9 * z, my + 6 * z); c.lineTo(mx, my - 12 * z); c.lineTo(mx + 9 * z, my + 6 * z); c.stroke();
        const a = on ? t * 3 : 0; c.beginPath(); c.arc(mx, my - 10 * z, 4 * z, a, a + 5); c.stroke(); break;
      }
      case 'park': {
        // A fountain with a few trees.
        for (const [ax, ay] of [[-10, -9], [10, -8], [-9, 10], [11, 9]]) { circ(mx + ax * z, my + ay * z + 1.5 * z, 4.5 * z, 'rgba(0,0,0,0.2)'); circ(mx + ax * z, my + ay * z, 4.5 * z, '#4f8f45'); circ(mx + ax * z - 1.2 * z, my + ay * z - 1.2 * z, 2 * z, '#6fb35f'); }
        circ(mx, my, 8 * z, '#cfc6b8'); circ(mx, my, 6 * z, '#5aa8e0');
        if (on) for (let j = 0; j < 6; j++) { const a = j * 1.05 + t * 0.5, ph = (t * 1.4 + j / 6) % 1; circ(mx + Math.cos(a) * ph * 5 * z, my + Math.sin(a) * ph * 5 * z - Math.sin(ph * Math.PI) * 4 * z, 1.1 * z, `rgba(220,245,255,${1 - ph})`); }
        circ(mx, my - 1 * z, 1.6 * z, '#e8f6ff'); break;
      }
      case 'oxy': {
        circ(mx - 5 * z, my + 2 * z, 9 * z, '#e8f2f8'); circ(mx - 5 * z, my + 2 * z, 6 * z, '#bfe3f2');
        c.fillStyle = '#c9c2cc'; c.fillRect(mx + 4 * z, my - 10 * z, 7 * z, 20 * z);
        if (on) for (let j = 0; j < 3; j++) { const ph = (t * 0.8 + j / 3) % 1; circ(mx + 7 * z + Math.sin(ph * 9) * 2 * z, my - 10 * z - ph * 12 * z, (1.5 + ph * 2) * z, `rgba(160,230,255,${1 - ph})`); }
        break;
      }
      case 'farm': {
        circ(mx, my, 14 * z, 'rgba(210,240,255,0.35)');
        for (let j = -2; j <= 2; j++) { c.fillStyle = on ? '#57b04a' : '#4d6b45'; c.fillRect(mx - 10 * z, my + j * 4.5 * z - 1.5 * z, 20 * z, 3 * z); }
        c.strokeStyle = 'rgba(255,255,255,0.6)'; c.lineWidth = 1; c.beginPath(); c.arc(mx, my, 14 * z, 0, 7); c.stroke(); break;
      }
      case 'hab': {
        circ(mx, my, 13 * z, '#efe8ea'); circ(mx - 3 * z, my - 3 * z, 9 * z, '#ffffff');
        for (let j = 0; j < 5; j++) { const a = j * 1.256 + 0.3; circ(mx + Math.cos(a) * 9 * z, my + Math.sin(a) * 9 * z, 1.6 * z, on && (Math.sin(t * 0.5 + j * 2 + i) > -0.3) ? '#ffcf6a' : '#6b6470'); }
        break;
      }
      case 'lab': {
        c.fillStyle = '#d9d5e2'; c.fillRect(mx - 12 * z, my - 4 * z, 24 * z, 14 * z);
        c.fillStyle = '#6fd3c7'; c.fillRect(mx - 9 * z, my, 18 * z, 3 * z);
        const a = t * 0.7 + i; c.strokeStyle = '#efefef'; c.lineWidth = 2 * z;
        c.beginPath(); c.arc(mx, my - 9 * z, 6 * z, a, a + Math.PI); c.stroke(); circ(mx, my - 9 * z, 1.6 * z, '#ff9a5c'); break;
      }
      case 'terra': {
        circ(mx, my, 11 * z, '#e2dcea'); circ(mx, my, 7 * z, '#8a76b0'); circ(mx, my, 3 * z, '#efe6ff');
        if (on) for (let j = 0; j < 4; j++) { const ph = (t * 0.4 + j / 4) % 1; circ(mx + ph * 10 * z, my - ph * 18 * z, (4 + ph * 8) * z, `rgba(240,220,210,${0.5 * (1 - ph)})`); }
        break;
      }
      case 'smelter': {
        c.fillStyle = '#3e3438'; c.fillRect(mx - 12 * z, my - 10 * z, 24 * z, 20 * z);
        c.fillStyle = on ? `rgba(255,${120 + 40 * Math.sin(t * 4 + i)},40,1)` : '#5a3a2a'; c.fillRect(mx - 8 * z, my - 2 * z, 16 * z, 8 * z); break;
      }
      case 'drill': {
        circ(mx, my, 13 * z, '#5a4a40');
        const a = on ? t * 5 : 0; c.strokeStyle = '#e8c27a'; c.lineWidth = 3 * z;
        for (let j = 0; j < 3; j++) { const b2 = a + j * 2.09; c.beginPath(); c.moveTo(mx, my); c.lineTo(mx + Math.cos(b2) * 11 * z, my + Math.sin(b2) * 11 * z); c.stroke(); }
        circ(mx, my, 4 * z, '#2a2024'); break;
      }
      case 'wind': {
        circ(mx, my, 3 * z, '#efefef');
        const a = t * 4 + i; c.strokeStyle = '#f4f4f4'; c.lineWidth = 3 * z; c.lineCap = 'round';
        for (let j = 0; j < 3; j++) { const b2 = a + j * 2.09; c.beginPath(); c.moveTo(mx, my); c.lineTo(mx + Math.cos(b2) * 15 * z, my + Math.sin(b2) * 15 * z); c.stroke(); }
        c.lineCap = 'butt'; break;
      }
      case 'dome': {
        circ(mx, my, 16 * z, 'rgba(210,240,255,0.35)');
        for (let j = 0; j < 5; j++) circ(mx + Math.cos(j * 1.3) * 8 * z, my + Math.sin(j * 1.3) * 8 * z, 4 * z, j % 2 ? '#2f7a3a' : '#48a048');
        circ(mx, my, 5 * z, '#3c8ad0');
        c.strokeStyle = 'rgba(255,255,255,0.7)'; c.lineWidth = 1; c.beginPath(); c.arc(mx, my, 16 * z, 0, 7); c.stroke(); break;
      }
      case 'reactor': {
        circ(mx, my, 14 * z, '#3a3344');
        c.strokeStyle = on ? `rgba(190,130,255,${0.7 + 0.3 * Math.sin(t * 5)})` : '#554a60'; c.lineWidth = 4 * z;
        c.beginPath(); c.arc(mx, my, 9 * z, 0, 7); c.stroke(); circ(mx, my, 3 * z, on ? '#fff' : '#777'); break;
      }
      case 'inst': {
        c.fillStyle = '#ece6f0'; c.fillRect(mx - 14 * z, my - 12 * z, 28 * z, 24 * z);
        c.fillStyle = '#b7aec0'; for (let j = 0; j < 5; j++) c.fillRect(mx - 12 * z + j * 6 * z, my - 8 * z, 2.5 * z, 18 * z);
        c.fillStyle = '#6fd3c7'; c.fillRect(mx - 14 * z, my - 14 * z, 28 * z, 4 * z); break;
      }
      case 'arco': {
        for (let j = 0; j < 4; j++) { c.fillStyle = j % 2 ? '#d7d0dc' : '#bdb4c4'; const q = (16 - j * 4) * z; c.fillRect(mx - q + j * z, my - q - j * 2 * z, q * 2, q * 2); }
        for (let j = 0; j < 6; j++) circ(mx - 6 * z + (j % 3) * 6 * z, my - 9 * z + Math.floor(j / 3) * 6 * z, 1.4 * z, on ? '#ffcf6a' : '#666');
        break;
      }
      case 'port': {
        circ(mx, my, 16 * z, '#4b4450'); c.strokeStyle = '#ffd46a'; c.lineWidth = 1.5 * z; c.beginPath(); c.arc(mx, my, 12 * z, 0, 7); c.stroke();
        c.fillStyle = '#f2f2f2'; c.beginPath(); c.moveTo(mx, my - 12 * z); c.lineTo(mx + 5 * z, my + 6 * z); c.lineTo(mx - 5 * z, my + 6 * z); c.closePath(); c.fill();
        circ(mx, my + 7 * z, 3 * z, '#ff9a5c'); break;
      }
    }
    if (L > 1) {
      const bx = x + ts - 9 * z, by = y + 9 * z, br = Math.max(7, 7 * z);
      circ(bx, by, br, '#1d1520'); c.fillStyle = '#ffd46a'; c.font = `700 ${Math.max(9, 9 * z)}px system-ui`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(String(L), bx, by + 0.5);
    }
    if (dark && Math.sin(t * 6) > 0) { c.fillStyle = '#ff5c6c'; c.font = `${Math.max(11, 12 * z)}px system-ui`; c.textAlign = 'center'; c.fillText('⚡', x + 9 * z, y + 11 * z); }
    void s;
  }

  // Life around the colony: ore rovers, lab drones and the supply shuttle.
  ambient(s: S.State, ox: number, oy: number, ts: number, t: number, r: S.Rates) {
    const c = this.ctx, hq = 4 * S.N + 4;
    const cen = (i: number): [number, number] => [ox + (i % S.N + 0.5) * ts, oy + (Math.floor(i / S.N) + 0.5) * ts];
    const [hx, hy] = cen(hq);
    // Rovers haul ore from mines and drills back to the Lander along the grid.
    let n = 0;
    s.tiles.forEach((tile, i) => {
      if ((tile.b !== 'mine' && tile.b !== 'drill') || !S.open(s, i) || n >= 8) return;
      n++;
      const [ax, ay] = cen(i), len = Math.abs(ax - hx) + Math.abs(ay - hy); if (len < 1) return;
      const sp = ts * 0.7, ph = ((t * sp + hash(i) * len * 2) % (len * 2)), d = ph < len ? ph : len * 2 - ph, out = ph < len;
      const leg1 = Math.abs(ax - hx); let x: number, y: number, dir: number;
      if (d < leg1) { x = hx + Math.sign(ax - hx) * d; y = hy; dir = ax > hx ? 0 : Math.PI; }
      else { x = ax; y = hy + Math.sign(ay - hy) * (d - leg1); dir = ay > hy ? Math.PI / 2 : -Math.PI / 2; }
      if (!out) dir += Math.PI;
      const z = ts / 40;
      c.save(); c.translate(x + ts * 0.18, y + ts * 0.18); c.rotate(dir);
      c.fillStyle = 'rgba(0,0,0,0.3)'; c.fillRect(-5 * z + 1, -3.5 * z + 1, 10 * z, 7 * z);
      c.fillStyle = '#2a2328'; c.fillRect(-4.5 * z, -4 * z, 3 * z, 8 * z); c.fillRect(1.5 * z, -4 * z, 3 * z, 8 * z);
      c.fillStyle = r.power < 0.999 ? '#8a6a50' : '#ffb35c'; c.fillRect(-4 * z, -3 * z, 8 * z, 6 * z);
      if (!out) { c.fillStyle = '#b48cff'; c.fillRect(-2.5 * z, -1.8 * z, 4 * z, 3.6 * z); } // carrying ore home
      c.restore();
      if (S.stage(s) < 4) { c.fillStyle = 'rgba(210,160,120,0.25)'; c.beginPath(); c.arc(x + ts * 0.18 - Math.cos(dir) * 8 * z, y + ts * 0.18 - Math.sin(dir) * 8 * z, 3 * z, 0, 7); c.fill(); }
    });
    // Drones buzz around labs and institutes.
    s.tiles.forEach((tile, i) => {
      if ((tile.b !== 'lab' && tile.b !== 'inst') || !S.open(s, i)) return;
      const [mx, my] = cen(i), a = t * 1.6 + hash(i) * 6, rad = ts * 0.42;
      const x = mx + Math.cos(a) * rad, y = my + Math.sin(a * 1.3) * rad * 0.6;
      c.fillStyle = 'rgba(0,0,0,0.25)'; c.beginPath(); c.arc(x + 4, y + 6, 2, 0, 7); c.fill();
      c.fillStyle = '#e8f6ff'; c.beginPath(); c.arc(x, y, Math.max(1.8, ts * 0.04), 0, 7); c.fill();
      if (Math.sin(t * 10 + i) > 0) { c.fillStyle = '#6fd3c7'; c.fillRect(x - 0.5, y - 0.5, 1.5, 1.5); }
    });
    // A supply shuttle lands at the Lander every so often while colonists are still arriving.
    const cyc = 50, ph = (t + 20) % cyc;
    if (ph < 8 && s.pop < r.housing - 0.5) {
      const h = ph < 3 ? (3 - ph) / 3 : ph > 5 ? (ph - 5) / 3 : 0, z = ts / 40;
      const x = hx + ts * 0.9 * h, y = hy - ts * 3.5 * h * h - ts * 0.1;
      c.fillStyle = `rgba(0,0,0,${0.35 * (1 - h)})`; c.beginPath(); c.ellipse(hx, hy + ts * 0.3, 9 * z * (1 - h * 0.5), 4 * z, 0, 0, 7); c.fill();
      if (h > 0) { c.fillStyle = `rgba(255,${150 + 80 * Math.random()},80,0.9)`; c.beginPath(); c.moveTo(x - 3 * z, y + 8 * z); c.lineTo(x + 3 * z, y + 8 * z); c.lineTo(x, y + (14 + 6 * Math.random()) * z); c.closePath(); c.fill(); }
      c.fillStyle = '#f2f0f4'; c.beginPath(); c.moveTo(x, y - 10 * z); c.lineTo(x + 6 * z, y + 8 * z); c.lineTo(x - 6 * z, y + 8 * z); c.closePath(); c.fill();
      c.fillStyle = '#ff9a5c'; c.fillRect(x - 6 * z, y + 4 * z, 12 * z, 3 * z);
      c.fillStyle = '#6fd3c7'; c.beginPath(); c.arc(x, y - 2 * z, 2 * z, 0, 7); c.fill();
    }
  }

  rr(x: number, y: number, w: number, h: number, r: number) {
    const c = this.ctx; c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
  }

  people(s: S.State, ox: number, oy: number, ts: number, dt: number) {
    const spots: number[] = [];
    // In suits they stay between buildings; once there's air (Meadows) they stroll on open ground too.
    const outdoors = S.stage(s) >= 6;
    s.tiles.forEach((t, i) => { if (S.open(s, i) && (t.b || (outdoors && t.f === 'none'))) spots.push(i); });
    const want = Math.min(40, Math.floor(s.pop));
    while (this.walkers.length < want) { const i = spots[Math.floor(Math.random() * spots.length)]; this.walkers.push({ x: i % S.N + 0.5, y: Math.floor(i / S.N) + 0.5, tx: i % S.N + 0.5, ty: Math.floor(i / S.N) + 0.5, sp: 0.4 + Math.random() * 0.4, c: Math.floor(Math.random() * 4) }); }
    this.walkers.length = Math.min(this.walkers.length, want);
    const c = this.ctx, cols = outdoors ? ['#ffd2a6', '#ffe8c2', '#c9a27a', '#f0b98a'] : ['#f4f4f8', '#e8eef6', '#f6efe6', '#eaf4ff'];
    for (const w of this.walkers) {
      const dx = w.tx - w.x, dy = w.ty - w.y, d = Math.hypot(dx, dy);
      if (d < 0.05) { const i = spots[Math.floor(Math.random() * spots.length)]; w.tx = i % S.N + 0.2 + Math.random() * 0.6; w.ty = Math.floor(i / S.N) + 0.2 + Math.random() * 0.6; }
      else { const st = Math.min(d, w.sp * dt); w.x += dx / d * st; w.y += dy / d * st; }
      c.fillStyle = 'rgba(0,0,0,0.35)'; c.beginPath(); c.arc(ox + w.x * ts + 1, oy + w.y * ts + 1, Math.max(1.6, ts * 0.045), 0, 7); c.fill();
      c.fillStyle = cols[w.c]; c.beginPath(); c.arc(ox + w.x * ts, oy + w.y * ts, Math.max(1.6, ts * 0.045), 0, 7); c.fill();
    }
  }

  // The planet as a globe: oceans rise and land greens as terraforming goes on.
  globe(s: S.State, t: number, R: number, out?: HTMLCanvasElement) {
    if (this.heightSeed !== s.seed * 31 + s.world) {
      this.heightSeed = s.seed * 31 + s.world;
      const W = 128, H = 64, hm = new Float32Array(W * H), seed = this.heightSeed;
      const vn = (x: number, y: number, z: number) => {
        const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), xf = x - xi, yf = y - yi, zf = z - zi;
        const hh = (a: number, b: number, c2: number) => hash(a * 73856093 ^ b * 19349663 ^ c2 * 83492791 ^ seed);
        const l = (a: number, b: number, q: number) => a + (b - a) * (q * q * (3 - 2 * q));
        return l(l(l(hh(xi, yi, zi), hh(xi + 1, yi, zi), xf), l(hh(xi, yi + 1, zi), hh(xi + 1, yi + 1, zi), xf), yf), l(l(hh(xi, yi, zi + 1), hh(xi + 1, yi, zi + 1), xf), l(hh(xi, yi + 1, zi + 1), hh(xi + 1, yi + 1, zi + 1), xf), yf), zf);
      };
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const lon = x / W * Math.PI * 2, lat = (y / H - 0.5) * Math.PI;
        const px = Math.cos(lat) * Math.cos(lon), py = Math.sin(lat), pz = Math.cos(lat) * Math.sin(lon);
        let v = 0, a = 1, f = 1.6, n = 0;
        for (let o = 0; o < 4; o++) { v += vn(px * f + 9, py * f + 9, pz * f + 9) * a; n += a; a *= 0.5; f *= 2; }
        hm[y * W + x] = v / n;
      }
      this.height = hm;
    }
    const k = S.stage(s), u = progress(s), p = S.planet(s);
    const key = `${R}|${Math.floor(t * 8)}|${u.toFixed(3)}`;
    const cv = out ?? this.globeCv;
    if (!out && key === this.globeKey) return;
    if (!out) this.globeKey = key;
    cv.width = R; cv.height = R;
    const g = cv.getContext('2d')!, img = g.createImageData(R, R), hm = this.height!;
    const sea = 0.32 + 0.2 * smooth(u, 0.38, 1), wet = smooth(u, 0.35, 0.5);
    const land0 = p.ground, green = smooth(u, 0.55, 0.95), cap = 1.25 - 0.25 * smooth(u, 0.1, 0.9);
    const rot = t * 0.05;
    for (let y = 0; y < R; y++) for (let x = 0; x < R; x++) {
      const nx = (x + 0.5) / R * 2 - 1, ny = (y + 0.5) / R * 2 - 1, d2 = nx * nx + ny * ny;
      const o = (y * R + x) * 4;
      if (d2 > 1) { const rim = Math.max(0, 1 - (Math.sqrt(d2) - 1) * 12); if (rim > 0) { const sc = mix(p.sky, BLUE, u); img.data[o] = sc[0]; img.data[o + 1] = sc[1]; img.data[o + 2] = sc[2]; img.data[o + 3] = rim * (60 + 120 * u); } continue; }
      const nz = Math.sqrt(1 - d2), lat = Math.asin(-ny), lon = Math.atan2(nx, nz) + rot;
      const hx = Math.floor(((lon / (Math.PI * 2)) % 1 + 1) % 1 * 128), hy = Math.min(63, Math.floor((lat / Math.PI + 0.5) * 64));
      const h = hm[hy * 128 + hx];
      let col: RGB;
      if (wet > 0 && h < sea * wet + 0.0) col = mix([20, 60, 130], WATER, Math.max(0, (h - sea * 0.5) / (sea * 0.5)));
      else {
        col = mix(land0, [land0[0] * 0.6, land0[1] * 0.55, land0[2] * 0.55], Math.max(0, (h - 0.5) * 2));
        col = mix(col, h > 0.68 ? [110, 100, 90] : GREEN, green * (h > 0.68 ? 0.5 : 1));
      }
      if (Math.abs(lat) > cap - h * 0.25) col = [235, 242, 250];
      if (k >= 2) { const cl = hm[((hy * 3 + 11) % 64) * 128 + ((hx + Math.floor(t * 3)) % 128)]; if (cl > 0.62) col = mix(col, [255, 255, 255], 0.6 * smooth(u, 0.25, 0.5)); }
      const light = 0.35 + 0.65 * Math.max(0, nz * 0.7 - nx * 0.5 - ny * 0.2 + 0.25);
      img.data[o] = Math.min(255, col[0] * light); img.data[o + 1] = Math.min(255, col[1] * light); img.data[o + 2] = Math.min(255, col[2] * light); img.data[o + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  }
}
