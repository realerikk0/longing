// Holds the characters to what the rest of the page has for them: each names a hairstyle, eyes and an outfit that
// there are, the first of them is the figure the page has always opened with, and the address picks between them.

import { afterEach, describe, expect, it } from 'vitest';
import { CHARACTERS, pickCharacter } from '../src/body/characters';
import { KNOBS } from '../src/body/figure';
import { isHairdo, pickHairdo } from '../src/body/hairdos';
import { EYE_COLORS } from '../src/render/eyes';
import { OUTFITS, isOutfit } from '../src/render/outfits';

const g = globalThis as { __LONGING_WHO__?: string };
afterEach(() => { delete g.__LONGING_WHO__; });

describe('who she can be', () => {
  it('has a name of her own for each, and hair, eyes and clothes that there are', () => {
    expect(new Set(CHARACTERS.map((c) => c.id)).size).toBe(CHARACTERS.length);
    expect(new Set(CHARACTERS.map((c) => c.name)).size).toBe(CHARACTERS.length);
    for (const c of CHARACTERS) {
      expect(isHairdo(c.hair), c.id).toBe(true);
      expect(EYE_COLORS.some((e) => e.id === c.eyes), c.id).toBe(true);
      expect(isOutfit(c.outfit), c.id).toBe(true);
      for (const k of Object.keys(c.knobs)) expect(k in KNOBS, `${c.id}.${k}`).toBe(true);
      for (const v of [...c.skin, ...c.hairTint]) { expect(v).toBeGreaterThan(0); expect(Number.isFinite(v)).toBe(true); }
    }
  });

  it('opens with the figure the page has always had', () => {
    const first = CHARACTERS[0];
    expect(pickCharacter()).toBe(first);
    expect(first.knobs).toEqual({});
    expect(first.skin).toEqual([1, 1, 1]);
    expect(first.hairTint).toEqual([1, 1, 1]);
    expect(first.eyes).toBe(EYE_COLORS[0].id);
    expect(first.outfit).toBe(OUTFITS[0].id);
  });

  it('is who the page names, and the first of them when it names nobody there is', () => {
    for (const c of CHARACTERS) {
      g.__LONGING_WHO__ = c.id;
      expect(pickCharacter()).toBe(c);
      expect(pickHairdo()).toBe(c.hair);
    }
    g.__LONGING_WHO__ = 'nobody';
    expect(pickCharacter()).toBe(CHARACTERS[0]);
  });
});
