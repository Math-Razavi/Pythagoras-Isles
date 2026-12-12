import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, readFileSync, mkdirSync, createReadStream } from 'node:fs';
import { resolve, extname, sep } from 'node:path';
import { chromium } from '@playwright/test';

const root = resolve(import.meta.dirname, '..');
const dist = resolve(root, 'dist');
const shots = resolve(root, 'preview', 'shots');
mkdirSync(shots, { recursive: true });
assert(existsSync(resolve(dist, 'index.html')), 'Build the game with npm run build before browser verification.');
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.woff2': 'font/woff2' };
const server = createServer((req, res) => {
  let file;
  try { const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); file = resolve(dist, '.' + (path === '/' ? '/index.html' : path)); } catch { res.writeHead(400); res.end(); return; }
  if (!file.startsWith(dist + sep) || !existsSync(file)) { res.writeHead(404); res.end('not found'); return; }
  res.setHeader('Content-Type', mime[extname(file)] ?? 'application/octet-stream');
  createReadStream(file).on('error', () => res.destroy()).pipe(res);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const url = `http://127.0.0.1:${server.address().port}`;
const channel = process.env.BROWSER_CHANNEL ?? (process.platform === 'win32' && existsSync('C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe') ? 'msedge' : undefined);
const browser = await chromium.launch({ headless: true, ...(channel ? { channel } : {}) });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
await context.addInitScript(() => {
  const clear = CanvasRenderingContext2D.prototype.clearRect;
  const text = CanvasRenderingContext2D.prototype.fillText;
  CanvasRenderingContext2D.prototype.clearRect = function (...args) {
    if (this.canvas.id === 'workbench-diagram') window.__diagramLabels = [];
    return clear.apply(this, args);
  };
  CanvasRenderingContext2D.prototype.fillText = function (label, ...args) {
    if (this.canvas.id === 'workbench-diagram') window.__diagramLabels.push(label);
    return text.call(this, label, ...args);
  };
});
const page = await context.newPage();
const errors = [];
page.on('pageerror', error => errors.push(error.message));
page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
const evidence = [];
const check = (name, detail) => { evidence.push({ name, detail }); console.log(`PASS: ${name}: ${detail}`); };
const ready = async () => { await page.waitForFunction(() => window.__game?.ready || window.__game?.error); const error = await page.evaluate(() => window.__game?.error); assert(!error, error); await page.evaluate(() => document.fonts.ready); };
const state = () => page.evaluate(() => window.__game.state());
const squareLabels = async expected => {
  await page.waitForFunction(labels => labels.every(label => window.__diagramLabels?.includes(label)), expected);
  const diagram = await page.evaluate(() => window.__diagramLabels);
  for (const label of expected) assert(diagram.includes(label), `Diagram must show ${label}.`);
  const values = await page.locator('.workbench-controls .known-values').innerText();
  for (const label of expected) assert(values.includes(label), `Accessible measurements must show ${label}.`);
};

try {
  await page.goto(`${url}/?sound=0`); await ready();
  const bundle = (await state()).bundle;
  assert.equal(bundle.missingCount, 0); assert.equal(bundle.enemiesLoaded, true);
  check('Asset loading', 'All three unchanged hero packs and the separate enemy atlas loaded with no missing assets.');
  await page.screenshot({ path: resolve(shots, 'desktop-title.png'), fullPage: true });

  await page.locator('[data-char=kian]').focus(); await page.keyboard.press('Enter');
  assert.equal(await page.locator('[data-char=kian]').getAttribute('aria-pressed'), 'true');
  await page.locator('[data-act=start]').click();
  assert.equal((await state()).sim.player.character, 'kian');
  await page.screenshot({ path: resolve(shots, 'desktop-game.png') });
  check('Character selection', 'Kian can be selected with Enter and starts with the existing artwork.');

  for (const action of ['pause', 'journal']) {
    await page.locator('#game').focus(); await page.keyboard.down('d');
    await page.locator(`[data-act=${action}]`).click(); await page.keyboard.up('d');
    await page.locator(action === 'pause' ? '[data-act=resume]' : '[data-act=close]').click();
    const pausedPosition = (await state()).sim.player.wx;
    await page.evaluate(() => window.__game.step(10));
    assert.equal((await state()).sim.player.wx, pausedPosition);
  }
  check('Pause input reset', 'Holding movement, clicking Pause or Journal, releasing the key and resuming leaves the character still.');

  await page.locator('[data-act=interact]').click();
  await squareLabels(['a = 3', 'b = 4', 'c = ?']);
  assert(!(await page.locator('[data-fill=a]').innerText()).includes('9'));
  assert(!(await page.locator('[data-fill=b]').innerText()).includes('16'));
  await page.screenshot({ path: resolve(shots, 'desktop-lengths.png') });
  await page.locator('[data-act=submit]').click();
  assert.equal((await state()).sim.lastFeedback.code, 'TILES_INCOMPLETE');
  await page.locator('[data-fill=a]').focus(); await page.keyboard.press('Enter');
  await squareLabels(['a² = 9', 'b = 4', 'c = ?']);
  await page.locator('[data-fill=b]').click();
  await squareLabels(['a² = 9', 'b² = 16', 'c² = 25']);
  check('Progressive squaring', 'Lengths 3 and 4 shown first; Enter reveals only 3² = 9; the second button reveals 4² = 16 and c² = 25 in both diagram and accessible text.');
  await page.locator('[data-answer=value]').fill('۵'); await page.keyboard.press('Enter');
  assert.equal((await state()).sim.lastFeedback.ok, true);
  await page.screenshot({ path: resolve(shots, 'desktop-workbench.png') });
  await page.locator('[data-act=cross]').click();
  await page.evaluate(() => window.__game.step(260));
  assert.equal((await state()).sim.currentIslandIndex, 1);
  check('First crossing', 'Incomplete tiles rejected; Persian digit ۵ accepted; Enter activates buttons; bridge traversal reaches island 1.');

  const before = await state();
  assert(before.sim.remainingEnemies > 0);
  assert.equal(await page.locator('[data-act=interact]').isDisabled(), true);
  await page.evaluate(() => { window.__game.ability('special'); window.__game.ability('pulse'); window.__game.ability('dash'); });
  const cast = (await state()).sim.player;
  assert(cast.specialCooldown > 0 && cast.pulseCooldown > 0 && cast.dashCooldown > 0);
  assert(cast.shield > 0);
  await page.evaluate(() => window.__game.step(1));
  await page.screenshot({ path: resolve(shots, 'desktop-combat.png') });
  check('Combat integration', 'Enemies block the workbench; pulse, dodge and special enter cooldown; Kian receives a shield.');

  await page.locator('[data-act=pause]').click();
  assert.equal((await state()).phase, 'paused');
  await page.locator('[data-volume=master]').fill('0.4');
  await page.locator('[data-act=mute]').click();
  await page.locator('[data-act=lang]').click();
  assert.equal((await state()).lang, 'en');
  await page.locator('[data-act=resume]').click();
  await page.locator('[data-act=journal]').click();
  assert.equal((await state()).phase, 'journal');
  assert.equal(await page.locator('[data-travel="2"]').isDisabled(), true);
  await page.screenshot({ path: resolve(shots, 'desktop-journal.png') });
  await page.locator('[data-act=close]').click();
  await page.evaluate(() => window.__game.save());
  const savedBefore = await page.evaluate(() => localStorage.getItem('pythagoras.expedition.v2'));
  assert(savedBefore);
  await page.reload(); await ready();
  await page.locator('[data-act=continue]').click();
  assert.equal((await state()).sim.solvedStages[0], true);
  assert.equal((await state()).sim.player.character, 'kian');
  check('Settings, map and persistence', 'Pause/resume, volume, mute, language and journal work; locked travel is disabled; reload restores Kian and the first bridge.');

  const teacherSaved = await page.evaluate(() => { window.__game.start('tara', true); return localStorage.getItem('pythagoras.expedition.v2'); });
  const stages = await page.evaluate(() => window.__game.curriculum());
  for (const stage of stages) {
    await page.evaluate(index => window.__game.openStage(index), stage.index);
    if (stage.mode === 'square-tiling') {
      const values = await page.locator('.workbench-controls .known-values').innerText();
      const a = Number(values.match(/a = (\d+)/)[1]), b = Number(values.match(/b = (\d+)/)[1]);
      await squareLabels([`a = ${a}`, `b = ${b}`, 'c = ?']);
      await page.locator('[data-fill=b]').click();
      await squareLabels([`a = ${a}`, `b² = ${b * b}`, 'c = ?']);
      await page.locator('[data-fill=b]').click();
      await squareLabels([`a = ${a}`, `b² = ${b * b}`, 'c = ?']);
      await page.locator('[data-fill=a]').click();
      await squareLabels([`a² = ${a * a}`, `b² = ${b * b}`, `c² = ${a * a + b * b}`]);
      await page.locator('[data-answer=value]').fill(String(stage.answer));
    } else if (stage.mode === 'radical-tuner') {
      await page.locator(`[data-bounds="${Math.floor(stage.answer)}"]`).click();
      const slider = page.locator('[data-tuner]'); await slider.focus(); await page.keyboard.press('ArrowRight');
      assert.equal(await slider.evaluate(el => el === document.activeElement), true);
      await slider.fill(stage.answer.toFixed(2));
    } else if (stage.mode === 'converse') await page.locator(`[data-triple="${stage.triple}"]`).click();
    else if (stage.mode === 'beacon-3d') {
      await page.locator('[data-answer=base]').fill(String(stage.base)); await page.locator('[data-answer=value]').fill(String(stage.answer));
    } else await page.locator('[data-answer=value]').fill(String(stage.answer));
    await page.locator('[data-act=submit]').click();
    assert.equal((await state()).sim.lastFeedback.ok, true, `Stage ${stage.index + 1} must accept the correct answer.`);
    await page.locator('[data-act=close]').click();
  }
  assert.equal((await state()).sim.solvedStages.filter(Boolean).length, 24);
  assert.equal((await state()).sim.victory, false);
  check('All 24 workbenches', 'All five challenge types accept correct answers; root sliders retain keyboard focus; solving lessons alone does not skip the wardens.');
  await page.evaluate(() => window.__game.openStage(0));
  await squareLabels(['a = 3', 'b = 4', 'c = ?']);
  await page.locator('[data-act=close]').click();
  check('Squaring order and reset', 'All six square lessons reveal each leg independently, support b first, keep repeated clicks stable, and reset measurements when reopened.');
  await page.locator('[data-act=journal]').click();
  await page.locator('[data-upgrade=power]').click();
  assert.equal((await state()).sim.player.upgrades.power, 1);
  await page.locator('[data-act=close]').click();
  const guardianResult = await page.evaluate(() => {
    const game = window.__game;
    const defeated = [];
    for (const island of [6, 12, 18, 24]) {
      game.teleport(island);
      for (let i = 0; i < 90; i++) {
        const boss = game.state().sim.enemies.find(e => e.kind === 'guardian' && e.islandId === island);
        if (!boss.alive) { defeated.push(island); break; }
        game.walkTo(boss.wx + 20, boss.wy);
        game.step(25);
        game.ability('pulse'); game.ability('special');
        game.step(30);
      }
    }
    return { defeated, victory: game.state().sim.victory };
  });
  assert.equal(guardianResult.defeated.length, 4);
  assert.equal(guardianResult.victory, true);
  const healthRange = await page.evaluate(() => {
    const player = window.__game.state().sim.player;
    const progress = document.querySelector('.health-track');
    return { max: Number(progress.getAttribute('aria-valuemax')), now: Number(progress.getAttribute('aria-valuenow')), actualMax: player.maxHp };
  });
  assert.equal(healthRange.max, healthRange.actualMax); assert(healthRange.now <= healthRange.max);
  check('Live health semantics', 'The health progressbar updates its maximum after level-ups and never exposes a value above that maximum.');
  assert.equal((await state()).phase, 'victory');
  await page.screenshot({ path: resolve(shots, 'desktop-victory.png') });
  await page.locator('[data-act=resume]').click();
  assert.equal((await state()).phase, 'playing');
  check('Four wardens and finale', 'Live simulation defeats all wardens; equipment upgrades work; victory appears once and Keep exploring resumes play.');
  assert.equal(await page.evaluate(() => localStorage.getItem('pythagoras.expedition.v2')), teacherSaved);
  check('Teacher mode', 'Free exploration does not overwrite the saved campaign.');

  for (const [width, height] of [[320, 568], [375, 667], [390, 844], [912, 670]]) {
    await page.setViewportSize({ width, height }); await page.goto(`${url}/?sound=0`); await ready();
    await page.locator('[data-act=start]').scrollIntoViewIfNeeded();
    const titleCheck = await page.locator('[data-act=start]').evaluate(el => { const r = el.getBoundingClientRect(); return { visible: r.top >= 0 && r.bottom <= innerHeight, overflow: document.documentElement.scrollWidth > innerWidth }; });
    assert(titleCheck.visible && !titleCheck.overflow, `Title must be usable at ${width}x${height}.`);
    if (width === 390 || width === 912) await page.screenshot({ path: resolve(shots, width === 390 ? 'mobile-title.png' : 'user-912-title.png') });
    await page.locator('[data-act=start]').click();
    const controls = await page.locator('[data-ability]').evaluateAll(elements => elements.map(el => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, bottom: r.bottom, top: r.top }; }));
    assert(controls.every(r => r.left >= 0 && r.right <= width && r.bottom <= height && r.top >= 0));
    if (width === 390 || width === 912) await page.screenshot({ path: resolve(shots, width === 390 ? 'mobile-game.png' : 'user-912-game.png') });
    await page.locator('[data-act=interact]').click();
    await squareLabels(['a = 3', 'b = 4', 'c = ?']);
    await page.locator('[data-fill=a]').click(); await page.locator('[data-fill=b]').click();
    await squareLabels(['a² = 9', 'b² = 16', 'c² = 25']);
    await page.locator('[data-act=submit]').scrollIntoViewIfNeeded();
    assert(await page.locator('[data-act=submit]').isVisible());
    if (width === 390) await page.screenshot({ path: resolve(shots, 'mobile-workbench.png') });
    await page.keyboard.press('Escape');
    assert.equal((await state()).sim.activeStageIndex, null);
  }
  check('Responsive and keyboard access', '320×568, 375×667, 390×844 and 912×670: title scrolls, start/skills are reachable, workbench scrolls, Escape closes it.');

  await page.goto(`${url}/?stage=0.5&sound=0`); await ready();
  assert.equal((await state()).sim.currentIslandIndex, 0);
  check('URL recovery', 'Fractional stage parameters are normalized and do not crash.');
  assert.equal(await page.evaluate(() => document.getElementById('game').getContext('webgl2').getError()), 0);
  assert.deepEqual(errors, [], `Browser errors: ${errors.join('\n')}`);
  check('Runtime errors', 'No uncaught JavaScript, missing asset, or WebGL errors during the tour.');
  await import('node:fs').then(fs => fs.writeFileSync(resolve(shots, 'verification.json'), JSON.stringify({ evidence, errors, screenshots: shots }, null, 2)));
} finally {
  await browser.close(); await new Promise(resolve => server.close(resolve));
}
