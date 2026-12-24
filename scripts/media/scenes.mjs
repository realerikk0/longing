// What is played for each picture of the README (record.mjs).
//
// `view` is where the camera stands: round her (radians, 0 in front), from above (radians, 1.57 level),
// how far off, and how high over the floor it looks (metres; then to the side, if she is not to stand in
// the middle). Before anything is taken she is given a few seconds: the skirt comes to hang, and she
// turns her head to whoever looks.

const COLOURS = ['black', 'grey', 'nude', 'white', 'wine', 'navy'];

/** where on the page a leg is: side 0 her left, 1 her right; from the hip (0) to the knee (1), and on to the ankle (2) */
const LEG = (side, along) => {
  const bone = Math.min(1, Math.floor(along));
  return `(() => {
    const at = ${1 + side * 3 + bone} * 3, o = __lab.skel.o, p = [0, 1, 2].map((k) => o[at + k] + (o[at + 3 + k] - o[at + k]) * ${along - bone});
    const v = __lab.cam.target.clone().set(...p).project(__lab.stage.camera);
    return [(v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight];
  })()`;
};
/** where the knob of the slider is at so many denier (it is 14 px wide, and stays inside the slider's ends) */
const KNOB = (denier) => `(() => {
  const r = document.querySelector('.material input').getBoundingClientRect();
  return [r.left + 7 + ${(denier - 5) / 75} * (r.width - 14), r.top + r.height / 2];
})()`;
/** nothing but the figure in her studio */
const ALONE = `document.querySelector('#ui').style.display = 'none'`;

/** the feet close up, without the rays and with them, at the same moment */
const rays = {
  width: 900, height: 700, scale: 2,
  async play(s) {
    await s.on(ALONE);
    await s.view(0.75, 1.1, 0.95, 0.07);
    await s.wait(6);
    for (const on of [false, true]) {
      await s.on(`__lab.rays.on = ${on}; __lab.settle()`);
      await s.still(on ? 'on' : 'off');
    }
  },
};

export const SCENES = {
  // the whole of her, and she looks at you
  hero: {
    width: 1600, height: 1000, scale: 2,
    async play(s) {
      await s.on(ALONE);
      await s.view(0.5, 1.42, 3.6, 0.825);
      await s.wait(8);
      while ((await s.on('__lab.eyes.blink')) >= 0) await s.wait(0.04);
      await s.on('__lab.settle()');
      await s.still();
    },
  },

  // the tights are pulled at the thigh until they give, and mended
  tear: {
    width: 800, height: 800, scale: 1.8,
    async play(s) {
      await s.view(0.2, 1.4, 1.5, 0.48, -0.03);
      await s.put(620, 610);
      await s.wait(7);
      s.roll();
      await s.wait(0.2);
      await s.go(...await s.where('.seg-btn:nth-child(2)', 0.5, 0.55), 0.5);
      await s.click();
      await s.wait(0.1);
      const [x, y] = await s.on(LEG(1, 0.72));
      await s.go(x, y, 0.6);
      await s.wait(0.08);
      await s.press();
      await s.go(x - 170, y + 30, 0.8, 0.03);
      await s.wait(0.2);
      await s.release();
      await s.wait(0.6);
      await s.go(...await s.where('.pill', 0.5, 0.55), 0.6);
      await s.click();
      await s.wait(1.2);
      await s.go(620, 610, 0.5);
      await s.wait(0.2);
      s.cut();
    },
  },

  // her knee is lifted, the skirt opens over it and swings on
  pose: {
    width: 800, height: 800, scale: 1.4,
    async play(s) {
      await s.view(0.7, 1.42, 3.0, 0.93);
      await s.put(610, 600);
      await s.wait(6);
      // (the hint how to do it comes anew with the tool, and stays for six seconds)
      await s.key('1');
      await s.wait(0.8);
      s.roll();
      await s.wait(0.2);
      const [x, y] = await s.on(LEG(0, 1.12));
      await s.go(x, y, 0.45);
      await s.press();
      await s.wait(0.08);
      await s.go(x - 120, y - 150, 0.7);
      await s.wait(0.2);
      await s.go(x - 114, y - 108, 0.3);
      await s.release();
      await s.wait(0.2);
      await s.go(610, 600, 0.5);
      await s.wait(0.4);
      s.cut();
    },
  },

  // marching in place is switched on in the menu, and off again
  march: {
    width: 800, height: 800, scale: 1.4,
    async play(s) {
      const march = '.menu-item:nth-child(2)';
      await s.view(0.5, 1.42, 3.9, 0.76);
      await s.put(565, 535);
      await s.wait(7.5);
      s.roll();
      await s.wait(0.16);
      await s.go(...await s.where('.more'), 0.5);
      await s.click();
      await s.wait(0.12);
      await s.go(...await s.where(march), 0.3);
      await s.click();
      await s.go(610, 340, 0.6);
      await s.wait(2.2);
      await s.go(...await s.where(march), 0.45);
      await s.click();
      await s.wait(0.2);
      await s.go(565, 535, 0.5);
      // (beside the menu: it closes)
      await s.click();
      await s.wait(1.1);
      s.cut();
    },
  },

  // three other colours, and then thicker
  shades: {
    width: 800, height: 800, scale: 1.4,
    async play(s) {
      await s.view(0.2, 1.42, 1.85, 0.335);
      await s.put(565, 535);
      await s.wait(7.5);
      s.roll();
      await s.wait(0.12);
      await s.go(...await s.where('.chip', 0.6, 0.6), 0.5);
      await s.click();
      await s.wait(0.2);
      for (const [id, there, hold] of [['nude', 0.36, 0.4], ['white', 0.28, 0.4], ['wine', 0.28, 0.45]]) {
        await s.go(...await s.where(`.sw[data-id=${id}]`, 0.5, 0.55), there);
        await s.click();
        await s.wait(hold);
      }
      await s.go(...await s.on(KNOB(20)), 0.32);
      await s.press();
      await s.wait(0.06);
      await s.go(...await s.on(KNOB(60)), 0.66, 0);
      await s.release();
      await s.wait(0.42);
      await s.go(565, 535, 0.48);
      await s.wait(0.32);
      s.cut();
    },
  },

  // all six colours, side by side (encode.py puts them in a row)
  colours: {
    width: 260, height: 572, scale: 2,
    async play(s) {
      await s.on(ALONE);
      await s.view(0.2, 1.35, 1.5, 0.34);
      await s.wait(8);
      for (const [i, id] of COLOURS.entries()) {
        await s.on(`document.querySelector('.sw[data-id=${id}]').click(); __lab.settle()`);
        await s.still(`${i}-${id}`);
      }
    },
  },

  rays,
};
