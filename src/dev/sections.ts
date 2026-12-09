// Cuts through the rest-pose body, drawn over the page: the finished shape in black and the
// primitives it is built from in colour. A development aid for sculpting body/sdf.ts.
//
//   __lab.sections({ axis: 'x', at: [0, 0.06, 0.12] })     sagittal cuts, front to the right
//   __lab.sections({ axis: 'y', at: [0.8, 0.84, 0.9] })    horizontal cuts, front up
//   __lab.sections({ axis: 'z', at: [0] })                 coronal cuts
//   __lab.sections(null)                                   remove the overlay

import { NPRIM, sdfPart, sdfRest } from '../body/sdf';

export interface Cut {
  /** axis the cutting planes are normal to */
  axis: 'x' | 'y' | 'z';
  /** where the planes sit along that axis, metres */
  at: number[];
  /** window on the plane, metres: [a0, a1, b0, b1] */
  win?: [number, number, number, number];
  /** draw the primitives too (default true) */
  parts?: boolean;
  /** grid step, metres */
  step?: number;
  cols?: number;
  /** more distance fields to draw */
  fields?: { f: (x: number, y: number, z: number) => number; colour: string }[];
  /** triangle meshes to slice with the same planes */
  meshes?: { pos: ArrayLike<number>; idx: ArrayLike<number>; colour: string; width?: number }[];
}

const WIN: Record<Cut['axis'], [number, number, number, number]> = {
  x: [-0.17, 0.15, 0.68, 1.13],
  y: [-0.2, 0.2, -0.15, 0.13],
  z: [-0.2, 0.2, 0.68, 1.13],
};

type F2 = (a: number, b: number) => number;

/** zero contour of f over a grid, as line segments in plane coordinates */
function contour(f: F2, a0: number, b0: number, na: number, nb: number, h: number): number[] {
  const v = new Float64Array((na + 1) * (nb + 1));
  for (let j = 0; j <= nb; j++) for (let i = 0; i <= na; i++) v[j * (na + 1) + i] = f(a0 + i * h, b0 + j * h);
  const seg: number[] = [];
  const edge = (xa: number, ya: number, va: number, xb: number, yb: number, vb: number) => {
    const t = va / (va - vb);
    return [xa + (xb - xa) * t, ya + (yb - ya) * t];
  };
  for (let j = 0; j < nb; j++) {
    for (let i = 0; i < na; i++) {
      const o = j * (na + 1) + i;
      const c = [v[o], v[o + 1], v[o + na + 2], v[o + na + 1]];
      const px = [a0 + i * h, a0 + (i + 1) * h, a0 + (i + 1) * h, a0 + i * h];
      const py = [b0 + j * h, b0 + j * h, b0 + (j + 1) * h, b0 + (j + 1) * h];
      const pts: number[][] = [];
      for (let e = 0; e < 4; e++) {
        const n = (e + 1) % 4;
        if (c[e] < 0 !== c[n] < 0) pts.push(edge(px[e], py[e], c[e], px[n], py[n], c[n]));
      }
      for (let k = 0; k + 1 < pts.length; k += 2) seg.push(pts[k][0], pts[k][1], pts[k + 1][0], pts[k + 1][1]);
    }
  }
  return seg;
}

