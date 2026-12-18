import './style.css';
import { ACHS, B, BId, LEGACY, MEGAS, PLANETS, STAGES, TECHS } from './data';
import { dur, fmt, rate } from './fmt';
import { progress, View } from './render';
import * as S from './sim';

const KEY = 'space-colony.v1', MUTE = 'space-colony.muted';
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

// ---------- save ----------
function readSave(): S.State | null {
  try { const raw = localStorage.getItem(KEY); return raw ? S.load(JSON.parse(raw)) : null; } catch { return null; }
}
let hadSave = false;
let s: S.State = (() => { const x = readSave(); hadSave = !!x; return x ?? S.newState(); })();
function save() {
  if ((window as unknown as { __scNoSave?: boolean }).__scNoSave) return;
  s.last = Date.now();
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage full or blocked */ }
}

// ---------- sound ----------
let muted = localStorage.getItem(MUTE) === '1';
let actx: AudioContext | null = null;
function audio() {
  if (muted) return null;
  if (!actx) { try { actx = new AudioContext(); } catch { return null; } }
  if (actx.state === 'suspended') actx.resume();
  return actx;
}
function tone(f: number, d = 0.09, type: OscillatorType = 'sine', vol = 0.05, when = 0) {
  const a = audio(); if (!a) return;
  const o = a.createOscillator(), g = a.createGain(), t = a.currentTime + when;
  o.type = type; o.frequency.setValueAtTime(f, t);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
  o.connect(g).connect(a.destination); o.start(t); o.stop(t + d + 0.02);
}
// Filtered noise: wind for storms, a thump for meteor impacts.
function noise(d: number, f0: number, f1: number, vol: number, when = 0, type: BiquadFilterType = 'bandpass') {
  const a = audio(); if (!a) return;
  const n = Math.floor(a.sampleRate * d), buf = a.createBuffer(1, n, a.sampleRate), ch = buf.getChannelData(0);
  for (let i = 0; i < n; i++) ch[i] = Math.random() * 2 - 1;
  const src = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain(), t = a.currentTime + when;
  src.buffer = buf; f.type = type; f.Q.value = 0.8;
  f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + d);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + d * 0.3); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
  src.connect(f).connect(g).connect(a.destination); src.start(t); src.stop(t + d + 0.05);
}
function sweep(f0: number, f1: number, d: number, vol: number, when = 0) {
  const a = audio(); if (!a) return;
  const o = a.createOscillator(), g = a.createGain(), t = a.currentTime + when;
  o.type = 'sine'; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + d);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.05); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
  o.connect(g).connect(a.destination); o.start(t); o.stop(t + d + 0.02);
}
const sfx = {
  trader: () => { tone(523, 0.12, 'sine', 0.05); tone(659, 0.12, 'sine', 0.05, 0.12); tone(784, 0.2, 'sine', 0.05, 0.24); },
  storm: () => { noise(3.2, 300, 900, 0.07); noise(2.6, 700, 250, 0.05, 1.2); },
  meteor: () => { sweep(1800, 220, 0.75, 0.035); noise(0.9, 900, 60, 0.12, 0.75, 'lowpass'); tone(70, 0.6, 'sine', 0.08, 0.75); },
  build: () => { tone(330, 0.08, 'triangle'); tone(495, 0.12, 'triangle', 0.05, 0.06); },
  up: () => { tone(440, 0.07, 'triangle'); tone(660, 0.1, 'triangle', 0.05, 0.05); tone(880, 0.12, 'triangle', 0.04, 0.1); },
  tech: () => { tone(523, 0.1, 'sine'); tone(784, 0.16, 'sine', 0.05, 0.08); },
  err: () => tone(150, 0.12, 'square', 0.03),
  ach: () => [659, 784, 988, 1319].forEach((f, i) => tone(f, 0.18, 'sine', 0.045, i * 0.08)),
  stage: () => [392, 494, 587, 784, 988].forEach((f, i) => tone(f, 0.35, 'sine', 0.05, i * 0.12)),
  tap: () => tone(700, 0.03, 'sine', 0.02),
};
function setMute(m: boolean) {
  muted = m; localStorage.setItem(MUTE, m ? '1' : '0');
  $('mute-btn').textContent = m ? '🔇' : '🔊';
  if (m && actx) actx.suspend();
}

// ---------- ui state ----------
const view = new View($<HTMLCanvasElement>('cv'));
let started = false, paused = false, tab = 'build', mode: BId | null = null, sel = -1, sure = '';
let last = performance.now(), clock = 0, uiTimer = 0, leaveToast = 0, glumToast = -1e9;
let pendingAway: ReturnType<typeof S.offline> | null = null;

function toast(text: string, cls = '') {
  const el = document.createElement('div'); el.className = 'toast ' + cls; el.textContent = text;
  const box = $('toasts'); box.appendChild(el);
  while (box.children.length > (innerWidth < 600 ? 2 : 3)) box.firstChild!.remove();
  setTimeout(() => el.remove(), 3100); placeToasts();
}

