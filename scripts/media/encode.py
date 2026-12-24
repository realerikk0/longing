#!/usr/bin/env python3
"""The pictures record.mjs took, written as the WebP files of the README.

    python3 scripts/media/encode.py [picture...]        all that were recorded, or those that are named

Needs Pillow and numpy. IN is where they were recorded to (.media), OUT where the files go (docs/media).

They were taken twice as large as they are shown. Every four pixels become one here, their mean, so that edges
and single threads come out smooth.

An animation is put together here and not by Pillow's save_all. libwebp leaves out what hardly differs from the
picture before: what changes slowly, a hand while she breathes, it leaves out again and again, until squares of
the hand stay behind; and to be rid of them it writes the whole picture anew every few pictures, and the still
ground flickers. Here a square is compared with what it showed when it was last written.
"""
import glob
import io
import os
import struct
import sys
from concurrent.futures import ProcessPoolExecutor

import numpy as np
from PIL import Image

IN, OUT = os.environ.get('IN', '.media'), os.environ.get('OUT', 'docs/media')
MS = 40                         # how long a picture of an animation is shown: PICTURE_MS of record.mjs
FIRST, MOVING, STILL = 88, 75, 92       # quality: the first picture of an animation, what changes after it, a still
SQUARE = 8                      # the side of a square, pixels
AT_ONCE = 8                     # it is written when a colour of a pixel in it is off by more than this (of 255),
SOON, WITHIN = 1.0, 4           # and when it is off by this on the whole, once it has not been written for so many pictures
GAP, DARK = 8, (22, 39, 47)     # between pictures that stand in a row


def half(file):
    p = Image.open(file).convert('RGB')
    return p.resize((p.width // 2, p.height // 2), Image.BOX)


def row(pictures):
    w, h = pictures[0].size
    r = Image.new('RGB', ((w + GAP) * len(pictures) - GAP, h), DARK)
    for i, p in enumerate(pictures):
        r.paste(p, (i * (w + GAP), 0))
    return r


# ---- the parts a WebP file is made of (https://developers.google.com/speed/webp/docs/riff_container)

def part(tag, body):
    return tag + struct.pack('<I', len(body)) + body + b'\0' * (len(body) % 2)


def u24(*numbers):
    return b''.join(struct.pack('<I', int(n))[:3] for n in numbers)


def coded(pixels, quality):
    """the parts of a file that hold the picture itself"""
    file = io.BytesIO()
    # (exact: the colour of what cannot be seen through is kept. It touches what can, in the same block of the code.)
    Image.fromarray(pixels).save(file, 'WEBP', quality=quality, method=6, exact=True)
    data, at, found = file.getvalue(), 12, b''
    while at < len(data):
        tag, n = data[at:at + 4], struct.unpack('<I', data[at + 4:at + 8])[0]
        if tag in (b'ALPH', b'VP8 '):
            found += part(tag, data[at + 8:at + 8 + n])
        at += 8 + n + n % 2
    return found


def squares(pixels):
    h, w = pixels.shape[:2]
    return pixels.reshape(h // SQUARE, SQUARE, w // SQUARE, SQUARE, -1)


def large(small):
    return small.repeat(SQUARE, 0).repeat(SQUARE, 1)


def animate(pictures, file):
    pictures = [np.asarray(p) for p in pictures]
    h, w = pictures[0].shape[:2]
    if h % 16 or w % 16:
        sys.exit(f'{file}: an animation has to be a multiple of 16 pixels wide and high, not {w}x{h}')
    shown, age = pictures[0].copy(), np.zeros((h // SQUARE, w // SQUARE), int)
    shots = [[0, 0, w, h, MS, coded(shown, FIRST)]]
    for p in pictures[1:]:
        off = squares(p.astype(np.int16) - shown)
        age += 1
        new = (np.abs(off).max((1, 3, 4)) > AT_ONCE) | ((np.abs(off.mean((1, 3))).max(2) > SOON) & (age >= WITHIN))
        if not new.any():
            shots[-1][4] += MS
            continue
        y, x = np.nonzero(new)
        y0, x0, y1, x1 = y.min() * SQUARE // 16 * 16, x.min() * SQUARE // 16 * 16, (y.max() * SQUARE // 16 + 1) * 16, (x.max() * SQUARE // 16 + 1) * 16
        age[new] = 0
        there = large(new)
        shown[there] = p[there]
        # The squares that stay as they were are cut out. What is under the cut costs little if it is of one colour;
        # but next to a square that is written it has to be the picture, or something of it shows along the edge.
        rim = np.pad(new, 1)
        near = new | rim[:-2, 1:-1] | rim[2:, 1:-1] | rim[1:-1, :-2] | rim[1:-1, 2:]
        plain = large(squares(p).mean((1, 3)).round().astype(np.uint8))
        cut = np.dstack([np.where(large(near)[..., None], p, plain), there * np.uint8(255)])[y0:y1, x0:x1]
        shots.append([x0, y0, x1 - x0, y1 - y0, MS, coded(cut, MOVING)])
    body = part(b'VP8X', bytes([0x12, 0, 0, 0]) + u24(w - 1, h - 1)) + part(b'ANIM', bytes(6))
    for i, (x, y, dx, dy, ms, picture) in enumerate(shots):
        body += part(b'ANMF', u24(x // 2, y // 2, dx - 1, dy - 1, ms) + bytes([0 if i else 2]) + picture)
    with open(file, 'wb') as f:
        f.write(b'RIFF' + struct.pack('<I', len(body) + 4) + b'WEBP' + body)


def write(name):
    files = sorted(glob.glob(os.path.join(IN, name, '*.png')))
    called = [os.path.splitext(os.path.basename(f))[0] for f in files]
    pictures = [half(f) for f in files]
    if called[0].isdigit():
        made = {name: None}
        animate(pictures, os.path.join(OUT, name + '.webp'))
    elif name == 'colours':
        made = {name: row(pictures)}
    else:
        made = {name if c == 'still' else f'{name}-{c}': p for c, p in zip(called, pictures)}
    told = []
    for as_, picture in made.items():
        file = os.path.join(OUT, as_ + '.webp')
        if picture:
            picture.save(file, quality=STILL, method=6)
        w, h = (picture or pictures[0]).size
        told.append(f'{file}: {w}x{h}, {os.path.getsize(file) / 1024:.0f} KB' + ('' if picture else f', {len(pictures)} pictures, {len(pictures) * MS / 1000:.2f} s'))
    return '\n'.join(told)


if __name__ == '__main__':
    names = sys.argv[1:] or sorted(os.path.basename(d) for d in glob.glob(os.path.join(IN, '*')) if glob.glob(os.path.join(d, '*.png')))
    if not names:
        sys.exit(f'nothing was recorded in {IN}')
    os.makedirs(OUT, exist_ok=True)
    with ProcessPoolExecutor() as pool:
        for told in pool.map(write, names):
            print(told)
