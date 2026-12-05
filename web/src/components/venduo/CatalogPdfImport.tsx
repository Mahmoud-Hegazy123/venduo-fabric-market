"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, ApiError } from "@/lib/api-client";
import type { FabricInput } from "@/lib/catalog-input";
import type { Draft, Swatch } from "@/lib/fabric-inference";
import { loc } from "@/lib/i18n";
import type { FormLists } from "@/server/services/catalog";
import { useI18n } from "../I18nProvider";
import { FabricForm } from "./FabricForm";

/*
 * Supplier PDF catalogs: upload (the original is kept), read into drafts, review each draft with its
 * pages, photos, colour chips and colour previews, then confirm. Nothing becomes a fabric before that.
 */

const MAX_BYTES = 50 * 1024 * 1024;
const PART_BYTES = 2_900_000;
const MAX_PAGES = 30;
/** What the page images sent to the reader may weigh in all, under the host's 4.5 MB request limit. */
const READ_BUDGET = 3_600_000;

type Page = { thumb: string; text: string };
type ImportDraft = Draft & { updatesFabricId: number | null };
type DraftRow = { id: number; status: "draft" | "saved" | "removed"; fabricId: number | null; draft: ImportDraft };
type ImportRow = { id: number; fileName: string; status: "uploading" | "reading" | "ready" | "failed"; pageCount: number | null; error: string | null; createdAt: string };
type ImportFull = ImportRow & { pdfUrl: string | null; drafts: DraftRow[] };
type Progress = { step: "checking" | "uploading" | "rendering" | "reading" | "loading"; done?: number; total?: number };

const b64 = (dataUrl: string) => dataUrl.slice(dataUrl.indexOf(",") + 1);
const message = (err: unknown) => (err instanceof ApiError ? err.message : String(err instanceof Error ? err.message : err));