// On phones the map's top row sits right under the toasts: there they stack at the bottom,
// just above the guide, build bar or tile card. If the card sits at the top, they go under it.
function placeToasts() {
  const box = $('toasts');
  if (innerWidth >= 600) { const tr = $('trade'); box.style.top = tr.hidden ? '' : tr.offsetTop + tr.offsetHeight + 4 + 'px'; box.style.bottom = ''; box.style.flexDirection = ''; return; }
  const card = $('card'), vr = $('view').getBoundingClientRect();
  if (!card.hidden && card.style.top) { box.style.top = card.offsetTop + card.offsetHeight + 6 + 'px'; box.style.bottom = 'auto'; box.style.flexDirection = ''; return; }
  let low = vr.height - 8;
  for (const id of ['guide', 'mode', 'card']) { const e = $(id); if (!e.hidden && e.offsetHeight) low = Math.min(low, e.offsetTop - 6); }
  box.style.top = 'auto'; box.style.bottom = vr.height - low + 'px'; box.style.flexDirection = 'column-reverse';
  // Still over the picked tile? Try the top of the map instead, below the stage bar and any storm banner.
  if (sel < 0 || !box.children.length) return;
  const ts = view.ts, x = view.cx + (sel % S.N - 4.5) * ts, y = view.cy + (Math.floor(sel / S.N) - 4.5) * ts;
  const hits = () => [...box.children].some(e => { const r = e.getBoundingClientRect(); return r.right > vr.left + x && r.left < vr.left + x + ts && r.bottom > vr.top + y && r.top < vr.top + y + ts; });
  if (!hits()) return;
  let top = 34;
  for (const id of ['stagebar', 'storm', 'trade']) { const e = $(id); if (!e.hidden && e.offsetHeight) top = Math.max(top, e.offsetTop + e.offsetHeight + 4); }
  box.style.top = top + 'px'; box.style.bottom = 'auto'; box.style.flexDirection = '';
  // With the card open a phone shows barely a row of map: then the toasts sit over the stage bar for their 3 s.
  if (hits()) box.style.top = '4px';
}

const GUIDE: { text: string; done: () => boolean }[] = [
  { text: 'Build a <b>Mine</b> on an ore tile ◆ for metal. Pick Mine in the Build list, then tap a tile.', done: () => S.count(s, 'mine') > 0 },
  { text: 'Colonists need air. Build an <b>Oxygen Plant</b>, best on ice ❄.', done: () => S.count(s, 'oxy') > 0 },
  { text: 'Buildings draw power ⚡ and you\'re nearly out. Build a <b>Solar Array</b>.', done: () => S.count(s, 'solar') > 0 },
  { text: 'Now food: build a <b>Hydro Farm</b>.', done: () => S.count(s, 'farm') > 0 },
  { text: 'Build a <b>Habitat</b> so more colonists can land and crew your buildings.', done: () => S.count(s, 'hab') > 0 },
  { text: 'Next, science. A <b>Research Lab</b> draws 3 ⚡: if the ⚡ chip is nearly full, build another <b>Solar Array</b> first, then the lab.', done: () => S.count(s, 'lab') > 0 },
  { text: 'Science builds up while you work. Open <b>Research</b> and buy <b>Air Processors</b>. Meanwhile, more mines and habitats help.', done: () => !!s.techs.terra },
  { text: 'An Air Processor draws 8 ⚡: build <b>Solar Arrays</b> until the ⚡ chip shows room, then an <b>Air Processor</b>. The planet starts to change.', done: () => S.count(s, 'terra') > 0 },
  { text: 'Tap a building to <b>upgrade</b> it, buy boosts in <b>Research</b>, and watch the stage bar at the top. 🏅 Goals lists targets. Tap the resource bar for a breakdown.', done: () => s.tiles.some(t => t.b && t.b !== 'hq' && t.l >= 2) && Object.keys(s.techs).length >= 3 },
];

function handle(ev: S.Ev[]) {
  for (const e of ev) {
    if (e.t === 'ach') { const a = ACHS.find(x => x.id === e.id)!; toast(`🏅 ${a.name} · +2%`, 'ach'); sfx.ach(); }
    else if (e.t === 'trade') { toast(`🚀 A trade ship is in orbit for a minute. Tap its offer to trade.`); sfx.trader(); }
    else if (e.t === 'storm') { toast('🌪 Dust storm! Solar drops to a third for 45 s. Spare solar (or wind, later) keeps the lights on.'); sfx.storm(); }
    else if (e.t === 'meteor') { view.meteors.push({ i: e.i, t0: view.clock }); toast(`☄ Meteor strike! +${fmt(e.metal)} metal and fresh ore`); sfx.meteor(); }
    else if (e.t === 'stage') showStage(e.k);
    else if (e.t === 'leave' && clock - leaveToast > 6) { leaveToast = clock; toast('⚠ Colonists are leaving: they need air and food!'); sfx.err(); }
  }
}

// Several stages can pass at once (a long absence, a big boost): one banner covers them all.
let bnFrom = 0;
function showStage(k: number) {
  if (k <= s.seen) return;
  const from = $('banner').hidden ? s.seen + 1 : bnFrom; bnFrom = from;
  s.seen = k; sfx.stage();
  const ks = Array.from({ length: k - from + 1 }, (_, j) => from + j);
  $('bn-kick').textContent = `${S.planet(s).name} · stage ${k} of ${STAGES.length - 1}${ks.length > 1 ? ` · ${ks.length} stages at once` : ''}`;
  $('bn-title').textContent = STAGES[k].name;
  const megas = MEGAS.filter(m => ks.includes(m.stage));
  $('bn-body').textContent = (ks.length > 1 ? `Passed ${ks.map(j => STAGES[j].name).join(', ')}. ` : '') + ks.map(j => STAGES[j].perk).join(' ') +
    (megas.length ? ` New megaproject${megas.length > 1 ? 's' : ''}: ${megas.map(m => m.name).join(', ')} (World tab).` : '') +
    (k === STAGES.length - 1 ? ' The planet is alive. Launch for the next world, or stay and close the Orbital Ring for more legacy.' : '');
  $('banner').hidden = false;
}

