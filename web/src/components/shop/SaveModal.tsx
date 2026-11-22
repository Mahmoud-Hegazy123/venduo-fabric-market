"use client";

import { useEffect, useRef, useState } from "react";
import { pick } from "@/lib/brand/engine";
import { useShop } from "./ShopProvider";

/** "Save to library": pick a collection or start a new one. */
export function SaveModal({
  fabricId,
  onSave,
  onUnsave,
  onClose,
}: {
  fabricId: number;
  onSave: (fabricId: number, c: { id?: number; newName?: string }) => Promise<void>;
  onUnsave: (fabricId: number) => Promise<void>;
  onClose: () => void;
}) {
  const { t, lang, idx, saved, collections } = useShop();
  const f = idx.fabric(fabricId)!;
  const isSaved = fabricId in saved;
  const [sel, setSel] = useState<number | null>(isSaved ? saved[fabricId] : collections[0]?.id ?? null);
  const [newName, setNewName] = useState("");
  const okRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    okRef.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);

  const counts = (id: number) => Object.values(saved).filter((v) => v === id).length;
  const submit = async () => {
    const nc = newName.trim();
    if (!nc && sel === null) return;
    onClose();
    await onSave(fabricId, nc ? { newName: nc } : { id: sel! });
  };

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-labelledby="saveTitle" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet">
        <h2 id="saveTitle">{t("Save to library")}</h2>
        <p className="sub">{pick(lang, f)}</p>
        <div className="savelist">
          {collections.map((c) => (
            <label key={c.id} className="opt">
              <input type="radio" name="col" checked={sel === c.id} onChange={() => setSel(c.id)} />
              <span data-i18n-skip>{c.name}</span>
              <span className="n">{counts(c.id)}</span>
            </label>
          ))}
        </div>
        <div className="newcol">
          <label htmlFor="newCol">{t("New collection")}</label>
          <input id="newCol" type="text" placeholder={t("e.g. Winter 27 drop")} value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && submit()} />
        </div>
        <div className="mact">
          {isSaved && <button className="link" type="button" onClick={() => { onClose(); onUnsave(fabricId); }}>{t("Remove from library")}</button>}
          <span style={{ flex: 1 }} />
          <button className="btn ghost" type="button" onClick={onClose}>{t("Cancel")}</button>
          <button className="btn" type="button" ref={okRef} onClick={submit}>{t("Save")}</button>
        </div>
      </div>
    </div>
  );
}