export function show(cut: Cut | null) {
  let cv = document.getElementById('dev-sections') as HTMLCanvasElement | null;
  if (!cut) { cv?.remove(); return; }
  if (!cv) {
    cv = document.createElement('canvas');
    cv.id = 'dev-sections';
    cv.style.cssText = 'position:fixed;inset:0;z-index:9999;background:#fff';
    document.body.appendChild(cv);
  }
  const W = window.innerWidth, Hh = window.innerHeight, dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.width = W * dpr; cv.height = Hh * dpr;
  cv.style.width = W + 'px'; cv.style.height = Hh + 'px';
  const g = cv.getContext('2d')!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.fillStyle = '#fff';
  g.fillRect(0, 0, W, Hh);

  const [a0, a1, b0, b1] = cut.win ?? WIN[cut.axis];
  const h = cut.step ?? 0.002;
  const n = cut.at.length;
  const cols = cut.cols ?? Math.min(n, Math.max(1, Math.round(Math.sqrt((n * W * (b1 - b0)) / (Hh * (a1 - a0))))));
  const rows = Math.ceil(n / cols);
  const pad = 14;
  const s = Math.min((W / cols - pad) / (a1 - a0), (Hh / rows - pad) / (b1 - b0));
  const na = Math.round((a1 - a0) / h), nb = Math.round((b1 - b0) / h);
  const point = (p: number, a: number, b: number): [number, number, number] =>
    cut.axis === 'x' ? [p, b, a] : cut.axis === 'y' ? [a, p, b] : [a, b, p];

  cut.at.forEach((p, idx) => {
    const ox = (idx % cols) * (W / cols) + pad / 2, oy = Math.floor(idx / cols) * (Hh / rows) + pad / 2;
    const X = (a: number) => ox + (a - a0) * s, Y = (b: number) => oy + (b1 - b) * s;
    // 5 cm grid
    g.lineWidth = 1;
    g.font = '10px sans-serif';
    for (let a = Math.ceil(a0 / 0.05) * 0.05; a <= a1 + 1e-9; a += 0.05) {
      g.strokeStyle = Math.abs(a) < 1e-9 ? '#9ab' : '#e4e8ec';
      g.beginPath(); g.moveTo(X(a), Y(b0)); g.lineTo(X(a), Y(b1)); g.stroke();
    }
    for (let b = Math.ceil(b0 / 0.05) * 0.05; b <= b1 + 1e-9; b += 0.05) {
      g.strokeStyle = Math.abs(b) < 1e-9 ? '#9ab' : '#e4e8ec';
      g.beginPath(); g.moveTo(X(a0), Y(b)); g.lineTo(X(a1), Y(b)); g.stroke();
      g.fillStyle = '#89a';
      g.fillText(b.toFixed(2), X(a0) + 2, Y(b) - 2);
    }
    const draw = (f: F2, colour: string, width: number) => {
      const seg = contour(f, a0, b0, na, nb, h);
      if (!seg.length) return false;
      g.strokeStyle = colour; g.lineWidth = width;
      g.beginPath();
      for (let k = 0; k < seg.length; k += 4) { g.moveTo(X(seg[k]), Y(seg[k + 1])); g.lineTo(X(seg[k + 2]), Y(seg[k + 3])); }
      g.stroke();
      return true;
    };
    let line = 0;
    if (cut.parts !== false) {
      for (let q = 0; q < NPRIM; q++) {
        const colour = `hsl(${(q * 67) % 360} 85% 45%)`;
        if (draw((a, b) => { const [x, y, z] = point(p, a, b); return sdfPart(q, x, y, z); }, colour, 1)) {
          g.fillStyle = colour;
          g.fillText('#' + q, X(a1) - 24, oy + 12 + 11 * line++);
        }
      }
    }
    draw((a, b) => { const [x, y, z] = point(p, a, b); return sdfRest(x, y, z, 3); }, '#111', 1.6);
    for (const fl of cut.fields ?? []) draw((a, b) => { const [x, y, z] = point(p, a, b); return fl.f(x, y, z); }, fl.colour, 1.2);
    // where the planes cut a mesh: one segment per triangle that straddles the plane
    const ax = cut.axis === 'x' ? 0 : cut.axis === 'y' ? 1 : 2;
    const ia = cut.axis === 'x' ? 2 : 0, ib = cut.axis === 'x' ? 1 : cut.axis === 'y' ? 2 : 1;
    for (const m of cut.meshes ?? []) {
      g.strokeStyle = m.colour; g.lineWidth = m.width ?? 1.2;
      g.beginPath();
      for (let t = 0; t + 2 < m.idx.length; t += 3) {
        const v = [m.idx[t] * 3, m.idx[t + 1] * 3, m.idx[t + 2] * 3];
        const d = v.map((o) => m.pos[o + ax] - p);
        const pts: number[][] = [];
        for (let e = 0; e < 3; e++) {
          const n = (e + 1) % 3;
          if (d[e] < 0 === d[n] < 0) continue;
          const w = d[e] / (d[e] - d[n]);
          pts.push([m.pos[v[e] + ia] + (m.pos[v[n] + ia] - m.pos[v[e] + ia]) * w, m.pos[v[e] + ib] + (m.pos[v[n] + ib] - m.pos[v[e] + ib]) * w]);
        }
        if (pts.length === 2) { g.moveTo(X(pts[0][0]), Y(pts[0][1])); g.lineTo(X(pts[1][0]), Y(pts[1][1])); }
      }
      g.stroke();
    }
    g.fillStyle = '#111';
    g.font = 'bold 12px sans-serif';
    g.fillText(`${cut.axis} = ${p.toFixed(3)}`, ox + 4, oy + 13);
  });
}