// ---------- top bar ----------
const moodFace = (m: number) => (m >= 75 ? '😄' : m >= 55 ? '🙂' : m >= 40 ? '😐' : m >= 25 ? '🙁' : '😫');
// Phone chips are narrow: big numbers get fewer digits and rates drop the "/s".
const tight = (n: number) => { const f = fmt(n); return innerWidth < 500 ? f.replace(/^(−?\d\d+)\.\d+(?=[A-Za-z])/, '$1').replace(/^(−?\d)\.(\d)\d(?=[A-Za-z])/, '$1.$2') : f; };
const trate = (n: number) => innerWidth < 500 ? (Math.abs(n) < 0.005 ? '±0' : (n > 0 ? '+' : '') + tight(n)) : rate(n);
function chips(r: S.Rates) {
  const pw = r.supply - r.demand;
  const list = [
    ['⛏️', tight(s.res.metal), trate(r.d.metal), r.d.metal < 0, false, 'Metal'],
    ['🌾', tight(s.res.food), trate(r.d.food), r.d.food < 0, s.res.food < 5 && r.d.food < 0, 'Food'],
    ['🫧', tight(s.res.oxy), trate(r.d.oxy), r.d.oxy < 0, s.res.oxy < 5 && r.d.oxy < 0, 'Oxygen'],
    ['🔬', tight(s.res.sci), trate(r.d.sci), false, false, 'Science'],
    ['⚡', `${fmt(r.demand)}`, `/${fmt(r.supply)}`, pw < 0, pw < 0, 'Power used / made'],
    [moodFace(s.mood), `${Math.floor(s.pop)}`, `/${fmt(r.housing)}${r.staff < 0.999 ? ` 👷${Math.round(r.staff * 100)}%` : ''}`, r.staff < 0.999, false, 'Colonists / homes · face shows mood · tap for details'],
  ] as const;
  $('chips').innerHTML = list.map(([i, v, sub, neg, warn, title]) => `<div class="chip${neg ? ' neg' : ''}${warn ? ' warn' : ''}" title="${title}">${i}<b>${v}</b><small>${sub}</small></div>`).join('');
}

// ---------- panes ----------
function buildPane(r: S.Rates) {
  const rows = S.ALL_B.map(id => {
    const d = B[id], why = S.canBuild(s, id), cost = S.buildCost(s, id), afford = s.res.metal >= cost;
    if (why && d.tech && !s.techs[d.tech] && TECHS.find(t => t.id === d.tech)!.needs && !s.techs[TECHS.find(t => t.id === d.tech)!.needs!]) return '';
    const out = d.out ? Object.entries(d.out).map(([k, v]) => `${v}${({ metal: ' metal', food: ' food', oxy: ' air', sci: ' science', tf: ' terraform' } as Record<string, string>)[k]}/s`).join(', ') : '';
    const extra = [d.power > 0 ? `+${d.power} ⚡` : d.power < 0 ? `${d.power} ⚡` : '', d.crew ? `${d.crew} crew` : '', d.housing ? `${d.housing} homes` : '', d.comfort ? `cheers ${d.comfort}` : '', out].filter(Boolean).join(' · ');
    return `<button class="item${mode === id ? ' sel' : ''}${why ? ' lock' : ''}" data-b="${id}" type="button"><span class="ic">${d.icon}</span><span><div class="nm">${d.name}</div><div class="ds">${why ? why + ' · ' : ''}${d.desc}<br>${extra}</div></span><span class="pr${afford ? '' : ' no'}">${why === 'Only one' ? 'built' : fmt(cost) + ' ⛏️'}</span></button>`;
  }).join('');
  void r;
  return `<div class="list">${rows}</div>`;
}

function researchPane() {
  const avail: string[] = [], later: string[] = [], done: string[] = [];
  for (const t of TECHS) {
    const n = s.techs[t.id] ?? 0, max = S.techMax(t.id), why = S.canTech(s, t.id), cost = S.techCost(s, t.id);
    const tier = max > 1 ? ` <small>${n}/${max}</small>` : '';
    const html = `<button class="item${why === 'Done' ? ' done' : why ? ' lock' : ''}" data-tech="${t.id}" type="button"><span class="ic">${why === 'Done' ? '✅' : max > 1 ? '📈' : '🔓'}</span><span><div class="nm">${t.name}${tier}</div><div class="ds">${why && why !== 'Done' ? why + ' · ' : ''}${t.desc}</div></span><span class="pr${s.res.sci >= cost ? '' : ' no'}">${why === 'Done' ? '' : fmt(cost) + ' 🔬'}</span></button>`;
    (why === 'Done' ? done : why ? later : avail).push(html);
  }
  return `<div class="sec">Available</div><div class="list">${avail.join('') || '<p class="ds">Nothing right now.</p>'}</div>` +
    (later.length ? `<div class="sec">Later</div><div class="list">${later.join('')}</div>` : '') +
    (done.length ? `<div class="sec">Done</div><div class="list">${done.join('')}</div>` : '');
}

