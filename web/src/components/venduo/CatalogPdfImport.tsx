"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { api, ApiError } from "@/lib/api-client";
import type { FabricInput } from "@/lib/catalog-input";
import type { Draft, Swatch } from "@/lib/fabric-inference";
import { loc } from "@/lib/i18n";
import { findChips } from "@/lib/chips";
import { prepareSource, recolorPrepared, targetOf, type Pixels, type PreparedSource } from "@/lib/lab-recolor";
import type { FormLists } from "@/server/services/catalog";
import type { PageLayout } from "@/server/services/catalog-pdf";
import { useI18n } from "../I18nProvider";
import { FabricForm } from "./FabricForm";
import { ImportPanel } from "./ImportPanel";
import { PriceListReview, type Match, type PriceList } from "./PriceListReview";

/*
 * Supplier PDF catalogs: upload (the original is kept), read into drafts, review each draft with its
 * pages, photos, colour chips and colour previews, then confirm. Nothing becomes a fabric before that.
 */

const MAX_BYTES = 50 * 1024 * 1024;
const PART_BYTES = 2_900_000;
const MAX_PAGES = 30;
/** Pages read per request: a few at a time keeps each request short, whatever the catalog's size. */
const BATCH = 3;
/** Cover, specs and fabric pages read per request in the light reading. */
const SPEC_BATCH = 4;
/** What the page images sent to the reader may weigh in all, under the host's 4.5 MB request limit. */
const READ_BUDGET = 3_600_000;

type Page = { thumb: string; text: string };
type ImportDraft = Draft & { updatesFabricId: number | null };
type DraftRow = { id: number; status: "draft" | "saved" | "removed"; fabricId: number | null; draft: ImportDraft };
type ImportRow = { id: number; fileName: string; kind?: string; status: "uploading" | "reading" | "ready" | "failed"; pageCount: number | null; error: string | null; createdAt: string; pendingDrafts?: number; savedDrafts?: number };
type ImportFull = ImportRow & { pdfUrl: string | null; pagesRead: number; kind: "catalog" | "price_list"; priceList: PriceList | null; matches: Match[]; drafts: DraftRow[] };
/** Selling terms the team enters once per supplier, filled into each draft it opens (when empty). */
type SalesDefaults = { availability?: "in_stock" | "made_to_order" | "out_of_stock" | null; moq?: number | null; repeatSupply?: "regular" | "limited" | "leftover" | null; leadDaysMin?: number | null; leadDaysMax?: number | null };

type QueueItem = { name: string; status: "waiting" | "working" | "done" | "failed"; error?: string; importId?: number; drafts?: number; file?: File };
type Progress = { step: "checking" | "uploading" | "rendering" | "reading" | "loading"; done?: number; total?: number };

const b64 = (dataUrl: string) => dataUrl.slice(dataUrl.indexOf(",") + 1);
const message = (err: unknown) => (err instanceof ApiError ? err.message : String(err instanceof Error ? err.message : err));

function base64Of(bytes: Uint8Array) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** The pages as JPEGs with their own text (empty when it is only in images), rendered in the browser. */
async function renderPdf(data: Uint8Array, onPage: (done: number, total: number) => void, width = 1080) {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
  const pdf = await pdfjs.getDocument({ data }).promise;
  const total = Math.min(pdf.numPages, MAX_PAGES);
  const pages: Page[] = [];
  for (let i = 1; i <= total; i++) {
    const page = await pdf.getPage(i);
    const base = page.getViewport({ scale: 1 });
    // About 1080 px wide (the size catalogs are made at), whatever the page's height, so long pages of
    // colour chips stay sharp enough to read their codes.
    const viewport = page.getViewport({ scale: Math.min(4.5, width / base.width, 6000 / base.height) });
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    // "print" renders without waiting for animation frames, so it keeps going when the tab is in the background.
    await page.render({ canvasContext: canvas.getContext("2d")!, viewport, intent: "print" }).promise;
    const content = await page.getTextContent();
    const text = content.items.map((it) => ("str" in it ? it.str + (it.hasEOL ? "\n" : " ") : "")).join("").replace(/[ \t]+/g, " ").trim();
    pages.push({ thumb: canvas.toDataURL("image/jpeg", 0.8), text });
    onPage(i, total);
  }
  return { pages, pageCount: pdf.numPages };
}

async function loadImage(url: string) {
  const img = new Image();
  img.src = url;
  await img.decode();
  return img;
}

/** The pages for the reader: smaller copies when they would be too heavy together. */
async function pagesForReading(pages: Page[]) {
  const size = pages.reduce((n, p) => n + p.thumb.length * 0.75, 0);
  const scale = size > READ_BUDGET ? Math.sqrt(READ_BUDGET / size) * 0.95 : 1;
  const out = [];
  for (const p of pages) {
    let data = b64(p.thumb);
    if (scale < 1) {
      const img = await loadImage(p.thumb);
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
      data = b64(canvas.toDataURL("image/jpeg", 0.75));
    }
    out.push({ mime: "image/jpeg" as const, data, text: p.text.slice(0, 20000) || undefined });
  }
  return out;
}

/** A page as a smaller JPEG, `width` px wide. */
async function shrinkPage(url: string, width: number, quality: number) {
  const img = await loadImage(url);
  const scale = Math.min(1, width / img.width);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  return b64(canvas.toDataURL("image/jpeg", quality));
}

type FoundChip = { page: number; box: number[]; hex: string; strip: HTMLCanvasElement };

/** The colour chips on the colour pages, from the pixels (no AI), each with the strip printed under it. */
async function chipsOf(pages: Page[], layout: PageLayout[]): Promise<FoundChip[]> {
  const out: FoundChip[] = [];
  // Colour pages and whole-fabric pages; specs pages too, as the page reading sometimes calls a
  // whole-fabric page that.
  for (const l of layout.filter((p) => p.role === "colors" || p.role === "limited_colors" || p.role === "fabric_sheet" || p.role === "specs")) {
    const page = pages[l.page - 1];
    if (!page) continue;
    const img = await loadImage(page.thumb);
    const canvas = document.createElement("canvas");
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(img, 0, 0);
    const pixels = ctx.getImageData(0, 0, img.width, img.height);
    const found = findChips({ data: pixels.data, width: img.width, height: img.height, channels: 4 });
    // On a specs page only a real grid counts (three or more chips): a lone patch is a photo or a frame.
    if (l.role === "specs" && found.length < 3) continue;
    for (const c of found) {
      // The code sits right under the chip, sometimes with a name under it ("Off White"); or above it,
      // inside the top of a framed card.
      const above = l.chipLabels === "above";
      const sx = Math.max(0, c.x - c.w * 0.15), sw = Math.min(img.width - sx, c.w * 1.3);
      const sy = above ? Math.max(0, c.y - c.h * 0.12) : c.y + c.h;
      const sh = above ? Math.min(img.height - sy, c.h * 0.34) : Math.min(img.height - sy, c.h * 0.95);
      const strip = document.createElement("canvas");
      strip.width = 240;
      strip.height = Math.max(1, Math.round((240 * sh) / Math.max(1, sw)));
      if (sh > 0) strip.getContext("2d")!.drawImage(img, sx, sy, sw, sh, 0, 0, strip.width, strip.height);
      const k = (v: number, of: number) => Math.round((v / of) * 1000);
      out.push({ page: l.page, box: [k(c.y, img.height), k(c.x, img.width), k(c.y + c.h, img.height), k(c.x + c.w, img.width)], hex: c.hex, strip });
    }
  }
  return out;
}

/** An image's pixels, at most `maxSide` px on its longest side (never enlarged). */
async function pixelsOf(url: string, maxSide: number): Promise<Pixels> {
  const img = await loadImage(url);
  const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const d = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return { data: d.data, width: d.width, height: d.height, channels: 4 };
}

/** Recoloured pixels as a JPEG data URL. */
function jpegOf(p: { data: Uint8ClampedArray; width: number; height: number }) {
  const canvas = document.createElement("canvas");
  canvas.width = p.width;
  canvas.height = p.height;
  canvas.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(p.data), p.width, p.height), 0, 0);
  return canvas.toDataURL("image/jpeg", 0.85);
}

