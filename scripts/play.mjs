// Muted browser playtest: fresh save through the first minute, later stages, reload, and offline return.
// node scripts/play.mjs <game-hub dir for playwright> <url> <shots dir>
import { createRequire } from 'node:module'; import fs from 'node:fs';
const [hub, url, out] = process.argv.slice(2);
const { chromium } = createRequire(hub + '/package.json')('playwright');
fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch({ args: ['--mute-audio'] });
for (const [name, opt] of [['phone', { viewport: { width: 375, height: 812 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true }], ['desk', { viewport: { width: 1366, height: 768 } }]]) {
  const c = await b.newContext(opt), p = await c.newPage(), errs = [], r = {};
  p.on('pageerror', e => errs.push(String(e))); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
  await p.goto(url); await p.evaluate(() => { localStorage.clear(); localStorage.setItem('space-colony.muted', '1'); }); await p.reload();
  await p.waitForTimeout(800); await p.screenshot({ path: `${out}/${name}-0title.png` });
  await p.click('#play'); await p.waitForTimeout(500);
  const tap = async i => { const pt = await p.evaluate(i => { const v = __sc.view, rc = v.cv.getBoundingClientRect(); return { x: rc.left + v.cx + (i % 9 - 4) * v.ts, y: rc.top + v.cy + (Math.floor(i / 9) - 4) * v.ts }; }, i); if (opt.hasTouch) await p.touchscreen.tap(pt.x, pt.y); else await p.mouse.click(pt.x, pt.y); await p.waitForTimeout(150); };
  const free = f => p.evaluate(f => __sc.s.tiles.findIndex((t, i) => !t.b && __sc.S.open(__sc.s, i) && (f ? t.f === f : t.f === 'none')), f);
  const place = async (b, f) => { await p.click(`[data-b="${b}"]`); await tap(await free(f)); if (await p.evaluate(() => !!__sc.state.mode)) await p.click('#mode-x'); };
  r.guide0 = await p.textContent('#guide');
  await p.screenshot({ path: `${out}/${name}-1start.png` });
  await place('mine', 'ore'); await place('oxy', 'ice'); await p.waitForTimeout(400);
  r.guide2 = await p.textContent('#guide');
  // wait for metal and keep following the guide
  for (const [bb, f] of [['farm', null], ['solar', null], ['hab', null]]) { await p.evaluate(() => { __sc.s.res.metal += 40; }); await place(bb, f); }
  await p.evaluate(() => { __sc.s.res.metal += 100; }); await place('lab', null);
  await p.waitForTimeout(600); await p.screenshot({ path: `${out}/${name}-2built.png` });
  // tap a building: card + upgrade
  await tap(40); await p.waitForTimeout(300); r.card = (await p.textContent('#card')).slice(0, 80);
  await p.evaluate(() => { __sc.s.res.metal += 500; }); await p.waitForTimeout(300); await p.click('[data-up]'); r.lvl = await p.evaluate(() => __sc.s.tiles[40].l);
  await p.screenshot({ path: `${out}/${name}-3card.png` }); await p.click('[data-close]');
  // research
  await p.click('[data-tab="research"]'); await p.evaluate(() => { __sc.s.res.sci += 100; }); await p.waitForTimeout(400);
  await p.click('[data-tech="terra"]'); r.terra = await p.evaluate(() => __sc.s.techs.terra);
  await p.screenshot({ path: `${out}/${name}-4research.png` });
  await p.click('[data-tab="build"]'); await p.evaluate(() => { __sc.s.res.metal += 500; }); await p.waitForTimeout(300); await place('terra', null);
  r.guideDone = await p.evaluate(() => __sc.s.goal);
  // jump the planet forward through stages to see it change
  for (const k of [2, 4, 6, 8]) {
    await p.evaluate(k => { const s = __sc.s; s.tf = __sc.S.stageAt(s, k) * 1.01; s.techs.survey1 = 1; if (k >= 6) s.techs.survey2 = 1; }, k);
    await p.waitForTimeout(700); if (await p.isVisible('#banner')) { r['banner' + k] = await p.textContent('#bn-title'); await p.screenshot({ path: `${out}/${name}-5banner${k}.png` }); await p.click('#bn-ok'); }
    await p.waitForTimeout(400); await p.screenshot({ path: `${out}/${name}-6stage${k}.png` });
  }
  await p.click('[data-tab="world"]'); await p.waitForTimeout(500); await p.screenshot({ path: `${out}/${name}-7world.png` });
  await p.click('[data-tab="goals"]'); await p.waitForTimeout(300); await p.screenshot({ path: `${out}/${name}-8goals.png` });
  r.ach = await p.evaluate(() => __sc.s.ach.length);
  // pause and mute
  await p.click('#pause-btn'); r.paused = await p.isVisible('#paused'); const t0 = await p.evaluate(() => __sc.s.time); await p.waitForTimeout(600); r.pauseHolds = (await p.evaluate(() => __sc.s.time)) === t0; await p.click('#resume');
  // reload: save survives; then pretend 3 hours passed
  await p.evaluate(() => __sc.save()); const before = await p.evaluate(() => ({ techs: Object.keys(__sc.s.techs).length, built: __sc.s.tiles.filter(t => t.b).length }));
  await p.evaluate(() => { const o = JSON.parse(localStorage.getItem('space-colony.v1')); o.last -= 3 * 3600e3; localStorage.setItem('space-colony.v1', JSON.stringify(o)); window.__scNoSave = true; });
  await p.reload(); await p.waitForTimeout(700); r.title = await p.textContent('#title-note'); await p.click('#play'); await p.waitForTimeout(400);
  r.away = await p.isVisible('#away'); r.awayText = (await p.textContent('#away-body')).slice(0, 90);
  await p.screenshot({ path: `${out}/${name}-9away.png` }); await p.click('#away-ok');
  r.after = await p.evaluate(() => ({ techs: Object.keys(__sc.s.techs).length, built: __sc.s.tiles.filter(t => t.b).length })); r.before = before;
  r.scrollX = await p.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  console.log(name, JSON.stringify(r), 'errors:', errs.length ? errs.join(' | ') : 'none');
  await c.close();
}
await b.close();