function worldPane() {
  const p = S.planet(s), k = S.stage(s), why = S.canLaunch(s), c = S.shipCost(s), gain = S.legacyGain(s);
  const stages = STAGES.map((st, i) => {
    const cls = i < k ? 'past' : i === k ? 'now' : '';
    let bar = '';
    if (i === k + 1) { const a = S.stageAt(s, k), b = S.stageAt(s, i); bar = `<div class="bar"><i style="width:${Math.min(100, (s.tf - a) / (b - a) * 100)}%"></i></div>`; }
    return `<div class="${cls}"><b>${i < k ? '✓' : i === k ? '●' : '○'} ${st.name}</b> ${i ? `· ${fmt(S.stageAt(s, i))}` : ''}<br>${st.perk}${bar}</div>`;
  }).join('');
  const cargo = (['metal', 'food', 'sci'] as const).map(r => `<div>${({ metal: '⛏️ Metal', food: '🌾 Food', sci: '🔬 Science' })[r]}: ${fmt(s.res[r])} / ${fmt(c[r])}<div class="bar"><i style="width:${Math.min(100, s.res[r] / c[r] * 100)}%"></i></div></div>`).join('');
  const leg = LEGACY.map(l => {
    const n = s.lbuy[l.id] ?? 0, cost = S.legacyCost(s, l.id), max = n >= l.max;
    return `<button class="item${max ? ' done' : ''}" data-leg="${l.id}" type="button"><span class="ic">🌠</span><span><div class="nm">${l.name} <small>${n}/${l.max}</small></div><div class="ds">${l.desc}</div></span><span class="pr${s.legacy >= cost ? '' : ' no'}">${max ? '' : cost + ' 🌠'}</span></button>`;
  }).join('');
  const RI = { metal: '⛏️', food: '🌾', oxy: '🫧', sci: '🔬' } as Record<string, string>;
  const megas = MEGAS.map(m => {
    const n = S.mg(s, m.id), why = S.canMega(s, m.id), c = S.megaCost(s, m.id), done = n >= m.segs, locked = k < m.stage;
    const pips = Array.from({ length: m.segs }, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('');
    const cost = done ? '' : Object.entries(c).map(([r, v]) => `<span class="${s.res[r as 'metal'] >= v! ? '' : 'no'}">${fmt(v!)} ${RI[r]}</span>`).join(' ');
    return `<button class="item mega${done ? ' done' : locked ? ' lock' : ''}" data-mega="${m.id}" type="button"><span class="ic">${m.icon}</span><span><div class="nm">${m.name} <span class="pips">${pips}</span></div><div class="ds">${locked ? `From ${STAGES[m.stage].name} · ` : ''}${m.desc}</div>${done ? '<div class="ds">✅ Complete</div>' : `<div class="mc">${cost}</div>`}</span><span class="pr${why ? ' no' : ''}">${done ? '' : locked ? '🔒' : 'Build'}</span></button>`;
  }).join('');
  const next = PLANETS[(s.world + 1) % PLANETS.length];
  return `<div class="worldtop"><canvas id="globe-big" width="110" height="110"></canvas><div><h3>${p.name}</h3><p>${p.trait}</p><p>World ${s.world + 1} · ${fmt(s.tf)} terraform points · ${dur(s.time)} here</p></div></div>
  <div class="sec">Megaprojects · paid from your stockpiles, they stay with this world</div><div class="list">${megas}</div>
  <div class="sec">Terraforming</div><div class="stages">${stages}</div>
  <div class="sec">Colony ship</div>
  <div class="cargo"><div class="ds">Next world: <b>${next.name}</b>. ${next.trait}</div>
  <div>${!S.count(s, 'port') && !S.canBuild(s, 'port') && !s.tiles.some((t, i) => !t.b && t.f !== 'crater' && S.open(s, i)) ? '⚠ No free tile for the Spaceport: demolish something to make room. ' : ''}${S.count(s, 'port') ? '✅ Spaceport built' : `🚀 Needs a Spaceport (research Starflight, then build it once the world reaches Meadows)`}</div>${cargo}
  <div>Launching from here earns <b>${gain} legacy 🌠</b>${k < 8 ? ' (more if you wait for later stages)' : ''}. You start the next world fresh but keep achievements and legacy.</div>
  <button class="btn go" data-launch="1" type="button" ${why ? 'disabled' : ''}>${why ?? (sure === 'launch' ? 'Tap again to launch' : 'Launch the colony ship')}</button></div>
  ${s.launches || s.legacy ? `<div class="sec">Legacy · ${s.legacy} 🌠 to spend</div><div class="list">${leg}</div>` : ''}
  <div class="sec">Record</div><div class="stats">Ships launched: ${s.launches} · Best colony: ${fmt(Math.floor(s.best.pop))} · Time played: ${dur(s.total)}<br>Offline progress: up to ${S.offlineCap(s) / 3600} hours at ${Math.round(S.offlineRate(s) * 100)}% speed.</div>`;
}

function goalsPane() {
  const got = new Set(s.ach);
  return `<p class="goal-sum">${got.size} of ${ACHS.length} · each one adds +2% to everything (now +${got.size * 2}%)</p><div class="list">` +
    ACHS.map(a => `<div class="item${got.has(a.id) ? '' : ' lock'}"><span class="ic">${got.has(a.id) ? '🏅' : '◇'}</span><span><div class="nm">${a.name}</div><div class="ds">${a.desc}</div></span><span></span></div>`).join('') + '</div>';
}

let paneSig = '';
function renderPane(r: S.Rates, force = false) {
  const aff = (n: number, have: number) => (have >= n ? 1 : 0);
  const sig = tab + '|' + mode + '|' + sure + '|' + (tab === 'build' ? S.ALL_B.map(b => `${aff(S.buildCost(s, b), s.res.metal)}${S.canBuild(s, b) ?? ''}`).join() :
    tab === 'research' ? TECHS.map(t => `${aff(S.techCost(s, t.id), s.res.sci)}${s.techs[t.id] ?? 0}${S.canTech(s, t.id) ?? ''}`).join() :
      tab === 'world' ? `${Math.floor(clock * 2)}|${JSON.stringify(s.mega)}` : s.ach.length);
  if (!force && sig === paneSig) {
    if (tab === 'world') drawBigGlobe();
    return;
  }
  paneSig = sig;
  const pane = $('pane'), top = pane.scrollTop;
  pane.innerHTML = tab === 'build' ? buildPane(r) : tab === 'research' ? researchPane() : tab === 'world' ? worldPane() : goalsPane();
  pane.scrollTop = top;
  if (tab === 'world') drawBigGlobe();
}
function drawBigGlobe() {
  const cv = document.getElementById('globe-big') as HTMLCanvasElement | null; if (!cv) return;
  const tmp = document.createElement('canvas'); view.globe(s, clock, 110, tmp);
  const g = cv.getContext('2d')!; g.clearRect(0, 0, 110, 110); view.globeExtras(g, s, 14, 14, 82, clock, true); g.drawImage(tmp, 14, 14, 82, 82); view.globeExtras(g, s, 14, 14, 82, clock);
}

// ---------- tile card ----------
let cardSig = '';
function renderCard(r: S.Rates) {
  const card = $('card');
  if (sel < 0) { card.hidden = true; cardSig = ''; return; }
  const t = s.tiles[sel], open = S.open(s, sel);
  const featTxt = ({ none: '', ore: '◆ Ore: mines and drills make double here.', ice: '❄ Ice: oxygen plants make double here.', crater: 'Nothing can be built here. It fills into a lake at the ' + STAGES[S.planet(s).lake].name + ' stage, and farms, domes and oxygen plants next to it make 30% more.', vent: '♨ Vent: a Fusion Plant here makes double power.' } as Record<string, string>)[t.f];
  let html = '', sig = `${sel}|${t.b}|${t.l}|${sure}|${open}`;
  if (!open) html = `<h3>Unsurveyed land</h3><div class="stat">${featTxt}</div><div class="stat">Research ${S.size(s) < 7 ? 'Orbital Survey' : 'Deep Survey'} to open it.</div>`;
  else if (!t.b) {
    const opts = S.ALL_B.filter(b => !S.canBuild(s, b));
    sig += '|' + opts.map(b => (s.res.metal >= S.buildCost(s, b) ? 1 : 0)).join('');
    html = `<h3>${t.f === 'crater' ? (S.stage(s) >= S.lakeStage(s) ? 'Lake' : 'Crater') : ({ none: 'Open ground', ore: 'Ore deposit', ice: 'Ice field', vent: 'Volcanic vent' } as Record<string, string>)[t.f]}</h3><div class="stat">${featTxt || 'Flat ground. Anything can go here.'}</div>` +
      (t.f === 'crater' ? '' : `<div class="row" style="flex-wrap:wrap">${opts.map(b => `<button class="btn" data-quick="${b}" type="button" ${s.res.metal >= S.buildCost(s, b) ? '' : 'disabled'}>${B[b].icon} ${B[b].name} · ${fmt(S.buildCost(s, b))}</button>`).join('')}</div>`);
  } else {
    const d = B[t.b], up = S.upCost(s, sel), canUp = s.res.metal >= up && t.l < S.MAX_LEVEL && t.b !== 'port';
    sig += '|' + (canUp ? 1 : 0) + '|' + Math.round(r.tileOut[sel] * 10);
    const outs = d.out ? Object.keys(d.out).map(k => `${({ metal: '⛏️', food: '🌾', oxy: '🫧', sci: '🔬', tf: '🌍' } as Record<string, string>)[k]} ${fmt(r.tileOut[sel] * (d.out as Record<string, number>)[k] / Math.max(...Object.values(d.out!)))}/s`).join(' · ') : '';
    const pw = d.power > 0 ? `+${fmt(d.power * t.l)} ⚡ base` : d.power < 0 ? `uses ${fmt(-d.power * t.l)} ⚡` : '';
    const extra = [outs, pw, d.crew ? `${fmt(d.crew * t.l * 0.8 ** (s.techs.b_crew ?? 0))} crew` : '', d.housing ? `${fmt(d.housing * t.l)} homes base` : '', d.comfort ? `cheers ${fmt(d.comfort * t.l ** 0.8)}` : ''].filter(Boolean).join(' · ');
    html = `<h3>${d.icon} ${d.name} <small>level ${t.l}</small></h3><div class="stat">${d.desc}</div><div class="stat">${extra}</div>${featTxt ? `<div class="stat">${featTxt}</div>` : ''}
      <div class="row">${t.b === 'port' ? '' : `<button class="btn go flex" data-up="1" type="button" ${canUp ? '' : 'disabled'}>${t.l >= S.MAX_LEVEL ? 'Max level' : `Upgrade · ${fmt(up)} ⛏️`}</button>`}
      ${t.b === 'hq' ? '' : `<button class="btn" data-del="1" type="button">${sure === 'del' ? 'Sure? No refund' : 'Demolish'}</button>`}</div>`;
  }
  card.hidden = false;
  // Keep the card off the tile you picked: top of the map for the lower rows.
  // At the top it sits below the stage bar and any storm banner, so neither is covered.
  const low = Math.floor(sel / S.N) >= 4;
  let top = 34;
  if (low) for (const id of ['stagebar', 'storm', 'trade']) { const e = $(id); if (!e.hidden && e.offsetHeight) top = Math.max(top, e.offsetTop + e.offsetHeight + 6); }
  card.style.top = low ? top + 'px' : ''; card.style.bottom = low ? 'auto' : '';
  if (sig !== cardSig) { cardSig = sig; card.innerHTML = `<button class="x" data-close="1" type="button" aria-label="Close">×</button>` + html; }
}

function updateGuide() {
  while (s.goal < GUIDE.length && GUIDE[s.goal].done()) { s.goal++; if (s.goal === GUIDE.length) toast('Guide done! Next: reach the Lakes stage, then Meadows, and launch a colony ship.'); }
  const g = $('guide');
  const show = started && s.goal < GUIDE.length && sel < 0 && !mode;
  g.hidden = !show;
  if (show) g.innerHTML = `<b>Step ${s.goal + 1}/${GUIDE.length}.</b> ${GUIDE[s.goal].text}`;
}

function updateMode() {
  const m = $('mode');
  if (!mode) { m.hidden = true; return; }
  m.hidden = false;
  m.innerHTML = `<span>${B[mode].icon} Tap a tile to build · ${fmt(S.buildCost(s, mode))} ⛏️</span><button type="button" id="mode-x">Done</button>`;
  $('mode-x').onclick = () => { mode = null; updateMode(); renderPane(S.rates(s), true); };
}

function ui(force = false) {
  const r = S.rates(s);
  chips(r);
  renderPane(r, force);
  renderCard(r); placeToasts();
  updateGuide();
  const k = S.stage(s), u = progress(s);
  const st = $('storm'), left = s.storm - s.time; st.hidden = !(left > 0); if (left > 0) st.textContent = `🌪 Dust storm · solar at a third · ${Math.ceil(left)}s`;
  const tb = $<HTMLButtonElement>('trade'), tr = s.trade, open = started && S.tradeOpen(s);
  tb.hidden = !open;
  if (open && tr) {
    const ic = { food: '🌾', oxy: '🫧', sci: '🔬' }[tr.want], ok = s.res.metal >= tr.pay;
    const txt = `🚀 Trader · ${fmt(tr.get)} ${ic} for ${fmt(tr.pay)} ⛏️ · ${ok ? 'Trade' : 'need metal'} · ${Math.ceil(tr.until - s.time)}s`;
    if (tb.textContent !== txt) tb.textContent = txt;
    tb.classList.toggle('no', !ok);
    const sb = $('stagebar'); tb.style.top = Math.max(sb.offsetTop + sb.offsetHeight + 4, st.hidden ? 0 : st.offsetTop + st.offsetHeight + 4) + 'px';
    view.avoid = { x: tb.offsetLeft - tb.offsetWidth / 2, y: tb.offsetTop, w: tb.offsetWidth, h: tb.offsetHeight };
  } else view.avoid = null;
  if (started && k > s.seen) showStage(k);
  if (started && s.mood < 38 && clock - glumToast > 90) {
    glumToast = clock;
    // Advice follows the worst thing dragging mood down.
    const worst = S.rates(s).moodParts.filter(p => p[1] < 0).sort((a, b) => a[1] - b[1])[0];
    const fix = worst && MOOD_FIX[worst[0]] && worst[0] !== 'Crowding' ? MOOD_FIX[worst[0]] : S.count(s, 'park') ? 'more or bigger Commons ⛲ help' : 'build a Commons ⛲ to cheer them up';
    toast(`${moodFace(s.mood)} Colonists are glum${worst ? ` (${worst[0].toLowerCase()})` : ''}: ${fix}. Tap 👥 to see why.`);
  }
  $('sb-name').textContent = `${S.planet(s).name} · ${STAGES[k].name}${k < STAGES.length - 1 ? ` → ${STAGES[k + 1].name}` : ' 🌍'}`;
  ($('sb-fill') as HTMLElement).style.width = `${k >= STAGES.length - 1 ? 100 : ((u * (STAGES.length - 1)) % 1) * 100}%`;
  $('dot-research').hidden = !TECHS.some(t => !S.canTech(s, t.id) && s.res.sci >= S.techCost(s, t.id));
  $('dot-world').hidden = tab === 'world' || !(S.canLaunch(s) === null || MEGAS.some(m => !S.canMega(s, m.id)) || LEGACY.some(l => (s.lbuy[l.id] ?? 0) < l.max && s.legacy >= S.legacyCost(s, l.id)));
}

// What to do about each thing that drags mood down.
const MOOD_FIX: Record<string, string> = {
  'Crowding': 'grows with the colony; Commons ⛲ and Biodomes offset it',
  'Power cuts': 'build or upgrade Solar Arrays ☀️',
  'Dust storm': 'it passes; spare Solar helps',
  'Hungry': 'build or upgrade Hydro Farms 🌱',
  'Gasping': 'build or upgrade Oxygen Plants 🫧',
};

// ---------- actions ----------
function tryBuild(i: number, b: BId) {
  const ev: S.Ev[] = [];
  const err = S.build(s, i, b, ev);
  if (err) { toast(err); sfx.err(); return false; }
  sfx.build(); handle(ev); save();
  if (B[b].comfort) { const r = S.rates(s); if (r.mood > s.mood + 1) toast(`${B[b].icon} Colonists cheer: mood heading to ${Math.round(r.mood)}`); }
  return true;
}

$('pane').addEventListener('click', e => {
  const el = (e.target as HTMLElement).closest('button') as HTMLElement | null; if (!el) return;
  if (el.dataset.b) {
    const b = el.dataset.b as BId, why = S.canBuild(s, b);
    if (why) { toast(why.startsWith('Research') ? `${why} first, in the Research tab` : why); sfx.err(); return; }
    mode = mode === b ? null : b; sel = -1; sfx.tap(); updateMode(); ui(true);
  } else if (el.dataset.tech) {
    const err = S.buyTech(s, el.dataset.tech);
    if (err) { if (err !== 'Done') { toast(err); sfx.err(); } return; }
    sfx.tech(); toast(`Researched ${TECHS.find(t => t.id === el.dataset.tech)!.name}`); save(); ui(true);
  } else if (el.dataset.mega) {
    const m = MEGAS.find(x => x.id === el.dataset.mega)!, ev: S.Ev[] = [];
    const err = S.buyMega(s, m.id, ev);
    if (err) { if (err !== 'Done') { toast(err === 'Not enough' ? 'Not enough in the stockpile yet' : err); sfx.err(); } return; }
    const n = S.mg(s, m.id);
    sfx.stage(); toast(n >= m.segs ? `${m.icon} ${m.name} complete!` : `${m.icon} ${m.name}: section ${n} of ${m.segs} built`); handle(ev); save(); ui(true);
  } else if (el.dataset.leg) {
    const err = S.buyLegacy(s, el.dataset.leg);
    if (err) { toast(err); sfx.err(); return; }
    sfx.tech(); save(); ui(true);
  } else if (el.dataset.launch) {
    if (sure !== 'launch') { sure = 'launch'; ui(true); return; }
    sure = '';
    const n = S.launch(s); if (!n) return;
    const from = S.planet(s).name;
    s = n; sel = -1; mode = null; view.walkers = []; view.zoom = 0;
    sfx.stage(); save();
    $('bn-kick').textContent = `Launched from ${from}`;
    $('bn-title').textContent = `Welcome to ${S.planet(s).name}`;
    $('bn-body').textContent = `${S.planet(s).trait} You have ${s.legacy} legacy 🌠 to spend in the World tab.`;
    $('banner').hidden = false; ui(true);
  }
});

$('card').addEventListener('click', e => {
  const el = (e.target as HTMLElement).closest('button') as HTMLElement | null; if (!el) return;
  if (el.dataset.close) { sel = -1; sure = ''; }
  else if (el.dataset.quick) { if (tryBuild(sel, el.dataset.quick as BId)) { /* keep the card on the new building */ } }
  else if (el.dataset.up) {
    const err = S.upgrade(s, sel); if (err) { toast(err); sfx.err(); } else { sfx.up(); save(); }
  } else if (el.dataset.del) {
    if (sure !== 'del') { sure = 'del'; } else { S.demolish(s, sel); sure = ''; save(); }
  }
  ui(true);
});

$('tabs').addEventListener('click', e => {
  const el = (e.target as HTMLElement).closest('button') as HTMLElement | null; if (!el?.dataset.tab) return;
  tab = el.dataset.tab; sure = '';
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b === el));
  $('pane').scrollTop = 0; sfx.tap(); ui(true);
});

