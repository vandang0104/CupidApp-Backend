import type { ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { useAuth } from "../auth";

const NAV = [
  { href: "/", label: "Tổng quan" },
  { href: "/users", label: "Người dùng" },
  { href: "/posts", label: "Bài viết" },
  { href: "/matches", label: "Match" },
];

export function Layout({ children }: { children: ReactNode }) {
  const { me, logout } = useAuth();
  const [location] = useLocation();
  const active = (href: string) => (href === "/" ? location === "/" : location.startsWith(href));

  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="brand">
          <img src="/admin/favicon.svg" alt="" width={28} height={28} /> Cupid Admin
        </div>
        <nav>
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} className={active(n.href) ? "nav-link active" : "nav-link"}>
              {n.label}
            </Link>
          ))}
        </nav>
        <div className="sidebar-footer">
          <div className="who" title={me?.email}>
            {me?.displayName || me?.email}
            <small>{me?.email}</small>
          </div>
          <button className="btn btn-sm" onClick={() => void logout()}>
            Đăng xuất
          </button>
        </div>
      </aside>
      <main className="content">{children}</main>
    </div>
  );
}
