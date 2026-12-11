"use client";

import Image from "next/image";
import { cloudinaryDelivery } from "@/lib/cloudinary-delivery";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { ArchMark } from "./site";
import { StaffSignOut } from "./staff-sign-out";
import { guardUnsavedHistory } from "@/lib/unsaved-navigation";
import { useConfirmation } from "./portal-feedback";

const UnsavedContext = createContext<(dirty: boolean) => void>(() => { });

export function useUnsavedDraft() { return useContext(UnsavedContext); }

const navigation = [
  { label: "Overview", href: "/agent" }, { label: "My properties", href: "/agent/properties" },
  { label: "Create property", href: "/agent/properties/new" }, { label: "Inquiries", href: "/agent/inquiries" }, { label: "My profile", href: "/agent/profile" }, { label: "Account security", href: "/agent/security" },
];

function AgentBrand() {
  return <Link className="admin-brand" href="/agent"><ArchMark title="" /><span>PRIME HAVEN<small>PROPERTIES</small></span></Link>;
}

function AgentNavigation({ pathname, close }: {
  pathname: string;
  close?: () => void;
}) {
  return <nav className="admin-nav" aria-label="Agent workspace"><p>AGENT WORKSPACE</p>{navigation.map((item, index) => item.href ?
    <Link
      key={item.label}
      href={item.href}
      aria-current={(item.href === "/agent" || item.href.endsWith("new") ? pathname === item.href : pathname.startsWith(item.href) && !pathname.endsWith("/new")) ? "page" : undefined}
      onClick={close}
    ><span aria-hidden="true">0{index + 1}</span>{item.label}</Link>
    : <span key={item.label} className="admin-nav-future" aria-disabled="true"><span aria-hidden="true">0{index + 1}</span>{item.label}<small>Later</small></span>)}
    <Link className="admin-public-link" href="/" onClick={close}>View public website <span aria-hidden="true">↗</span></Link></nav>;
}

function Account({ name, photoUrl, drawer = false }: {
  name: string;
  photoUrl: string | null;
  drawer?: boolean;
}) {
  return <div className={`admin-user ${drawer ? "admin-drawer-user" : "admin-header-user"}`}>{photoUrl
    ? <Image
      className="agent-account-photo"
      src={cloudinaryDelivery(photoUrl, 80)}
      alt=""
      width={40}
      height={40}
      unoptimized
      referrerPolicy="no-referrer"
     />
    : <span className="admin-avatar" aria-hidden="true">{name.slice(0, 1)}</span>}
    <span className="admin-user-name" title={name}>{name}<small>Agent</small></span></div>;
}

function SignOut() { return <nav className="admin-sidebar-bottom" aria-label="Account"><StaffSignOut showIcon /></nav>; }

