<div align="center">

<img src="docs/brand/wing.svg" width="44" alt="Sheer logo: a cicada's wing" />

# Sheer · 蝉翼

**As thin as a cicada's wing.**<br/>
A quiet studio where sheer tights and a pleated skirt behave like the real thing.

**[Try it live →](https://siwa.yliu.pw)**

**English** · [简体中文](README.zh-CN.md)

<img src="docs/media/hero.webp" alt="The figure in black 20-denier tights and a pleated navy skirt, in a dark studio" width="100%" />

</div>

## What it is

*Sheer* is a small fabric lab in your browser. A figure stands in a softly lit studio, dressed
in knitted tights and a pleated skirt, and you are free to handle them: bend a knee, lift a
foot, take the fabric between your fingers and pull.

The cloth answers the way cloth does. Nothing is canned or animated in advance: every thread
works itself out as you touch it.

Its Chinese name comes from 薄如蝉翼, "as thin as a cicada's wing", the lightness the whole
project chases.

## What makes it special

### Tears that keep going

<img src="docs/media/tear.webp" alt="With the tear tool, the cursor pulls the tights at the thigh: the knit stretches pale, a hole opens and ladders run down the leg; then one tap on Mend makes it whole again" width="100%" />

<p align="center"><sub>Pick the tear tool, pull, and let go. One tap on Mend makes everything whole again.</sub></p>

Pull the tights and they stretch thin and pale before they give. A small hole opens, its edges
draw back, and ladders creep along the knit, up the thigh and down the shin. A tear is never a
sticker, so no two are the same.

### A skirt with a life of its own

<table>
  <tr>
    <td width="50%"><img src="docs/media/pose.webp" alt="The cursor drags a thigh up; the knee lifts, the pleats open over it and keep swaying after it is let go" /></td>
    <td width="50%"><img src="docs/media/march.webp" alt="From the ⋯ menu, March in place is switched on; the figure steps and the pleats sway, then it is switched off again" /></td>
  </tr>
  <tr>
    <td align="center"><sub>Drag a thigh, and the pleats open over the knee</sub></td>
    <td align="center"><sub>Turn on <i>March in place</i>, and they sway with every step</sub></td>
  </tr>
</table>

Knife pleats spread and fold as the legs move, swing on after a movement stops, and settle back
into place. Pose the legs by simply dragging them: the body keeps its balance on its own.

### Every shade, every thickness

<p align="center">
  <img src="docs/media/shades.webp" alt="The material picker opens; the tights change from black to nude, white and wine red, then the denier slider moves from 20 to 60 and they turn opaque" width="560" />
</p>

<p align="center"><sub>Change colour with a tap, and slide from sheer to opaque</sub></p>

<img src="docs/media/colours.webp" alt="The same legs in six colours of tights: ink black, smoke grey, nude, moon white, wine red and navy" width="100%" />

<p align="center"><sub>Ink black · Smoke grey · Nude · Moon white · Wine red · Navy</sub></p>

Six colours, from 5 to 80 denier. Thin tights let the skin glow through; thick ones turn almost
opaque, and wherever they stretch tight they go lighter, just as nylon does.

### Ray-traced light

<table>
  <tr>
    <td width="50%"><img src="docs/media/rays-off.webp" alt="Close-up of the feet with ray tracing off: a plain, sharp-edged shadow on the floor" /></td>
    <td width="50%"><img src="docs/media/rays-on.webp" alt="The same close-up with ray tracing on: the feet sit in soft contact shadows and the cast shadow is softer" /></td>
  </tr>
  <tr>
    <td align="center"><sub>Ray tracing off</sub></td>
    <td align="center"><sub>Ray tracing on</sub></td>
  </tr>
</table>

Switch on ray tracing in the settings and light is traced against the figure itself. The feet
settle into the floor with soft contact shadows, shadows soften as they fall away, and the
legs darken gently where they come close together.

### And more

- **A body worth looking at.** Built from real body measurements of young adult women, with
  skin that catches the light softly at the edges and flushes at the knees.
- **Light like a photo shoot.** Softboxes and a dark room make every angle look like a still
  from a studio session.
- **Sound you can feel.** The fabric creaks as it stretches and snaps when it breaks, all made
  live in the browser.
- **Nothing to lose.** Undo the last tear, or mend everything with one tap and start again.

## Things to try

- Pull slowly at the knee and watch the knit go pale before it gives.
- Choose the thinnest denier, then the thickest, and see how the legs change under them.
- Let the figure march in place and watch the pleats breathe.
- Tear the tights, then circle the camera around to follow where the ladders went.
- Try every colour, from ink black to moon white to wine red.

## Run it yourself

```bash
git clone https://github.com/realerikk0/longing.git
cd longing
npm ci
npm run dev
```

Then open <http://localhost:5183> in a recent desktop or mobile browser. The interface is in
Simplified Chinese.

## Acknowledgements

- 「织物实验室」 by @liyue_ai
- 樱花兔
- The head and the hands are modelled on “Body Female - Realistic” by Dan Ulrich, from Blender Studio's [Human Base Meshes](https://www.blender.org/download/demo-files/#assets) (CC0)

## License

No license has been chosen yet, so all rights are reserved by the author for now.
