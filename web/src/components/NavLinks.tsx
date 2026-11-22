"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export type NavItem = { href: string; label: string; badge?: number; match?: string };

export function NavLinks({ items }: { items: NavItem[] }) {
  const path = usePathname();
  return (
    <nav className="nav">
      {items.map((item) => {
        const active = path === item.href || path.startsWith((item.match ?? item.href) + "/");
        return (
          <Link key={item.href} href={item.href} aria-current={active ? "page" : undefined}>
            {item.label}
            {item.badge ? <span className="badge">{item.badge}</span> : null}
          </Link>
        );
      })}
    </nav>
  );
}