export function AgentShell({ name, photoUrl, children }: {
  name: string;
  photoUrl: string | null;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const confirmation = useConfirmation();
  const askConfirmation = confirmation.ask;
  const [open, setOpen] = useState(false);
  const [account, setAccount] = useState({ name, photoUrl });
  const drawer = useRef<HTMLDialogElement>(null);
  const dirty = useRef(false);
  const confirming = useRef(false);
  const markDirty = useCallback((value: boolean) => { dirty.current = value; }, []);
  const context = pathname.endsWith("/new") ? "Create property" : pathname.startsWith("/agent/properties/") ? "Property" : pathname.startsWith("/agent/properties") ? "My properties" : pathname.startsWith("/agent/inquiries") ? "Inquiries" : pathname.startsWith("/agent/profile") ? "My profile" : "Overview";
  useEffect(() => {
    const updated = (event: Event) => {
      const detail = (event as CustomEvent<{
        name: string;
        photoUrl: string | null;
      }>).detail;
      if (detail)
        setAccount(detail);
    };
    window.addEventListener("agent-profile-updated", updated);
    return () => window.removeEventListener("agent-profile-updated", updated);
  }, []);
  useEffect(() => {
    const confirmLeave = () => askConfirmation("Discard unsaved changes?", "Your unsaved property changes will be lost if you leave this page.", "Leave page");
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (dirty.current) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    const beforeNavigate = (event: MouseEvent) => {
      if (!dirty.current || confirming.current || !(event.target instanceof Element) || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
        return;
      const link = event.target.closest("a[href]");
      const signOut = event.target.closest(".staff-sign-out");
      if (!link && !signOut)
        return;
      if (link?.getAttribute("href")?.startsWith("#"))
        return;
      if (link?.getAttribute("target") === "_blank")
        return;
      event.preventDefault();
      event.stopPropagation();
      confirming.current = true;
      void confirmLeave().then(accepted => {
        if (!accepted)
          return;
        if (link) {
          const href = link.getAttribute("href");
          if (href) {
            const destination = new URL(href, window.location.href);
            dirty.current = false;
            if (destination.origin === window.location.origin)
              router.push(destination.pathname + destination.search + destination.hash);
            else
              window.location.assign(destination.href);
          }
        } else if (signOut instanceof HTMLElement) {
          dirty.current = false;
          signOut.click();
        }
      }).finally(() => { confirming.current = false; });
    };
    const navigationApi = (window as Window & {
      navigation?: Parameters<typeof guardUnsavedHistory>[0];
    }).navigation;
    const stopHistoryGuard = guardUnsavedHistory(navigationApi, () => dirty.current, confirmLeave);
    window.addEventListener("beforeunload", beforeUnload);
    document.addEventListener("click", beforeNavigate, true);
    return () => { stopHistoryGuard(); window.removeEventListener("beforeunload", beforeUnload); document.removeEventListener("click", beforeNavigate, true); };
  }, [askConfirmation, router]);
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
    const resize = () => {
      if (desktop.matches)
        setOpen(false);
    };
    desktop.addEventListener("change", resize);
    return () => {
      desktop.removeEventListener("change", resize); document.body.style.overflow = previousOverflow; if (dialog.open)
        dialog.close();
    };
  }, [open]);
  return <UnsavedContext value={markDirty}><div className="admin-workspace agent-workspace">{confirmation.element}
    <a className="admin-skip" href="#agent-content">Skip to workspace</a>
    <aside className="admin-sidebar"><AgentBrand /><AgentNavigation pathname={pathname} /><SignOut /></aside>
    <dialog ref={drawer} id="agent-mobile-drawer" className="admin-drawer" aria-label="Agent menu" onCancel={() => setOpen(false)} onClose={() => setOpen(false)} onClick={event => {
      if (event.target === event.currentTarget)
        setOpen(false);
    }}>
      <div className="admin-drawer-inner"><div className="admin-drawer-heading"><AgentBrand /><button className="admin-menu-button" type="button" autoFocus onClick={() => setOpen(false)} aria-label="Close agent menu">Close ×</button></div><Account {...account} drawer /><AgentNavigation pathname={pathname} close={() => setOpen(false)} /><SignOut /></div>
    </dialog>
    <div className="admin-main"><header className="admin-topbar"><div className="admin-header-identity"><div className="admin-header-brand"><AgentBrand /></div><p className="admin-page-context"><span>Agent workspace <i>/</i> </span>{context}</p></div><Account {...account} /><button
      className="admin-menu-button"
      type="button"
      aria-label="Open agent menu"
      aria-expanded={open}
      aria-controls="agent-mobile-drawer"
      onClick={() => setOpen(true)}
    ><svg aria-hidden="true" viewBox="0 0 24 24" fill="none"><path d="M4 7h16M4 12h16M4 17h16" /></svg><span>Menu</span></button></header>
      <main id="agent-content" className="admin-content" tabIndex={-1}>{children}</main><footer className="admin-footer">Prime Haven Properties <span>·</span> Concept project: listings are fictional</footer></div>
  </div></UnsavedContext>;
}
