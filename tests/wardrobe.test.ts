// Holds the outfits and the scenes to what the rest of the page has for them: the first of each is what the page
// opens with, every outfit names tights that there are, and a change of either is what it says and can be undone.

import { Color, MeshPhysicalMaterial } from 'three';
import { describe, expect, it } from 'vitest';
import { FABRIC_COLORS } from '../src/render/hosieryMaterial';
import { LINING, OUTFITS, isOutfit, wear, type Wardrobe } from '../src/render/outfits';
import { BACKDROP, BG_FRAG, bgFrag } from '../src/render/renderer';
import { SCENES, isScene } from '../src/render/scenes';
import { VELVET, velvetBase } from '../src/render/topMaterial';
import { WEARS } from '../src/ui/ui';

const wardrobe = (): Wardrobe => ({ velvet: [velvetBase(), velvetBase()], satin: [new MeshPhysicalMaterial()], leather: [new MeshPhysicalMaterial()], fringe: new Color() });

describe('what she can change into', () => {
  it('has names of its own for each, and tights that there are, of a thickness the slider has', () => {
    expect(new Set(OUTFITS.map((o) => o.id)).size).toBe(OUTFITS.length);
    expect(new Set(OUTFITS.map((o) => o.name)).size).toBe(OUTFITS.length);
    for (const o of OUTFITS) {
      expect(isOutfit(o.id)).toBe(true);
      expect(FABRIC_COLORS.some((c) => c.id === o.tights), o.id).toBe(true);
      expect(o.denier).toBeGreaterThanOrEqual(5); expect(o.denier).toBeLessThanOrEqual(80);
      for (const c of [o.swatch, o.dress, o.lining, o.fringe, o.sash, o.shoes]) expect(c).toMatch(/^#[0-9a-f]{6}$/);
    }
    expect(isOutfit('none')).toBe(false);
  });

  it('opens with the first: the velvet, the tights and the lining the page has from the start', () => {
    const o = OUTFITS[0], v = velvetBase();
    expect(o.dress).toBe(VELVET.color);
    expect([...o.sheen]).toEqual([...VELVET.sheenColor]);
    expect(o.sheenRoughness).toBe(VELVET.sheenRoughness);
    expect(o.tights).toBe(WEARS.color);
    expect(o.denier).toBe(WEARS.denier);
    expect(LINING.value.getHexString()).toBe(o.lining.slice(1));
    expect(v.color.getHexString()).toBe(o.dress.slice(1));
  });

  it('gives all she wears the cloth of the outfit, and the first one back as it was', () => {
    const w = wardrobe(), first = w.velvet[0].color.clone(), sheen = w.velvet[0].sheenColor.clone();
    const rose = OUTFITS.find((o) => o.id === 'rose')!;
    wear(rose, w);
    for (const m of w.velvet) { expect(m.color.getHexString()).toBe(rose.dress.slice(1)); expect(m.sheenColor.toArray()).toEqual([...rose.sheen]); expect(m.sheenRoughness).toBe(rose.sheenRoughness); }
    expect(w.satin[0].color.getHexString()).toBe(rose.sash.slice(1));
    expect(w.leather[0].color.getHexString()).toBe(rose.shoes.slice(1));
    expect(w.fringe.getHexString()).toBe(rose.fringe.slice(1));
    expect(LINING.value.getHexString()).toBe(rose.lining.slice(1));
    wear(OUTFITS[0], w);
    expect(w.velvet[1].color.equals(first)).toBe(true);
    expect(w.velvet[1].sheenColor.equals(sheen)).toBe(true);
    expect(LINING.value.getHexString()).toBe(OUTFITS[0].lining.slice(1));
  });
});

describe('the scenes she can stand in', () => {
  it('has names of its own for each, and opens in the dark studio as it always was', () => {
    expect(new Set(SCENES.map((s) => s.id)).size).toBe(SCENES.length);
    expect(new Set(SCENES.map((s) => s.name)).size).toBe(SCENES.length);
    const first = SCENES[0];
    expect(first.backdrop).toBe(BACKDROP);
    expect(bgFrag(first.backdrop)).toBe(BG_FRAG);
    for (const l of [first.key, first.fill, first.rim, first.rimLeft, first.top, first.walls]) expect([...l]).toEqual([1, 1, 1, 1]);
    expect(first.shadow).toBe(1);
    expect(isScene(first.id)).toBe(true);
    expect(isScene('none')).toBe(false);
  });

  it('paints a backdrop of its own for each, in colours a display has, and gives some light from every lamp', () => {
    const seen = new Set<string>();
    for (const s of SCENES) {
      const frag = bgFrag(s.backdrop);
      expect(seen.has(frag), s.id).toBe(false);
      seen.add(frag);
      for (const c of s.backdrop) { expect(c.length).toBe(3); for (const v of c) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1); } }
      // (as the stage writes them: three numbers to each, every one with a point in it)
      expect(frag.match(/vec3 (inner|mid|outer) = vec3\(\d+\.\d+, \d+\.\d+, \d+\.\d+\);/g)?.length).toBe(3);
      for (const l of [s.key, s.fill, s.rim, s.rimLeft, s.top, s.walls]) { expect(l.length).toBe(4); for (const v of l) expect(v).toBeGreaterThan(0); }
      expect(s.shadow).toBeGreaterThan(0);
      // (only a backdrop that is light all over is said to be: the words on it go dark for it)
      expect(!!s.light).toBe(Math.min(...s.backdrop.flat()) > 0.6);
    }
  });
});
