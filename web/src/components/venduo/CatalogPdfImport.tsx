"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, ApiError } from "@/lib/api-client";
import type { Draft } from "@/lib/fabric-inference";
import { loc } from "@/lib/i18n";
import type { FormLists } from "@/server/services/catalog";
import { useI18n } from "../I18nProvider";
import { FabricForm } from "./FabricForm";

type Page = { mime: "image/jpeg"; data: string; thumb: string };
type FileState = {
  name: string;
  status: "rendering" | "reading" | "done" | "failed";
  pages: Page[];
  error?: string;
  drafts: (Draft & { updatesFabricId: number | null; savedId?: number })[];
};

/** Pages of a PDF as JPEGs, rendered in the browser so large catalogs stay small to upload. */
async function renderPdf(file: File): Promise<Page[]> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const pages: Page[] = [];
  for (let i = 1; i <= Math.min(pdf.numPages, 30); i++) {
    const page = await pdf.getPage(i);
    const base = page.getViewport({ scale: 1 });
    // About 1400 px on the long side: enough to read small print and sample colours.
    const scale = Math.min(3, 1400 / Math.max(base.width, base.height));
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    await page.render({ canvasContext: canvas.getContext("2d")!, viewport }).promise;
    const url = canvas.toDataURL("image/jpeg", 0.8);
    pages.push({ mime: "image/jpeg", data: url.slice(url.indexOf(",") + 1), thumb: url });
  }
  return pages;
}

type Crop = { url: string; data: string; kind: "swatch" | "model" | "detail" };

/** Cuts a photo out of a rendered page: box is [top, left, bottom, right] in thousandths of the page. */
async function crop(pageUrl: string, box: number[]): Promise<Crop["url"]> {
  const img = new Image();
  img.src = pageUrl;
  await img.decode();
  const [top, left, bottom, right] = box.map((v) => Math.min(1000, Math.max(0, v)) / 1000);
  const sx = left * img.width, sy = top * img.height;
  const sw = (right - left) * img.width, sh = (bottom - top) * img.height;
  if (sw < 40 || sh < 40) throw new Error("too small");
  const scale = Math.min(1, 1200 / Math.max(sw, sh));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(sw * scale);
  canvas.height = Math.round(sh * scale);
  canvas.getContext("2d")!.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.85);
}

