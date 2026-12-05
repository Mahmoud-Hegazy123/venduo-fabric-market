"use client";

import { useState } from "react";
import { api, ApiError } from "@/lib/api-client";
import { loc } from "@/lib/i18n";
import { useI18n } from "../I18nProvider";

type Media = { id: number; url: string; kind: string; variantId: number | null; source?: string };
/** One of the fabric's colours: a supplier colour (code, name, chip colour) matched to one of ours. */
type ColorOption = { id: number; colorKey: string; nameEn: string; nameAr: string; code: string | null; supplierName: string | null; hex: string | null; swatch: string };

/** A photo file as a JPEG of at most 1600 px, base64, so phone photos upload quickly. */
async function shrink(file: File) {
  const img = new Image();
  img.src = URL.createObjectURL(file);
  await img.decode();
  const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  URL.revokeObjectURL(img.src);
  const url = canvas.toDataURL("image/jpeg", 0.85);
  return url.slice(url.indexOf(",") + 1);
}

/**
 * A fabric's photos on its edit page: add from the computer or phone, say which colour each one
 * shows (brands see that colour's photos when they pick it), remove one.
 */
export function FabricPhotos({ fabricId, initial, colors }: { fabricId: number; initial: Media[]; colors: ColorOption[] }) {
  const { t, lang } = useI18n();
  const [media, setMedia] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [uploadColor, setUploadColor] = useState("");

  const run = async (fn: () => Promise<{ media: Media[] }>) => {
    setBusy(true);
    setError(null);
    try {
      setMedia((await fn()).media);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err));
    }
    setBusy(false);
  };
  const add = (files: FileList) =>
    run(async () => {
      const images = [];
      for (const [i, f] of [...files].entries()) {
        // The first photo of a fabric is shown as its swatch.
        images.push({ data: await shrink(f), mime: "image/jpeg", kind: !media.length && i === 0 ? "swatch" : "detail", variantId: uploadColor ? Number(uploadColor) : null });
      }
      return api<{ media: Media[] }>(`/api/venduo/fabrics/${fabricId}/media`, { body: { images } });
    });
  const setColor = (mediaId: number, variantId: string) =>
    run(() => api<{ media: Media[] }>(`/api/venduo/fabrics/${fabricId}/media`, { method: "PATCH", body: { mediaId, variantId: variantId ? Number(variantId) : null } }));
  const colourLabel = (c: ColorOption) => [loc(lang, c, "name"), c.code, c.supplierName].filter(Boolean).join(" · ");
  const remove = (id: number) => run(() => api<{ media: Media[] }>(`/api/venduo/fabrics/${fabricId}/media?mediaId=${id}`, { method: "DELETE" }));

  const colorSelect = (id: string, value: string, onChange: (v: string) => void, label: string) => (
    <select id={id} className="select" aria-label={label} value={value} disabled={busy} onChange={(e) => onChange(e.target.value)}>
      <option value="">{t("photos.allColours")}</option>
      {colors.map((c) => <option key={c.id} value={c.id}>{colourLabel(c)}</option>)}
    </select>
  );

  return (
    <section className="panel section">
      <h2>{t("photos.title")}</h2>
      {!media.length && <p className="muted">{t("photos.none")}</p>}
      <div className="form-grid">
        <div className="field">
          <label htmlFor="photo-color">{t("photos.forColour")}</label>
          {colorSelect("photo-color", uploadColor, setUploadColor, t("photos.forColour"))}
        </div>
        <div className="field">
          <label htmlFor="photo-files">{t("photos.add")}</label>
          <input id="photo-files" type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={busy} onChange={(e) => { if (e.target.files?.length) add(e.target.files); e.target.value = ""; }} />
        </div>
      </div>
      {busy && <span className="muted">{t("common.saving")}</span>}
      {error && <span className="error-text" role="alert">{error}</span>}
      <div className="photo-grid">
        {media.map((m) => {
          const c = colors.find((x) => x.id === m.variantId);
          return (
            <figure key={m.id}>
              <img src={m.url} alt="" style={c ? { borderColor: c.hex ?? c.swatch, borderWidth: 3 } : undefined} />
              {(m.source === "generated" || m.kind === "chip") && <figcaption className="muted small">{t(m.kind === "chip" ? "photos.chip" : "photos.generated")}</figcaption>}
              {colorSelect(`photo-${m.id}-color`, m.variantId ? String(m.variantId) : "", (v) => setColor(m.id, v), t("photos.colourOf"))}
              <button type="button" className="btn ghost small" disabled={busy} onClick={() => remove(m.id)}>{t("photos.remove")}</button>
            </figure>
          );
        })}
      </div>
    </section>
  );
}