const cv = $<HTMLCanvasElement>('cv');
cv.addEventListener('pointerdown', e => {
  if (!started) return;
  const rect = cv.getBoundingClientRect(), i = view.tileAt(e.clientX - rect.left, e.clientY - rect.top);
  sure = '';
  if (i < 0) { sel = -1; ui(true); return; }
  if (mode) {
    const t = s.tiles[i];
    if (!S.open(s, i) || t.f === 'crater') { toast(t.f === 'crater' ? 'Can\'t build in a crater' : 'That land isn\'t surveyed yet'); sfx.err(); return; }
    if (t.b) { mode = null; updateMode(); sel = i; sfx.tap(); ui(true); return; }
    if (tryBuild(i, mode) && s.res.metal < S.buildCost(s, mode)) { mode = null; updateMode(); }
    else updateMode();
    ui(true); return;
  }
  sel = sel === i ? -1 : i; sfx.tap(); ui(true);
});

window.addEventListener('keydown', e => {
  if (e.key === 'Escape') { if (mode) { mode = null; updateMode(); } else sel = -1; ui(true); }
  if (e.key === 'p' || e.key === 'P') setPaused(!paused);
});

function setPaused(p: boolean) {
  if (!started) return;
  paused = p; $('paused').hidden = !p; $('pause-btn').textContent = p ? '▶' : '⏸';
}
$('pause-btn').onclick = () => setPaused(!paused);
$('resume').onclick = () => setPaused(false);
$('mute-btn').onclick = () => setMute(!muted);
$('bn-ok').onclick = () => { $('banner').hidden = true; };

