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
/** Cover, specs and fabric pages read per request in the light reading (2 avoids timeouts on dense multi-fabric catalogs). */
const SPEC_BATCH = 2;
/** Concurrent /specs requests for multi-fabric catalogs. */
const SPEC_CONCURRENCY = 3;
/** Concurrent uploads / catalog reads in the queue. */
const QUEUE_CONCURRENCY = 2;
/** What the page images sent to the reader may weigh in all, under the host's 4.5 MB request limit. */
const READ_BUDGET = 3_600_000;

type Page = { thumb: string; text: string };
type ImportDraft = Draft & { updatesFabricId: number | null };
type DraftRow = { id: number; status: "draft" | "saved" | "removed"; fabricId: number | null; draft: ImportDraft };
type ImportRow = {
  id: number; fileName: string; kind?: string; status: "uploading" | "queued" | "reading" | "ready" | "failed"; pageCount: number | null; error: string | null; createdAt: string;
  pendingDrafts?: number; savedDrafts?: number; existingDrafts?: number; pagesRead?: number; priceListApplied?: boolean; queued?: boolean;
};
/** An earlier upload of the same file. */
type UploadedBefore = { importId: number; supplierId: number; supplierAr: string; supplierEn: string; fileName: string; createdAt: string };
type ImportFull = ImportRow & { pdfUrl: string | null; pagesRead: number; kind: "catalog" | "price_list"; priceList: PriceList | null; matches: Match[]; drafts: DraftRow[] };
/** Selling terms the team enters once per supplier, filled into each draft it opens (when empty). */
type SalesDefaults = { availability?: "in_stock" | "made_to_order" | "out_of_stock" | null; moq?: number | null; repeatSupply?: "regular" | "limited" | "leftover" | null; leadDaysMin?: number | null; leadDaysMax?: number | null };

type Progress = { step: "checking" | "uploading" | "rendering" | "reading" | "loading"; done?: number; total?: number; name?: string; lines?: string[] };

