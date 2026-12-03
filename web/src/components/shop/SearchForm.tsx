"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { norm, pick } from "@/lib/brand/engine";
import { productTitle } from "@/lib/brand/scopes";
import { useShop } from "./ShopProvider";

type Item = { k: string; label: string; sub?: string; sw?: string | null; href: string };

/**
 * Search box with suggestions (fabric types, products, fabrics, suppliers), as in the prototype.
 * With a scope (section or supplier page) it searches inside that scope.
 */
export function SearchForm({
  id,
  className = "search",
  placeholder,
  scope,
  initial = "",
}: {
  id: string;
  className?: string;
  placeholder: string;
  scope?: { section?: string; supplier?: string; test?: (fabricId: number) => boolean };
  initial?: string;
}) {
  const { t, lang, idx } = useShop();
  const router = useRouter();
  const [value, setValue] = useState(initial);
  const [items, setItems] = useState<Item[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const scoped = !!(scope?.section || scope?.supplier);

  const searchHref = (q: string) => {
    const sp = new URLSearchParams();
    if (scope?.section) sp.set("section", scope.section);
    if (scope?.supplier) sp.set("supplier", scope.supplier);
    if (q) sp.set("q", q);
    return `/brand/fabrics?${sp}`;
  };

  const suggestions = (q: string): Item[] => {
    const n = norm(q);
    if (!n) return [];
    const out: Item[] = [];
    idx.c.sections.forEach((c) => {
      // A section also answers to the names of its fabric types ("بوبلين" → shirting).
      const typeWords = idx.c.synonyms.filter((s) => s.type === "type" && c.types.includes(s.value)).flatMap((s) => s.words);
      const aliases = [c.nameEn, c.nameAr, c.aliasesAr, ...typeWords];
      if (aliases.some((a) => norm(a).includes(n))) out.push({ k: "Fabric type", label: pick(lang, c), sw: c.swatch ?? undefined, href: `/brand/fabrics?section=${c.id}` });
    });
    idx.c.garments.forEach((g) => {
      const aliases = [g.nameEn, g.nameAr, ...idx.c.synonyms.filter((s) => s.type === "prod" && s.value === g.key).flatMap((s) => s.words)];
      if (aliases.some((a) => norm(a).includes(n))) out.push({ k: "Product", label: productTitle(idx, lang, g.key), href: `/brand/fabrics?product=${g.key}` });
    });
    idx.c.fabrics.filter((f) => norm(f.nameEn).includes(n) || norm(f.nameAr).includes(n)).slice(0, 4)
      .forEach((f) => out.push({ k: "Fabric", label: pick(lang, f), sub: pick(lang, idx.supplier(f.sup)), sw: f.sw, href: `/brand/fabrics/${f.id}` }));
    idx.c.suppliers.filter((s) => norm(s.nameEn).includes(n) || norm(s.nameAr).includes(n)).slice(0, 2)
      .forEach((s) => out.push({ k: "Supplier", label: pick(lang, s), sub: t(s.type === "mill" ? "Mill" : "Large trader"), href: `/brand/fabrics?supplier=${s.slug}` }));
    const all = [{ k: "", label: lang === "ar" ? `ابحث عن «${q}»` : `Search for “${q}”`, href: searchHref(q) }, ...out.slice(0, 9)];
    if (!scoped) return all;
    // Inside a section or supplier page, only the search itself and fabrics in scope.
    return all.filter((it) => it.k === "" || (it.k === "Fabric" && scope?.test?.(Number(it.href.split("/").pop()))));
  };

  const go = (href: string) => { setOpen(false); router.push(href); };
  const update = (v: string) => { setValue(v); setItems(suggestions(v.trim())); setActive(0); setOpen(!!v.trim()); };

  return (
    <form
      className={className}
      id={id}
      role="search"
      style={{ position: "relative" }}
      onSubmit={(e) => {
        e.preventDefault();
        const v = value.trim();
        if (v || scoped) go(searchHref(v));
      }}
    >
      <label htmlFor={`${id}-q`} className="sr-only">{placeholder}</label>
      <input
        id={`${id}-q`}
        type="search"
        placeholder={placeholder}
        autoComplete="off"
        value={value}
        onChange={(e) => update(e.target.value)}
        onFocus={() => value.trim() && update(value)}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        onKeyDown={(e) => {
          if (!open || !items.length) return;
          if (e.key === "ArrowDown") { e.preventDefault(); setActive((i) => Math.min(items.length - 1, i + 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setActive((i) => Math.max(0, i - 1)); }
          else if (e.key === "Escape") setOpen(false);
          else if (e.key === "Enter") { e.preventDefault(); go(items[active].href); }
        }}
      />
      <button className="btn" type="submit">{t("Search")}</button>
      {open && items.length > 0 && (
        <div className="aclist" role="listbox">
          {items.map((it, i) => {
            const head = it.k && it.k !== items[i - 1]?.k ? <div className="acgroup">{t(it.k)}</div> : null;
            return (
              <div key={i}>
                {head}
                <div className={`acitem${i === active ? " on" : ""}`} role="option" aria-selected={i === active} onMouseDown={(e) => { e.preventDefault(); go(it.href); }}>
                  {it.sw && <span className={`sw ${it.sw}`} />}
                  <span>{it.label}{it.sub && <small>{it.sub}</small>}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </form>
  );
}
