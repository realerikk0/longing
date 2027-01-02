import { CHARACTERS, pickCharacter } from '../body/characters';
import { HAIRDO_NAMES, pickHairdo } from '../body/hairdos';
import { EYE_COLORS, type EyeColor } from '../render/eyes';
import { FABRIC_COLORS } from '../render/hosieryMaterial';
import { OUTFITS } from '../render/outfits';
import { SCENES } from '../render/scenes';
import type { Tool } from '../interact/pointer';

/** the tights she has on when the page opens: their colour, and how thick they are (denier) */
export const WEARS = { color: 'black', denier: 50 };

/** she does things by herself while she stands (body/idle.ts), unless the page is opened with ?idle=0 */
export const IDLES = typeof location === 'undefined' || new URLSearchParams(location.search).get('idle') !== '0';

export interface UIHooks {
  setTool(t: Tool): void;
  undo(): void;
  mend(): void;
  setColor(id: string): void;
  setDenier(d: number): void;
  resetPose(): void;
  setMarch(on: boolean): void;
  /** she is let go (her trunk held up, her limbs hanging), or stands by herself */
  setLoose(mode: 'off' | 'half' | 'full'): void;
  resetView(): void;
  screenshot(): void;
  setVolume(v: number): void;
  setMuted(m: boolean): void;
  setHosStrength(x: number): void;
  setSkirtStrength(x: number): void;
  setQuality(pixelRatio: number): void;
  setShadows(on: boolean): void;
  /** the rays from the skin and the floor (render/rays.ts) */
  setRays(on: boolean): void;
  setHair(on: boolean): void;
  /** the skirt and the tights: on the figure, or off it */
  setWorn(on: boolean): void;
  /** the top: on the figure, or off it */
  setTop(on: boolean): void;
  /** the shoes: on her feet, or off them */
  setShoes(on: boolean): void;
  /** the colour of her eyes (render/eyes.ts: EYE_COLORS) */
  setEyeColor(id: EyeColor): void;
  /** her hairstyle (body/hairdos.ts: HAIRDO_NAMES): done when she wears it */
  setHairdo(id: string): Promise<void>;
  /** what she wears (render/outfits.ts: OUTFITS): the dress, its sash and her shoes; the tights that go with it are set by setColor and setDenier */
  setOutfit(id: string): void;
  /** the scene she stands in (render/scenes.ts: SCENES) */
  setScene(id: string): void;
  /** she does things by herself while she stands (body/idle.ts), or only stands */
  setIdle(on: boolean): void;
  setDebug(on: boolean): void;
  click(): void;
}

const ICON = {
  // a cicada's wing: sheer, veined, light
  logo: `<svg viewBox="0 0 22 38" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path stroke-width="1.5" d="M11 1.5C17.5 7 19.5 20 14.5 34.5c-1.2 2-5 2-6 0C3.5 20 4.5 7 11 1.5Z"/><path stroke-width="0.9" opacity=".7" d="M11 3.5v30M11 10l4.6 3.4M11 16.5l6 4M11 23.5l5 4.8M11 13l-4.8 3M11 20l-5.4 4.6"/><path class="run" stroke-width="1.1" d="M11 3.5C9.6 14 10 25 11.2 33.5"/></svg>`,
  more: `<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="6" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="18" cy="12" r="1.6"/></svg>`,
  undo: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 7 5 11l4 4"/><path d="M5 11h8a5 5 0 0 1 5 5v1"/></svg>`,
  needle: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20 15.5 8.5"/><path d="M15.5 8.5c1.2-2.6 3-4.2 4.6-4.6-.4 1.6-2 3.4-4.6 4.6Z"/><path d="M4 20c2.5-.3 4.2-1.3 5.2-2.800s3.2-1 3.800.6"/></svg>`,
  wrench: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 6.2a4 4 0 0 0-5 5L4 16.7V20h3.3l5.5-5.5a4 4 0 0 0 5-5l-2.6 2.6-2.4-.6-.6-2.4Z"/></svg>`,
  full: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 9V5h4M19 9V5h-4M5 15v4h4M19 15v4h-4"/></svg>`,
  chevron: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m7 14 5-5 5 5"/></svg>`,
  hand: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M8 12V6.5a1.5 1.5 0 0 1 3 0V11m0-5.5v-1a1.5 1.5 0 0 1 3 0V11m0-4.5a1.5 1.5 0 0 1 3 0V14c0 3.5-2 6-5.5 6S7 18.5 5.5 16L4 13.2c-.5-1 .7-2 1.6-1.2L8 14"/></svg>`,
  pinch: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5c3 1.5 5 3.5 6.5 6.5M20 5c-3 1.5-5 3.5-6.5 6.5"/><path d="m9 14 3-3 3 3"/><path d="M12 11v9M9 20h6"/></svg>`,
};

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, html?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  return e;
}

