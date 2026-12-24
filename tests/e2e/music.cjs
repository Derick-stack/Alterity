// Music: built-in and pasted playlists, the compact player's safety attributes, Focus/Workouts/worship
// players, Family controls, offline, and the pages' frame-src rules. Music services are stubbed.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + x)); if (!c) fails++; };
const BASE = 'http://localhost:8765/';
const SEED = { onboarding: { completed: true, skipped: true, startedAt: 1 } };
const YT = 'https://www.youtube.com/playlist?list=PLabcdefghij1234567';

async function setup(browser, { seed = SEED } = {}) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce', viewport: { width: 390, height: 844 } });
  const hits = [];
  await ctx.addInitScript(seed => {
    if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', JSON.stringify(seed));
    localStorage.setItem('alterity-folds', JSON.stringify({ 'home-more': 'open' }));
  }, seed);
  for (const host of ['open.spotify.com', 'www.youtube-nocookie.com', 'embed.music.apple.com']) {
    await ctx.route(`https://${host}/**`, route => { hits.push(route.request().url()); route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>stub player</title><p>player</p>' }); });
  }
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', error => { if (!/^Transition was aborted because of invalid state/.test(error.message)) errors.push(error.message); }); // Chromium cancelling its own page transition under load isn't a site error
  page.on('console', message => { if (message.type() === 'error' && /Content Security Policy|Refused to frame/i.test(message.text())) errors.push(message.text()); });
  return { ctx, page, hits, errors };
}

(async () => {
  const browser = await chromium.launch();

  // ---------- Home: built-ins, the compact player and its attributes ----------
  {
    const { ctx, page, hits, errors } = await setup(browser);
    await page.goto(BASE + 'index.html');
    const card = page.locator('[data-music="home"]');
    await card.waitFor();
    const chips = await card.locator('[data-playlist]').allTextContents();
    ok(['Calm piano', 'Chill', 'Study mix', 'Study mix 2', 'Workout', 'Worship'].every(name => chips.some(chip => chip.includes(name))), 'home lists the built-in playlists', chips.join('|'));
    ok(await card.locator('iframe').count() === 0 && hits.length === 0, 'nothing loads from a music service before a tap');
    ok(await card.locator('[role=group][aria-labelledby]').count() === 1, 'the chips are a labelled group');
    await card.locator('[data-playlist="b-piano"]').click();
    const frame = card.locator('iframe[data-music-frame="spotify"]');
    await frame.waitFor();
    const attrs = await frame.evaluate(el => ({ src: el.src, sandbox: el.getAttribute('sandbox'), ref: el.getAttribute('referrerpolicy'), height: el.height, title: el.title }));
    ok(attrs.src === 'https://open.spotify.com/embed/playlist/37i9dQZF1DX4sWSpwq3LiO', 'player address is rebuilt from the template', attrs.src);
    ok(/allow-scripts/.test(attrs.sandbox) && /allow-popups-to-escape-sandbox/.test(attrs.sandbox) && !/allow-top-navigation/.test(attrs.sandbox) && !/allow-forms/.test(attrs.sandbox), 'iframe is sandboxed without top navigation or forms', attrs.sandbox);
    ok(attrs.ref === 'strict-origin-when-cross-origin', 'referrer policy is strict-origin-when-cross-origin');
    ok(attrs.height === '152', 'Spotify player starts compact (152px)', attrs.height);
    ok(/Calm piano/.test(attrs.title), 'iframe has a descriptive title');
    ok(await card.locator('[data-playlist="b-piano"]').getAttribute('aria-pressed') === 'true', 'chosen chip is pressed');
    ok(/Calm piano loaded/.test(await card.locator('[role=status]').textContent()), 'loading is announced');
    const open = card.locator('[data-music-open]');
    ok(await open.getAttribute('href') === 'https://open.spotify.com/playlist/37i9dQZF1DX4sWSpwq3LiO' && /noopener/.test(await open.getAttribute('rel')) && await open.getAttribute('target') === '_blank', 'Open in Spotify links out safely');
    ok(await card.locator('.music-skip').count() === 1, 'a Skip past player link is there');
    ok(/30-second previews/.test(await card.locator('.music-note').textContent()), 'previews are explained');
    await card.locator('[data-music-size]').click();
    ok(await frame.evaluate(el => el.height) === '352', 'Bigger makes the player 352px');
    await page.waitForTimeout(300);
    ok(hits.some(url => url.startsWith('https://open.spotify.com/embed/')), 'the frame actually loaded under the CSP');
    await card.locator('[data-music-stop]').click();
    ok(await card.locator('iframe').count() === 0, 'Stop removes the player');
    ok(await page.evaluate(() => document.activeElement?.classList.contains('music-chip')), 'focus returns to the chips after Stop');

    // ---------- Adding your own playlist ----------
    await card.locator('[data-add-playlist]').click();
    const dialog = page.locator('dialog.music-dialog');
    await dialog.waitFor();
    ok(await page.evaluate(() => document.activeElement?.id === 'music-link'), 'the add form focuses the link field');
    await dialog.locator('#music-link').fill('https://open.spotify.com.evil.com/playlist/37i9dQZF1DX4sWSpwq3LiO');
    await dialog.locator('button', { hasText: 'Save playlist' }).click();
    ok(await dialog.locator('#music-link').getAttribute('aria-invalid') === 'true' && /isn’t a Spotify/.test(await dialog.locator('#music-link-error').textContent()), 'a look-alike host is refused with a linked error');
    ok(/music-link-error/.test(await dialog.locator('#music-link').getAttribute('aria-describedby')), 'the error is tied to the field');
    await dialog.locator('#music-link').fill(YT);
    ok(/YouTube playlist/.test(await dialog.locator('[data-link-found]').textContent()), 'a good link is recognised as you type');
    await dialog.locator('#music-name').fill('Study mix');
    await dialog.locator('button', { hasText: 'Save playlist' }).click();
    await dialog.waitFor({ state: 'detached' });
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('lassitude')).musicPlaylists);
    ok(saved.length === 1 && saved[0].service === 'youtube' && saved[0].ref === 'PLabcdefghij1234567' && !JSON.stringify(saved).includes('youtube.com'), 'only the parsed ID is stored, not the link', JSON.stringify(saved));
    const mine = card.locator(`[data-playlist="${saved[0].id}"]`);
    ok(/Study mix/.test(await mine.textContent()), 'the new playlist appears as a chip');
    await mine.click();
    const yt = card.locator('iframe[data-music-frame="youtube"]');
    await yt.waitFor();
    ok((await yt.getAttribute('src')).startsWith('https://www.youtube-nocookie.com/embed/videoseries?list=PLabcdefghij1234567') && await yt.getAttribute('height') === '315', 'YouTube plays through youtube-nocookie at its remembered size');

    await page.reload();
    await card.waitFor();
    ok(await card.locator(`[data-playlist="${saved[0].id}"]`).count() === 1, 'your playlist is still there after a reload');
    await card.locator('.music-own summary').click();
    await card.locator(`[data-remove-playlist="${saved[0].id}"]`).click();
    ok(await card.locator(`[data-playlist="${saved[0].id}"]`).count() === 0, 'Remove takes it away');
    ok(await page.evaluate(() => document.activeElement && document.activeElement !== document.body), 'focus lands somewhere sensible after removing');
    await page.locator('.toast button', { hasText: 'Undo' }).click();
    await page.waitForTimeout(100);
    ok(await page.evaluate(() => JSON.parse(localStorage.getItem('lassitude')).musicPlaylists.length) === 1, 'Undo brings it back');
    ok(errors.length === 0, 'no page or CSP errors on Home', errors.join(' | '));
    await ctx.close();
  }

  // ---------- Focus timer and workouts ----------
  {
    const seed = { ...SEED, musicPlaylists: [{ id: 'p-mine', service: 'spotify', kind: 'playlist', ref: '37i9dQZF1DX8Uebhn9wzrS', name: 'Deep work', for: ['focus'] }] };
    const { ctx, page, errors } = await setup(browser, { seed });
    await page.goto(BASE + 'focus.html');
    const fold = page.locator('details.music-fold');
    await page.locator('details.music-fold > summary').click();
    await fold.locator('[data-playlist]').first().waitFor();
    const chips = await fold.locator('[data-playlist]').allTextContents();
    ok(/Deep work/.test(chips[0]), 'Focus puts your own study playlist first', chips.join('|'));
    ok(/Suggested: Deep work/.test(await fold.locator('.music-note').textContent()), 'Focus suggests the best match');
    const sounds = await page.locator('#sound-pills label').allTextContents();
    ok(['Pink noise', 'White noise', 'Soft drone'].every(name => sounds.some(text => text.includes(name))), 'new built-in sounds are offered', sounds.join('|'));
    await fold.locator('[data-playlist="b-chill"]').click();
    await fold.locator('iframe').waitFor();
    ok(await page.evaluate(() => JSON.parse(localStorage.getItem('lassitude')).musicPrefs.pick.focus) === 'b-chill', 'the last pick on Focus is remembered');
    await page.reload();
    await page.locator('details.music-fold > summary').click();
    ok(/Suggested: Chill/.test(await page.locator('details.music-fold .music-note').textContent()), 'and suggested next time');

    await page.goto(BASE + 'workouts.html');
    await page.locator('[data-music="workout"]').waitFor({ state: 'attached' }).catch(() => {});
    const slot = page.locator('#active-workout > details.session-music [data-music="workout"]');
    ok(await slot.count() === 1, 'the workout player sits outside #session-stage');
    ok(await page.locator('#session-stage [data-music]').count() === 0, 'nothing music-related inside the re-rendered stage');
    ok(errors.length === 0, 'no page errors on Focus or Workouts', errors.join(' | '));
    await ctx.close();
  }

  // ---------- Worship dialog keeps the player between steps ----------
  {
    const { ctx, page, errors } = await setup(browser);
    await page.goto(BASE + 'workouts.html');
    await page.waitForFunction(() => [...document.querySelectorAll('button')].some(b => /Begin worship workout|Do this day again/.test(b.textContent)));
    await page.evaluate(() => [...document.querySelectorAll('button')].find(b => /Begin worship workout|Do this day again/.test(b.textContent)).click());
    const dialog = page.locator('dialog.worship-player');
    await dialog.waitFor();
    ok(/Worship music below/i.test(await dialog.textContent()), 'prepare text points to the player');
    await dialog.locator('.worship-music > summary').click();
    await dialog.locator('[data-playlist="b-worship"]').click();
    const frame = dialog.locator('iframe');
    await frame.waitFor();
    const handle = await frame.elementHandle();
    await dialog.locator('button', { hasText: 'let’s begin' }).click();
    ok(await handle.evaluate(el => el.isConnected), 'the worship player survives moving to the next step');
    await dialog.locator('.worship-close').click();
    ok(errors.length === 0, 'no page errors in the worship dialog', errors.join(' | '));
    await ctx.close();
  }

  // ---------- Family controls ----------
  {
    const { ctx, page } = await setup(browser, { seed: { ...SEED, appPrefs: { music: 'worship' }, musicPlaylists: [{ id: 'p-x', service: 'spotify', kind: 'playlist', ref: '37i9dQZF1DX8Uebhn9wzrS', name: 'Mine', for: ['focus'] }] } });
    await page.goto(BASE + 'index.html');
    const card = page.locator('[data-music="home"]');
    await card.waitFor();
    const chips = await card.locator('[data-playlist]').allTextContents();
    ok(chips.length === 1 && /Worship/.test(chips[0]), 'worship-only shows just the worship playlist', chips.join('|'));
    ok(await card.locator('[data-add-playlist]').count() === 0, 'and no Add button');
    await page.goto(BASE + 'settings.html', { waitUntil: 'networkidle' });
    await page.click('#tab-account');
    const select = page.locator('#family-music');
    await page.waitForFunction(() => document.querySelector('#family-music')?.value === 'worship', null, { timeout: 5000 }).catch(() => {});
    ok(await select.inputValue() === 'worship', 'Settings shows the Music family control');
    await select.selectOption('off');
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('lassitude')).appPrefs.music === 'off');
    await page.goto(BASE + 'index.html');
    await page.locator('[data-music="home"] [data-music-off]').waitFor({ timeout: 5000 }).catch(() => {});
    ok(await page.locator('[data-music="home"] [data-music-off]').count() === 1 && await page.locator('[data-music="home"] [data-playlist]').count() === 0, 'Off hides the streaming players');
    await page.goto(BASE + 'focus.html');
    await page.locator('#sound-pills input').nth(7).waitFor({ state: 'attached' }).catch(() => {});
    ok(await page.locator('#sound-pills input').count() >= 8, 'generated sounds still work with music off');
    await ctx.close();
  }

  // ---------- Offline and hidden ----------
  {
    const { ctx, page, hits } = await setup(browser);
    await page.goto(BASE + 'index.html');
    await page.locator('[data-music="home"]').waitFor();
    await ctx.setOffline(true);
    await page.locator('[data-playlist="b-chill"]').click();
    ok(await page.locator('[data-music-offline]').count() === 1 && await page.locator('[data-music="home"] iframe').count() === 0 && hits.length === 0, 'offline shows a message instead of a broken player');
    await ctx.setOffline(false);
    await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('lassitude')); s.hiddenSections = ['music']; localStorage.setItem('lassitude', JSON.stringify(s)); });
    await page.goto(BASE + 'focus.html');
    await page.locator('details.music-fold').waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {});
    ok(await page.locator('details.music-fold').isHidden(), 'hiding Music in Settings hides the Focus player too');
    await ctx.close();
  }

  // ---------- frame-src on every page ----------
  {
    const root = path.join(__dirname, '..', '..');
    const pages = fs.readdirSync(root).filter(name => name.endsWith('.html'));
    const players = ['index.html', 'focus.html', 'workouts.html', 'faith.html'];
    for (const name of pages) {
      const html = fs.readFileSync(path.join(root, name), 'utf8');
      const rule = (html.match(/frame-src ([^;]+);/) || [])[1] || '';
      if (players.includes(name)) ok(rule === 'https://open.spotify.com https://www.youtube-nocookie.com https://embed.music.apple.com', `${name} allows only the three music players`, rule);
      else ok(rule === "'none'", `${name} allows no frames`, rule);
    }
  }

  await browser.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
