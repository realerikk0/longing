// Records the pictures of the README (docs/media) from the page itself: it is opened in a Chrome
// without a window, and worked with a real mouse.
//
//   npm run build && node scripts/media/record.mjs [picture...]     all of them, or those that are named
//   python3 scripts/media/encode.py                                 what was recorded, to docs/media
//
// The page keeps no time of its own meanwhile. Its clock is held and goes on by exactly 40 ms from
// one picture to the next, however long the picture took: so none is late and none is missing, on
// a slow machine either. (The page then believes in a display of 50 Hz, whose every second picture
// is kept. Chance is dealt from a seed, so that one recording is much like another.)
//
// With one graphics card a picture that moves takes about a minute; several can be recorded at the
// same time, each by a process of its own.
//
//   CHROME        which Chrome (default: the one installed on a Mac, or `google-chrome`)
//   CHROME_FLAGS  more flags for it, e.g. for the graphics card of a machine without a display
//   DIST, OUT     the page as it was built (dist), and where the pictures go as PNG (.media)
//
// On Linux the page's own typefaces are missing: name others for "Songti SC", "PingFang SC" and
// "Helvetica Neue" in a file for fontconfig (FONTCONFIG_FILE), or the page looks unlike itself.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { SCENES } from './scenes.mjs';

const dist = resolve(process.env.DIST ?? 'dist'), out = resolve(process.env.OUT ?? '.media');
const wanted = process.argv.slice(2);
for (const name of wanted) if (!SCENES[name]) { console.error(`no picture is called ${name}: ${Object.keys(SCENES).join(' ')}`); process.exit(2); }
if (!existsSync(join(dist, 'index.html'))) { console.error(`${dist} holds no page: npm run build`); process.exit(2); }

const PAGE_MS = 20, PICTURE_MS = 40;

/** goes into the page before anything of its own: the clock that can be held, and chance from a seed */
const CLOCK = `(() => {
  const now = performance.now.bind(performance), raf = requestAnimationFrame.bind(window), caf = cancelAnimationFrame.bind(window);
  const later = setTimeout.bind(window), never = clearTimeout.bind(window);
  let held = false, t = 0, ids = 2 ** 30, frames = new Map(), seed = 1;
  const timers = new Map(), seen = new WeakSet();
  performance.now = () => (held ? t : now());
  window.requestAnimationFrame = (f) => { if (!held) return raf(f); frames.set(++ids, f); return ids; };
  window.cancelAnimationFrame = (id) => { if (!frames.delete(id)) caf(id); };
  window.setTimeout = (f, ms, ...a) => { if (!held) return later(f, ms, ...a); timers.set(++ids, { at: t + Math.max(0, +ms || 0), f: () => f(...a) }); return ids; };
  window.clearTimeout = (id) => { if (!timers.delete(id)) never(id); };
  Math.random = () => { seed = (seed + 0x6d2b79f5) | 0; let x = Math.imul(seed ^ (seed >>> 15), 1 | seed); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 2 ** 32; };
  window.__clock = {
    deal(n) { seed = n; },
    hold() { if (!held) { t = now(); held = true; } },
    run(ms) {
      t += ms;
      for (const [id, x] of [...timers].sort((a, b) => a[1].at - b[1].at)) if (x.at <= t && timers.delete(id)) x.f();
      const due = frames;
      frames = new Map();
      for (const f of due.values()) f(t);
      // (what the style sheet animates goes by the browser's own clock: it is stopped, and moved on by hand)
      for (const a of document.getAnimations()) {
        const end = a.effect.getComputedTiming().endTime;
        if (!seen.has(a)) { seen.add(a); a.pause(); a.currentTime = 0; }
        const to = a.currentTime + ms;
        if (to >= end) a.finish(); else a.currentTime = to;
      }
    },
  };
})();`;

