'use strict';
// Windows only. Installs an older build, then presses the app's own update
// button and checks the new version really gets installed. Also checks that the
// installed app reads the scoreboard, from a screenshot and from the game window.
// Usage: node scripts/test-update.js <folder with old setup> <folder with new setup>
const { execFileSync, spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const assert = require('node:assert');
const { _electron } = require('playwright-core');

const PORT = 8099;
const [oldDir, newDir] = process.argv.slice(2);
const version = require('../package.json').version;
const setup = (dir) => path.join(dir, fs.readdirSync(dir).find((f) => f.endsWith('.exe')));
const exe = path.join(process.env.LOCALAPPDATA, 'Programs', 'bloodpoint-tracker', 'Bloodpoint Tracker.exe');
const installed = () => execFileSync('powershell', ['-NoProfile', '-Command', `(Get-Item '${exe}').VersionInfo.ProductVersion`]).toString().trim();
const log = (...a) => console.log('[update test]', ...a);

async function main() {
  http.createServer((req, res) => {
    const file = path.join(newDir, path.basename(decodeURIComponent(req.url.split('?')[0])));
    if (!fs.existsSync(file)) { res.statusCode = 404; res.end(); return; }
    res.setHeader('content-length', fs.statSync(file).size);
    fs.createReadStream(file).pipe(res);
  }).listen(PORT);

  execFileSync(setup(oldDir), ['/S']);
  log('installed', installed());
  assert.ok(installed().startsWith('0.0.1'));

  const app = await _electron.launch({ executablePath: exe });
  const page = await app.firstWindow();
  const button = (name) => page.getByRole('button', { name, exact: true }).click({ timeout: 90000 });
  // The packaged text reader works, offline and from the installed files.
  await page.evaluate(() => document.getElementById('empty-import').click());
  await page.setInputFiles('#file', path.join(__dirname, '..', 'test', 'fixtures', 'scoreboard.png'));
  await page.getByText('The scoreboard shows 27,228').waitFor({ timeout: 60000 });
  log('read the scoreboard screenshot');
  await page.click('#shot-cancel');
  // It also notices the game by itself and records the scoreboard once.
  spawn('npx electron scripts/fake-game.js', { shell: true, stdio: 'inherit' });
  const all = page.locator('.tile').last();
  try {
    await all.getByText('27,228', { exact: true }).waitFor({ timeout: 50000 });
  } catch (e) {
    log('what the app can see:', JSON.stringify(await app.evaluate(async ({ desktopCapturer, screen }) => {
      const list = async (types, size) => (await desktopCapturer.getSources({ types, thumbnailSize: size })).map((s) => {
        const { width, height } = s.thumbnail.getSize();
        const data = s.thumbnail.toBitmap();
        const at = (x, y) => [...data.subarray((Math.round(y * height) * width + Math.round(x * width)) * 4).subarray(0, 4)];
        // The red title, your score's row and the balance, as fractions of the screen.
        return { name: s.name, width, height, pixels: width ? [at(0.06, 0.14), at(0.44, 0.29), at(0.87, 0.063)] : null };
      });
      const { size, scaleFactor } = screen.getPrimaryDisplay();
      return { size, scaleFactor, names: await list(['window'], { width: 0, height: 0 }), windows: await list(['window'], size), screens: await list(['screen'], size) };
    })));
    throw e;
  }
  await page.waitForTimeout(8000);
  assert.match(await all.innerText(), /\b1 game\b/);
  log('read the scoreboard from the game window');
  try {
    await button('Download update'); // The app checks by itself on start.
    await button('Restart and update');
  } catch (e) {
    log('footer:', await page.locator('footer').innerText());
    throw e;
  }
  for (let i = 0; i < 60; i += 1) {
    await new Promise((r) => { setTimeout(r, 1000); });
    let now = '';
    try { now = installed(); } catch { /* being replaced */ }
    if (now.startsWith(version)) {
      await new Promise((r) => { setTimeout(r, 8000); });
      const running = execFileSync('tasklist', ['/FI', 'IMAGENAME eq Bloodpoint Tracker.exe']).toString();
      assert.match(running, /Bloodpoint/, 'the app should reopen after updating');
      log('updated to', now, 'and reopened');
      return;
    }
  }
  throw new Error('The new version was not installed');
}

main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