/** One image of numbered cells, each the strip under one chip, for the reader to read the codes from. */
function codeSheet(chips: FoundChip[]) {
  const cols = 5, cellW = 300, cellH = Math.max(...chips.map((c) => c.strip.height), 40) + 10;
  const canvas = document.createElement("canvas");
  canvas.width = cols * cellW;
  canvas.height = Math.ceil(chips.length / cols) * cellH;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.font = "bold 22px sans-serif";
  chips.forEach((c, i) => {
    const x = (i % cols) * cellW, y = Math.floor(i / cols) * cellH;
    ctx.fillStyle = "#d00";
    ctx.fillText(String(i + 1), x + 6, y + 30);
    ctx.drawImage(c.strip, x + 56, y + 5);
    ctx.strokeStyle = "#ddd";
    ctx.strokeRect(x + 0.5, y + 0.5, cellW - 1, cellH - 1);
  });
  return b64(canvas.toDataURL("image/jpeg", 0.85));
}

/** Cuts a box ([top, left, bottom, right] in thousandths of the page) out of a page, as a JPEG data URL. */
async function crop(pageUrl: string, box: number[], minSide = 40) {
  const img = await loadImage(pageUrl);
  const [top, left, bottom, right] = box.map((v) => Math.min(1000, Math.max(0, v)) / 1000);
  const sx = left * img.width, sy = top * img.height;
  const sw = (right - left) * img.width, sh = (bottom - top) * img.height;
  if (sw < minSide || sh < minSide) throw new Error("too small");
  const scale = Math.min(1, 1200 / Math.max(sw, sh));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(sw * scale);
  canvas.height = Math.round(sh * scale);
  canvas.getContext("2d")!.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.9);
}

type Crop = { url: string; kind: "swatch" | "model" | "detail"; page: number; whole: boolean };

/** Average colour of the middle of an image (away from borders and labels), as [r, g, b]. */
async function averageColor(url: string): Promise<[number, number, number]> {
  const img = await loadImage(url);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 40;
  canvas.getContext("2d")!.drawImage(img, img.width * 0.25, img.height * 0.25, img.width * 0.5, img.height * 0.5, 0, 0, 40, 40);
  const d = canvas.getContext("2d")!.getImageData(0, 0, 40, 40).data;
  const sum = [0, 0, 0];
  for (let i = 0; i < d.length; i += 4) { sum[0] += d[i]; sum[1] += d[i + 1]; sum[2] += d[i + 2]; }
  return sum.map((v) => v / (d.length / 4)) as [number, number, number];
}
const rgbOfHex = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];