// ---------- offline progress ----------
function away(secs: number) {
  if (secs < 60) return null;
  const res = S.offline(s, secs);
  S.award(s, 'away', res.ev);
  return res;
}
function showAway(a: NonNullable<ReturnType<typeof S.offline>>) {
  if (a.secs < 300) { handle(a.ev.filter(e => e.t !== 'leave')); return; } // short breaks: credit quietly
  const g = a.gain;
  $('away-body').innerHTML = `<p>You were gone ${dur(a.secs)}${a.secs >= S.offlineCap(s) ? ' (the cap)' : ''}. The colony kept working at ${Math.round(S.offlineRate(s) * 100)}% speed.</p>
    <div class="awaygrid"><span>⛏️ Metal</span><b>+${fmt(g.metal)}</b><span>🔬 Science</span><b>+${fmt(g.sci)}</b><span>🌾 Food</span><b>${g.food >= 0 ? '+' : ''}${fmt(g.food)}</b><span>🫧 Oxygen</span><b>${g.oxy >= 0 ? '+' : ''}${fmt(g.oxy)}</b><span>🌍 Terraforming</span><b>+${fmt(g.tf)}</b><span>👥 Colonists</span><b>${g.pop >= 0 ? '+' : ''}${fmt(g.pop)}</b></div>`;
  $('away').hidden = false;
  handle(a.ev.filter(e => e.t !== 'leave'));
}
$('away-ok').onclick = () => { $('away').hidden = true; };

