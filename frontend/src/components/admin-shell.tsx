"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArchMark } from "./site";
import { StaffSignOut } from "./staff-sign-out";

const navigation = [
  { label: "Overview", href: "/admin", symbol: "01" },
  { label: "Agents", href: "/admin/agents", symbol: "02" },
  { label: "Properties", href: "/admin/properties", symbol: "03" },
  { label: "Review queue", href: "/admin/review-queue", symbol: "04" },
  { label: "Inquiries", href: "/admin/inquiries", symbol: "05" },
  { label: "Settings", href: "/admin/settings", symbol: "06" },
  { label: "Account security", href: "/admin/security", symbol: "08" },
  { label: "Audit logs", href: "/admin/audit-logs", symbol: "07" },
];

function AdminBrand() {
  return <Link className="admin-brand" href="/admin" aria-label="Prime Haven administration">
    <ArchMark title="" />
    <span>PRIME HAVEN<small>PROPERTIES</small>
    </span>
  </Link>;
}

function AdminSidebarFooter() {
  return <nav className="admin-sidebar-bottom" aria-label="Account">
    <StaffSignOut showIcon />
  </nav>;
}

function AdminNavigation({ pathname, onNavigate }: {
  pathname: string;
  onNavigate?: () => void;
}) {
  return <nav className="admin-nav" aria-label="Administration">
    <p>WORKSPACE</p>
    {navigation.map(item => item.href ? <Link
      key={item.label}
      href={item.href}
      aria-current={(item.href === "/admin" ? pathname === item.href : pathname.startsWith(item.href)) ? "page" : undefined}
      onClick={onNavigate}
    >
      <span aria-hidden="true">
        {item.symbol}
      </span>
      {item.label}
    </Link>
      : <span key={item.label} className="admin-nav-future" aria-disabled="true">
      <span aria-hidden="true">
        {item.symbol}
      </span>
      {item.label}
      <small>Later</small>
    </span>)}
    <Link className="admin-public-link" href="/" onClick={onNavigate}>View public website <span aria-hidden="true">↗</span>
    </Link>
  </nav>;
}

export function AdminShell({ name, children }: {
  name: string;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const drawer = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = drawer.current;
    if (!dialog)
      return;
    if (!open) {
      if (dialog.open)
        dialog.close();
      return;
    }
    dialog.showModal();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const desktop = window.matchMedia("(min-width: 741px)");
    const onResize = () => {
      if (desktop.matches)
        setOpen(false);
    };
    desktop.addEventListener("change", onResize);
    return () => {
      desktop.removeEventListener("change", onResize);
      document.body.style.overflow = previousOverflow;
      if (dialog.open)
        dialog.close();
    };
  }, [open]);
  return <div className="admin-workspace">
    <a className="admin-skip" href="#admin-content">Skip to workspace</a>
    <aside className="admin-sidebar">
      <AdminBrand />
      <AdminNavigation pathname={pathname} />
      <AdminSidebarFooter />
    </aside>
    <dialog ref={drawer} id="admin-mobile-drawer" className="admin-drawer" aria-label="Administration menu" onCancel={() => setOpen(false)} onClose={() => setOpen(false)} onClick={event => {
      if (event.target === event.currentTarget)
        setOpen(false);
    }}>
      <div className="admin-drawer-inner">
        <div className="admin-drawer-heading">
          <AdminBrand />
          <button type="button" className="admin-menu-button" onClick={() => setOpen(false)} autoFocus aria-label="Close administration menu">Close ×</button>
        </div>
        <div className="admin-user admin-drawer-user">
          <span className="admin-avatar" aria-hidden="true">
            {name.slice(0, 1)}
          </span>
          <span className="admin-user-name" title={name}>
            {name}
            <small>Administrator</small>
          </span>
        </div>
        <AdminNavigation pathname={pathname} onNavigate={() => setOpen(false)} />
        <AdminSidebarFooter />
      </div>
    </dialog>
    <div className="admin-main">
      <header className="admin-topbar">
        <div className="admin-header-identity">
          <div className="admin-header-brand">
            <AdminBrand />
          </div>
          <p className="admin-page-context">
            <span>Administration <i>/</i> </span>
            {pathname.startsWith("/admin/agents") ? "Agents" : pathname.startsWith("/admin/review-queue") ? "Review queue" : pathname.startsWith("/admin/properties") ? "Properties" : pathname.startsWith("/admin/inquiries") ? "Inquiries" : pathname.startsWith("/admin/settings") ? "Settings" : pathname.startsWith("/admin/audit-logs") ? "Audit logs" : "Overview"}
          </p>
        </div>
        <div className="admin-user admin-header-user">
          <span className="admin-avatar" aria-hidden="true">
            {name.slice(0, 1)}
          </span>
          <span className="admin-user-name" title={name}>
            {name}
            <small>Administrator</small>
          </span>
        </div>
        <button
        type="button"
        className="admin-menu-button"
        aria-expanded={open}
        aria-controls="admin-mobile-drawer"
        aria-label={open ? "Administration menu open" : "Open administration menu"}
        onClick={() => setOpen(true)}
      >
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none">
            <path d="M4 7h16M4 12h16M4 17h16" />
          </svg>
          <span>Menu</span>
        </button>
      </header>
      <main id="admin-content" tabIndex={-1} className="admin-content">
        {children}
      </main>
      <footer className="admin-footer">Prime Haven Properties <span>·</span> Concept project: listings are fictional</footer>
    </div>
  </div>;
}