/** sRGB to CIE Lab (D65). */
function lab([r, g, b]: [number, number, number]) {
  const lin = (c: number) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const [R, G, B] = [lin(r), lin(g), lin(b)];
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  const x = f((0.4124564 * R + 0.3575761 * G + 0.1804375 * B) / 0.95047), y = f(0.2126729 * R + 0.7151522 * G + 0.072175 * B), z = f((0.0193339 * R + 0.119192 * G + 0.9503041 * B) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

/**
 * The colour row whose chip matches the photo's own colour: that colour keeps the real photo. A photo
 * is usually lighter or darker than its chip (lighting), so the hue counts far more than lightness.
 */
async function rowOfPhoto(photo: string, rows: ColourRow[]) {
  const p = lab(await averageColor(photo));
  const found: { i: number; d: number }[] = [];
  for (const [i, r] of rows.entries()) {
    if (!r.kept || !r.colorKey) continue;
    const c = r.chip ? await averageColor(r.chip) : r.hex ? rgbOfHex(r.hex) : null;
    if (!c) continue;
    const q = lab(c);
    found.push({ i, d: Math.hypot((p[0] - q[0]) * 0.35, p[1] - q[1], p[2] - q[2]) });
  }
  found.sort((a, b) => a.d - b.d);
  const [best, next] = found;
  // Close, and clearly closer than any other chip; otherwise nobody can tell which colour it is.
  return best && best.d < 22 && (!next || best.d < next.d * 0.6) ? best.i : null;
}
/** One supplier colour in the review. */
type ColourRow = Swatch & {
  chip: string | null;
  kept: boolean;
  /** Picked by hand instead of read from the chip. */
  manualHex: string | null;
  /** The colour previews, one per source photo (face, back…), by the photo's index. */
  previews: Record<number, { url: string; hex: string; flags: string[] }>;
  /** Save the preview with the fabric. Off until someone looks at a flagged one. */
  usePreview: boolean;
  busy: boolean;
  error: string | null;
};

/** Upload supplier PDF catalogs, read them into drafts, review and confirm each fabric. */
export function CatalogPdfImport({ supplierId, lists, enabled, imports: initialImports }: { supplierId: number; lists: FormLists; enabled: boolean; imports: ImportRow[] }) {
  const { t, lang } = useI18n();
  const [imports, setImports] = useState(initialImports);
  const [current, setCurrent] = useState<ImportFull | null>(null);
  const [pages, setPages] = useState<Page[]>([]);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  /** Catalogs picked together, read one after the other. */
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [batchAt, setBatchAt] = useState<number | null>(null);
  const [tab, setTab] = useState<"catalog" | "prices" | "excel">("catalog");
  const [dragging, setDragging] = useState(false);
  const catalogInputRef = useRef<HTMLInputElement>(null);
  const priceInputRef = useRef<HTMLInputElement>(null);
  const reviewRef = useRef<HTMLDivElement>(null);
  /** Which earlier catalogs to list: all, those with drafts to review, or those done. */
  const [listFilter, setListFilter] = useState<"all" | "pending" | "done">("all");
  // Selling defaults, kept per supplier in this browser (a convenience; every draft still shows them).
  const defaultsKey = `venduo-sales-defaults-${supplierId}`;
  const [defaults, setDefaults] = useState<SalesDefaults>({});
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(defaultsKey) ?? "null");
      // eslint-disable-next-line react-hooks/set-state-in-effect -- loading this supplier's saved defaults once
      if (saved) setDefaults(saved);
    } catch { /* none kept */ }
  }, [defaultsKey]);
  const setDefault = (change: Partial<SalesDefaults>) => setDefaults((d) => {
    const next = { ...d, ...change };
    try { localStorage.setItem(defaultsKey, JSON.stringify(next)); } catch { /* not kept */ }
    return next;
  });
  /** The fabric just confirmed, said once when the next draft opens. */
  const [justSaved, setJustSaved] = useState<string | null>(null);

  const refreshList = async () => setImports((await api<{ imports: ImportRow[] }>(`/api/venduo/suppliers/${supplierId}/imports`)).imports);
  const reload = async (id: number) => setCurrent(await api<ImportFull>(`/api/venduo/imports/${id}`));

  /**
   * Reads a catalog the light way: what each page is (small copies), the chips found from the pixels
   * with their codes from one sheet, and the specs from the cover and details pages. Returns false when
   * the catalog has no chips this way can find (another design), to read it page by page instead.
   */
  async function scan(id: number, list: Page[]) {
    setProgress({ step: "reading", done: 0, total: 3 });
    const thumbs = await Promise.all(list.map(async (p) => ({ mime: "image/jpeg" as const, data: await shrinkPage(p.thumb, 300, 0.6) })));
    const { layout } = await api<{ layout: PageLayout[] }>(`/api/venduo/imports/${id}/layout`, { body: { thumbs } });
    const chips = await chipsOf(list, layout);
    // A price list picked with the catalogs: read it as one.
    if (!chips.length && layout.some((p) => p.role === "price_list")) return "price_list" as const;
    if (!chips.length) return false;
    // The cover and details pages, and always the first two pages unless they are colour pages:
    // catalogs put their details first, and the page reading sometimes calls them something else.
    const forSpecs = layout.filter((p) => p.role === "cover" || p.role === "specs" || p.role === "fabric_sheet" || (p.page <= 2 && p.role !== "colors" && p.role !== "limited_colors"));
    // Every one of them, 4 pages per request: a catalog with a fabric on each page keeps all its fabrics,
    // and each request stays small and focused.
    const batches = Array.from({ length: Math.ceil(forSpecs.length / SPEC_BATCH) }, (_, i) => forSpecs.slice(i * SPEC_BATCH, (i + 1) * SPEC_BATCH));
    const total = batches.length + 2;
    const specs: unknown[] = [];
    for (const [i, batch] of batches.entries()) {
      setProgress({ step: "reading", done: i + 1, total });
      const pages = await Promise.all(batch.map(async (p) => ({ mime: "image/jpeg" as const, data: await shrinkPage(list[p.page - 1].thumb, 1080, 0.8), text: list[p.page - 1].text.slice(0, 20000) || undefined, page: p.page })));
      specs.push(...(await api<{ fabrics: unknown[] }>(`/api/venduo/imports/${id}/specs`, { body: { pages } })).fabrics);
    }
    setProgress({ step: "reading", done: total - 1, total });
    const res = await api<ImportFull>(`/api/venduo/imports/${id}/scan`, {
      body: { layout, specs, chips: chips.map(({ page, box, hex }) => ({ page, box, hex })), codeSheet: { mime: "image/jpeg", data: codeSheet(chips) } },
    });
    setCurrent(res);
    return true;
  }

  /** Reads the catalog: the light way first, else the pages a few at a time from page `from + 1`. */
  async function read(id: number, list: Page[], from = 0) {
    if (from === 0) {
      try {
        const done = await scan(id, list);
        if (done === "price_list") { await readPrices(id, list); return; }
        if (done) return;
      } catch (err) {
        if (/limit|quota/i.test(message(err))) throw err;
        // Anything else: the page-by-page reading below still has a chance.
      }
    }
    await readPages(id, list, from);
  }

  /** Reads a price list, two pages per request (dense tables read best at full size, a few at a time). */
  async function readPrices(id: number, list: Page[]) {
    const batches = Math.ceil(list.length / 2);
    for (let b = 0; b < batches; b++) {
      setProgress({ step: "reading", done: b, total: batches });
      const pages = await Promise.all(list.slice(b * 2, b * 2 + 2).map(async (p, k) => ({ mime: "image/jpeg" as const, data: await shrinkPage(p.thumb, 1600, 0.85), text: p.text.slice(0, 20000) || undefined, page: b * 2 + k + 1 })));
      setCurrent(await api<ImportFull>(`/api/venduo/imports/${id}/read-prices`, { body: { pages, first: b * 2 + 1, total: list.length } }));
    }
  }

  /** A supplier price list: uploaded and kept like a catalog, its pages drawn larger, then read as a table. */
  async function uploadPriceList(file: File) {
    setError(null);
    setJustSaved(null);
    setCurrent(null);
    setOpen(null);
    setQueue([]);
    if (file.type !== "application/pdf" && !/\.pdf$/i.test(file.name)) return setError(t("pdf.notPdf"));
    if (file.size > MAX_BYTES) return setError(t("pdf.tooBig"));
    setProgress({ step: "checking" });
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (new TextDecoder().decode(bytes.subarray(0, 5)) !== "%PDF-") { setProgress(null); return setError(t("pdf.notPdf")); }
    let id: number | null = null;
    try {
      const { pages: list, pageCount } = await renderPdf(bytes.slice(), (done, total) => setProgress({ step: "rendering", done, total }), 1600);
      setPages(list);
      id = (await api<{ id: number }>(`/api/venduo/suppliers/${supplierId}/imports`, { body: { fileName: file.name, fileBytes: file.size } })).id;
      const parts = Math.ceil(bytes.length / PART_BYTES);
      for (let i = 0; i < parts; i++) {
        setProgress({ step: "uploading", done: i, total: parts });
        await api(`/api/venduo/imports/${id}/parts`, { body: { index: i, data: base64Of(bytes.subarray(i * PART_BYTES, (i + 1) * PART_BYTES)) } });
      }
      await api(`/api/venduo/imports/${id}/finish`, { body: { pageCount } });
      await readPrices(id, list);
    } catch (err) {
      setError(message(err));
      if (id) await reload(id).catch(() => undefined);
    }
    setProgress(null);
    refreshList().catch(() => undefined);
  }

  /** Reads the pages a few at a time, from page `from + 1` (to carry on a reading that stopped). */
  async function readPages(id: number, list: Page[], from = 0) {
    const batches = Math.ceil(list.length / BATCH);
    for (let b = Math.floor(from / BATCH); b < batches; b++) {
      setProgress({ step: "reading", done: b, total: batches });
      const pagesOf = list.slice(b * BATCH, (b + 1) * BATCH);
      const body = { pages: await pagesForReading(pagesOf), first: b * BATCH + 1, total: list.length };
      const res = await api<ImportFull>(`/api/venduo/imports/${id}/read`, { body }).catch(async (err) => {
        // Google busy or slow: one more try of the same pages before stopping (never on the daily limit).
        if (/limit|quota/i.test(message(err))) throw err;
        await new Promise((r) => setTimeout(r, 3000));
        return api<ImportFull>(`/api/venduo/imports/${id}/read`, { body });
      });
      // Drafts appear as the reading goes.
      setCurrent(res);
    }
  }

  /**
   * Uploads and reads one catalog. Alone, problems are shown on the page; in a batch (`inBatch`) they
   * are thrown, so the batch can note them and carry on. Returns the import's id.
   */
  async function upload(file: File, inBatch = false): Promise<number | null> {
    setError(null);
    setJustSaved(null);
    setCurrent(null);
    setOpen(null);
    const fail = (text: string) => { if (inBatch) throw new Error(text); setError(text); return null; };
    if (file.type !== "application/pdf" && !/\.pdf$/i.test(file.name)) return fail(t("pdf.notPdf"));
    if (file.size > MAX_BYTES) return fail(t("pdf.tooBig"));
    setProgress({ step: "checking" });
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (new TextDecoder().decode(bytes.subarray(0, 5)) !== "%PDF-") { setProgress(null); return fail(t("pdf.notPdf")); }
    let id: number | null = null;
    try {
      // Render first: a PDF that can't be opened is not uploaded.
      const { pages: list, pageCount } = await renderPdf(bytes.slice(), (done, total) => setProgress({ step: "rendering", done, total }));
      setPages(list);
      id = (await api<{ id: number }>(`/api/venduo/suppliers/${supplierId}/imports`, { body: { fileName: file.name, fileBytes: file.size } })).id;
      const parts = Math.ceil(bytes.length / PART_BYTES);
      for (let i = 0; i < parts; i++) {
        setProgress({ step: "uploading", done: i, total: parts });
        await api(`/api/venduo/imports/${id}/parts`, { body: { index: i, data: base64Of(bytes.subarray(i * PART_BYTES, (i + 1) * PART_BYTES)) } });
      }
      setProgress({ step: "uploading", done: parts, total: parts });
      await api(`/api/venduo/imports/${id}/finish`, { body: { pageCount } });
      await read(id, list);
    } catch (err) {
      if (id) await reload(id).catch(() => undefined);
      setProgress(null);
      refreshList().catch(() => undefined);
      if (inBatch) throw err;
      setError(message(err));
      return id;
    }
    setProgress(null);
    refreshList().catch(() => undefined);
    return id;
  }

  /** Several catalogs, one after the other: each its own import, reviewed later from the list. */
  async function uploadMany(files: File[]) {
    if (files.length === 1) { setQueue([]); await upload(files[0]); return; }
    const items: QueueItem[] = files.map((f) => ({ name: f.name, status: "waiting", file: f }));
    setQueue(items);
    const mark = (i: number, change: Partial<QueueItem>) => setQueue((all) => all.map((q, j) => (j === i ? { ...q, ...change } : q)));
    for (const [i, file] of files.entries()) {
      mark(i, { status: "working" });
      setBatchAt(i);
      try {
        const id = await upload(file, true);
        const imp = id ? await api<ImportFull>(`/api/venduo/imports/${id}`) : null;
        mark(i, { status: "done", importId: id ?? undefined, drafts: imp?.drafts.filter((d) => d.status === "draft").length ?? 0 });
      } catch (err) {
        mark(i, { status: "failed", error: message(err) });
        // Out of the reader's daily limit: the rest would fail the same way.
        if (/limit|quota/i.test(message(err))) {
          for (let k = i + 1; k < files.length; k++) mark(k, { status: "failed", error: message(err) });
          break;
        }
      }
    }
    setBatchAt(null);
    setCurrent(null);
    setPages([]);
    refreshList().catch(() => undefined);
  }

  /** Opens an earlier import: its drafts, and its pages rendered again from the kept PDF. */
  async function openImport(id: number) {
    setError(null);
    setJustSaved(null);
    setOpen(null);
    setProgress({ step: "loading" });
    try {
      const imp = await api<ImportFull>(`/api/venduo/imports/${id}`);
      setCurrent(imp);
      setPages([]);
      reviewRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      if (imp.pdfUrl) {
        const res = await fetch(imp.pdfUrl);
        if (!res.ok) throw new Error(t("pdf.pdfMissing"));
        const { pages: list } = await renderPdf(new Uint8Array(await res.arrayBuffer()), (done, total) => setProgress({ step: "rendering", done, total }));
        setPages(list);
      }
    } catch (err) {
      setError(message(err));
    }
    setProgress(null);
  }

  async function readAgain(from = 0) {
    if (!current) return;
    setError(null);
    try {
      await read(current.id, pages, from);
    } catch (err) {
      setError(message(err));
      await reload(current.id).catch(() => undefined);
    }
    setProgress(null);
    refreshList().catch(() => undefined);
  }

  const setRemoved = async (row: DraftRow, removed: boolean) => {
    try {
      await api(`/api/venduo/imports/drafts/${row.id}`, { method: "PATCH", body: { removed } });
      if (current) await reload(current.id);
      if (removed) setOpen(null);
    } catch (err) {
      setError(message(err));
    }
  };

  const progressText = progress && (
    progress.step === "checking" ? t("pdf.checking")
      : progress.step === "rendering" ? `${t("pdf.rendering")} ${progress.done}/${progress.total}`
        : progress.step === "uploading" ? `${t("pdf.uploading")} ${progress.done}/${progress.total}`
          : progress.step === "reading" ? `${t("pdf.reading")} ${progress.done}/${progress.total}` : t("pdf.opening")
  );

  const row = open !== null ? current?.drafts.find((d) => d.id === open) : null;
  if (row && current) {
    return (
      <DraftReview
        key={row.id}
        importId={current.id}
        supplierId={supplierId}
        row={row}
        pages={pages}
        lists={lists}
        notice={justSaved ? t("pdf.savedNext").replace("{name}", justSaved) : null}
        defaults={defaults}
        onClose={() => { setOpen(null); setJustSaved(null); }}
        onRemove={() => setRemoved(row, true)}
        onSaved={async () => {
          const imp = await api<ImportFull>(`/api/venduo/imports/${current.id}`);
          setCurrent(imp);
          // Straight on to the next draft waiting in this catalog, if any.
          const next = imp.drafts.find((d) => d.status === "draft" && !d.draft.updatesFabricId && d.id !== row.id);
          setJustSaved(row.draft.input.nameAr || row.draft.input.nameEn);
          setOpen(next ? next.id : null);
        }}
      />
    );
  }

  const busy = !!progress || batchAt !== null;
  const pdfDisabled = !enabled || busy;
  const defaultsCount = [defaults.availability, defaults.moq, defaults.repeatSupply, defaults.leadDaysMin, defaults.leadDaysMax].filter((x) => x !== null && x !== undefined).length;
  const pendingReview = current ? current.drafts.filter((d) => d.status === "draft" && !d.draft.updatesFabricId) : [];
  const pendingImportsCount = imports.filter((imp) => (imp.pendingDrafts ?? 0) > 0 || imp.status !== "ready").length;
  const doneImportsCount = imports.filter((imp) => imp.status === "ready" && !(imp.pendingDrafts ?? 0)).length;
  const filteredImports = imports.filter((imp) => listFilter === "all" || (listFilter === "pending" ? (imp.pendingDrafts ?? 0) > 0 || imp.status !== "ready" : imp.status === "ready" && !(imp.pendingDrafts ?? 0)));

  const handleDrop = (e: React.DragEvent, kind: "catalog" | "prices") => {
    e.preventDefault();
    setDragging(false);
    if (pdfDisabled) return;
    const files = [...(e.dataTransfer.files ?? [])];
    if (!files.length) return;
    if (kind === "prices") uploadPriceList(files[0]);
    else uploadMany(files);
  };

  return (
    <div className="stack-lg">
      <ol className="upload-steps">
        <li>
          <button type="button" className={`upload-step${tab === "catalog" ? " on" : ""}`} onClick={() => setTab("catalog")}>
            <span className="upload-step-num">1</span>
            <span className="upload-step-body">
              <strong>{t("pdf.step1.title")}</strong>
              <span className="muted small">{t("pdf.step1.desc")}</span>
            </span>
          </button>
        </li>
        <li>
          <button type="button" className={`upload-step${tab === "prices" ? " on" : ""}`} onClick={() => setTab("prices")}>
            <span className="upload-step-num">2</span>
            <span className="upload-step-body">
              <strong>{t("pdf.step2.title")}</strong>
              <span className="muted small">{t("pdf.step2.desc")}</span>
            </span>
          </button>
        </li>
        <li>
          <button
            type="button"
            className={`upload-step${current || pendingImportsCount > 0 ? " ready" : ""}`}
            onClick={() => {
              if (!current && pendingImportsCount > 0) setListFilter("pending");
              reviewRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
            }}
          >
            <span className="upload-step-num">3</span>
            <span className="upload-step-body">
              <strong>{t("pdf.step3.title")}</strong>
              <span className="muted small">{t("pdf.step3.desc")}</span>
            </span>
          </button>
        </li>
      </ol>

      <section className="panel section">
        <div className="between">
          <div className="tabs upload-tabs" role="tablist" aria-label={t("import.title")}>
            <button type="button" role="tab" aria-selected={tab === "catalog"} onClick={() => { setTab("catalog"); setError(null); }}>{t("pdf.tab.catalog")}</button>
            <button type="button" role="tab" aria-selected={tab === "prices"} onClick={() => { setTab("prices"); setError(null); }}>{t("pdf.tab.prices")}</button>
            <button type="button" role="tab" aria-selected={tab === "excel"} onClick={() => { setTab("excel"); setError(null); }}>{t("pdf.tab.excel")}</button>
          </div>
        </div>

        {tab !== "excel" && !enabled && <div className="error-text" role="alert">{t("pdf.notSetUp")}</div>}

        {tab === "catalog" && (
          <div className="stack">
            <div
              className={`upload-dropzone${dragging ? " dragging" : ""}${pdfDisabled ? " disabled" : ""}`}
              onDragOver={(e) => { e.preventDefault(); if (!pdfDisabled) setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => handleDrop(e, "catalog")}
              onClick={() => { if (!pdfDisabled) catalogInputRef.current?.click(); }}
              role="button"
              tabIndex={pdfDisabled ? -1 : 0}
              onKeyDown={(e) => { if (!pdfDisabled && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); catalogInputRef.current?.click(); } }}
            >
              <input
                ref={catalogInputRef}
                id="pdf-file"
                type="file"
                accept="application/pdf,.pdf"
                multiple
                hidden
                disabled={pdfDisabled}
                onChange={(e) => { const fs = [...(e.target.files ?? [])]; e.target.value = ""; if (fs.length) uploadMany(fs); }}
              />
              <span className="upload-dropzone-icon" aria-hidden="true">📄</span>
              <strong className="upload-dropzone-title">{dragging ? t("pdf.drop.release") : t("pdf.drop.catalogTitle")}</strong>
              <span className="muted small">{t("pdf.fileHint")}</span>
              <span className="btn primary small">{t("pdf.drop.catalogBtn")}</span>
            </div>
          </div>
        )}

        {tab === "prices" && (
          <div className="stack">
            <div className="notice">{t("pdf.priceTip")}</div>
            <div
              className={`upload-dropzone${dragging ? " dragging" : ""}${pdfDisabled ? " disabled" : ""}`}
              onDragOver={(e) => { e.preventDefault(); if (!pdfDisabled) setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => handleDrop(e, "prices")}
              onClick={() => { if (!pdfDisabled) priceInputRef.current?.click(); }}
              role="button"
              tabIndex={pdfDisabled ? -1 : 0}
              onKeyDown={(e) => { if (!pdfDisabled && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); priceInputRef.current?.click(); } }}
            >
              <input
                ref={priceInputRef}
                id="price-file"
                type="file"
                accept="application/pdf,.pdf"
                hidden
                disabled={pdfDisabled}
                onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) uploadPriceList(f); }}
              />
              <span className="upload-dropzone-icon" aria-hidden="true">🏷️</span>
              <strong className="upload-dropzone-title">{dragging ? t("pdf.drop.release") : t("pdf.drop.priceTitle")}</strong>
              <span className="muted small">{t("prices.fileHint")}</span>
              <span className="btn primary small">{t("pdf.drop.priceBtn")}</span>
            </div>
          </div>
        )}

        {tab === "excel" && <ImportPanel supplierId={supplierId} embedded />}

        {progress && (
          <div className="pdf-progress upload-status" role="status">
            <span>{batchAt !== null && <b className="ltr">{batchAt + 1}/{queue.length} · {queue[batchAt]?.name} · </b>}{progressText}</span>
            {progress.total ? <progress max={progress.total} value={progress.done ?? 0} /> : <progress />}
          </div>
        )}
        {error && <div className="error-text" role="alert">{error}</div>}
        {justSaved && open === null && <div className="pdf-notice" role="status">✓ {t("pdf.savedLast").replace("{name}", justSaved)}</div>}
        {queue.length > 0 && (
          <div className="stack pdf-queue">
            {queue.map((q, i) => (
              <div key={i} className={`draft-card import-row queue-${q.status}`}>
                <span>
                  <b className="ltr">{q.name}</b>{" "}
                  <span className={q.status === "failed" ? "error-text small" : "muted small"}>
                    {q.status === "done" ? t("pdf.queue.done").replace("{n}", String(q.drafts ?? 0)) : t(`pdf.queue.${q.status}`)}
                    {q.error ? `: ${q.error}` : ""}
                  </span>
                </span>
                {q.importId && batchAt === null && <button type="button" className="btn small" disabled={!!progress} onClick={() => openImport(q.importId!)}>{t("pdf.open")}</button>}
              </div>
            ))}
            {batchAt === null && queue.some((q) => q.status === "failed" && q.file) && (
              <div><button type="button" className="btn small" disabled={!!progress} onClick={() => uploadMany(queue.filter((q) => q.status === "failed" && q.file).map((q) => q.file!))}>{t("pdf.retryFailed")}</button></div>
            )}
          </div>
        )}
      </section>

      <div ref={reviewRef} className="stack-lg">
        {current && (
          <section className="panel section">
            <div className="between">
              <div className="row">
                <span className={`pill ${current.kind === "price_list" ? "progress" : "muted"}`}>{t(current.kind === "price_list" ? "pdf.kind.price_list" : "pdf.kind.catalog")}</span>
                <b className="ltr">{current.fileName}</b>
              </div>
              <span className="row">
                {pendingReview.length > 0 && pages.length > 0 && (
                  <button type="button" className="btn primary small" onClick={() => setOpen(pendingReview[0].id)}>
                    {t("pdf.startReview").replace("{n}", String(pendingReview.length))}
                  </button>
                )}
                {current.pdfUrl && <a className="btn small" href={current.pdfUrl} target="_blank" rel="noreferrer">{t("pdf.original")}</a>}
                {current.pdfUrl && pages.length > 0 && !progress && current.status !== "ready" && current.pagesRead > 0 && current.pagesRead < pages.length && (
                  <button type="button" className="btn primary small" onClick={() => readAgain(current.pagesRead)}>{t("pdf.carryOn").replace("{page}", String(current.pagesRead + 1))}</button>
                )}
                {current.pdfUrl && pages.length > 0 && !progress && <button type="button" className="btn ghost small" onClick={() => readAgain(0)}>{t("pdf.readAgain")}</button>}
              </span>
            </div>
            {(current.pageCount ?? 0) > MAX_PAGES && <span className="muted small">{t("pdf.firstPages")}</span>}
            {current.kind === "price_list" && current.priceList && (
              <PriceListReview key={`${current.id}-${current.priceList.rows.length}`} importId={current.id} list={current.priceList} matches={current.matches} onApplied={async () => { await reload(current.id); refreshList().catch(() => undefined); }} />
            )}
            {current.status === "failed" && <span className="error-text">{t("pdf.failed")}: {current.error}</span>}
            {current.status === "ready" && !current.drafts.length && current.kind !== "price_list" && <span className="muted">{t("pdf.none")}</span>}
            {current.drafts.length > 0 && (
              <div className="stack">
                {current.drafts.map((d) => {
                  const type = lists.fabricTypes.find((x) => x.key === d.draft.input.fabricTypeKey);
                  return (
                    <div key={d.id} className={`draft-card import-row${d.status === "removed" ? " removed" : ""}`}>
                      <div>
                        <b>{d.draft.input.nameAr || d.draft.input.nameEn}</b>{" "}
                        <span className="muted">
                          {type ? loc(lang, type, "name") : "—"} · {d.draft.input.gsm ?? "—"} {t("fform.gsm")} · {d.draft.swatches?.length ?? d.draft.input.colorKeys.length} {t("fform.colours")}
                        </span>
                        {d.status === "draft" && d.draft.missing.length > 0 && <div className="muted small">{t("pdf.missing")}: {d.draft.missing.map((m) => t(`missing.${m}` as never)).join("، ")}</div>}
                      </div>
                      {d.status === "saved" && d.fabricId ? (
                        <Link className="btn small" href={`/venduo/fabrics/${d.fabricId}`}>✓ {t("pdf.saved")}</Link>
                      ) : d.status === "removed" ? (
                        <span className="row"><span className="muted">{t("pdf.removed")}</span><button type="button" className="btn small" onClick={() => setRemoved(d, false)}>{t("pdf.restore")}</button></span>
                      ) : d.draft.updatesFabricId ? (
                        <span className="row"><span className="muted">{t("pdf.exists")}</span><Link className="btn small" href={`/venduo/fabrics/${d.draft.updatesFabricId}`}>{t("pdf.openExisting")}</Link><button type="button" className="btn ghost small" onClick={() => setRemoved(d, true)}>{t("pdf.remove")}</button></span>
                      ) : (
                        <span className="row">
                          <button type="button" className="btn primary small" disabled={!pages.length} onClick={() => setOpen(d.id)}>{t("pdf.review")}</button>
                          <button type="button" className="btn ghost small" onClick={() => setRemoved(d, true)}>{t("pdf.remove")}</button>
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
            {pages.length > 0 && (
              <details className="pdf-pages-disclosure">
                <summary className="small muted">{t("pdf.showPages").replace("{n}", String(pages.length))}</summary>
                <div className="pdf-pages" style={{ marginTop: 10 }}>{pages.map((p, k) => <img key={k} src={p.thumb} alt={`${t("pdf.page")} ${k + 1}`} />)}</div>
              </details>
            )}
          </section>
        )}

        {imports.length > 0 && (
          <section className="panel section">
            <div className="between">
              <h3>{t("pdf.earlier")} <span className="muted small">({imports.length})</span></h3>
              <span className="row" role="group" aria-label={t("pdf.filter")}>
                {(["all", "pending", "done"] as const).map((f) => {
                  const count = f === "all" ? imports.length : f === "pending" ? pendingImportsCount : doneImportsCount;
                  return (
                    <button key={f} type="button" className={`btn small${listFilter === f ? " primary" : " ghost"}`} aria-pressed={listFilter === f} onClick={() => setListFilter(f)}>
                      {t(`pdf.filter.${f}`)} ({count})
                    </button>
                  );
                })}
              </span>
            </div>
            {filteredImports.length === 0 ? (
              <p className="muted small">{t("pdf.emptyFilter")}</p>
            ) : (
              <div className="stack">
                {filteredImports.map((imp) => {
                  const hasPending = (imp.pendingDrafts ?? 0) > 0;
                  return (
                    <div key={imp.id} className={`draft-card import-row${current?.id === imp.id ? " active" : ""}`}>
                      <div className="row">
                        <span className={`pill ${imp.kind === "price_list" ? "progress" : "muted"}`}>{t(imp.kind === "price_list" ? "pdf.kind.price_list" : "pdf.kind.catalog")}</span>
                        <div>
                          <b className="ltr">{imp.fileName}</b>
                          <div className="muted small">
                            {new Date(imp.createdAt).toLocaleDateString(lang === "ar" ? "ar-EG" : "en-GB")} · {t(`pdf.status.${imp.status}`)}
                            {hasPending && <> · <b style={{ color: "var(--ink)" }}>{t("pdf.pendingCount").replace("{n}", String(imp.pendingDrafts))}</b></>}
                            {(imp.savedDrafts ?? 0) > 0 && <> · {t("pdf.savedCount").replace("{n}", String(imp.savedDrafts))}</>}
                          </div>
                        </div>
                      </div>
                      <button type="button" className={`btn small${hasPending ? " primary" : ""}`} disabled={!!progress} onClick={() => openImport(imp.id)}>{t("pdf.open")}</button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </div>

      <details className="panel">
        <summary className="upload-summary">
          <span className="row">
            <b>{t("pdf.defaults")}</b>
            {defaultsCount > 0 && <span className="pill progress">{t("pdf.defaultsActive").replace("{n}", String(defaultsCount))}</span>}
          </span>
          <span className="muted small">{t("pdf.defaultsHint")}</span>
        </summary>
        <div className="pdf-defaults" style={{ marginTop: 14 }}>
          <div className="field">
            <label htmlFor="d-availability" className="small">{t("fform.availability")}</label>
            <select id="d-availability" className="select" value={defaults.availability ?? ""} onChange={(e) => setDefault({ availability: (e.target.value || null) as SalesDefaults["availability"] })}>
              <option value="">—</option>
              {(["in_stock", "made_to_order", "out_of_stock"] as const).map((x) => <option key={x} value={x}>{t(`availability.${x}`)}</option>)}
            </select>
          </div>
          {([["d-moq", "moq", "fform.moq"], ["d-lead-min", "leadDaysMin", "fform.leadMin"], ["d-lead-max", "leadDaysMax", "fform.leadMax"]] as const).map(([id, k, label]) => (
            <div key={id} className="field">
              <label htmlFor={id} className="small">{t(label)}</label>
              <input id={id} className="input" inputMode="decimal" value={defaults[k] ?? ""} onChange={(e) => setDefault({ [k]: e.target.value.trim() === "" ? null : Number(e.target.value) })} />
            </div>
          ))}
          <div className="field">
            <label htmlFor="d-supply" className="small">{t("fform.supply")}</label>
            <select id="d-supply" className="select" value={defaults.repeatSupply ?? ""} onChange={(e) => setDefault({ repeatSupply: (e.target.value || null) as SalesDefaults["repeatSupply"] })}>
              <option value="">—</option>
              {(["regular", "limited", "leftover"] as const).map((x) => <option key={x} value={x}>{t(`supply.${x}`)}</option>)}
            </select>
          </div>
          <button type="button" className="btn ghost small" onClick={() => { setDefaults({}); try { localStorage.removeItem(defaultsKey); } catch { /* fine */ } }}>{t("pdf.defaultsClear")}</button>
        </div>
      </details>
    </div>
  );
}

/** One draft: its pages, catalog photos, colours with previews, and the form that confirms it. */
function DraftReview({ importId, supplierId, row, pages, lists, notice, defaults, onClose, onRemove, onSaved }: {
  importId: number;
  supplierId: number;
  row: DraftRow;
  pages: Page[];
  lists: FormLists;
  /** Said at the top when this draft opened right after the one before was saved. */
  notice?: string | null;
  defaults: SalesDefaults;
  onClose: () => void;
  onRemove: () => void;
  onSaved: () => Promise<void>;
}) {
  const { t, lang } = useI18n();
  // The draft with the supplier's selling defaults in its empty fields, and which fields they filled.
  const [{ draft, prefilled }] = useState(() => {
    const offer = { ...row.draft.input.offer };
    const filled: string[] = [];
    const fill = <K extends keyof typeof offer>(k: K, v: (typeof offer)[K] | null | undefined, id: string, empty: boolean) => {
      if (v !== null && v !== undefined && empty) { offer[k] = v; filled.push(id); }
    };
    fill("availability", defaults.availability ?? null, "f-availability", !offer.availability);
    fill("moq", defaults.moq ?? null, "f-moq", true);
    fill("repeatSupply", defaults.repeatSupply ?? null, "f-supply", offer.repeatSupply === "regular");
    fill("leadDaysMin", defaults.leadDaysMin ?? null, "f-lead-min", offer.leadDaysMin === null || offer.leadDaysMin === undefined);
    fill("leadDaysMax", defaults.leadDaysMax ?? null, "f-lead-max", offer.leadDaysMax === null || offer.leadDaysMax === undefined);
    return { draft: { ...row.draft, input: { ...row.draft.input, offer } }, prefilled: filled };
  });
  const shown = (draft.pages?.length ? draft.pages : pages.map((_, i) => i + 1)).filter((n) => pages[n - 1]);
  const [bigPage, setBigPage] = useState<number | null>(null);
  const [crops, setCrops] = useState<Crop[]>([]);
  const [picked, setPicked] = useState<boolean[]>([]);
  /** The fabric photos previews are made from (often two: the face and the back), by crop index. */
  const [sources, setSources] = useState<number[]>([]);
  /** For each source photo, the colour row it shows itself: that colour keeps the real photo. */
  const [realOf, setRealOf] = useState<Record<number, number | null>>({});
  const autoDone = useRef(false);
  const [colours, setColours] = useState<ColourRow[]>([]);
  const [showPhotoOpts, setShowPhotoOpts] = useState(false);
  const [editingColour, setEditingColour] = useState<number | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  /** Set once the fabric is saved but its photos still need uploading. */
  const [savedId, setSavedId] = useState<number | null>(null);

  // Cut the photos and chips out of the pages, once.
  useEffect(() => {
    let live = true;
    (async () => {
      const out: Crop[] = [];
      for (const p of draft.photos) {
        const page = pages[p.page - 1];
        if (!page) continue;
        // A box covering the whole page is a page that is one photo (a cover, a model): not a close-up.
        const whole = p.box[0] <= 20 && p.box[1] <= 20 && p.box[2] >= 980 && p.box[3] >= 980;
        try { out.push({ url: await crop(page.thumb, p.box), kind: p.kind, page: p.page, whole }); } catch { /* a box that makes no sense is skipped */ }
      }
      const rows: ColourRow[] = [];
      for (const s of draft.swatches ?? []) {
        let chip: string | null = null;
        if (s.page && s.box && pages[s.page - 1]) chip = await crop(pages[s.page - 1].thumb, s.box, 8).catch(() => null);
        rows.push({ ...s, chip, kept: !!s.colorKey, manualHex: null, previews: {}, usePreview: false, busy: false, error: null });
      }
      if (!live) return;
      setCrops(out);
      // A whole page saved as a "fabric photo" is usually the cover (fabric behind the title): not ticked.
      setPicked(out.map((c) => !(c.whole && c.kind === "swatch")));
      // Previews are made from a close-up of the fabric cut from a page, not from a whole page (a cover).
      const close = out.findIndex((c) => c.kind === "swatch" && !c.whole);
      const swatch = close >= 0 ? close : out.findIndex((c) => c.kind === "swatch");
      const detail = out.findIndex((c) => c.kind === "detail");
      const texture = swatch >= 0 ? swatch : detail >= 0 ? detail : out.length ? 0 : null;
      if (texture !== null) {
        setSources([texture]);
        setRealOf({ [texture]: await rowOfPhoto(out[texture].url, rows).catch(() => null) });
      }
      setColours(rows);
    })();
    return () => { live = false; };
    // Once per draft.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);


  const update = (i: number, change: Partial<ColourRow> | ((c: ColourRow) => Partial<ColourRow>)) =>
    setColours((all) => all.map((c, j) => (j === i ? { ...c, ...(typeof change === "function" ? change(c) : change) } : c)));

  /** Adds or removes a photo previews are made from; an added one gets its previews at once. */
  async function toggleSource(k: number) {
    if (sources.includes(k)) {
      setSources(sources.filter((x) => x !== k));
      setColours((all) => all.map((c) => { const previews = { ...c.previews }; delete previews[k]; return { ...c, previews }; }));
      return;
    }
    const real = await rowOfPhoto(crops[k].url, colours).catch(() => null);
    const nextReal = { ...realOf, [k]: real };
    setSources([...sources, k]);
    setRealOf(nextReal);
    await generateAll([k], nextReal);
  }

  /** The previews of one colour, from the given source photos (all of them by default). */
  // Each source photo is read for recolouring once, then reused for every colour.
  const prepared = useRef(new Map<number, PreparedSource>());
  // The latest photos, for work that spans renders (a split, then its previews).
  const cropsRef = useRef(crops);
  useEffect(() => { cropsRef.current = crops; }, [crops]);
  const preparedOf = async (k: number) => {
    let p = prepared.current.get(k);
    // 900 px is more than any place a preview is shown, and half the pixels of 1200.
    if (!p) { p = prepareSource(await pixelsOf(cropsRef.current[k].url, 900)); prepared.current.set(k, p); }
    return p;
  };

  /**
   * Splits a photo into its left and right halves (a catalog often shows the back and the face side by
   * side), leaving out a thin strip at the seam. The left half takes the photo's place and the right
   * half is added; if the photo made previews, both halves do.
   */
  async function splitPhoto(k: number) {
    const c = cropsRef.current[k];
    const img = await loadImage(c.url);
    const half = (from: number) => {
      const canvas = document.createElement("canvas");
      const w = Math.round(img.width * 0.48);
      canvas.width = w;
      canvas.height = img.height;
      canvas.getContext("2d")!.drawImage(img, Math.round(img.width * from), 0, w, img.height, 0, 0, w, img.height);
      return canvas.toDataURL("image/jpeg", 0.9);
    };
    const left = { ...c, url: half(0), whole: false }, right = { ...c, url: half(0.52), whole: false };
    const next = [...cropsRef.current];
    next[k] = left;
    next.push(right);
    const r = next.length - 1;
    cropsRef.current = next;
    prepared.current.delete(k);
    setCrops(next);
    setPicked((p) => [...p, p[k] ?? true]);
    if (!sources.includes(k)) return;
    // Both halves make previews; which colour each half shows itself is worked out again.
    setColours((all) => all.map((row) => { const previews = { ...row.previews }; delete previews[k]; return { ...row, previews }; }));
    const realLeft = await rowOfPhoto(left.url, colours).catch(() => null);
    const realRight = await rowOfPhoto(right.url, colours).catch(() => null);
    const nextReal = { ...realOf, [k]: realLeft, [r]: realRight };
    setSources([...sources, r]);
    setRealOf(nextReal);
    await generateAll([k, r], nextReal);
  }

  async function generate(i: number, from: number[] = sources, real: Record<number, number | null> = realOf) {
    const c = colours[i];
    if (!from.length) return update(i, { error: t("pdf.noTexture") });
    if (!c.manualHex && !c.chip && !c.hex) return update(i, { error: t("pdf.noTarget") });
    update(i, { busy: true, error: null });
    for (const k of from) {
      if (real[k] === i || !cropsRef.current[k]) continue;
      try {
        // Made here in the browser (the same arithmetic as the server's), from the photo read once.
        const src = await preparedOf(k);
        const target = targetOf(c.manualHex ? { hex: c.manualHex } : c.chip ? { swatch: await pixelsOf(c.chip, 200) } : { hex: c.hex });
        const res = recolorPrepared(src, target.lab, target.flags);
        // A colour picked by hand is a person's choice, not a reading to double-check.
        const flags = c.manualHex ? res.flags.filter((f) => f !== "noSwatch") : res.flags;
        const url = jpegOf(res);
        // Let the page breathe between colours.
        await new Promise((r) => setTimeout(r, 0));
        update(i, (cur) => {
          const previews = { ...cur.previews, [k]: { url, hex: res.hex, flags } };
          return { previews, usePreview: Object.values(previews).every((p) => !p.flags.length) };
        });
      } catch (err) {
        update(i, { error: message(err) });
      }
    }
    update(i, { busy: false });
  }
  async function generateAll(from: number[] = sources, real: Record<number, number | null> = realOf) {
    for (const [i, c] of colours.entries()) if (c.kept && c.colorKey) await generate(i, from, real);
  }

  // Previews are made as soon as the photo and colours are ready; the team only checks them.
  useEffect(() => {
    if (autoDone.current || !colours.length || !sources.length) return;
    autoDone.current = true;
    generateAll(sources, realOf);
    // Once, when the cut-outs are ready.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [colours.length, sources.length]);

  /** Marks (or unmarks) a source photo as showing this colour itself. */
  const setReal = (k: number, i: number | null) => {
    setRealOf({ ...realOf, [k]: i });
    if (i !== null) update(i, (cur) => { const previews = { ...cur.previews }; delete previews[k]; return { previews }; });
  };

  // The colours saved come from the table: each kept supplier colour is its own colour of the fabric
  // (its code, name and chip colour), matched to one of ours.
  const prepare = (body: FabricInput): FabricInput => {
    const kept = colours.filter((c) => c.kept && c.colorKey);
    if (!colours.length) return body;
    const fromTable = [...new Set(kept.map((c) => c.colorKey!))];
    // Colours the table proposed (first reading or now) follow the table; others were added by hand in the form.
    const tableKeys = new Set([...(draft.swatches ?? []), ...colours].map((c) => c.colorKey).filter(Boolean));
    const manual = body.colorKeys.filter((k) => !tableKeys.has(k));
    const codes: Record<string, string> = Object.fromEntries(manual.filter((k) => body.colorCodes[k]).map((k) => [k, body.colorCodes[k]]));
    for (const c of kept) if (c.code) codes[c.colorKey!] = codes[c.colorKey!] ? `${codes[c.colorKey!]}, ${c.code}` : c.code;
    const limited = fromTable.filter((k) => kept.filter((c) => c.colorKey === k).every((c) => c.limited));
    return {
      ...body,
      colorKeys: [...fromTable, ...manual],
      colorCodes: codes,
      limitedColors: [...limited, ...body.limitedColors.filter((k) => manual.includes(k))],
      variants: kept.map((c) => ({ colorKey: c.colorKey!, code: c.code, name: c.name, hex: c.manualHex ?? c.hex, limited: c.limited })),
    };
  };

  async function savePhotos(fabricId: number) {
    type Img = { data: string; mime: "image/jpeg"; kind: string; colorKey?: string | null; code?: string | null; source?: "catalog"; meta: Record<string, unknown> };
    const images: Img[] = [];
    const chosen = crops.map((c, i) => ({ c, i })).filter(({ i }) => picked[i]).sort((a, b) => (a.c.kind === "swatch" ? -1 : 0) - (b.c.kind === "swatch" ? -1 : 0));
    // A source photo belongs to the colour it shows (so picking that colour shows the real photo);
    // model photos and other close-ups go with every colour.
    for (const { c, i } of chosen) {
      const r = sources.includes(i) && realOf[i] != null && colours[realOf[i]!]?.kept ? colours[realOf[i]!] : null;
      images.push({ data: b64(c.url), mime: "image/jpeg", kind: c.kind, colorKey: r?.colorKey ?? null, code: r?.code ?? null, source: "catalog", meta: { importId, page: c.page, supplierCode: r?.code ?? undefined } });
    }
    for (const c of colours.filter((x) => x.kept && x.colorKey)) {
      if (c.chip) images.push({ data: b64(c.chip), mime: "image/jpeg", kind: "chip", colorKey: c.colorKey, code: c.code, source: "catalog", meta: { importId, page: c.page, supplierCode: c.code } });
      if (!c.usePreview) continue;
      // One preview per source photo (face, back), in the order the photos were chosen.
      for (const k of sources) {
        const p = c.previews[k];
        if (!p) continue;
        images.push({
          data: b64(p.url), mime: "image/jpeg", kind: "preview", colorKey: c.colorKey, code: c.code,
          meta: { importId, supplierCode: c.code, targetHex: p.hex, fromPage: crops[k]?.page ?? null, method: "lab-recolor", flags: p.flags, approximate: true },
        });
      }
    }
    // Five per request (under the request size limit). The first batch (the fabric's own photos, the
    // swatch first) goes alone so it stays first; the rest go three requests at a time.
    const batches = Array.from({ length: Math.ceil(images.length / 5) }, (_, i) => images.slice(i * 5, i * 5 + 5));
    let sent = 0;
    const send = async (batch: Img[]) => {
      await api(`/api/venduo/fabrics/${fabricId}/media`, { body: { images: batch } });
      sent += batch.length;
      setSaving(`${t("pdf.savingPhotos")} ${sent}/${images.length}`);
    };
    setSaving(`${t("pdf.savingPhotos")} 0/${images.length}`);
    if (batches.length) await send(batches[0]);
    const rest = batches.slice(1);
    await Promise.all(Array.from({ length: Math.min(3, rest.length) }, async () => {
      for (let b = rest.shift(); b; b = rest.shift()) await send(b);
    }));
  }

  /** After the fabric is saved: its photos, chips and previews, then back to the list. */
  async function finish(fabricId: number) {
    setSavedId(fabricId);
    setPhotoError(null);
    try {
      await savePhotos(fabricId);
    } catch (err) {
      setPhotoError(`${t("pdf.photosFailed")}: ${message(err)}`);
      setSaving(null);
      return;
    }
    setSaving(null);
    await onSaved();
  }

  const colourName = (key: string | null) => { const c = lists.colors.find((x) => x.key === key); return c ? loc(lang, c, "name") : "—"; };
  const keptPhotosCount = picked.filter(Boolean).length;
  const keptColoursCount = colours.filter((c) => c.kept && c.colorKey).length;
  const flaggedCount = colours.filter((c) => c.kept && (Object.values(c.previews).some((p) => p.flags.length > 0) || !c.colorKey || !!c.error)).length;

  return (
    <div className="stack-lg">
      {notice && <div className="pdf-notice" role="status">✓ {notice}</div>}
      <div className="between">
        <div>
          <h2>{draft.input.nameAr || draft.input.nameEn}</h2>
          <p className="muted small">
            {t("pdf.reviewSummary").replace("{photos}", String(keptPhotosCount)).replace("{colours}", String(keptColoursCount))}
          </p>
        </div>
        <span className="row">
          <button type="button" className="btn ghost" onClick={onRemove}>{t("pdf.remove")}</button>
          <button type="button" className="btn" onClick={onClose}>{t("pdf.close")}</button>
        </span>
      </div>

      {shown.length > 0 && (
        <details className="panel">
          <summary className="upload-summary">
            <b>{t("pdf.showPages").replace("{n}", String(shown.length))}</b>
          </summary>
          <div className="stack" style={{ marginTop: 12 }}>
            <div className="pdf-pages">
              {shown.map((n) => (
                <button key={n} type="button" className="pdf-page-btn" aria-pressed={bigPage === n} onClick={() => setBigPage(bigPage === n ? null : n)}>
                  <img src={pages[n - 1].thumb} alt={`${t("pdf.page")} ${n}`} />
                </button>
              ))}
            </div>
            {bigPage !== null && pages[bigPage - 1] && <img className="pdf-page-big" src={pages[bigPage - 1].thumb} alt={`${t("pdf.page")} ${bigPage}`} />}
          </div>
        </details>
      )}

      {crops.length > 0 && (
        <section className="panel section">
          <div className="between">
            <div>
              <h2>{t("pdf.photos")}</h2>
              <p className="muted small">{t("pdf.photosHint")}</p>
            </div>
            <button type="button" className="btn ghost small" onClick={() => setShowPhotoOpts((v) => !v)}>
              {t(showPhotoOpts ? "pdf.hideAdvanced" : "pdf.advancedPhotos")}
            </button>
          </div>
          <div className="pdf-crops">
            {crops.map((c, i) => (
              <div key={i} className={`pdf-crop${picked[i] ? " on" : ""}`}>
                <label className="check"><input type="checkbox" checked={!!picked[i]} onChange={() => setPicked(picked.map((v, j) => (j === i ? !v : v)))} />{t(`pdf.kind.${c.kind}`)}</label>
                <img src={c.url} alt="" />
                {showPhotoOpts && (
                  <>
                    <label className="check small"><input type="checkbox" checked={sources.includes(i)} onChange={() => toggleSource(i)} />{t("pdf.useForPreviews")}</label>
                    {c.kind !== "model" && <button type="button" className="link small" disabled={colours.some((x) => x.busy)} onClick={() => splitPhoto(i)}>{t("pdf.splitPhoto")}</button>}
                  </>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {colours.length > 0 && (
        <section className="panel section">
          <div className="between">
            <div className="row">
              <h2>{t("pdf.colours")} <span className="muted small">({keptColoursCount}/{colours.length})</span></h2>
              {flaggedCount > 0 && <span className="pill wait">{t("pdf.coloursNeedCheck").replace("{n}", String(flaggedCount))}</span>}
            </div>
            <button type="button" className="btn small" disabled={!sources.length || colours.some((c) => c.busy)} onClick={() => generateAll()}>{t("pdf.generateAll")}</button>
          </div>
          <p className="muted small">{t("pdf.coloursShort")}</p>
          {!sources.length && <p className="error-text small">{t("pdf.noTexture")}</p>}
          <div className="colour-cards">
            {colours.map((c, i) => {
              const flags = [...new Set(Object.values(c.previews).flatMap((p) => p.flags))];
              const hasPreview = Object.keys(c.previews).length > 0;
              const isEditing = editingColour === i;
              const needsCheck = c.kept && (flags.length > 0 || !c.colorKey || !!c.error);
              const firstSource = sources[0];
              const isRealFirst = firstSource !== undefined && realOf[firstSource] === i && crops[firstSource];
              const mainImg = isRealFirst ? crops[firstSource].url : (firstSource !== undefined ? c.previews[firstSource]?.url : undefined) ?? Object.values(c.previews)[0]?.url ?? null;
              return (
                <div key={i} className={`colour-card${c.kept ? "" : " removed"}${needsCheck ? " warn" : ""}`}>
                  <div className="colour-card-media">
                    {mainImg ? (
                      <img className="colour-card-img" src={mainImg} alt={`${t("pdf.preview")} ${colourName(c.colorKey)}`} />
                    ) : (
                      <div className="colour-card-placeholder" style={{ background: c.manualHex ?? c.hex ?? "var(--paper)" }}>
                        <span className="small">{c.busy ? t("pdf.generating") : t("pdf.noPreview")}</span>
                      </div>
                    )}
                    {c.chip ? (
                      <img className="colour-card-chip" src={c.chip} alt={`${t("pdf.chip")} ${c.code ?? ""}`} />
                    ) : (
                      <span className="colour-card-chip" style={{ background: c.manualHex ?? c.hex ?? "transparent" }} title={t("pdf.noChip")} />
                    )}
                    {isRealFirst && <span className="pill done colour-card-badge">{t("pdf.realPhoto")}</span>}
                  </div>

                  <div className="colour-card-body">
                    <div className="small">
                      <b className="ltr">{c.code ?? "—"}</b>
                      {c.name ? ` · ${c.name}` : ""}
                      {c.limited ? ` · ${t("pdf.limited")}` : ""}
                    </div>
                    <select id={`col-${i}`} className="select" aria-label={t("pdf.ourColour")} value={c.colorKey ?? ""} disabled={!c.kept} onChange={(e) => update(i, { colorKey: e.target.value || null })}>
                      <option value="">{t("pdf.ourColour")} —</option>
                      {lists.colors.map((x) => <option key={x.key} value={x.key}>{loc(lang, x, "name")}</option>)}
                    </select>

                    {flags.length > 0 && (
                      <div className="colour-card-warn">
                        <ul className="flags small">{flags.map((f) => <li key={f}>{t(`recolor.${f}` as never)}</li>)}</ul>
                        {hasPreview && (
                          <label className="check small">
                            <input type="checkbox" checked={c.usePreview} onChange={(e) => update(i, { usePreview: e.target.checked })} />
                            {t("pdf.usePreviewChecked")}
                          </label>
                        )}
                      </div>
                    )}
                    {c.error && <span className="error-text small">{c.error}</span>}

                    {isEditing && (
                      <div className="colour-card-advanced">
                        {sources.length > 1 && (
                          <div className="colour-card-thumbs">
                            {sources.map((k) => (
                              <div key={k} className="colour-card-thumb">
                                {realOf[k] === i && crops[k] ? (
                                  <img src={crops[k].url} alt={t("pdf.realPhoto")} />
                                ) : c.previews[k] ? (
                                  <img src={c.previews[k].url} alt={t("pdf.preview")} />
                                ) : (
                                  <span className="muted small">{t("pdf.noPreview")}</span>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                        <label className="small check">
                          <input type="checkbox" checked={!!c.manualHex} disabled={!c.kept} onChange={(e) => update(i, { manualHex: e.target.checked ? c.hex ?? "#808080" : null, previews: {}, usePreview: false })} />
                          {t("pdf.pickByHand")}
                        </label>
                        {c.manualHex && <input type="color" aria-label={t("pdf.pickByHand")} value={c.manualHex} onChange={(e) => update(i, { manualHex: e.target.value, previews: {}, usePreview: false })} />}
                        {hasPreview && flags.length === 0 && (
                          <label className="check small">
                            <input type="checkbox" checked={c.usePreview} onChange={(e) => update(i, { usePreview: e.target.checked })} />
                            {t("pdf.usePreview")}
                          </label>
                        )}
                        {sources.map((k) => (
                          realOf[k] === i ? (
                            <button key={k} type="button" className="link small" onClick={() => { setReal(k, null); generate(i, [k], { ...realOf, [k]: null }); }}>{t("pdf.notThisColour")}</button>
                          ) : c.kept && c.colorKey ? (
                            <button key={k} type="button" className="link small" onClick={() => setReal(k, i)}>{t("pdf.isThisColour")}</button>
                          ) : null
                        ))}
                        <button type="button" className="btn small" disabled={!c.kept || !c.colorKey || c.busy || !sources.length} onClick={() => generate(i)}>
                          {t(hasPreview ? "pdf.regenerate" : "pdf.generate")}
                        </button>
                      </div>
                    )}

                    <div className="between colour-card-actions">
                      <button type="button" className="btn ghost small" onClick={() => setEditingColour(isEditing ? null : i)}>
                        {t(isEditing ? "pdf.close" : "common.edit")}
                      </button>
                      <button type="button" className="btn ghost small" onClick={() => update(i, { kept: !c.kept, usePreview: false })}>
                        {t(c.kept ? "pdf.remove" : "pdf.restore")}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {photoError && <div className="error-text" role="alert">{photoError}</div>}
      {saving && <div className="muted" role="status">{saving}</div>}
      {savedId !== null ? (
        <div className="row">
          <button type="button" className="btn primary" disabled={!!saving} onClick={() => finish(savedId)}>{t("pdf.retryPhotos")}</button>
          <Link className="btn" href={`/venduo/fabrics/${savedId}`}>{t("pdf.openSaved")}</Link>
        </div>
      ) : <FabricForm
        supplierId={supplierId}
        initial={draft.input}
        lists={lists}
        confirmDraftId={row.id}
        prefilled={prefilled}
        hideColours={colours.length > 0}
        notes={{ missing: draft.missing, warnings: draft.warnings, typeCandidates: draft.typeCandidates, uses: draft.uses }}
        prepare={prepare}
        onCancel={onClose}
        onSaved={finish}
      />}
    </div>
  );
}