export class UI {
  private root: HTMLElement;
  private toolBtns: Record<Tool, HTMLButtonElement>;
  private undoBtn: HTMLButtonElement;
  private mendBtn: HTMLButtonElement;
  private matLabel: HTMLElement;
  private matSwatch: HTMLElement;
  private denierRow!: HTMLElement;
  private hint: HTMLElement;
  private debug: HTMLElement;
  private popovers: HTMLElement[] = [];
  private colorId = WEARS.color;
  private denier = WEARS.denier;

  constructor(private hooks: UIHooks) {
    this.root = document.getElementById('ui')!;

    // ---- brand
    const brand = el('div', 'brand', `<span class="logo">${ICON.logo}</span><span class="words"><span class="zh">蝉翼</span><span class="en">Sheer</span></span>`);
    this.root.append(brand);

    // ---- top-right menu
    const more = this.roundBtn(ICON.more, '更多');
    more.classList.add('more');
    const menu = el('div', 'pop menu');
    const item = (label: string, fn: () => void, toggle = false) => {
      const b = el('button', 'menu-item', `<span>${label}</span>${toggle ? '<i class="tick"></i>' : ''}`);
      b.onclick = () => {
        hooks.click();
        if (toggle) b.classList.toggle('on');
        fn();
        if (!toggle) this.closePopovers();
      };
      menu.append(b);
      return b;
    };
    item('复位姿势', () => { marchItem.classList.remove('on'); looseItem.classList.remove('on'); limpItem.classList.remove('on'); hooks.resetPose(); });
    const marchItem = item('原地踏步', () => { if (marchItem.classList.contains('on')) { looseItem.classList.remove('on'); limpItem.classList.remove('on'); } hooks.setMarch(marchItem.classList.contains('on')); }, true);
    // (let go she cannot march, and marching she is not let go: either ends the other; and she is let go by half or wholly, not both)
    const slack = (mine: HTMLElement, other: HTMLElement, mode: 'half' | 'full') => () => {
      const on = mine.classList.contains('on');
      if (on) { marchItem.classList.remove('on'); other.classList.remove('on'); }
      hooks.setLoose(on ? mode : 'off');
    };
    const looseItem: HTMLElement = item('半松骨架', () => slack(looseItem, limpItem, 'half')(), true);
    const limpItem: HTMLElement = item('全松骨架', () => slack(limpItem, looseItem, 'full')(), true);
    const idleItem = item('待机动作', () => hooks.setIdle(idleItem.classList.contains('on')), true);
    idleItem.classList.toggle('on', IDLES);
    item('复位视角', () => hooks.resetView());
    item('保存截图', () => hooks.screenshot());
    this.root.append(more, menu);
    this.bindPopover(more, menu);

    // ---- material chip
    const chip = el('button', 'chip');
    this.matSwatch = el('span', 'swatch');
    const txt = el('span', 'chip-text', `<small>材质</small>`);
    this.matLabel = el('b');
    txt.append(this.matLabel);
    chip.append(this.matSwatch, txt, el('span', 'chev', ICON.chevron));
    const matPop = el('div', 'pop material');
    matPop.append(el('div', 'pop-title', '颜色'));
    const sw = el('div', 'swatches');
    for (const c of FABRIC_COLORS) {
      const b = el('button', 'sw');
      b.style.setProperty('--c', c.swatch);
      b.title = c.name;
      b.dataset.id = c.id;
      b.onclick = () => {
        hooks.click();
        this.colorId = c.id;
        hooks.setColor(c.id);
        this.refreshMaterial();
      };
      sw.append(b);
    }
    matPop.append(sw);
    matPop.append(el('div', 'pop-title', '厚度（旦数）'));
    const den = this.denierRow = this.slider(5, 80, 1, WEARS.denier, (v) => {
      this.denier = v;
      hooks.setDenier(v);
      this.refreshMaterial();
    }, (v) => `${v} D`);
    matPop.append(den, el('div', 'pop-note', '旦数越低越薄、越透，也越容易撕破和抽丝。'));
    this.root.append(chip, matPop);
    this.bindPopover(chip, matPop);

    // ---- bottom-right toolbar
    const bar = el('div', 'bar');
    const seg = el('div', 'seg');
    const mkTool = (t: Tool, icon: string, label: string) => {
      const b = el('button', 'seg-btn', `${icon}<span>${label}</span>`);
      b.onclick = () => { hooks.click(); this.setTool(t); hooks.setTool(t); };
      seg.append(b);
      return b;
    };
    this.toolBtns = { pose: mkTool('pose', ICON.hand, '姿态'), tear: mkTool('tear', ICON.pinch, '撕扯') };
    this.undoBtn = this.roundBtn(ICON.undo, '撤销上一次撕扯');
    this.undoBtn.onclick = () => { hooks.click(); hooks.undo(); };
    this.mendBtn = el('button', 'pill', `${ICON.needle}<span>复原</span>`);
    this.mendBtn.title = '把所有破损补好';
    this.mendBtn.onclick = () => hooks.mend();
    const gear = this.roundBtn(ICON.wrench, '设置');
    const full = this.roundBtn(ICON.full, '全屏');
    full.onclick = () => {
      hooks.click();
      if (document.fullscreenElement) void document.exitFullscreen();
      else void document.documentElement.requestFullscreen?.();
    };
    bar.append(seg, this.undoBtn, this.mendBtn, gear, full);

    const setPop = el('div', 'pop settings');
    setPop.append(el('div', 'pop-title', '声音'));
    setPop.append(this.toggle('音效', true, (on) => hooks.setMuted(!on)));
    setPop.append(this.slider(0, 100, 1, 70, (v) => hooks.setVolume(v / 100), (v) => `${v}%`, '音量'));
    setPop.append(el('div', 'pop-title', '面料韧性'));
    setPop.append(this.slider(40, 220, 5, 100, (v) => hooks.setHosStrength(v / 100), (v) => `${v}%`, '丝袜'));
    setPop.append(this.slider(40, 220, 5, 100, (v) => hooks.setSkirtStrength(v / 100), (v) => `${v}%`, '裙子'));
    setPop.append(el('div', 'pop-title', '画面'));
    setPop.append(this.toggle('高清渲染', true, (on) => hooks.setQuality(on ? 2 : 1)));
    setPop.append(this.toggle('阴影', true, (on) => hooks.setShadows(on)));
    setPop.append(this.toggle('光线追踪', true, (on) => hooks.setRays(on)));
    setPop.append(this.toggle('汗毛', true, (on) => hooks.setHair(on)));
    setPop.append(this.toggle('裙子和丝袜', true, (on) => {
      hooks.setWorn(on);
      // (with nothing on there is nothing to tear)
      this.toolBtns.tear.disabled = !on;
      if (!on && this.toolBtns.tear.classList.contains('on')) { this.setTool('pose'); hooks.setTool('pose'); }
    }));
    setPop.append(this.toggle('上衣', true, (on) => hooks.setTop(on)));
    setPop.append(this.toggle('高跟鞋', true, (on) => hooks.setShoes(on)));
    setPop.append(this.toggle('性能读数', false, (on) => hooks.setDebug(on)));
    // what she wears, as a whole: the dress, its sash, her shoes, and the tights that go with them
    setPop.append(el('div', 'pop-title', '服装'));
    const outfits = el('div', 'swatches outfits');
    for (const o of OUTFITS) {
      const b = el('button', 'sw' + (o.id === OUTFITS[0].id ? ' on' : ''));
      b.style.setProperty('--c', o.swatch);
      b.title = o.name;
      b.dataset.outfit = o.id;
      b.onclick = () => { hooks.click(); this.wearOutfit(o.id); };
      outfits.append(b);
    }
    setPop.append(outfits);
    setPop.append(el('div', 'pop-title', '场景'));
    const sceneRow = el('div', 'row'), scenes = el('div', 'picks');
    sceneRow.append(scenes);
    for (const sc of SCENES) {
      const b = el('button', 'pick' + (sc.id === SCENES[0].id ? ' on' : ''), sc.name);
      b.dataset.scene = sc.id;
      b.onclick = () => {
        hooks.click();
        hooks.setScene(sc.id);
        scenes.querySelectorAll<HTMLElement>('.pick').forEach((x) => x.classList.toggle('on', x === b));
      };
      scenes.append(b);
    }
    setPop.append(sceneRow);
    // (what she looks like: more of it is to come, and each gets a row of its own)
    setPop.append(el('div', 'pop-title', '人物'));
    // who she is: her build is what the whole page is made from, so the page is opened anew for another (body/characters.ts)
    const who = pickCharacter(), whoRow = el('div', 'row'), whos = el('div', 'picks');
    whoRow.append(el('span', 'row-label wide', '角色'), whos);
    for (const c of CHARACTERS) {
      const b = el('button', 'pick' + (c.id === who.id ? ' on' : ''), c.name);
      b.dataset.who = c.id;
      b.onclick = () => {
        hooks.click();
        if (c.id === pickCharacter().id) return;
        whos.querySelectorAll<HTMLElement>('.pick').forEach((x) => x.classList.toggle('on', x === b));
        whos.classList.add('busy');
        // (the hairstyle the address may name was the other one's)
        const p = new URLSearchParams(location.search);
        p.delete('hair');
        if (c.id === CHARACTERS[0].id) p.delete('who'); else p.set('who', c.id);
        const q = p.toString();
        location.assign(location.pathname + (q ? '?' + q : ''));
      };
      whos.append(b);
    }
    setPop.append(whoRow);
    const eyeRow = el('div', 'row'), eyes = el('div', 'picks');
    eyeRow.append(el('span', 'row-label wide', '眼睛'), eyes);
    for (const c of EYE_COLORS) {
      const b = el('button', 'sw' + (c.id === who.eyes ? ' on' : ''));
      b.style.setProperty('--c', c.swatch);
      b.title = c.name;
      b.dataset.eye = c.id;
      b.onclick = () => {
        hooks.click();
        hooks.setEyeColor(c.id);
        eyes.querySelectorAll<HTMLElement>('.sw').forEach((o) => o.classList.toggle('on', o === b));
      };
      eyes.append(b);
    }
    setPop.append(eyeRow);
    const hairRow = el('div', 'row'), hairs = el('div', 'picks');
    hairRow.append(el('span', 'row-label wide', '发型'), hairs);
    for (const h of HAIRDO_NAMES) {
      const b = el('button', 'pick' + (h.id === pickHairdo() ? ' on' : ''), h.name);
      b.dataset.hair = h.id;
      b.onclick = () => {
        hooks.click();
        // (the one asked for is marked at once, and the row waits while it is made)
        hairs.querySelectorAll<HTMLElement>('.pick').forEach((o) => o.classList.toggle('on', o === b));
        hairs.classList.add('busy');
        void hooks.setHairdo(h.id).then(() => hairs.classList.remove('busy'));
      };
      hairs.append(b);
    }
    setPop.append(hairRow);
    this.root.append(bar, setPop);
    this.bindPopover(gear, setPop);

    this.hint = el('div', 'hint');
    this.debug = el('div', 'debug');
    this.root.append(this.hint, this.debug);

    document.addEventListener('pointerdown', (e) => {
      const t = e.target as HTMLElement;
      if (!t.closest('.pop') && !t.closest('[data-pop]')) this.closePopovers();
    });
    this.setTool('pose');
    this.setUndoEnabled(false);
    this.setMendEnabled(false);
    this.refreshMaterial();
  }