/** the hand at the mouse: a picture of a page has no pointer in it, so one is drawn over it; a ring about its tip while the button is down */
const HAND = `(() => {
  const hand = document.createElement('div');
  hand.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;z-index:2147483647;pointer-events:none;display:none';
  hand.innerHTML = '<i style="position:absolute;left:-15px;top:-15px;width:30px;height:30px;border-radius:50%;box-sizing:border-box;border:2px solid #d8c2a0;background:rgba(216,194,160,.38);opacity:0"></i>'
    + '<svg width="20" height="28" viewBox="0 0 20 28" style="position:absolute;left:-2px;top:-2px;overflow:visible;filter:drop-shadow(0 1px 1.5px rgba(0,0,0,.45))"><path d="M2 2v19.2l4.6-4.4 3 7 3.300-1.400-3-6.900h6.300z" fill="#fff" stroke="#15181b" stroke-width="1.3" stroke-linejoin="round"/></svg>';
  document.documentElement.append(hand);
  window.__hand = (x, y, down) => { hand.style.display = x === null ? 'none' : 'block'; hand.style.transform = 'translate(' + x + 'px,' + y + 'px)'; hand.firstChild.style.opacity = down; };
})();`;

const nap = (ms) => new Promise((k) => setTimeout(k, ms));

/** the built page, served to this machine only */
async function serve(dir) {
  const kinds = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };
  const server = http.createServer((q, r) => {
    const path = decodeURIComponent(new URL(q.url, 'http://x').pathname), file = resolve(dir, '.' + (path === '/' ? '/index.html' : path));
    if (!file.startsWith(dir) || !existsSync(file)) { r.statusCode = path === '/favicon.ico' ? 204 : 404; r.end(); return; }
    r.setHeader('content-type', kinds[extname(file)] ?? 'application/octet-stream');
    r.end(readFileSync(file));
  });
  await new Promise((k) => server.listen(0, '127.0.0.1', k));
  return server;
}

/** a Chrome of its own, with nothing of anybody's in it, spoken to over its debugging port */
async function openChrome() {
  const mac = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  const profile = mkdtempSync(join(tmpdir(), 'longing-media-'));
  const child = spawn(process.env.CHROME ?? (existsSync(mac) ? mac : 'google-chrome'), [
    '--headless=new', '--no-first-run', '--no-default-browser-check', '--mute-audio', '--autoplay-policy=no-user-gesture-required', '--hide-scrollbars', '--force-color-profile=srgb',
    ...(process.platform === 'darwin' ? ['--use-angle=metal'] : []), ...(process.env.CHROME_FLAGS ?? '').split(/\s+/).filter(Boolean),
    `--user-data-dir=${profile}`, '--remote-debugging-port=0', 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  const address = await new Promise((done, fail) => {
    let said = '';
    child.stderr.on('data', (d) => { said += d; const m = said.match(/ws:\/\/\S+/); if (m) done(m[0]); });
    child.once('exit', () => fail(new Error('Chrome did not start: ' + said)));
    setTimeout(() => fail(new Error('Chrome does not answer: ' + said)), 30_000).unref();
  });
  const tabs = await (await fetch(`http://${new URL(address).host}/json`)).json();
  const socket = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((k) => { socket.onopen = k; });
  const waits = new Map(), log = [];
  let id = 0;
  socket.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id) { waits.get(m.id)?.(m); waits.delete(m.id); }
    else if (m.method === 'Runtime.exceptionThrown') log.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    else if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) log.push(m.params.args.map((a) => a.value ?? a.description).join(' '));
    else if (m.method === 'Log.entryAdded' && ['error', 'warning'].includes(m.params.entry.level)) log.push(m.params.entry.text);
  };
  const send = async (method, params = {}) => {
    const m = await new Promise((k) => { waits.set(++id, k); socket.send(JSON.stringify({ id, method, params })); });
    if (m.error) throw new Error(`${method}: ${m.error.message}`);
    return m.result;
  };
  /** run something on the page, and hear what came of it */
  const on = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  const close = async () => {
    socket.close();
    const gone = new Promise((k) => child.once('exit', k));
    child.kill();
    await gone;
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  };
  return { send, on, close, log };
}

/** slow, quick, slow: how a hand goes from one place to another */
const ease = (t) => t * t * t * (10 - 15 * t + 6 * t * t);

