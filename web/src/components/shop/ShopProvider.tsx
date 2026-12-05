"use client";

import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api-client";
import { CatalogIndex } from "@/lib/brand/engine";
import type { Catalog } from "@/lib/catalog-types";
import type { Lang } from "@/lib/i18n";
import { tr } from "@/lib/proto-i18n";
import type { RequestType } from "@/lib/request-status";
import { RequestModal } from "./RequestModal";
import { SaveModal } from "./SaveModal";
import { TipLayer } from "./Tip";

/*
 * Brand-side state shared by every screen, as in the prototype: the catalog, the quantity the
 * brand needs (it drives prices everywhere), saved fabrics, the comparison list, and the
 * save/request dialogs. Saving and requests go to the API.
 */

export type Purchase = { requestId: number; date: string; quantity: number | null; colorId: number | null };
type Collection = { id: number; name: string };
type RequestCtx = { type: RequestType; ids: number[]; multi?: boolean; sourceRequestId?: number; qty?: number; colorId?: number | null; variantId?: number | null };

type Shop = {
  lang: Lang;
  t: (english: string) => string;
  idx: CatalogIndex;
  qty: string;
  setQty: (v: string) => void;
  saved: Record<number, number | null>;
  collections: Collection[];
  bought: Record<number, Purchase>;
  collectionName: (fabricId: number) => string | null;
  openSave: (fabricId: number) => void;
  cmp: number[];
  comparePicking: boolean;
  toggleCmp: (id: number) => void;
  clearCmp: () => void;
  chooseFabricCard: (id: number) => void;
  openReq: (ctx: RequestCtx) => void;
  toast: (text: string) => void;
};

const ShopContext = createContext<Shop | null>(null);
const CMP_KEY = "venduo-compare";

export function ShopProvider({
  lang,
  catalog,
  initialSaved,
  initialCollections,
  bought,
  children,
}: {
  lang: Lang;
  catalog: Catalog;
  initialSaved: Record<number, number | null>;
  initialCollections: Collection[];
  bought: Record<number, Purchase>;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const idx = useMemo(() => new CatalogIndex(catalog), [catalog]);
  const t = useCallback((en: string) => tr(lang, en), [lang]);
  const [qty, setQty] = useState("");
  const [saved, setSaved] = useState(initialSaved);
  const [collections, setCollections] = useState(initialCollections);
  const [cmp, setCmp] = useState<number[]>([]);
  const [comparePicking, setComparePicking] = useState(false);
  const [saveId, setSaveId] = useState<number | null>(null);
  const [reqCtx, setReqCtx] = useState<RequestCtx | null>(null);
  const [toastText, setToastText] = useState("");

  // Take fresh server data after a refresh.
  const [server, setServer] = useState({ initialSaved, initialCollections });
  if (server.initialSaved !== initialSaved || server.initialCollections !== initialCollections) {
    setServer({ initialSaved, initialCollections });
    setSaved(initialSaved);
    setCollections(initialCollections);
  }

  // The comparison list survives reloads within the session.
  useEffect(() => {
    try {
      const v = JSON.parse(sessionStorage.getItem(CMP_KEY) ?? "[]");
      // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from browser storage after hydration
      if (Array.isArray(v)) setCmp(v.filter((id) => idx.fabric(id)));
    } catch {
      /* storage unavailable */
    }
  }, [idx]);
  const storeCmp = (ids: number[]) => {
    setCmp(ids);
    try {
      sessionStorage.setItem(CMP_KEY, JSON.stringify(ids));
    } catch {
      /* storage unavailable */
    }
  };

  const toast = useCallback((text: string) => {
    setToastText(text);
    window.setTimeout(() => setToastText(""), 2600);
  }, []);

  const toggleCmp = (id: number) => {
    if (cmp.includes(id)) {
      const next = cmp.filter((x) => x !== id);
      storeCmp(next);
      setComparePicking(next.length === 1);
      return;
    }
    if (cmp.length >= 3) {
      toast(t("You can compare up to 3. Remove one to add another."));
      return;
    }
    const next = [...cmp, id];
    storeCmp(next);
    setComparePicking(next.length === 1);
  };

  const chooseFabricCard = (id: number) => {
    if (!comparePicking) {
      router.push(`/brand/fabrics/${id}`);
      return;
    }
    if (cmp.includes(id)) {
      toast(t("Choose a different fabric to compare"));
      return;
    }
    const next = [...cmp, id].slice(0, 3);
    storeCmp(next);
    if (next.length >= 2) {
      setComparePicking(false);
      router.push("/brand/compare");
    }
  };

  const save = async (fabricId: number, collection: { id?: number; newName?: string }) => {
    let collectionId = collection.id ?? null;
    if (collection.newName) {
      const res = await api<{ collection: Collection }>("/api/brand/collections", { body: { name: collection.newName } });
      collectionId = res.collection.id;
      setCollections((c) => (c.some((x) => x.id === collectionId) ? c : [...c, res.collection]));
    }
    setSaved((s) => ({ ...s, [fabricId]: collectionId }));
    await api("/api/brand/saved", { body: { fabricId, collectionId } });
    const name = collection.newName ?? collections.find((c) => c.id === collectionId)?.name ?? "";
    toast(`${t("Saved to")} ${name}`);
    router.refresh();
  };
  const unsave = async (fabricId: number) => {
    setSaved((s) => {
      const next = { ...s };
      delete next[fabricId];
      return next;
    });
    await api(`/api/brand/saved/${fabricId}`, { method: "DELETE" });
    toast(t("Removed from library"));
    router.refresh();
  };

  const collectionName = (fabricId: number) => {
    if (!(fabricId in saved)) return null;
    return collections.find((c) => c.id === saved[fabricId])?.name ?? "";
  };

  return (
    <ShopContext.Provider
      value={{
        lang, t, idx, qty, setQty, saved, collections, bought, collectionName, openSave: setSaveId,
        cmp, comparePicking, toggleCmp, clearCmp: () => { storeCmp([]); setComparePicking(false); },
        chooseFabricCard, openReq: setReqCtx, toast,
      }}
    >
      <BodyFlags />
      {children}
      {saveId !== null && <SaveModal fabricId={saveId} onSave={save} onUnsave={unsave} onClose={() => setSaveId(null)} />}
      {reqCtx && <RequestModal ctx={reqCtx} onClose={() => setReqCtx(null)} />}
      <TipLayer />
      <div className={`toast${toastText ? " show" : ""}`} id="toast" role="status" aria-live="polite">{toastText}</div>
    </ShopContext.Provider>
  );
}

/** Body attributes the prototype styles key off. */
function BodyFlags() {
  const { cmp, comparePicking } = useShop();
  useEffect(() => {
    document.body.dataset.comparePicking = String(comparePicking);
    document.body.dataset.hasComparison = String(cmp.length > 0);
  }, [cmp, comparePicking]);
  useEffect(() => () => {
    delete document.body.dataset.comparePicking;
    delete document.body.dataset.hasComparison;
  }, []);
  return null;
}

export function useShop() {
  const ctx = useContext(ShopContext);
  if (!ctx) throw new Error("useShop must be used inside ShopProvider");
  return ctx;
}

/** Marks the current screen on <body>, as the prototype's styles expect. */
export function useBodyView(view: string) {
  useEffect(() => {
    document.body.dataset.view = view;
    return () => { delete document.body.dataset.view; };
  }, [view]);
}