  private roundBtn(icon: string, title: string): HTMLButtonElement {
    const b = el('button', 'round', icon);
    b.title = title;
    return b;
  }

  private bindPopover(btn: HTMLElement, pop: HTMLElement) {
    btn.dataset.pop = '1';
    this.popovers.push(pop);
    btn.addEventListener('click', () => {
      this.hooks.click();
      const open = pop.classList.contains('open');
      this.closePopovers();
      if (!open) {
        pop.classList.add('open');
        btn.classList.add('active');
      }
    });
    (pop as any)._btn = btn;
  }

  private closePopovers() {
    for (const p of this.popovers) {
      p.classList.remove('open');
      ((p as any)._btn as HTMLElement).classList.remove('active');
    }
  }

  private slider(min: number, max: number, step: number, value: number, fn: (v: number) => void, fmt: (v: number) => string, label?: string): HTMLElement {
    const row = el('label', 'row');
    if (label) row.append(el('span', 'row-label', label));
    const input = el('input');
    input.type = 'range';
    input.min = String(min); input.max = String(max); input.step = String(step); input.value = String(value);
    const out = el('span', 'row-val', fmt(value));
    const paint = () => input.style.setProperty('--p', `${((+input.value - min) / (max - min)) * 100}%`);
    input.oninput = () => { out.textContent = fmt(+input.value); paint(); fn(+input.value); };
    paint();
    row.append(input, out);
    return row;
  }