/** one picture is taken: `scene` is played on a page freshly opened */
async function play(name, scene, url) {
  const chrome = await openChrome(), { send, on } = chrome;
  try {
    const { width, height, scale = 2, seed = 1 } = scene;
    await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable');
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: false });
    await send('Page.addScriptToEvaluateOnNewDocument', { source: CLOCK });
    await send('Page.navigate', { url });
    for (let i = 0; !(await on('!!window.__lab && document.fonts.status === "loaded"').catch(() => false)); i++) { if (i > 600) throw new Error('the page does not open'); await nap(100); }
    await on(HAND);
    await on(`__clock.hold(); __clock.deal(${seed})`);
    // (what the browser had promised the page before that is still to come)
    await nap(150);

    const dir = join(out, name);
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    let n = 0, stills = 0, rolling = false, x = null, y = null, down = false;
    const buttons = () => (down ? { button: 'left', buttons: 1 } : { button: 'none', buttons: 0 });
    const mouse = (type, more = {}) => send('Input.dispatchMouseEvent', { type, x, y, ...buttons(), ...more });
    const shoot = async (called) => writeFileSync(join(dir, `${called}.png`), Buffer.from((await send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true })).data, 'base64'));
    /** the page goes on by one picture, and it is kept if the camera is rolling */
    const tick = async () => {
      if (x !== null) await on(`__hand(${x}, ${y}, ${down ? 1 : 0})`);
      await on(`for (let i = 0; i < ${PICTURE_MS / PAGE_MS}; i++) __clock.run(${PAGE_MS})`);
      if (rolling) await shoot(String(n++).padStart(4, '0'));
    };
    const stage = {
      on,
      /** seconds of the page's time */
      wait: async (s) => { for (let k = Math.round((s * 1000) / PICTURE_MS); k > 0; k--) await tick(); },
      roll: () => { rolling = true; },
      cut: () => { rolling = false; },
      /** a still: what the page shows now */
      still: async (called = 'still') => { stills++; await shoot(called); },
      view: (...where) => on(`__lab.view(${where})`),
      put: async (px, py) => { x = px; y = py; await mouse('mouseMoved'); },
      /** the hand goes to a place in so many seconds; `bow`: how far it swerves from the straight line, of its length */
      go: async (px, py, s, bow = 0.06) => {
        const fx = x, fy = y, steps = Math.max(1, Math.round((s * 1000) / PICTURE_MS));
        for (let k = 1; k <= steps; k++) {
          const t = ease(k / steps), b = bow * Math.sin(Math.PI * t);
          x = fx + (px - fx) * t - (py - fy) * b;
          y = fy + (py - fy) * t + (px - fx) * b;
          await mouse('mouseMoved');
          await tick();
        }
      },
      press: async () => { down = true; await mouse('mousePressed', { button: 'left', buttons: 1, clickCount: 1 }); },
      release: async () => { down = false; await mouse('mouseReleased', { button: 'left', buttons: 0, clickCount: 1 }); },
      /** the button goes down, stays so for a moment, and comes up */
      click: async (s = 0.12) => { await stage.press(); await stage.wait(s); await stage.release(); },
      key: async (key) => { for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key }); },
      /** where an element is: its middle, or so far across it and down */
      where: async (selector, fx = 0.5, fy = 0.5) => on(`(() => { const r = [...document.querySelectorAll(${JSON.stringify(selector)})].at(0).getBoundingClientRect(); return [r.left + r.width * ${fx}, r.top + r.height * ${fy}]; })()`),
    };
    await scene.play(stage);
    if (await on('__lab.stage.renderer.getContext().isContextLost()')) throw new Error('the graphics card was taken away: the pictures are worth nothing');
    const gl = await on('__lab.stage.renderer.getContext().getError()');
    if (gl) chrome.log.push(`WebGL error ${gl}`);
    console.log(`${name}: ${n ? `${n} pictures, ${(n * PICTURE_MS) / 1000} s` : stills > 1 ? `${stills} stills` : 'a still'}`);
    if (chrome.log.length) console.log('  the page said:', [...new Set(chrome.log)].slice(0, 8).join('\n  '));
  } finally {
    await chrome.close();
  }
}

const server = await serve(dist), url = `http://127.0.0.1:${server.address().port}/?idle=0`;
try {
  for (const name of wanted.length ? wanted : Object.keys(SCENES)) await play(name, SCENES[name], url);
} finally {
  server.close();
}
