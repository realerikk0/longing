// Holds what she does by herself to what it is meant to be: each of them begins from how she stands and ends there,
// without a jolt; her legs are asked for something only while they are free, and are let down again; and all of it
// is given up as soon as somebody is at her.

import { describe, expect, it } from 'vitest';
import { Carriage } from '../src/body/carriage';
import { ACTS, Idle } from '../src/body/idle';
import { LIMITS, zeroPose, Skeleton, type LegPose } from '../src/body/skeleton';
import { UpperRig } from '../src/body/upperBody';

const STEP = 1 / 60;
const legs = (): [LegPose, LegPose] => [zeroPose(), zeroPose()];
const size = (idle: Idle) => { const g = idle.gesture; return Math.max(...g.look.map(Math.abs), Math.abs(g.turn), Math.abs(g.lift), ...g.arm.map((a) => Math.abs(a.share))); };
const asked = (l: LegPose) => Math.max(...Object.values(l).map(Math.abs));

describe('what she does by herself', () => {
  it('begins each of them from how she stands, goes through it without a jolt, and stands as before', () => {
    for (const act of ACTS) for (const side of [1, -1]) {
      const idle = new Idle(), l = legs();
      expect(idle.play(act.id, side)).toBe(true);
      let most = 0, was = 0, jolt = 0, legMost = 0;
      for (let i = 0; i < act.secs * 60 + 2; i++) {
        idle.update(STEP, true, l);
        const now = size(idle);
        most = Math.max(most, now);
        jolt = Math.max(jolt, Math.abs(now - was));
        was = now;
        legMost = Math.max(legMost, asked(l[0]), asked(l[1]));
        for (const p of l) for (const k of ['flex', 'abd', 'twist', 'knee', 'ankle'] as const) { expect(p[k]).toBeGreaterThanOrEqual(LIMITS[k][0]); expect(p[k]).toBeLessThanOrEqual(LIMITS[k][1]); }
      }
      expect(most, act.id).toBeGreaterThan(0.03);
      expect(jolt, act.id).toBeLessThan(0.05);
      expect(legMost > 0, act.id).toBe(!!act.legs);
      expect(idle.doing).toBe('');
      expect(size(idle)).toBe(0);
      expect(asked(l[0]) + asked(l[1])).toBe(0);
      expect(idle.busy).toBe(false);
    }
  });

  it('moves the leg of the side it is done to, and only that one', () => {
    for (const [side, leg] of [[1, 0], [-1, 1]] as const) {
      const idle = new Idle(), l = legs();
      idle.play('shift', side);
      for (let i = 0; i < 120; i++) idle.update(STEP, true, l);
      expect(l[leg].knee).toBeGreaterThan(0.3);
      expect(asked(l[1 - leg])).toBe(0);
    }
  });

  it('does one now and then while she is free, never the same twice running, and none for legs that are posed', () => {
    const idle = new Idle(), l = legs(), did: string[] = [];
    for (let i = 0; i < 60 * 240; i++) {
      const was = idle.doing;
      idle.update(STEP, true, l);
      if (idle.doing && idle.doing !== was) did.push(idle.doing);
    }
    expect(did.length).toBeGreaterThan(12);
    for (let i = 1; i < did.length; i++) expect(did[i]).not.toBe(did[i - 1]);
    expect(new Set(did).size).toBeGreaterThan(5);
    // (a leg that somebody has posed stays as it was posed)
    const posed = new Idle(), p = legs();
    p[0].flex = 0.6; p[0].knee = 0.9;
    const legActs = new Set(ACTS.filter((a) => a.legs).map((a) => a.id));
    for (let i = 0; i < 60 * 240; i++) {
      posed.update(STEP, true, p);
      expect(legActs.has(posed.doing)).toBe(false);
    }
    expect(p[0]).toEqual({ ...zeroPose(), flex: 0.6, knee: 0.9 });
  });

  it('does nothing while she is not free, or while it is switched off', () => {
    for (const [free, on] of [[false, true], [true, false]]) {
      const idle = new Idle(), l = legs();
      idle.on = on;
      for (let i = 0; i < 60 * 60; i++) idle.update(STEP, free, l);
      expect(idle.doing).toBe('');
      expect(idle.busy).toBe(false);
    }
  });

  it('gives up what she was doing when somebody is at her: within a second nothing is left of it, and a lifted leg is let down', () => {
    const idle = new Idle(), l = legs();
    idle.play('heel', 1);
    for (let i = 0; i < 90; i++) idle.update(STEP, true, l);
    expect(l[0].knee).toBeGreaterThan(0.5);
    expect(size(idle)).toBeGreaterThan(0.05);
    idle.update(STEP, false, l);
    expect(asked(l[0])).toBe(0);
    let was = size(idle);
    for (let i = 0; i < 60; i++) { idle.update(STEP, false, l); expect(size(idle)).toBeLessThanOrEqual(was); was = size(idle); }
    expect(idle.busy).toBe(false);
  });

  it('leaves a leg alone that a hand has taken from her, and lets down the other', () => {
    // the hand takes the very leg she had lifted: it is the hand's now
    const idle = new Idle(), l = legs();
    idle.play('heel', 1);
    for (let i = 0; i < 90; i++) idle.update(STEP, true, l);
    const knee = l[0].knee;
    idle.update(STEP, false, l, 0);
    expect(l[0].knee).toBe(knee);
    // the hand takes the other one: hers comes down
    const other = new Idle(), m = legs();
    other.play('heel', 1);
    for (let i = 0; i < 90; i++) other.update(STEP, true, m);
    other.update(STEP, false, m, 1);
    expect(asked(m[0])).toBe(0);
  });

  it('is carried by her head, her chest and her arms, and leaves them where they were', () => {
    const skel = new Skeleton(), rig = new UpperRig(skel), carriage = new Carriage(rig), idle = new Idle(), l = legs();
    carriage.gesture = idle.gesture;
    carriage.follow = false;
    const eye = { x: 0, y: 1.5, z: 3 };
    const settle = (n: number, free = true) => { for (let i = 0; i < n; i++) { idle.update(STEP, free, l); carriage.update(STEP, skel, eye, 0, 0); rig.update(skel); } };
    settle(30, false);
    const hung = rig.arm.map((a) => ({ ...a, curl: [...a.curl] }));
    idle.play('hair');
    settle(Math.round(4.4 * 60 * 0.5));
    // (the arm she lifts is the -X one: its elbow is bent far, the other hangs)
    expect(rig.arm[1].elbow).toBeGreaterThan(2);
    expect(rig.arm[0].elbow).toBeCloseTo(hung[0].elbow, 6);
    expect(carriage.still).toBe(false);
    // (through to its end, and then left alone before she begins another)
    settle(300);
    expect(idle.doing).toBe('');
    settle(300, false);
    for (let s = 0; s < 2; s++) for (const k of ['down', 'fwd', 'twist', 'elbow', 'turn', 'wrist'] as const) expect(rig.arm[s][k]).toBeCloseTo(hung[s][k], 5);
    idle.play('glance', 1);
    settle(100);
    expect(rig.look[0]).toBeGreaterThan(0.25);
    settle(600, false);
    expect(Math.abs(rig.look[0])).toBeLessThan(1e-4);
    expect(carriage.still).toBe(true);
  });
});
