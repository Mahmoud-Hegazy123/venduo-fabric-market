/*
 * Finds the colour chips on a catalog page: solid patches of colour (often with pinked edges) laid
 * out in a grid on a light background, each with its code printed under it. Plain pixel arithmetic,
 * no AI: the chip's colour is read from its own pixels. Runs in the browser and on the server.
 */

export type Chip = {
  /** Where the chip is, in pixels of the image given. */
  x: number; y: number; w: number; h: number;
  /** The chip's colour, from the middle of the chip. */
  hex: string;
  /** Even colour inside (false when the cut caught a label, a border or a pattern). */
  even: boolean;
};

type Img = { data: Uint8Array | Uint8ClampedArray; width: number; height: number; channels: number };

const hex = (r: number, g: number, b: number) => `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;

/** Median of each channel over a sample of pixels: the page's background. */
function background(img: Img) {
  const { data, width, height, channels } = img;
  const rs: number[] = [], gs: number[] = [], bs: number[] = [];
  const step = Math.max(1, Math.floor((width * height) / 20000));
  for (let p = 0; p < width * height; p += step) { const i = p * channels; rs.push(data[i]); gs.push(data[i + 1]); bs.push(data[i + 2]); }
  const med = (a: number[]) => a.sort((x, y) => x - y)[a.length >> 1];
  return [med(rs), med(gs), med(bs)];
}

/**
 * The chips on a page, in reading order (rows top to bottom, left to right). `img` is raw pixels
 * (RGB or RGBA). Patches far bigger or smaller than a chip (photos, text, decorations) are left out.
 */
export function findChips(img: Img): Chip[] {
  const { data, width, height, channels } = img;
  const bg = background(img);
  // A pixel belongs to something when it is clearly not the background (faint watermarks are ignored).
  const on = new Uint8Array(width * height);
  for (let p = 0; p < width * height; p++) {
    const i = p * channels;
    on[p] = Math.abs(data[i] - bg[0]) + Math.abs(data[i + 1] - bg[1]) + Math.abs(data[i + 2] - bg[2]) > 10 ? 1 : 0;
  }
  // Connected patches (4-neighbours), with their bounding boxes.
  const label = new Int32Array(width * height);
  const boxes: { x0: number; y0: number; x1: number; y1: number; n: number }[] = [];
  const stack = new Int32Array(width * height);
  for (let p = 0; p < width * height; p++) {
    if (!on[p] || label[p]) continue;
    const id = boxes.length + 1;
    const box = { x0: width, y0: height, x1: 0, y1: 0, n: 0 };
    let top = 0;
    stack[top++] = p;
    label[p] = id;
    while (top) {
      const q = stack[--top];
      const x = q % width, y = (q / width) | 0;
      box.n++;
      if (x < box.x0) box.x0 = x; if (x > box.x1) box.x1 = x;
      if (y < box.y0) box.y0 = y; if (y > box.y1) box.y1 = y;
      if (x > 0 && on[q - 1] && !label[q - 1]) { label[q - 1] = id; stack[top++] = q - 1; }
      if (x < width - 1 && on[q + 1] && !label[q + 1]) { label[q + 1] = id; stack[top++] = q + 1; }
      if (y > 0 && on[q - width] && !label[q - width]) { label[q - width] = id; stack[top++] = q - width; }
      if (y < height - 1 && on[q + width] && !label[q + width]) { label[q + width] = id; stack[top++] = q + width; }
    }
    boxes.push(box);
  }

  const chips: Chip[] = [];
  for (const b of boxes) {
    const w = b.x1 - b.x0 + 1, h = b.y1 - b.y0 + 1;
    // A chip: between 4% and 30% of the page width, square to about 2.5 times wider than tall, mostly
    // filled (a solid patch), or a light chip drawn as an outline (white and cream chips on a light page).
    if (w < width * 0.04 || w > width * 0.3 || h < width * 0.03 || h > width * 0.25) continue;
    if (w / h < 0.5 || w / h > 2.6) continue;
    // Solid patches and thin outlines count; in between, only a framed card (a wide light border round
    // an even card, e.g. a white chip), told apart from text by its even middle (checked below).
    const fill = b.n / (w * h);
    const inBetween = fill < 0.55 && fill > 0.25;
    // Colour from the middle, away from pinked edges and outlines, and below a code printed inside the
    // top of a framed card and left of a folded corner at its bottom right (on a plain chip the same
    // area is just its middle).
    let sr = 0, sg = 0, sb = 0, n = 0;
    const px: number[][] = [];
    for (let y = b.y0 + Math.floor(h * 0.35); y <= b.y0 + Math.floor(h * 0.75); y++)
      for (let x = b.x0 + Math.floor(w * 0.25); x <= b.x0 + Math.floor(w * 0.7); x++) {
        const i = (y * width + x) * channels;
        sr += data[i]; sg += data[i + 1]; sb += data[i + 2]; n++;
        if (n % 3 === 0) px.push([data[i], data[i + 1], data[i + 2]]);
      }
    const m = [sr / n, sg / n, sb / n];
    const spread = Math.sqrt(px.reduce((t, p) => t + (p[0] - m[0]) ** 2 + (p[1] - m[1]) ** 2 + (p[2] - m[2]) ** 2, 0) / Math.max(1, px.length));
    if (inBetween && spread >= 10) continue;
    chips.push({ x: b.x0, y: b.y0, w, h, hex: hex(m[0], m[1], m[2]), even: spread < 18 });
  }

  // A framed card (an outline with the code and a coloured square inside) is one chip: a patch inside
  // another patch is the same chip.
  const inside = (a: Chip, b: Chip) => a !== b && a.x >= b.x - 2 && a.y >= b.y - 2 && a.x + a.w <= b.x + b.w + 2 && a.y + a.h <= b.y + b.h + 2;
  const outer = chips.filter((c) => !chips.some((o) => inside(c, o)));

  // A page's chips share one size: patches far from the usual size are decorations (faint leaves,
  // flowers) caught by chance.
  const median = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1];
  const mw = median(outer.map((c) => c.w)), mh = median(outer.map((c) => c.h));
  const same = outer.length < 3 ? outer : outer.filter((c) => c.w > mw * 0.7 && c.w < mw * 1.4 && c.h > mh * 0.7 && c.h < mh * 1.4);

  // Reading order: chips whose tops are within half a chip of each other share a row.
  same.sort((a, b) => a.y - b.y);
  const rows: Chip[][] = [];
  for (const c of same) {
    const row = rows.find((r) => Math.abs(r[0].y - c.y) < r[0].h / 2);
    if (row) row.push(c); else rows.push([c]);
  }
  return rows.flatMap((r) => r.sort((a, b) => a.x - b.x));
}