/** The catalog photos of one draft, cut out and picked (all picked to start with). */
function DraftPhotos({ pages, photos, picked, setPicked, onReady }: {
  pages: Page[];
  photos: Draft["photos"];
  picked: boolean[];
  setPicked: (p: boolean[]) => void;
  onReady: (crops: Crop[]) => void;
}) {
  const { t } = useI18n();
  const [crops, setCrops] = useState<Crop[]>([]);
  useEffect(() => {
    let live = true;
    (async () => {
      const out: Crop[] = [];
      for (const p of photos) {
        const page = pages[p.page - 1];
        if (!page) continue;
        try {
          const url = await crop(page.thumb, p.box);
          out.push({ url, data: url.slice(url.indexOf(",") + 1), kind: p.kind });
        } catch { /* a box that doesn't make sense is skipped */ }
      }
      if (live) { setCrops(out); onReady(out); setPicked(out.map(() => true)); }
    })();
    return () => { live = false; };
    // Run once per draft.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (!crops.length) return null;
  return (
    <section className="panel section">
      <h2>{t("pdf.photos")}</h2>
      <p className="muted small">{t("pdf.photosHint")}</p>
      <div className="pdf-crops">
        {crops.map((c, i) => (
          <label key={i} className={`pdf-crop${picked[i] ? " on" : ""}`}>
            <input type="checkbox" checked={!!picked[i]} onChange={() => setPicked(picked.map((v, j) => (j === i ? !v : v)))} />
            <img src={c.url} alt="" />
            <span className="muted small">{t(`pdf.kind.${c.kind}`)}</span>
          </label>
        ))}
      </div>
    </section>
  );
}

/** Upload supplier PDF catalogs: each is read, missing details are worked out, and every fabric is reviewed before saving. */
export function CatalogPdfImport({ supplierId, lists, enabled }: { supplierId: number; lists: FormLists; enabled: boolean }) {
  const { t, lang } = useI18n();
  const [files, setFiles] = useState<FileState[]>([]);
  const [open, setOpen] = useState<{ file: number; draft: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [crops, setCrops] = useState<Crop[]>([]);
  const [picked, setPicked] = useState<boolean[]>([]);
  const [photoError, setPhotoError] = useState<string | null>(null);

  const update = (i: number, change: Partial<FileState>) => setFiles((all) => all.map((f, j) => (j === i ? { ...f, ...change } : f)));

  async function read(list: FileList) {
    setBusy(true);
    const start = files.length;
    const added = [...list].map((f): FileState => ({ name: f.name, status: "rendering", pages: [], drafts: [] }));
    setFiles((all) => [...all, ...added]);
    // One catalog at a time: each read takes a while and is billed separately.
    for (const [k, file] of [...list].entries()) {
      const i = start + k;
      try {
        const pages = await renderPdf(file);
        update(i, { pages, status: "reading" });
        const res = await api<{ drafts: FileState["drafts"] }>(`/api/venduo/suppliers/${supplierId}/catalog-pdf`, {
          body: { pages: pages.map(({ mime, data }) => ({ mime, data })) },
        });
        update(i, { status: "done", drafts: res.drafts });
      } catch (err) {
        update(i, { status: "failed", error: err instanceof ApiError ? err.message : String(err) });
      }
    }
    setBusy(false);
  }

  if (open) {
    const draft = files[open.file].drafts[open.draft];
    return (
      <div className="stack-lg">
        <div className="between">
          <h2>{draft.input.nameAr || draft.input.nameEn}</h2>
          <button type="button" className="btn" onClick={() => setOpen(null)}>{t("pdf.close")}</button>
        </div>
        <div className="pdf-pages">{files[open.file].pages.map((p, i) => <img key={i} src={p.thumb} alt="" />)}</div>
        <DraftPhotos key={`${open.file}-${open.draft}`} pages={files[open.file].pages} photos={draft.photos} picked={picked} setPicked={setPicked} onReady={setCrops} />
        {photoError && <div className="error-text" role="alert">{photoError}</div>}
        <FabricForm
          supplierId={supplierId}
          initial={draft.input}
          lists={lists}
          notes={{ missing: draft.missing, warnings: draft.warnings, typeCandidates: draft.typeCandidates, uses: draft.uses }}
          onSaved={async (id) => {
            // The picked photos become the fabric's photos; the swatch first.
            const chosen = crops.filter((_, i) => picked[i]).sort((a, b) => (a.kind === "swatch" ? -1 : 0) - (b.kind === "swatch" ? -1 : 0));
            if (chosen.length) {
              try {
                await api(`/api/venduo/fabrics/${id}/media`, { body: { images: chosen.map((c) => ({ data: c.data, mime: "image/jpeg", kind: c.kind })) } });
              } catch (err) {
                setPhotoError(`${t("pdf.photosFailed")}: ${err instanceof ApiError ? err.message : String(err)}`);
              }
            }
            setFiles((all) => all.map((f, j) => (j !== open.file ? f : { ...f, drafts: f.drafts.map((d, k) => (k === open.draft ? { ...d, savedId: id } : d)) })));
            setCrops([]);
            setPicked([]);
            setOpen(null);
          }}
        />
      </div>
    );
  }

  return (
    <section className="panel section">
      <h2>{t("pdf.title")}</h2>
      <p className="muted">{t("pdf.intro")}</p>
      {!enabled && <div className="error-text" role="alert">{t("pdf.notSetUp")}</div>}
      <div className="field">
        <label htmlFor="pdf-files">{t("pdf.files")}</label>
        <input id="pdf-files" type="file" accept="application/pdf" multiple disabled={!enabled || busy} onChange={(e) => e.target.files?.length && read(e.target.files)} />
      </div>
      {files.map((f, i) => (
        <div key={i} className="stack" style={{ borderTop: "1px solid var(--line, #e5e5e5)", paddingTop: 12 }}>
          <b className="ltr">{f.name}</b>
          {f.status === "rendering" && <span className="muted">{t("pdf.rendering")}</span>}
          {f.status === "reading" && <span className="muted">{t("pdf.reading")}</span>}
          {f.status === "failed" && <span className="error-text">{t("pdf.failed")}: {f.error}</span>}
          {f.status === "done" && !f.drafts.length && <span className="muted">{t("pdf.none")}</span>}
          {f.pages.length > 0 && <div className="pdf-pages">{f.pages.map((p, k) => <img key={k} src={p.thumb} alt="" />)}</div>}
          {f.drafts.map((d, k) => {
            const type = lists.fabricTypes.find((x) => x.key === d.input.fabricTypeKey);
            return (
              <div key={k} className="draft-card">
                <div>
                  <b>{d.input.nameAr || d.input.nameEn}</b>{" "}
                  <span className="muted">
                    {type ? loc(lang, type, "name") : "—"} · {d.input.gsm ?? "—"} {t("fform.gsm")} · {d.input.colorKeys.length} {t("fform.colours")}
                  </span>
                  {d.missing.length > 0 && <div className="muted small">{t("pdf.missing")}: {d.missing.map((m) => t(`missing.${m}` as never)).join("، ")}</div>}
                </div>
                {d.savedId ? (
                  <Link className="btn small" href={`/venduo/fabrics/${d.savedId}`}>✓ {t("pdf.saved")}</Link>
                ) : d.updatesFabricId ? (
                  <span className="row"><span className="muted">{t("pdf.exists")}</span><Link className="btn small" href={`/venduo/fabrics/${d.updatesFabricId}`}>{t("pdf.openExisting")}</Link></span>
                ) : (
                  <button type="button" className="btn primary small" onClick={() => setOpen({ file: i, draft: k })}>{t("pdf.review")}</button>
                )}
              </div>
            );
          })}
        </div>
      ))}
    </section>
  );
}
