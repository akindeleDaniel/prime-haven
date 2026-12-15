"use client";

import type { MouseEvent, ReactNode } from "react";
import Link from "next/link";

export function CollectionLink({ children }: { children: ReactNode }) {
  function scrollToCollection(event: MouseEvent<HTMLAnchorElement>) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      return;
    if (window.location.pathname !== "/")
      return;
    const target = document.getElementById("discover");
    if (!target)
      return;

    event.preventDefault();
    if (window.location.hash !== "#discover")
      window.history.pushState(null, "", "/#discover");
    target.scrollIntoView({
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
      block: "start",
    });
  }

  return <Link href="/#discover" onClick={scrollToCollection}>{children}</Link>;
}
