import { BACKDROP, type Backdrop } from './renderer';

// The scenes she can stand in. The lamps and the softboxes stay where they are (the hair and the eyes are made for
// where they stand: render/lamps.ts): a scene is the light they give, the light of the room, and the backdrop.

/** a tint and how many times as bright: of a lamp and its softbox, or of the walls, against the dark studio */
type Light = readonly [number, number, number, number];

export interface Scene {
  id: string;
  name: string;
  /** the backdrop: in the middle, half way out, at the edges (display sRGB) */
  backdrop: Backdrop;
  key: Light;
  fill: Light;
  rim: Light;
  rimLeft: Light;
  /** the softbox overhead */
  top: Light;
  walls: Light;
  /** how dark the shadow on the floor is, against the dark studio's */
  shadow: number;
  /** the backdrop is light: the words on the page are dark before it */
  light?: boolean;
}

const SAME: Light = [1, 1, 1, 1];

/** (the first is the one the page opens in) */
export const SCENES: Scene[] = [
  { id: 'studio', name: '暗棚', backdrop: BACKDROP, key: SAME, fill: SAME, rim: SAME, rimLeft: SAME, top: SAME, walls: SAME, shadow: 1 },
  // a white cove: the walls give back most of what falls on them, and little is left of the rims
  {
    id: 'white', name: '白棚', backdrop: [[0.93, 0.93, 0.92], [0.86, 0.87, 0.87], [0.72, 0.74, 0.75]],
    key: [1, 1, 1, 0.95], fill: [1, 1, 1, 1.5], rim: [1, 1, 1, 0.55], rimLeft: [1, 1, 1, 0.7], top: [1, 1, 1, 1.6], walls: [1.9, 1.75, 1.6, 6], shadow: 0.8, light: true,
  },
  // the last of the sun from the left, low and golden, and the blue of the evening behind her
  {
    id: 'dusk', name: '暮色', backdrop: [[0.80, 0.52, 0.36], [0.50, 0.29, 0.27], [0.19, 0.13, 0.20]],
    key: [1, 0.80, 0.58, 1.05], fill: [1, 0.78, 0.66, 0.7], rim: [0.62, 0.72, 1, 1.1], rimLeft: [1, 0.62, 0.36, 1.9], top: [1, 0.85, 0.75, 0.7], walls: [1.5, 0.95, 0.75, 1], shadow: 1.1,
  },
  // night: a cool light before her, and the signs of the street behind, one magenta and one cyan
  {
    id: 'night', name: '夜色', backdrop: [[0.17, 0.21, 0.36], [0.08, 0.10, 0.20], [0.03, 0.04, 0.09]],
    key: [0.74, 0.84, 1, 0.8], fill: [0.62, 0.72, 1, 0.55], rim: [1, 0.42, 0.78, 1.7], rimLeft: [0.32, 0.82, 1, 2.2], top: [0.7, 0.8, 1, 0.5], walls: [0.7, 0.8, 1.3, 0.6], shadow: 1.2,
  },
];

export const isScene = (id: string): boolean => SCENES.some((s) => s.id === id);