function base64Of(bytes: Uint8Array) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** The pages as JPEGs with their own text (empty when it is only in images), rendered in the browser. */
async function renderPdf(data: Uint8Array, onPage: (done: number, total: number) => void) {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
  const pdf = await pdfjs.getDocument({ data }).promise;
  const total = Math.min(pdf.numPages, MAX_PAGES);
  const pages: Page[] = [];
  for (let i = 1; i <= total; i++) {
    const page = await pdf.getPage(i);
    const base = page.getViewport({ scale: 1 });
    // About 1400 px on the long side: enough to read small print and cut out photos and chips.
    const viewport = page.getViewport({ scale: Math.min(3, 1400 / Math.max(base.width, base.height)) });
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

type Crop = { url: string; kind: "swatch" | "model" | "detail"; page: number };
/** One supplier colour in the review. */
type ColourRow = Swatch & {
  chip: string | null;
  kept: boolean;
  /** Picked by hand instead of read from the chip. */
  manualHex: string | null;
  preview: { url: string; hex: string; flags: string[] } | null;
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

  const refreshList = async () => setImports((await api<{ imports: ImportRow[] }>(`/api/venduo/suppliers/${supplierId}/imports`)).imports);
  const reload = async (id: number) => setCurrent(await api<ImportFull>(`/api/venduo/imports/${id}`));

  async function read(id: number, list: Page[]) {
    setProgress({ step: "reading" });
    const res = await api<ImportFull>(`/api/venduo/imports/${id}/read`, { body: { pages: await pagesForReading(list) } });
    setCurrent(res);
  }

  async function upload(file: File) {
    setError(null);
    setCurrent(null);
    setOpen(null);
    if (file.type !== "application/pdf" && !/\.pdf$/i.test(file.name)) return setError(t("pdf.notPdf"));
    if (file.size > MAX_BYTES) return setError(t("pdf.tooBig"));
    setProgress({ step: "checking" });
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (new TextDecoder().decode(bytes.subarray(0, 5)) !== "%PDF-") { setProgress(null); return setError(t("pdf.notPdf")); }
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
      setError(message(err));
      if (id) await reload(id).catch(() => undefined);
    }
    setProgress(null);
    refreshList().catch(() => undefined);
  }

  /** Opens an earlier import: its drafts, and its pages rendered again from the kept PDF. */
  async function openImport(id: number) {
    setError(null);
    setOpen(null);
    setProgress({ step: "loading" });
    try {
      const imp = await api<ImportFull>(`/api/venduo/imports/${id}`);
      setCurrent(imp);
      setPages([]);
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

  async function readAgain() {
    if (!current) return;
    setError(null);
    try {
      await read(current.id, pages);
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
          : progress.step === "reading" ? t("pdf.reading") : t("pdf.opening")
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
        onClose={() => setOpen(null)}
        onRemove={() => setRemoved(row, true)}
        onSaved={async () => { await reload(current.id); setOpen(null); }}
      />
    );
  }

  return (
    <section className="panel section">
      <h2>{t("pdf.title")}</h2>
      <p className="muted">{t("pdf.intro")}</p>
      {!enabled && <div className="error-text" role="alert">{t("pdf.notSetUp")}</div>}
      <div className="field">
        <label htmlFor="pdf-file">{t("pdf.file")}</label>
        <input id="pdf-file" type="file" accept="application/pdf,.pdf" disabled={!enabled || !!progress} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) upload(f); }} />
        <span className="muted small">{t("pdf.fileHint")}</span>
      </div>
      {progress && (
        <div className="pdf-progress" role="status">
          <span>{progressText}</span>
          {progress.total ? <progress max={progress.total} value={progress.done ?? 0} /> : <progress />}
        </div>
      )}
      {error && <div className="error-text" role="alert">{error}</div>}

      {current && (
        <div className="stack" style={{ borderTop: "1px solid var(--line, #e5e5e5)", paddingTop: 12 }}>
          <div className="between">
            <b className="ltr">{current.fileName}</b>
            <span className="row">
              {current.pdfUrl && <a className="btn small" href={current.pdfUrl} target="_blank" rel="noreferrer">{t("pdf.original")}</a>}
              {current.pdfUrl && pages.length > 0 && !progress && <button type="button" className="btn small" onClick={readAgain}>{t("pdf.readAgain")}</button>}
            </span>
          </div>
          {(current.pageCount ?? 0) > MAX_PAGES && <span className="muted small">{t("pdf.firstPages")}</span>}
          {current.status === "failed" && <span className="error-text">{t("pdf.failed")}: {current.error}</span>}
          {pages.length > 0 && <div className="pdf-pages">{pages.map((p, k) => <img key={k} src={p.thumb} alt={`${t("pdf.page")} ${k + 1}`} />)}</div>}
          {current.status === "ready" && !current.drafts.length && <span className="muted">{t("pdf.none")}</span>}
          {current.drafts.map((d) => {
            const type = lists.fabricTypes.find((x) => x.key === d.draft.input.fabricTypeKey);
            return (
              <div key={d.id} className={`draft-card${d.status === "removed" ? " removed" : ""}`}>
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

      {imports.length > 0 && (
        <div className="stack" style={{ borderTop: "1px solid var(--line, #e5e5e5)", paddingTop: 12 }}>
          <h3>{t("pdf.earlier")}</h3>
          {imports.map((imp) => (
            <div key={imp.id} className="draft-card">
              <span>
                <b className="ltr">{imp.fileName}</b>{" "}
                <span className="muted small">{new Date(imp.createdAt).toLocaleDateString(lang === "ar" ? "ar-EG" : "en-GB")} · {t(`pdf.status.${imp.status}`)}</span>
              </span>
              <button type="button" className="btn small" disabled={!!progress} onClick={() => openImport(imp.id)}>{t("pdf.open")}</button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

/** One draft: its pages, catalog photos, colours with previews, and the form that confirms it. */
function DraftReview({ importId, supplierId, row, pages, lists, onClose, onRemove, onSaved }: {
  importId: number;
  supplierId: number;
  row: DraftRow;
  pages: Page[];
  lists: FormLists;
  onClose: () => void;
  onRemove: () => void;
  onSaved: () => Promise<void>;
}) {
  const { t, lang } = useI18n();
  const draft = row.draft;
  const shown = (draft.pages?.length ? draft.pages : pages.map((_, i) => i + 1)).filter((n) => pages[n - 1]);
  const [bigPage, setBigPage] = useState<number | null>(null);
  const [crops, setCrops] = useState<Crop[]>([]);
  const [picked, setPicked] = useState<boolean[]>([]);
  const [source, setSource] = useState<number | null>(null);
  const [colours, setColours] = useState<ColourRow[]>([]);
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
        try { out.push({ url: await crop(page.thumb, p.box), kind: p.kind, page: p.page }); } catch { /* a box that makes no sense is skipped */ }
      }
      const rows: ColourRow[] = [];
      for (const s of draft.swatches ?? []) {
        let chip: string | null = null;
        if (s.page && s.box && pages[s.page - 1]) chip = await crop(pages[s.page - 1].thumb, s.box, 8).catch(() => null);
        rows.push({ ...s, chip, kept: !!s.colorKey, manualHex: null, preview: null, usePreview: false, busy: false, error: null });
      }
      if (!live) return;
      setCrops(out);
      setPicked(out.map(() => true));
      // Previews are made from a close-up of the fabric: a swatch or detail photo, not a model.
      const texture = out.findIndex((c) => c.kind === "swatch");
      setSource(texture >= 0 ? texture : out.findIndex((c) => c.kind === "detail") >= 0 ? out.findIndex((c) => c.kind === "detail") : out.length ? 0 : null);
      setColours(rows);
    })();
    return () => { live = false; };
    // Once per draft.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const update = (i: number, change: Partial<ColourRow>) => setColours((all) => all.map((c, j) => (j === i ? { ...c, ...change } : c)));

  async function generate(i: number) {
    const c = colours[i];
    if (source === null || !crops[source]) return update(i, { error: t("pdf.noTexture") });
    if (!c.manualHex && !c.chip && !c.hex) return update(i, { error: t("pdf.noTarget") });
    update(i, { busy: true, error: null });
    try {
      const body = c.manualHex ? { source: b64(crops[source].url), hex: c.manualHex } : c.chip ? { source: b64(crops[source].url), swatch: b64(c.chip) } : { source: b64(crops[source].url), hex: c.hex };
      const res = await api<{ data: string; hex: string; flags: string[] }>("/api/venduo/recolor", { body });
      // A colour picked by hand is a person's choice, not a reading to double-check.
      const flags = c.manualHex ? res.flags.filter((f) => f !== "noSwatch") : res.flags;
      update(i, { busy: false, preview: { url: `data:image/jpeg;base64,${res.data}`, hex: res.hex, flags }, usePreview: flags.length === 0 });
    } catch (err) {
      update(i, { busy: false, error: message(err) });
    }
  }
  async function generateAll() {
    for (const [i, c] of colours.entries()) if (c.kept && c.colorKey) await generate(i);
  }

  // The colours saved come from the table: each kept supplier colour gives our colour and its code.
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
    return { ...body, colorKeys: [...fromTable, ...manual], colorCodes: codes, limitedColors: [...limited, ...body.limitedColors.filter((k) => manual.includes(k))] };
  };

  async function savePhotos(fabricId: number) {
    type Img = { data: string; mime: "image/jpeg"; kind: string; colorKey?: string | null; source?: "catalog"; meta: Record<string, unknown> };
    const images: Img[] = [];
    const chosen = crops.map((c, i) => ({ c, i })).filter(({ i }) => picked[i]).sort((a, b) => (a.c.kind === "swatch" ? -1 : 0) - (b.c.kind === "swatch" ? -1 : 0));
    for (const { c } of chosen) images.push({ data: b64(c.url), mime: "image/jpeg", kind: c.kind, source: "catalog", meta: { importId, page: c.page } });
    for (const c of colours.filter((x) => x.kept && x.colorKey)) {
      if (c.chip) images.push({ data: b64(c.chip), mime: "image/jpeg", kind: "chip", colorKey: c.colorKey, source: "catalog", meta: { importId, page: c.page, supplierCode: c.code } });
      if (c.preview && c.usePreview) {
        images.push({
          data: b64(c.preview.url), mime: "image/jpeg", kind: "preview", colorKey: c.colorKey,
          meta: { importId, supplierCode: c.code, targetHex: c.preview.hex, fromPage: source !== null ? crops[source]?.page : null, method: "lab-recolor", flags: c.preview.flags, approximate: true },
        });
      }
    }
    // A few at a time, to stay under the request size limit.
    for (let i = 0; i < images.length; i += 5) {
      setSaving(`${t("pdf.savingPhotos")} ${Math.min(i + 5, images.length)}/${images.length}`);
      await api(`/api/venduo/fabrics/${fabricId}/media`, { body: { images: images.slice(i, i + 5) } });
    }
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

  return (
    <div className="stack-lg">
      <div className="between">
        <h2>{draft.input.nameAr || draft.input.nameEn}</h2>
        <span className="row">
          <button type="button" className="btn ghost" onClick={onRemove}>{t("pdf.remove")}</button>
          <button type="button" className="btn" onClick={onClose}>{t("pdf.close")}</button>
        </span>
      </div>

      <section className="panel section">
        <h2>{t("pdf.pages")}</h2>
        <div className="pdf-pages">
          {shown.map((n) => (
            <button key={n} type="button" className="pdf-page-btn" aria-pressed={bigPage === n} onClick={() => setBigPage(bigPage === n ? null : n)}>
              <img src={pages[n - 1].thumb} alt={`${t("pdf.page")} ${n}`} />
            </button>
          ))}
        </div>
        {bigPage !== null && pages[bigPage - 1] && <img className="pdf-page-big" src={pages[bigPage - 1].thumb} alt={`${t("pdf.page")} ${bigPage}`} />}
      </section>

      {crops.length > 0 && (
        <section className="panel section">
          <h2>{t("pdf.photos")}</h2>
          <p className="muted small">{t("pdf.photosHint")}</p>
          <div className="pdf-crops">
            {crops.map((c, i) => (
              <div key={i} className={`pdf-crop${picked[i] ? " on" : ""}`}>
                <label className="check"><input type="checkbox" checked={!!picked[i]} onChange={() => setPicked(picked.map((v, j) => (j === i ? !v : v)))} />{t(`pdf.kind.${c.kind}`)}</label>
                <img src={c.url} alt="" />
                <label className="check small"><input type="radio" name="texture" checked={source === i} onChange={() => setSource(i)} />{t("pdf.useForPreviews")}</label>
              </div>
            ))}
          </div>
        </section>
      )}

      {colours.length > 0 && (
        <section className="panel section">
          <div className="between">
            <h2>{t("pdf.colours")}</h2>
            <button type="button" className="btn small" disabled={source === null || colours.some((c) => c.busy)} onClick={generateAll}>{t("pdf.generateAll")}</button>
          </div>
          <p className="muted small">{t("pdf.coloursHint")}</p>
          {source === null && <p className="error-text small">{t("pdf.noTexture")}</p>}
          <div className="colour-table">
            {colours.map((c, i) => (
              <div key={i} className={`colour-row${c.kept ? "" : " removed"}`}>
                <div className="colour-chip">
                  {c.chip ? <img src={c.chip} alt={`${t("pdf.chip")} ${c.code ?? ""}`} /> : <span className="colour-hex" style={{ background: c.hex ?? "transparent" }} title={t("pdf.noChip")} />}
                  <span className="small"><b className="ltr">{c.code ?? "—"}</b>{c.name ? ` · ${c.name}` : ""}{c.limited ? ` · ${t("pdf.limited")}` : ""}</span>
                </div>
                <div className="field">
                  <label htmlFor={`col-${i}`} className="small">{t("pdf.ourColour")}</label>
                  <select id={`col-${i}`} className="select" value={c.colorKey ?? ""} disabled={!c.kept} onChange={(e) => update(i, { colorKey: e.target.value || null, preview: null, usePreview: false })}>
                    <option value="">—</option>
                    {lists.colors.map((x) => <option key={x.key} value={x.key}>{loc(lang, x, "name")}</option>)}
                  </select>
                  <label className="small check">
                    <input type="checkbox" checked={!!c.manualHex} disabled={!c.kept} onChange={(e) => update(i, { manualHex: e.target.checked ? c.preview?.hex ?? c.hex ?? "#808080" : null, preview: null, usePreview: false })} />
                    {t("pdf.pickByHand")}
                  </label>
                  {c.manualHex && <input type="color" aria-label={t("pdf.pickByHand")} value={c.manualHex} onChange={(e) => update(i, { manualHex: e.target.value, preview: null, usePreview: false })} />}
                </div>
                <div className="colour-preview">
                  {c.preview ? <img src={c.preview.url} alt={`${t("pdf.preview")} ${colourName(c.colorKey)}`} /> : <span className="muted small">{c.busy ? t("pdf.generating") : t("pdf.noPreview")}</span>}
                  {c.preview && c.preview.flags.length > 0 && (
                    <ul className="flags small">{c.preview.flags.map((f) => <li key={f}>{t(`recolor.${f}` as never)}</li>)}</ul>
                  )}
                  {c.error && <span className="error-text small">{c.error}</span>}
                </div>
                <div className="stack">
                  <button type="button" className="btn small" disabled={!c.kept || !c.colorKey || c.busy || source === null} onClick={() => generate(i)}>{t(c.preview ? "pdf.regenerate" : "pdf.generate")}</button>
                  {c.preview && (
                    <label className="check small"><input type="checkbox" checked={c.usePreview} onChange={(e) => update(i, { usePreview: e.target.checked })} />{t(c.preview.flags.length ? "pdf.usePreviewChecked" : "pdf.usePreview")}</label>
                  )}
                  <button type="button" className="btn ghost small" onClick={() => update(i, { kept: !c.kept, usePreview: false })}>{t(c.kept ? "pdf.removeColour" : "pdf.restore")}</button>
                </div>
              </div>
            ))}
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
        notes={{ missing: draft.missing, warnings: draft.warnings, typeCandidates: draft.typeCandidates, uses: draft.uses }}
        prepare={prepare}
        onCancel={onClose}
        onSaved={finish}
      />}
    </div>
  );
}