// ---------- production breakdown (tap any resource chip) ----------
function breakdown() {
  const r = S.rates(s), names = { metal: '⛏️ Metal', food: '🌾 Food', oxy: '🫧 Oxygen', sci: '🔬 Science', tf: '🌍 Terraforming' } as Record<string, string>;
  const ln = (a: string, v: string, neg = false) => `<div class="ln${neg ? ' neg' : ''}"><span>${a}</span><b>${v}</b></div>`;
  const by = Object.entries(r.by) as [BId, NonNullable<S.Rates['by'][BId]>][];
  let h = '';
  for (const res of ['metal', 'food', 'oxy', 'sci', 'tf']) {
    const rows = by.filter(([, x]) => x.out[res as 'metal']).sort((a, b) => b[1].out[res as 'metal']! - a[1].out[res as 'metal']!);
    const use = res === 'food' ? r.use.food : res === 'oxy' ? r.use.oxy : 0;
    if (!rows.length && !use) continue;
    h += `<h4>${names[res]} · net ${rate(r.d[res as 'metal'])}</h4>` + rows.map(([b, x]) => ln(`${B[b].icon} ${B[b].name} ×${x.n}`, rate(x.out[res as 'metal']!))).join('') + (use ? ln(`👥 ${Math.floor(s.pop)} colonists breathe and eat`, rate(-use), true) : '');
  }
  h += `<h4>⚡ Power · ${fmt(r.supply)} made, ${fmt(r.demand)} used${r.power < 1 ? ` · buildings at ${Math.round(r.power * 100)}%` : ''}${r.storm ? ' · dust storm!' : ''}</h4>` +
    by.filter(([, x]) => x.power).sort((a, b) => b[1].power - a[1].power).map(([b, x]) => ln(`${B[b].icon} ${B[b].name} ×${x.n}`, (x.power > 0 ? '+' : '') + fmt(x.power), x.power < 0)).join('');
  h += `<h4>👥 Colonists · ${Math.floor(s.pop)} of ${fmt(r.housing)} homes · crew ${Math.round(r.staff * 100)}%</h4>` +
    by.filter(([, x]) => x.housing).map(([b, x]) => ln(`${B[b].icon} ${B[b].name} ×${x.n}`, `${fmt(x.housing)} homes`)).join('') +
    by.filter(([, x]) => x.crew).sort((a, b) => b[1].crew - a[1].crew).map(([b, x]) => ln(`${B[b].icon} ${B[b].name} ×${x.n}`, `${fmt(x.crew)} crew`)).join('');
  const tm = Math.round(r.mood), cm = Math.round(s.mood);
  h += `<h4>${moodFace(s.mood)} Mood ${cm}${tm !== cm ? `, ${tm > cm ? 'rising' : 'falling'} to ${tm}` : ''} · buildings work at ×${S.moodMult(s.mood).toFixed(2)}</h4>` +
    r.moodParts.map(([a, v]) => ln(v < 0 && MOOD_FIX[a] ? `${a} <small class="fix">· ${MOOD_FIX[a]}</small>` : a, (v > 0 ? '+' : '') + v, v < 0)).join('') +
    `<p class="ds">Cheer from Commons and Biodomes: ${fmt(r.comfort)} of ${fmt(S.comfortNeed(s.pop))} needed for the full +30. Below 25 no new colonists come.</p>`;
  const PR: [S.Prio, string][] = [['', 'Even'], ['metal', '⛏️ Mining'], ['life', '🌾 Food and air'], ['sci', '🔬 Science'], ['tf', '🌍 Terraforming']];
  h += `<h4>👷 Crew priority${r.staff < 0.999 ? ` · only ${Math.round(r.staff * 100)}% of jobs filled` : ' · every job is filled'}</h4><p class="ds">When there aren't enough colonists, this job group is crewed first.</p><div class="prio">` +
    PR.map(([k, n]) => `<button type="button" class="btn${s.prio === k ? ' go' : ''}" data-prio="${k}">${n}</button>`).join('') + '</div>';
  h += `<p class="ds">Everything ×${S.globalMult(s).toFixed(2)} from achievements, legacy and stage bonuses.</p>`;
  $('brk-body').innerHTML = h; $('brk').hidden = false;
}
$('trade').addEventListener('click', () => {
  const tr = s.trade; if (!tr) return;
  const ev: S.Ev[] = [], err = S.acceptTrade(s, ev);
  if (err) { toast(err === 'Not enough metal' ? `Not enough metal: the trader wants ${fmt(tr.pay)} ⛏️` : err); sfx.err(); return; }
  toast(`🚀 Traded: +${fmt(tr.get)} ${({ food: '🌾 food', oxy: '🫧 oxygen', sci: '🔬 science' })[tr.want]}`); sfx.up(); handle(ev); save(); ui(true);
});
$('chips').addEventListener('click', () => { if (started) { sfx.tap(); breakdown(); } });
$('brk-ok').onclick = () => { $('brk').hidden = true; };
$('brk-body').addEventListener('click', e => {
  const el = (e.target as HTMLElement).closest('button') as HTMLElement | null; if (!el || el.dataset.prio === undefined) return;
  const k = el.dataset.prio as S.Prio; s.prio = s.prio === k ? '' : k; sfx.tap(); save(); const top = $('brk-body').scrollTop; breakdown(); $('brk-body').scrollTop = top; ui(true);
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) { if (started) save(); return; }
  if (!started) return;
  const a = away((Date.now() - s.last) / 1000);
  if (a) showAway(a);
  last = performance.now();
});
window.addEventListener('pagehide', () => { if (started) save(); });