const b64 = (dataUrl: string) => dataUrl.slice(dataUrl.indexOf(",") + 1);
const message = (err: unknown) => (err instanceof ApiError ? err.message : String(err instanceof Error ? err.message : err));
/** The reader's per-minute limit (not the daily one): it passes after a minute's wait. */
const perMinute = (err: unknown) => /too many requests in a minute/i.test(message(err));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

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
  /** Files skipped because they were uploaded before (from any supplier), until the team says otherwise. */
  const [dupes, setDupes] = useState<{ file: File; hash: string; before: UploadedBefore }[]>([]);
  /** Files that couldn't be uploaded, with why. */
  const [uploadErrors, setUploadErrors] = useState<{ name: string; error: string }[]>([]);
  /** Uploads being read from the queue now. */
  const [running, setRunning] = useState<number[]>([]);
  const runningRef = useRef(false);
  /** Why the queue stopped (the reader's daily limit). */
  const [queueNote, setQueueNote] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [showDefaults, setShowDefaults] = useState(false);
  const [showExcel, setShowExcel] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const reviewRef = useRef<HTMLDivElement>(null);
  const [listFilter, setListFilter] = useState<ListFilter>(() => (initialImports.some((i) => stateOf(i, []) === "review") ? "review" : "all"));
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

  const fetchList = async () => (await api<{ imports: ImportRow[] }>(`/api/venduo/suppliers/${supplierId}/imports`)).imports;
  const refreshList = async () => setImports(await fetchList());
  const reload = async (id: number) => setCurrent(await api<ImportFull>(`/api/venduo/imports/${id}`));
  const listSep = lang === "ar" ? "، " : ", ";
  /** Updates the open import if it matches (and never pops a half-read import without its rendered pages). */
  const show = (res: ImportFull, rendered?: Page[], autoOpen = false) => {
    setCurrent((c) => {
      if (c?.id === res.id) {
        if (rendered) setPages((p) => (p.length ? p : rendered));
        return res;
      }
      if (!c && autoOpen && res.status === "ready" && rendered?.length) {
        setPages(rendered);
        return res;
      }
      return c;
    });
  };

  /** Retries a transient (non-quota) reader call once after a brief pause. */
  async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      if (/limit|quota/i.test(message(err))) throw err;
      await sleep(perMinute(err) ? 60_000 : 2000);
      return fn();
    }
  }

  /**
   * Reads a catalog the light way: what each page is (small copies), the chips found from the pixels
   * with their codes from one sheet, and the specs from the cover and details pages. Returns false when
   * the catalog has no chips this way can find (another design), to read it page by page instead.
   */
  async function scan(id: number, list: Page[], report: (p: Progress) => void = setProgress) {
    report({ step: "reading", done: 0, total: 2 });
    const thumbs = await Promise.all(list.map(async (p) => ({ mime: "image/jpeg" as const, data: await shrinkPage(p.thumb, 300, 0.6) })));
    const { layout } = await withRetry(() => api<{ layout: PageLayout[] }>(`/api/venduo/imports/${id}/layout`, { body: { thumbs } }));
    const chips = await chipsOf(list, layout);
    // A price list among the files: read it as one.
    if (!chips.length && layout.some((p) => p.role === "price_list")) return "price_list" as const;
    if (!chips.length) return false;
    // The cover and details pages, and always the first two pages unless they are colour pages:
    // catalogs put their details first, and the page reading sometimes calls them something else.
    const forSpecs = layout.filter((p) => p.role === "cover" || p.role === "specs" || p.role === "fabric_sheet" || (p.page <= 2 && p.role !== "colors" && p.role !== "limited_colors"));
    const chipPayload = chips.map(({ page, box, hex }) => ({ page, box, hex }));
    const sheet = { mime: "image/jpeg" as const, data: codeSheet(chips) };
    const encodeSpecPage = async (p: PageLayout) => ({
      mime: "image/jpeg" as const,
      data: await shrinkPage(list[p.page - 1].thumb, 1080, 0.8),
      text: list[p.page - 1].text.slice(0, 20000) || undefined,
      page: p.page,
    });

    // Fast path for single-fabric catalogs (<= 3 spec pages): send specPages + codeSheet together so
    // the server runs readSpecs and readChipCodes in parallel in one round-trip.
    if (forSpecs.length <= 3) {
      report({ step: "reading", done: 1, total: 2 });
      const specPages = await Promise.all(forSpecs.map(encodeSpecPage));
      const payloadBytes = (specPages.reduce((n, p) => n + p.data.length, sheet.data.length)) * 0.75;
      if (payloadBytes <= READ_BUDGET) {
        const res = await withRetry(() => api<ImportFull>(`/api/venduo/imports/${id}/scan`, {
          body: { layout, specPages, chips: chipPayload, codeSheet: sheet },
        }));
        show(res, list);
        return true;
      }
    }

    // Multi-fabric catalogs: 2 spec pages per request, up to 3 requests in parallel with per-batch retry.
    const batches = Array.from({ length: Math.ceil(forSpecs.length / SPEC_BATCH) }, (_, i) => forSpecs.slice(i * SPEC_BATCH, (i + 1) * SPEC_BATCH));
    const total = batches.length + 2;
    const results: unknown[][] = Array.from({ length: batches.length }, () => []);
    let nextBatch = 0;
    let doneBatches = 0;
    report({ step: "reading", done: 1, total });
    await Promise.all(Array.from({ length: Math.min(SPEC_CONCURRENCY, batches.length) }, async () => {
      for (;;) {
        const i = nextBatch++;
        if (i >= batches.length) return;
        const specPages = await Promise.all(batches[i].map(encodeSpecPage));
        const r = await withRetry(() => api<{ fabrics: unknown[] }>(`/api/venduo/imports/${id}/specs`, { body: { pages: specPages } }));
        results[i] = r.fabrics;
        doneBatches++;
        report({ step: "reading", done: doneBatches + 1, total });
      }
    }));
    const res = await withRetry(() => api<ImportFull>(`/api/venduo/imports/${id}/scan`, {
      body: { layout, specs: results.flat(), chips: chipPayload, codeSheet: sheet },
    }));
    show(res, list);
    return true;
  }

  /**
   * Reads an upload: the light way first, else the pages a few at a time from page `from + 1`. A price
   * list is read as a table, from its pages drawn larger (`larger`, when the PDF is at hand).
   */
  async function read(id: number, list: Page[], from = 0, larger?: () => Promise<Page[]>, report: (p: Progress) => void = setProgress) {
    if (from === 0) {
      try {
        const done = await scan(id, list, report);
        if (done === "price_list") { await readPrices(id, larger ? await larger() : list, report); return; }
        if (done) return;
      } catch (err) {
        // Never fall back to heavy page-by-page reading on quota, busy, or timeout errors.
        if (/limit|quota|busy|timeout|503|504/i.test(message(err))) throw err;
        // Anything else: the page-by-page reading below still has a chance.
      }
    }
    await readPages(id, list, from, report);
  }

  /** Reads a price list, two pages per request (dense tables read best at full size, a few at a time). */
  async function readPrices(id: number, list: Page[], report: (p: Progress) => void = setProgress) {
    const batches = Math.ceil(list.length / 2);
    for (let b = 0; b < batches; b++) {
      report({ step: "reading", done: b, total: batches });
      const pages = await Promise.all(list.slice(b * 2, b * 2 + 2).map(async (p, k) => ({ mime: "image/jpeg" as const, data: await shrinkPage(p.thumb, 1600, 0.85), text: p.text.slice(0, 20000) || undefined, page: b * 2 + k + 1 })));
      show(await api<ImportFull>(`/api/venduo/imports/${id}/read-prices`, { body: { pages, first: b * 2 + 1, total: list.length } }), list);
    }
  }

  /** Reads the pages a few at a time, from page `from + 1` (to carry on a reading that stopped). */
  async function readPages(id: number, list: Page[], from = 0, report: (p: Progress) => void = setProgress) {
    const batches = Math.ceil(list.length / BATCH);
    for (let b = Math.floor(from / BATCH); b < batches; b++) {
      report({ step: "reading", done: b, total: batches });
      const pagesOf = list.slice(b * BATCH, (b + 1) * BATCH);
      const body = { pages: await pagesForReading(pagesOf), first: b * BATCH + 1, total: list.length };
      const res = await api<ImportFull>(`/api/venduo/imports/${id}/read`, { body }).catch(async (err) => {
        // Google busy or slow: one more try of the same pages before stopping (never on the daily limit).
        if (/limit|quota/i.test(message(err))) throw err;
        await sleep(perMinute(err) ? 60_000 : 3000);
        return api<ImportFull>(`/api/venduo/imports/${id}/read`, { body });
      });
      // Drafts appear as the reading goes (only when this upload is open).
      show(res, list);
    }
  }

  /**
   * Files dropped or picked: PDFs uploaded before (same file, even renamed) are set aside, the rest are
   * uploaded and queued, then read. Excel sheets have their own upload.
   */
  async function addFiles(files: File[]) {
    setError(null);
    setUploadErrors([]);
    setQueueNote(null);
    const pdfs = files.filter((f) => f.type === "application/pdf" || /\.pdf$/i.test(f.name));
    const excel = files.filter((f) => /\.xlsx?$/i.test(f.name));
    const other = files.filter((f) => !pdfs.includes(f) && !excel.includes(f));
    if (excel.length) setShowExcel(true);
    if (excel.length || other.length) setError([excel.length ? t("pdf.excelSeparate") : "", other.length ? `${t("pdf.notSupported")}: ${other.map((f) => f.name).join(listSep)}` : ""].filter(Boolean).join(" · "));
    if (!pdfs.length) return;
    setProgress({ step: "checking" });
    const hashes = await Promise.all(pdfs.map(hashOf));
    let before: (UploadedBefore | null)[] = pdfs.map(() => null);
    try {
      const res = await api<{ files: { fileHash: string; before: UploadedBefore | null }[] }>("/api/venduo/imports/check", { body: { files: pdfs.map((f, i) => ({ fileName: f.name.slice(0, 200), fileBytes: f.size, fileHash: hashes[i] })) } });
      before = res.files.map((r) => r.before);
    } catch { /* checking is a help: without it, everything is uploaded */ }
    // The same file twice in one pick counts once.
    const seen = new Set<string>();
    const fresh: { file: File; hash: string }[] = [];
    const skipped: typeof dupes = [];
    pdfs.forEach((file, i) => {
      if (seen.has(hashes[i])) return;
      seen.add(hashes[i]);
      if (before[i]) skipped.push({ file, hash: hashes[i], before: before[i]! });
      else fresh.push({ file, hash: hashes[i] });
    });
    setDupes(skipped);
    await uploadAll(fresh);
  }

  /** Uploads files into the queue (2 at a time), then reads the queue. */
  async function uploadAll(files: { file: File; hash: string }[]) {
    const failed: { name: string; error: string }[] = [];
    let nextIdx = 0;
    let doneCount = 0;
    setProgress(files.length ? { step: "uploading", done: 0, total: files.length, name: files[0].file.name } : null);
    await Promise.all(Array.from({ length: Math.min(QUEUE_CONCURRENCY, files.length) }, async () => {
      for (;;) {
        const i = nextIdx++;
        if (i >= files.length) return;
        const { file, hash } = files[i];
        setProgress({ step: "uploading", done: doneCount, total: files.length, name: file.name });
        try {
          if (file.size > MAX_BYTES) throw new Error(t("pdf.tooBig"));
          const bytes = new Uint8Array(await file.arrayBuffer());
          if (new TextDecoder().decode(bytes.subarray(0, 5)) !== "%PDF-") throw new Error(t("pdf.notPdf"));
          const pageCount = await pageCountOf(bytes.slice());
          const { id } = await api<{ id: number }>(`/api/venduo/suppliers/${supplierId}/imports`, { body: { fileName: file.name, fileBytes: file.size, fileHash: hash } });
          const parts = Math.ceil(bytes.length / PART_BYTES);
          for (let k = 0; k < parts; k++) await api(`/api/venduo/imports/${id}/parts`, { body: { index: k, data: base64Of(bytes.subarray(k * PART_BYTES, (k + 1) * PART_BYTES)) } });
          await api(`/api/venduo/imports/${id}/finish`, { body: { pageCount } });
        } catch (err) {
          failed.push({ name: file.name, error: message(err) });
        } finally {
          doneCount++;
          setProgress({ step: "uploading", done: doneCount, total: files.length, name: file.name });
        }
      }
    }));
    setProgress(null);
    setUploadErrors(failed);
    await refreshList().catch(() => undefined);
    if (files.length > failed.length) await runQueue();
  }

  /**
   * Reads the uploads waiting their turn, oldest first, up to QUEUE_CONCURRENCY at a time: also those
   * whose reading stopped (page closed or daily limit). Stops at the reader's daily limit.
   */
  async function runQueue() {
    if (runningRef.current) return;
    runningRef.current = true;
    setQueueNote(null);
    const initial = await fetchList().catch(() => null);
    if (!initial) { runningRef.current = false; return; }
    setImports(initial);
    const queue = initial.filter((i) => waiting(i)).sort((a, b) => a.id - b.id);
    if (!queue.length) { runningRef.current = false; return; }
    let nextIdx = 0;
    let doneCount = 0;
    let quotaStopped = false;
    // After the reader's per-minute limit, files go one at a time and the stopped one gets one more turn.
    let oneAtATime = false;
    const secondTurn = new Set<number>();
    const active = new Set<number>();
    const syncRunning = () => setRunning([...active]);
    // Each file being read has its own line; the bar counts the files.
    const lines = new Map<number, string>();
    const showLines = () => setProgress({ step: "reading", done: doneCount, total: queue.length, lines: [...lines.values()] });

    await Promise.all(Array.from({ length: Math.min(QUEUE_CONCURRENCY, queue.length) }, async (_, worker) => {
      for (;;) {
        if (quotaStopped || (oneAtATime && worker > 0)) return;
        const next = queue[nextIdx++];
        if (!next) return;
        active.add(next.id);
        syncRunning();
        const report = (p: Progress) => { lines.set(next.id, describe({ ...p, name: next.fileName })); showLines(); };
        try {
          const imp = await api<ImportFull>(`/api/venduo/imports/${next.id}`);
          if (!imp.pdfUrl) continue;
          const res = await fetch(imp.pdfUrl);
          if (!res.ok) throw new Error(t("pdf.pdfMissing"));
          const bytes = new Uint8Array(await res.arrayBuffer());
          const { pages: rendered } = await renderPdf(bytes.slice(), (done, total) => report({ step: "rendering", done, total }));
          // A reading stopped half way (page closed or daily limit) carries on from where it stopped.
          const from = (imp.status === "reading" || atLimit(imp)) && imp.pagesRead > 0 && imp.pagesRead < rendered.length ? imp.pagesRead : 0;
          await read(imp.id, rendered, from, async () => (await renderPdf(bytes.slice(), () => undefined, 1600)).pages, report);
        } catch (err) {
          if (/limit|quota/i.test(message(err))) { quotaStopped = true; setQueueNote(t("pdf.queueLimit")); return; }
          if (perMinute(err) && !secondTurn.has(next.id)) {
            // Too many requests this minute: slow down, and read this file again at the end.
            oneAtATime = true;
            secondTurn.add(next.id);
            queue.push(next);
            doneCount--;
            lines.set(next.id, `${next.fileName} · ${t("pdf.row.waiting")}`);
            showLines();
            await sleep(60_000);
          }
          // Anything else is kept on the upload (shown as stopped); the queue goes on with the next one.
        } finally {
          active.delete(next.id);
          lines.delete(next.id);
          doneCount++;
          syncRunning();
          showLines();
          await refreshList().catch(() => undefined);
        }
      }
    }));
    setProgress(null);
    setRunning([]);
    runningRef.current = false;
    await refreshList().catch(() => undefined);
  }

  /** Opens an earlier upload: its drafts, and its pages rendered again from the kept PDF. */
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

  /** One line of progress: the file, the step, and how far it is. */
  function describe(p: Progress) {
    return (p.name ? `${p.name} · ` : "") + (
      p.step === "checking" ? t("pdf.checking")
        : p.step === "rendering" ? `${t("pdf.rendering")} ${p.done ?? 0}/${p.total ?? "…"}`
          : p.step === "uploading" ? `${t("pdf.uploading")} ${Math.min((p.done ?? 0) + 1, p.total ?? 1)}/${p.total}`
            : p.step === "reading" ? (p.total ? `${t("pdf.reading")} ${p.done}/${p.total}` : t("pdf.reading")) : t("pdf.opening"));
  }
  // The queue shows one line per file being read, then how many files are done.
  const progressText = progress && (progress.lines
    ? [...progress.lines, `${t("pdf.queueFiles")} ${progress.done}/${progress.total}`].join(" — ")
    : describe(progress));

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
          refreshList().catch(() => undefined);
        }}
      />
    );
  }

  const uploading = progress?.step === "uploading" || progress?.step === "checking";
  const dropDisabled = !enabled || uploading;
  const defaultsCount = [defaults.availability, defaults.moq, defaults.repeatSupply, defaults.leadDaysMin, defaults.leadDaysMax].filter((x) => x !== null && x !== undefined).length;
  const pendingReview = current ? current.drafts.filter((d) => d.status === "draft" && !d.draft.updatesFabricId) : [];
  const counts = Object.fromEntries((["review", "reading", "waiting", "stopped", "done"] as const).map((k) => [k, imports.filter((i) => stateOf(i, running) === k).length])) as Record<Exclude<ListFilter, "all">, number>;
  const shown = imports.filter((i) => listFilter === "all" || stateOf(i, running) === listFilter);
  const date = (iso: string | Date) => new Date(iso).toLocaleDateString(lang === "ar" ? "ar-EG" : "en-GB");
  const lineOf = (imp: ImportRow) => {
    const state = stateOf(imp, running);
    if (state === "reading") return t("pdf.row.reading");
    if (state === "waiting") return t(atLimit(imp) ? "pdf.row.limit" : "pdf.row.waiting");
    if (state === "stopped") return imp.status === "uploading" ? t("pdf.row.uploadUnfinished") : imp.status === "reading" ? t("pdf.row.readingStopped") : `${t("pdf.failed")}: ${imp.error ?? ""}`;
    const parts = [
      imp.kind === "price_list" && !imp.priceListApplied ? t("pdf.row.priceList") : "",
      imp.pendingDrafts ? t("pdf.row.review").replace("{n}", String(imp.pendingDrafts)) : "",
      imp.existingDrafts ? t("pdf.row.existing").replace("{n}", String(imp.existingDrafts)) : "",
      imp.savedDrafts ? t("pdf.savedCount").replace("{n}", String(imp.savedDrafts)) : "",
    ].filter(Boolean);
    return parts.length ? parts.join(" · ") : t("pdf.none");
  };

  return (
    <div className="stack-lg">
      <div className="between">
        <span className="muted small">{t("pdf.dropHint")}</span>
        <span className="row">
          <button type="button" className="btn ghost small" aria-expanded={showExcel} onClick={() => setShowExcel((x) => !x)}>{t("pdf.excelLink")}</button>
          <button type="button" className="btn ghost small" aria-expanded={showDefaults} onClick={() => setShowDefaults((x) => !x)}>
            {t("pdf.defaults")}{defaultsCount > 0 && <span className="pill progress" style={{ marginInlineStart: 6 }}>{t("pdf.defaultsActive").replace("{n}", String(defaultsCount))}</span>}
          </button>
        </span>
      </div>

      {showDefaults && (
        <section className="panel section">
          <span className="muted small">{t("pdf.defaultsHint")}</span>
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
        </section>
      )}

      {showExcel && <section className="panel section"><ImportPanel supplierId={supplierId} embedded /></section>}

      <section className="panel section stack">
        {!enabled && <div className="error-text" role="alert">{t("pdf.notSetUp")}</div>}
        <div
          className={`upload-dropzone${dragging ? " dragging" : ""}${dropDisabled ? " disabled" : ""}`}
          onDragOver={(e) => { e.preventDefault(); if (!dropDisabled) setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => { e.preventDefault(); setDragging(false); if (!dropDisabled) addFiles([...(e.dataTransfer.files ?? [])]); }}
          onClick={() => { if (!dropDisabled) fileInputRef.current?.click(); }}
          role="button"
          tabIndex={dropDisabled ? -1 : 0}
          onKeyDown={(e) => { if (!dropDisabled && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); fileInputRef.current?.click(); } }}
        >
          <input
            ref={fileInputRef}
            id="pdf-file"
            type="file"
            accept="application/pdf,.pdf,.xlsx,.xls"
            multiple
            hidden
            disabled={dropDisabled}
            onChange={(e) => { const fs = [...(e.target.files ?? [])]; e.target.value = ""; if (fs.length) addFiles(fs); }}
          />
          <span className="upload-dropzone-icon" aria-hidden="true">📄</span>
          <strong className="upload-dropzone-title">{dragging ? t("pdf.drop.release") : t("pdf.dropTitle")}</strong>
          <span className="muted small">{t("pdf.dropSub")}</span>
        </div>

        {progress && (
          <div className="pdf-progress upload-status" role="status">
            <span className="ltr">{progressText}</span>
            {progress.total ? <progress max={progress.total} value={progress.done ?? 0} /> : <progress />}
          </div>
        )}
        {error && <div className="error-text" role="alert">{error}</div>}
        {justSaved && open === null && <div className="pdf-notice" role="status">✓ {t("pdf.savedLast").replace("{name}", justSaved)}</div>}

        {dupes.length > 0 && (
          <div className="notice stack" role="status">
            <b>{t("pdf.dupesTitle").replace("{n}", String(dupes.length))}</b>
            <ul className="small" style={{ margin: 0 }}>
              {dupes.map((d) => (
                <li key={d.hash}>
                  <span className="ltr">{d.file.name}</span> · {t("pdf.dupeLine").replace("{date}", date(d.before.createdAt)).replace("{supplier}", lang === "ar" ? d.before.supplierAr : d.before.supplierEn)}
                </li>
              ))}
            </ul>
            <span className="row">
              <button type="button" className="btn small" disabled={uploading} onClick={() => { const again = dupes.map(({ file, hash }) => ({ file, hash })); setDupes([]); uploadAll(again); }}>{t("pdf.uploadAnyway")}</button>
              <button type="button" className="btn ghost small" onClick={() => setDupes([])}>{t("pdf.dismiss")}</button>
            </span>
          </div>
        )}
        {uploadErrors.length > 0 && (
          <ul className="error-text small" role="alert" style={{ margin: 0 }}>
            {uploadErrors.map((u) => <li key={u.name}><span className="ltr">{u.name}</span>: {u.error}</li>)}
          </ul>
        )}
        {queueNote && <div className="notice" role="status">{queueNote}</div>}
        {!running.length && !progress && counts.waiting > 0 && enabled && (
          <div><button type="button" className="btn primary small" onClick={() => runQueue()}>{t("pdf.carryOnQueue").replace("{n}", String(counts.waiting))}</button></div>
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
                {current.pdfUrl && pages.length > 0 && !progress && !running.length && current.status !== "ready" && current.pagesRead > 0 && current.pagesRead < pages.length && (
                  <button type="button" className="btn primary small" onClick={() => readAgain(current.pagesRead)}>{t("pdf.carryOn", { page: String(current.pagesRead + 1) })}</button>
                )}
                {current.pdfUrl && pages.length > 0 && !progress && !running.length && <button type="button" className="btn ghost small" onClick={() => readAgain(0)}>{t("pdf.readAgain")}</button>}
                <button type="button" className="btn ghost small" onClick={() => { setCurrent(null); setPages([]); }}>{t("pdf.close")}</button>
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
                        {d.status === "draft" && !d.draft.updatesFabricId && d.draft.missing.length > 0 && <div className="muted small">{t("pdf.missing")}: {d.draft.missing.map((m) => t(`missing.${m}` as never)).join(listSep)}</div>}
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
            <div className="row" role="group" aria-label={t("pdf.filter")} style={{ flexWrap: "wrap" }}>
              {(["review", "reading", "waiting", "stopped", "done", "all"] as const).filter((f) => f === "all" || f === "review" || counts[f] > 0).map((f) => (
                <button key={f} type="button" className={`btn small${listFilter === f ? " primary" : " ghost"}`} aria-pressed={listFilter === f} onClick={() => setListFilter(f)}>
                  {t(`pdf.state.${f}`)} ({f === "all" ? imports.length : counts[f]})
                </button>
              ))}
            </div>
            {shown.length === 0 ? (
              <p className="muted small">{t("pdf.emptyFilter")}</p>
            ) : (
              <div className="stack" style={{ marginTop: 12 }}>
                {shown.map((imp) => {
                  const state = stateOf(imp, running);
                  return (
                    <div key={imp.id} className={`draft-card import-row${current?.id === imp.id ? " active" : ""}`}>
                      <div className="row">
                        <span aria-hidden="true">{STATE_ICON[state]}</span>
                        <div>
                          <b className="ltr">{imp.fileName}</b>
                          {imp.kind === "price_list" && <span className="pill progress" style={{ marginInlineStart: 6 }}>{t("pdf.kind.price_list")}</span>}
                          <div className={state === "stopped" ? "error-text small" : "muted small"}>{date(imp.createdAt)} · {lineOf(imp)}</div>
                        </div>
                      </div>
                      {(state === "review" || state === "done" || state === "stopped") && (
                        <button type="button" className={`btn small${state === "review" ? " primary" : ""}`} disabled={!!progress && !running.length} onClick={() => openImport(imp.id)}>{t(state === "review" ? "pdf.review" : "pdf.open")}</button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}

type ListFilter = "review" | "reading" | "waiting" | "stopped" | "done" | "all";
const STATE_ICON: Record<Exclude<ListFilter, "all">, string> = { review: "📝", reading: "⏳", waiting: "🕒", stopped: "⚠️", done: "✓" };

/** Stopped by the reader's daily limit: picked up again by the next run of the queue. */
const atLimit = (i: ImportRow) => !!i.queued && i.status === "failed" && /limit|quota/i.test(i.error ?? "");
/**
 * Waiting to be read: queued, a queued reading stopped half way (the page was closed), or one stopped at
 * the daily limit. Uploads from before the queue are never picked up again on their own.
 */
const waiting = (i: ImportRow) => i.status === "queued" || (!!i.queued && i.status === "reading") || atLimit(i);

/** Where an upload stands, for the list. `running` holds the uploads being read now. */
function stateOf(i: ImportRow, running: number[]): Exclude<ListFilter, "all"> {
  if (running.includes(i.id)) return "reading";
  if (waiting(i)) return "waiting";
  if (i.status === "failed" || i.status === "uploading" || i.status === "reading") return "stopped";
  if ((i.pendingDrafts ?? 0) > 0 || (i.kind === "price_list" && !i.priceListApplied)) return "review";
  return "done";
}

/** SHA-256 of a file, in hex: the same catalog uploaded again is noticed even when renamed. */
async function hashOf(file: File) {
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** A PDF's number of pages, without drawing them. */
async function pageCountOf(data: Uint8Array) {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
  const pdf = await pdfjs.getDocument({ data }).promise;
  const n = pdf.numPages;
  await pdf.destroy();
  return n;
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

  /**
   * Adds a whole catalog page as a photo of the fabric (when the reader didn't cut out the one needed,
   * like the back), ticked to keep; it can then be split or used for the colours.
   */
  function addPagePhoto(n: number) {
    const page = pages[n - 1];
    if (!page) return;
    const next = [...cropsRef.current, { url: page.thumb, kind: "detail" as const, page: n, whole: false }];
    cropsRef.current = next;
    setCrops(next);
    setPicked((p) => [...p, true]);
    setShowPhotoOpts(true);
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
            {bigPage !== null && pages[bigPage - 1] && (
              <>
                <div><button type="button" className="btn small" onClick={() => addPagePhoto(bigPage)}>{t("pdf.pageAsPhoto")}</button></div>
                <img className="pdf-page-big" src={pages[bigPage - 1].thumb} alt={`${t("pdf.page")} ${bigPage}`} />
              </>
            )}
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
              {t(showPhotoOpts ? "pdf.hideAdvanced" : "pdf.splitOptions")}
            </button>
          </div>
          {!sources.length && <p className="error-text small">{t("pdf.noTexture")}</p>}
          <div className="pdf-crops">
            {crops.map((c, i) => (
              <div key={i} className={`pdf-crop${picked[i] ? " on" : ""}${sources.includes(i) ? " source" : ""}`}>
                <img src={c.url} alt="" />
                {sources.includes(i) && <span className="pill progress small">{t("pdf.colourSource")}</span>}
                <select className="select small" aria-label={t("pdf.photoKind")} value={c.kind} onChange={(e) => setCrops((all) => all.map((x, j) => (j === i ? { ...x, kind: e.target.value as Crop["kind"] } : x)))}>
                  {(["swatch", "detail", "model"] as const).map((k) => <option key={k} value={k}>{t(`pdf.kind.${k}`)}</option>)}
                </select>
                <label className="check small">
                  <input type="checkbox" checked={!!picked[i]} onChange={() => {
                    // A photo left out isn't one to make the colours from either.
                    if (picked[i] && sources.includes(i)) toggleSource(i);
                    setPicked(picked.map((v, j) => (j === i ? !v : v)));
                  }} />
                  {t("pdf.keepPhoto")}
                </label>
                <label className="check small">
                  <input type="checkbox" checked={sources.includes(i)} disabled={colours.some((x) => x.busy)} onChange={() => toggleSource(i)} />
                  {t("pdf.useForPreviews")}
                </label>
                {showPhotoOpts && c.kind !== "model" && <button type="button" className="link small" disabled={colours.some((x) => x.busy)} onClick={() => splitPhoto(i)}>{t("pdf.splitPhoto")}</button>}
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
