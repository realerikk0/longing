import { FABRIC_COLORS } from '../render/hosieryMaterial';
import type { Tool } from '../interact/pointer';

export interface UIHooks {
  setTool(t: Tool): void;
  undo(): void;
  mend(): void;
  setColor(id: string): void;
  setDenier(d: number): void;
  resetPose(): void;
  setMarch(on: boolean): void;
  resetView(): void;
  screenshot(): void;
  setVolume(v: number): void;
  setMuted(m: boolean): void;
  setHosStrength(x: number): void;
  setSkirtStrength(x: number): void;
  setQuality(pixelRatio: number): void;
  setShadows(on: boolean): void;
  setDebug(on: boolean): void;
  click(): void;
}

const DENIER_PRESETS = [10, 20, 40, 80];

const ICON = {
  // original hand-drawn willow branch mark
  willow: `<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="M7 25.5C9.5 16.5 15.5 10 24.5 6.5"/><path d="M15.5 13C11.2 12.2 8.8 14.8 9.8 18.2C13 17.5 15.2 15.6 15.5 13Z" fill="currentColor" fill-opacity="0.18"/><path d="M19.8 9.4C21.6 12.8 20.4 16.5 17.4 18.2C17.2 14.6 18 11.4 19.8 9.4Z" fill="currentColor" fill-opacity="0.28"/><path d="M12.4 18.6C14.8 20.8 14.4 24.2 11.8 26C11.1 23.4 11.2 20.6 12.4 18.6Z" fill="currentColor" fill-opacity="0.16"/></svg>`,
  hand: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="M8.5 12V6.8a1.4 1.4 0 0 1 2.8 0V11m0-5.2v-.8a1.4 1.4 0 0 1 2.8 0V11m0-4.2a1.4 1.4 0 0 1 2.8 0V14c0 3.4-2 5.8-5.3 5.8S6.2 18 4.9 15.7L3.7 13.4c-.5-.9.6-1.9 1.5-1.2l3.3 2.1"/></svg>`,
  pinch: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 6c2.8 1.2 4.8 3.2 6.2 6M19.5 6c-2.8 1.2-4.8 3.2-6.2 6"/><path d="m9.2 14.5 2.8-2.8 2.8 2.8"/><path d="M12 11.7V20"/><path d="M9.5 20h5"/></svg>`,
  undo: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M8.5 7.5 4.8 11.2l3.7 3.7"/><path d="M5.2 11.2h8.2a4.6 4.6 0 0 1 4.6 4.6v.8"/></svg>`,
  mend: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 19.5 15.6 8.4"/><path d="M15.6 8.4c1.1-2.4 2.8-3.9 4.3-4.3-.4 1.5-1.9 3.2-4.3 4.3Z"/><path d="M5 19c2.5-.2 4.2-1.2 5.1-2.6.9-1.4 2.7-1.2 3.7.4"/></svg>`,
  motion: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="5.2" r="2"/><path d="M7.5 10.5c1.6-1 3.1-1.3 4.5-1.3s2.9.3 4.5 1.3"/><path d="M12 9.2v5.3l-3 5"/><path d="M12 14.5l3 5"/></svg>`,
  sliders: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h4m4 0h8M4 12h10m4 0h2M4 17h2m4 0h10"/><circle cx="10" cy="7" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="8" cy="17" r="2"/></svg>`,
  chevronUp: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="m7 14 5-5 5 5"/></svg>`,
  camera: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 8.5h3l1.4-2h6.2l1.4 2h3a1.5 1.5 0 0 1 1.5 1.5v7.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5V10a1.5 1.5 0 0 1 1.5-1.5Z"/><circle cx="12" cy="13.6" r="3"/></svg>`,
  eyeOff: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 12s3.2-5.5 8.5-5.5S20.5 12 20.5 12s-3.2 5.5-8.5 5.5S3.5 12 3.5 12Z"/><circle cx="12" cy="12" r="2.3"/><path d="M4.5 19.5 19.5 4.5"/></svg>`,
  eye: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 12s3.2-5.5 8.5-5.5S20.5 12 20.5 12s-3.2 5.5-8.5 5.5S3.5 12 3.5 12Z"/><circle cx="12" cy="12" r="2.5"/></svg>`,
  full: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="M5 9.5V5h4.5M19 9.5V5h-4.5M5 14.5V19h4.5M19 14.5V19h-4.5"/></svg>`,
  reset: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 12a7.5 7.5 0 1 1 2.2 5.3"/><path d="M4.5 17.5v-4.2h4.2"/></svg>`,
  compass: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="7.5"/><polygon points="14.8 9.2 13.1 13.1 9.2 14.8 10.9 10.9 14.8 9.2"/></svg>`,
};

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, html?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  return e;
}

interface CardEntry {
  card: HTMLElement;
  btn: HTMLElement;
}

export class UI {
  private root: HTMLElement;
  private toolBtns: Record<Tool, HTMLButtonElement>;
  private undoBtn: HTMLButtonElement;
  private mendBtn: HTMLButtonElement;
  private motionBtn: HTMLButtonElement;
  private immerseBtn: HTMLButtonElement;
  private fullBtn: HTMLButtonElement;
  private matDot: HTMLElement;
  private matName: HTMLElement;
  private matDen: HTMLElement;
  private matCardSub: HTMLElement;
  private denInput!: HTMLInputElement;
  private denOut!: HTMLElement;
  private denPaint!: () => void;
  private marchSwitch!: HTMLButtonElement;
  private hint: HTMLElement;
  private debug: HTMLElement;
  private cards: CardEntry[] = [];
  private colorId = 'black';
  private denier = 20;
  private immersed = false;

  constructor(private hooks: UIHooks) {
    this.root = document.getElementById('ui')!;

    // ---- top-left brand stamp
    const brand = el(
      'div',
      'brand',
      `<span class="brand-mark" aria-hidden="true">${ICON.willow}</span><span class="brand-text"><span class="brand-zh">柳枝</span><span class="brand-dot" aria-hidden="true">·</span><span class="brand-en">Longing</span></span>`,
    );
    this.root.append(brand);

    // ---- top-right quiet utility cluster
    const topTools = el('div', 'top-tools');
    const shotBtn = this.ghostBtn(ICON.camera, '保存截图');
    shotBtn.onclick = () => {
      hooks.click();
      hooks.screenshot();
    };
    this.immerseBtn = this.ghostBtn(ICON.eyeOff, '纯享模式（隐藏界面 · H）');
    this.immerseBtn.classList.add('immerse-btn');
    this.immerseBtn.onclick = () => {
      hooks.click();
      this.toggleImmersion();
    };
    this.fullBtn = this.ghostBtn(ICON.full, '全屏');
    this.fullBtn.onclick = () => {
      hooks.click();
      if (document.fullscreenElement) void document.exitFullscreen();
      else void document.documentElement.requestFullscreen?.();
    };
    document.addEventListener('fullscreenchange', () => {
      this.fullBtn.classList.toggle('active', Boolean(document.fullscreenElement));
    });
    topTools.append(shotBtn, this.immerseBtn, this.fullBtn);
    this.root.append(topTools);

    // ---- bottom-center craft dock + upward paper cards
    const dockWrap = el('div', 'dock-wrap');
    const dock = el('div', 'dock');

    // 1. tool segmented control
    const seg = el('div', 'seg');
    const mkTool = (t: Tool, icon: string, label: string) => {
      const b = el('button', 'seg-btn', `${icon}<span>${label}</span>`);
      b.title = t === 'pose' ? '姿态调整（快捷键 1）' : '拉扯织物（快捷键 2）';
      b.onclick = () => {
        hooks.click();
        this.setTool(t);
        hooks.setTool(t);
      };
      seg.append(b);
      return b;
    };
    this.toolBtns = {
      pose: mkTool('pose', ICON.hand, '姿态'),
      tear: mkTool('tear', ICON.pinch, '撕扯'),
    };

    // 2. material button & upward card
    const matBtn = el('button', 'dock-btn mat-btn');
    matBtn.title = '织物颜色与厚度';
    this.matDot = el('span', 'mat-dot');
    const matMeta = el('span', 'mat-meta');
    this.matName = el('span', 'mat-name');
    this.matDen = el('span', 'mat-den');
    matMeta.append(this.matName, this.matDen);
    const chev = el('span', 'mat-chev', ICON.chevronUp);
    matBtn.append(this.matDot, matMeta, chev);

    const matCard = el('div', 'card');
    const matHead = el('div', 'card-head');
    matHead.append(el('span', 'card-title', '织物手账'));
    this.matCardSub = el('span', 'card-sub');
    matHead.append(this.matCardSub);
    matCard.append(matHead);

    const swGrid = el('div', 'swatches');
    for (const c of FABRIC_COLORS) {
      const b = el('button', 'sw', `<span class="sw-chip"></span><span class="sw-lbl">${c.name}</span>`);
      b.style.setProperty('--c', c.swatch);
      b.title = c.name;
      b.dataset.id = c.id;
      b.onclick = () => {
        hooks.click();
        this.colorId = c.id;
        hooks.setColor(c.id);
        this.refreshMaterial();
      };
      swGrid.append(b);
    }
    matCard.append(swGrid);

    matCard.append(el('div', 'section-label', '厚度（旦数）'));
    const presetBar = el('div', 'presets');
    for (const d of DENIER_PRESETS) {
      const p = el('button', 'preset', `${d} D`);
      p.dataset.d = String(d);
      p.onclick = () => {
        hooks.click();
        this.applyDenier(d);
      };
      presetBar.append(p);
    }
    matCard.append(presetBar);

    const denRow = this.slider(5, 80, 1, 20, (v) => {
      this.denier = v;
      hooks.setDenier(v);
      this.refreshMaterial();
    }, (v) => `${v} D`);
    this.denInput = denRow.input;
    this.denOut = denRow.out;
    this.denPaint = denRow.paint;
    matCard.append(denRow.row, el('div', 'card-note', '旦数越低越轻透，也越容易撕破和抽丝。'));

    // 3. undo & mend
    this.undoBtn = el('button', 'dock-btn icon-only', ICON.undo);
    this.undoBtn.title = '撤销上一次撕扯（⌘/Ctrl + Z）';
    this.undoBtn.onclick = () => {
      hooks.click();
      hooks.undo();
    };

    this.mendBtn = el('button', 'dock-btn mend-btn', `${ICON.mend}<span class="btn-lbl">复原</span>`);
    this.mendBtn.title = '把所有破损缝补复原';
    this.mendBtn.onclick = () => hooks.mend();

    // 4. motion & view button + card
    this.motionBtn = el('button', 'dock-btn', `${ICON.motion}<span class="btn-lbl">动作</span><i class="badge-dot"></i>`);
    this.motionBtn.title = '动作与视角';
    const motionCard = el('div', 'card compact');
    motionCard.append(el('div', 'card-head', `<span class="card-title">动作与视角</span>`));
    const marchRow = this.toggle('原地踏步', false, (on) => {
      this.motionBtn.classList.toggle('has-badge', on);
      hooks.setMarch(on);
    });
    this.marchSwitch = marchRow.button;
    motionCard.append(marchRow.row);

    const motionActions = el('div', 'card-actions');
    const resetPoseBtn = el('button', 'action-btn', `${ICON.reset}<span>复位姿势</span>`);
    resetPoseBtn.onclick = () => {
      hooks.click();
      this.marchSwitch.classList.remove('on');
      this.motionBtn.classList.remove('has-badge');
      hooks.resetPose();
      this.closeCards();
    };
    const resetViewBtn = el('button', 'action-btn', `${ICON.compass}<span>复位视角</span>`);
    resetViewBtn.onclick = () => {
      hooks.click();
      hooks.resetView();
      this.closeCards();
    };
    motionActions.append(resetPoseBtn, resetViewBtn);
    motionCard.append(motionActions);

    // 5. settings button + card
    const setBtn = el('button', 'dock-btn icon-only', ICON.sliders);
    setBtn.title = '工坊设置';
    const setCard = el('div', 'card');
    setCard.append(el('div', 'card-head', `<span class="card-title">工坊设置</span>`));
    setCard.append(el('div', 'section-label', '声音'));
    setCard.append(this.toggle('音效', true, (on) => hooks.setMuted(!on)).row);
    setCard.append(this.slider(0, 100, 1, 70, (v) => hooks.setVolume(v / 100), (v) => `${v}%`, '音量').row);
    setCard.append(el('div', 'section-label', '织物韧性'));
    setCard.append(this.slider(40, 220, 5, 100, (v) => hooks.setHosStrength(v / 100), (v) => `${v}%`, '丝袜').row);
    setCard.append(this.slider(40, 220, 5, 100, (v) => hooks.setSkirtStrength(v / 100), (v) => `${v}%`, '裙子').row);
    setCard.append(el('div', 'section-label', '画面'));
    setCard.append(this.toggle('高清渲染', true, (on) => hooks.setQuality(on ? 2 : 1)).row);
    setCard.append(this.toggle('投影', true, (on) => hooks.setShadows(on)).row);
    setCard.append(this.toggle('性能读数', false, (on) => hooks.setDebug(on)).row);

    dock.append(
      seg,
      el('span', 'dock-sep'),
      matBtn,
      el('span', 'dock-sep'),
      this.undoBtn,
      this.mendBtn,
      el('span', 'dock-sep'),
      this.motionBtn,
      setBtn,
    );
    dockWrap.append(matCard, motionCard, setCard, dock);
    this.root.append(dockWrap);

    this.bindCard(matBtn, matCard);
    this.bindCard(this.motionBtn, motionCard);
    this.bindCard(setBtn, setCard);

    this.hint = el('div', 'hint');
    this.debug = el('div', 'debug');
    this.root.append(this.hint, this.debug);

    document.addEventListener('pointerdown', (e) => {
      const t = e.target as HTMLElement;
      if (!t.closest('.card') && !t.closest('[data-card]')) this.closeCards();
    });

    this.setTool('pose');
    this.setUndoEnabled(false);
    this.setMendEnabled(false);
    this.refreshMaterial();
  }

  private ghostBtn(icon: string, title: string): HTMLButtonElement {
    const b = el('button', 'ghost-btn', icon);
    b.title = title;
    b.setAttribute('aria-label', title);
    return b;
  }

  private bindCard(btn: HTMLElement, card: HTMLElement) {
    btn.dataset.card = '1';
    this.cards.push({ card, btn });
    btn.addEventListener('click', () => {
      this.hooks.click();
      const open = card.classList.contains('open');
      this.closeCards();
      if (!open) {
        card.classList.add('open');
        btn.classList.add('active');
        this.root.classList.add('has-card');
      }
    });
  }

  private closeCards() {
    for (const entry of this.cards) {
      entry.card.classList.remove('open');
      entry.btn.classList.remove('active');
    }
    this.root.classList.remove('has-card');
  }

  private applyDenier(d: number) {
    this.denier = d;
    this.denInput.value = String(d);
    this.denOut.textContent = `${d} D`;
    this.denPaint();
    this.hooks.setDenier(d);
    this.refreshMaterial();
  }

  private slider(
    min: number,
    max: number,
    step: number,
    value: number,
    fn: (v: number) => void,
    fmt: (v: number) => string,
    label?: string,
  ) {
    const row = el('label', 'row');
    if (label) row.append(el('span', 'row-label', label));
    const input = el('input');
    input.type = 'range';
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    input.value = String(value);
    const out = el('span', 'row-val', fmt(value));
    const paint = () => input.style.setProperty('--p', `${((+input.value - min) / (max - min)) * 100}%`);
    input.oninput = () => {
      out.textContent = fmt(+input.value);
      paint();
      fn(+input.value);
    };
    paint();
    row.append(input, out);
    return { row, input, out, paint };
  }

  private toggle(label: string, value: boolean, fn: (on: boolean) => void) {
    const row = el('label', 'row');
    row.append(el('span', 'row-label wide', label));
    const button = el('button', 'switch' + (value ? ' on' : ''));
    button.type = 'button';
    button.onclick = (e) => {
      e.preventDefault();
      button.classList.toggle('on');
      this.hooks.click();
      fn(button.classList.contains('on'));
    };
    row.append(button);
    return { row, button };
  }

  private refreshMaterial() {
    const c = FABRIC_COLORS.find((x) => x.id === this.colorId)!;
    this.matDot.style.setProperty('--c', c.swatch);
    this.matName.textContent = c.name;
    this.matDen.textContent = `${this.denier}D`;
    this.matCardSub.textContent = `${c.name} · ${this.denier} D`;
    this.root.querySelectorAll<HTMLElement>('.sw').forEach((b) => b.classList.toggle('on', b.dataset.id === this.colorId));
    this.root.querySelectorAll<HTMLElement>('.preset').forEach((b) => b.classList.toggle('on', Number(b.dataset.d) === this.denier));
  }

  toggleImmersion(force?: boolean) {
    this.immersed = force ?? !this.immersed;
    if (this.immersed) this.closeCards();
    this.root.classList.toggle('immersed', this.immersed);
    this.immerseBtn.innerHTML = this.immersed ? ICON.eye : ICON.eyeOff;
    const tip = this.immersed ? '恢复界面（H）' : '纯享模式（隐藏界面 · H）';
    this.immerseBtn.title = tip;
    this.immerseBtn.setAttribute('aria-label', tip);
  }

  setTool(t: Tool) {
    this.toolBtns.pose.classList.toggle('on', t === 'pose');
    this.toolBtns.tear.classList.toggle('on', t === 'tear');
    this.setHint(
      t === 'pose'
        ? '轻拖大腿、小腿或脚来摆姿势 · 空白处旋转视角 · 滚轮缩放'
        : '按住丝袜或裙子向外轻拉即可撕破 · 按住 Shift 临时切换',
    );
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
    this.hintTimer = window.setTimeout(() => this.hint.classList.remove('show'), 5500);
  }

  setDebug(text: string | null) {
    this.debug.style.display = text === null ? 'none' : 'block';
    if (text !== null) this.debug.textContent = text;
  }
}
