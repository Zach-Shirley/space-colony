// Frame-rate check on the busiest screen: full 9×9 colony, late stage, colonists walking, rain or a dust storm.
// node scripts/perf.mjs <playwright dir> <url>
import { createRequire } from 'node:module';
const [hub, url] = process.argv.slice(2);
const { chromium } = createRequire(hub + '/package.json')('playwright');
const b = await chromium.launch({ channel: 'chrome', args: ['--mute-audio', '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
for (const scene of ['forest+rain', 'storm+meteors']) for (const [w, h, d, touch] of [[1920, 1080, 1, false], [375, 812, 3, true]]) {
  const c = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: d, hasTouch: touch, isMobile: touch }), p = await c.newPage();
  await p.goto(url); await p.evaluate(() => { localStorage.clear(); localStorage.setItem('space-colony.muted', '1'); window.__scNoSave = true; }); await p.reload(); await p.waitForTimeout(800);
  await p.click('#play');
  await p.evaluate(scene => {
    const S = __sc.S, s = __sc.s; s.techs.survey1 = s.techs.survey2 = 1; s.goal = 99;
    const kinds = ['mine', 'solar', 'hab', 'farm', 'oxy', 'lab', 'arco', 'drill', 'wind', 'reactor', 'dome', 'inst', 'terra', 'smelter'];
    s.tiles.forEach((t, i) => { if (!t.b && t.f !== 'crater') { t.b = kinds[i % kinds.length]; t.l = 1 + (i % 9); } });
    s.pop = 3000; s.tf = S.stageAt(s, scene === 'storm+meteors' ? 2 : 7) * 1.01; s.seen = 8; s.res.metal = 1e9;
    if (scene === 'storm+meteors') { s.storm = s.time + 999; setInterval(() => __sc.view.meteors.push({ i: Math.floor(Math.random() * 81), t0: __sc.view.clock }), 700); }
    __sc.ui(); window.__a = []; let l = performance.now(); const f = () => { const t = performance.now(); __a.push(t - l); l = t; requestAnimationFrame(f); }; f();
  }, scene);
  await p.waitForTimeout(15000);
  const r = await p.evaluate(() => { const a = __a.slice(30).sort((x, y) => x - y), q = k => a[Math.floor((a.length - 1) * k)].toFixed(1); return `fps ${Math.round(1000 * a.length / a.reduce((x, y) => x + y, 0))} p50 ${q(.5)} p95 ${q(.95)} p99 ${q(.99)} ms, over 33ms ${a.filter(x => x > 33).length}/${a.length}`; });
  console.log(scene.padEnd(14), `${w}x${h}@${d}`.padEnd(12), r); await c.close();
}
await b.close();