// ---------- title ----------
if (hadSave) {
  $('play').textContent = 'Continue';
  $('title-note').textContent = `${S.planet(s).name} · ${STAGES[S.stage(s)].name} · ${Math.floor(s.pop)} colonists`;
  pendingAway = away((Date.now() - s.last) / 1000);
} else $('title-note').textContent = 'Saves automatically on this device. Keeps working while you\'re away.';
$('play').onclick = () => {
  $('title').hidden = true; started = true; audio(); last = performance.now();
  if (pendingAway) { showAway(pendingAway); pendingAway = null; }
  save(); ui(true);
};
setMute(muted);

// ---------- loop ----------
function frame(now: number) {
  const dt = Math.min(0.25, (now - last) / 1000); last = now; clock += dt;
  if (started && !paused) handle(S.tick(s, dt));
  view.draw(s, S.rates(s), { sel, mode, t: clock, dt });
  uiTimer -= dt;
  if (uiTimer <= 0) { uiTimer = 0.25; ui(); }
  requestAnimationFrame(frame);
}
function resize() { view.resize(); }
window.addEventListener('resize', resize);
resize(); ui(true);
setInterval(() => { if (started) save(); }, 5000);
requestAnimationFrame(frame);

// Test hook.
(window as unknown as Record<string, unknown>).__sc = {
  get s() { return s; }, set s(v: S.State) { s = v; }, S, view, save, toast, ui: () => ui(true),
  get state() { return { started, paused, tab, mode, sel }; },
};