  private toggle(label: string, value: boolean, fn: (on: boolean) => void): HTMLElement {
    const row = el('label', 'row');
    row.append(el('span', 'row-label wide', label));
    const b = el('button', 'switch' + (value ? ' on' : ''));
    b.onclick = (e) => {
      e.preventDefault();
      b.classList.toggle('on');
      this.hooks.click();
      fn(b.classList.contains('on'));
    };
    row.append(b);
    return row;
  }

  /** she wears this outfit, and the tights that go with it (as if by the hand that chooses them: they can be changed again afterwards) */
  wearOutfit(id: string) {
    const o = OUTFITS.find((x) => x.id === id);
    if (!o) return;
    this.hooks.setOutfit(o.id);
    this.root.querySelectorAll<HTMLElement>('.outfits .sw').forEach((x) => x.classList.toggle('on', x.dataset.outfit === o.id));
    this.colorId = o.tights;
    this.hooks.setColor(o.tights);
    const input = this.denierRow.querySelector('input')!;
    input.value = String(o.denier);
    input.dispatchEvent(new Event('input'));
  }

  private refreshMaterial() {
    const c = FABRIC_COLORS.find((x) => x.id === this.colorId)!;
    this.matLabel.textContent = `${c.name} · ${this.denier} D`;
    this.matSwatch.style.setProperty('--c', c.swatch);
    this.root.querySelectorAll<HTMLElement>('.material .sw').forEach((b) => b.classList.toggle('on', b.dataset.id === this.colorId));
  }

  setTool(t: Tool) {
    this.toolBtns.pose.classList.toggle('on', t === 'pose');
    this.toolBtns.tear.classList.toggle('on', t === 'tear');
    this.setHint(t === 'pose' ? '拖动大腿、小腿或脚来摆姿势 · 拖动空白处旋转视角 · 滚轮缩放' : '按住丝袜或裙子向外拉扯，拉得够远就会撕破 · 按住 Shift 临时切换工具');
  }

  setUndoEnabled(on: boolean) {
    this.undoBtn.disabled = !on;
  }

  setMendEnabled(on: boolean) {
    this.mendBtn.disabled = !on;
  }

  private hintTimer = 0;
  setHint(text: string) {
    this.hint.textContent = text;
    this.hint.classList.add('show');
    clearTimeout(this.hintTimer);
    this.hintTimer = window.setTimeout(() => this.hint.classList.remove('show'), 6000);
  }

  setDebug(text: string | null) {
    this.debug.style.display = text === null ? 'none' : 'block';
    if (text !== null) this.debug.textContent = text;
  }
}
