"use client";

import { useState } from "react";
import { api, ApiError } from "@/lib/api-client";
import { useI18n } from "../I18nProvider";

type Media = { id: number; url: string; kind: string };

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

/** A fabric's photos on its edit page: add from the computer or phone, remove one. */
export function FabricPhotos({ fabricId, initial }: { fabricId: number; initial: Media[] }) {
  const { t } = useI18n();
  const [media, setMedia] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const add = async (files: FileList) => {
    setBusy(true);
    setError(null);
    try {
      const images = [];
      for (const [i, f] of [...files].entries()) {
        // The first photo of a fabric is shown as its swatch.
        images.push({ data: await shrink(f), mime: "image/jpeg", kind: !media.length && i === 0 ? "swatch" : "detail" });
      }
      const res = await api<{ media: Media[] }>(`/api/venduo/fabrics/${fabricId}/media`, { body: { images } });
      setMedia(res.media);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err));
    }
    setBusy(false);
  };
  const remove = async (id: number) => {
    const res = await api<{ media: Media[] }>(`/api/venduo/fabrics/${fabricId}/media?mediaId=${id}`, { method: "DELETE" });
    setMedia(res.media);
  };
  return (
    <section className="panel section">
      <h2>{t("photos.title")}</h2>
      {!media.length && <p className="muted">{t("photos.none")}</p>}
      <div className="field">
        <label htmlFor="photo-files">{t("photos.add")}</label>
        <input id="photo-files" type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={busy} onChange={(e) => { if (e.target.files?.length) add(e.target.files); e.target.value = ""; }} />
        {busy && <span className="muted">{t("common.saving")}</span>}
        {error && <span className="error-text" role="alert">{error}</span>}
      </div>
      <div className="photo-grid">
        {media.map((m) => (
          <figure key={m.id}>
            <img src={m.url} alt="" />
            <button type="button" className="btn ghost small" onClick={() => remove(m.id)}>{t("photos.remove")}</button>
          </figure>
        ))}
      </div>
    </section>
  );
}
