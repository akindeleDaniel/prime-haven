"use client";

import Image from "next/image";
import { cloudinaryDelivery, cloudinarySrcSet } from "@/lib/cloudinary-delivery";
import { useEffect, useRef, useState } from "react";
import { FavouriteButton } from "./favourite-button";
import type { PublicImage } from "@/lib/public-detail";

export function PublicGallery({ images, title }: {
  images: PublicImage[];
  title: string;
}) {
  const ordered = [...images].sort((a, b) => Number(b.isCover) - Number(a.isCover) || a.position - b.position);
  const [selected, setSelected] = useState(0);
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const touchStart = useRef<number | null>(null);
  const swiped = useRef(false);
  useEffect(() => {
    if (!open)
      return;
    const element = dialog.current;
    const returnFocus = opener.current;
    element?.showModal();
    const keydown = (event: KeyboardEvent) => {
      if (event.key === "ArrowRight") {
        event.preventDefault();
        setSelected(index => (index + 1) % ordered.length);
      }
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        setSelected(index => (index - 1 + ordered.length) % ordered.length);
      }
    };
    window.addEventListener("keydown", keydown);
    return () => { window.removeEventListener("keydown", keydown); element?.close(); returnFocus?.focus(); };
  }, [open, ordered.length]);
  if (!ordered.length)
    return null;
  const current = ordered[selected];
  return <section className="detail-gallery" aria-label="Property images">
    <button className="detail-gallery-main" ref={opener} type="button" onClick={() => {
      if (swiped.current) {
        swiped.current = false;
        return;
      } setOpen(true);
    }} aria-label={`Open image ${selected + 1} of ${ordered.length} in lightbox`} onTouchStart={event => { touchStart.current = event.touches[0]?.clientX ?? null; }} onTouchEnd={event => {
      if (touchStart.current === null)
        return;
      const distance = event.changedTouches[0]?.clientX - touchStart.current;
      if (distance && Math.abs(distance) > 45) {
        swiped.current = true;
        setSelected(index => (index + (distance < 0 ? 1 : ordered.length - 1)) % ordered.length);
      }
      touchStart.current = null;
    }}>
      <picture key={current.id} className="detail-gallery-image">
        <source srcSet={cloudinarySrcSet(current.url, [480, 960, 1440, 2400])} sizes="(max-width: 900px) 100vw, 70vw" />
        <Image
        src={cloudinaryDelivery(current.url, 1440)}
        alt={current.altText || current.caption || title}
        width={current.width}
        height={current.height}
        unoptimized
        priority
       />
      </picture>
      <span>View gallery <span aria-hidden="true">↗</span>
      </span>
    </button>
    <div className="detail-gallery-strip" aria-label="Choose an image">
      {ordered.map((image, index) => <button
      key={image.id}
      type="button"
      aria-label={`Show image ${index + 1}: ${image.caption || title}`}
      aria-pressed={selected === index}
      onClick={() => setSelected(index)}
    >
      <Image src={cloudinaryDelivery(image.url, 320)} alt="" width={160} height={105} unoptimized sizes="110px" />
    </button>)}
    </div>
    <p className="detail-image-caption">
      {selected + 1} / {ordered.length}
      {current.caption && ` · ${current.caption}`}
    </p>
    <dialog ref={dialog} className="detail-lightbox" aria-label={`${title} image gallery`} onCancel={event => { event.preventDefault(); setOpen(false); }} onClick={event => {
      if (event.target === event.currentTarget)
        setOpen(false);
    }}>
      <div className="detail-lightbox-inner" onTouchStart={event => { touchStart.current = event.touches[0]?.clientX ?? null; }} onTouchEnd={event => {
        if (touchStart.current === null)
          return;
        const distance = event.changedTouches[0]?.clientX - touchStart.current;
        if (distance && Math.abs(distance) > 45)
          setSelected(index => (index + (distance < 0 ? 1 : ordered.length - 1)) % ordered.length);
        touchStart.current = null;
      }}>
        <button className="detail-lightbox-close" type="button" autoFocus onClick={() => setOpen(false)} aria-label="Close gallery">×</button>
        <button
          className="detail-lightbox-nav"
          type="button"
          onClick={() => setSelected(index => (index - 1 + ordered.length) % ordered.length)}
          aria-label="Previous image"
        >‹</button>
        <figure>
          <picture key={current.id} className="detail-gallery-image">
            <source srcSet={cloudinarySrcSet(current.url, [480, 960, 1440, 2400])} sizes="100vw" />
            <Image
          src={cloudinaryDelivery(current.url, 1440)}
          alt={current.altText || current.caption || title}
          width={current.width}
          height={current.height}
          unoptimized
         />
          </picture>
          <figcaption>
            {selected + 1} of {ordered.length}
            {current.caption && ` · ${current.caption}`}
          </figcaption>
        </figure>
        <button
          className="detail-lightbox-nav"
          type="button"
          onClick={() => setSelected(index => (index + 1) % ordered.length)}
          aria-label="Next image"
        >›</button>
      </div>
    </dialog>
  </section>;
}

export function PublicActions({ id, slug, title }: {
  id: string;
  slug: string;
  title: string;
}) {
  const [shareMessage, setShareMessage] = useState("");
  async function share() {
    const url = `${window.location.origin}/properties/${slug}`;
    try {
      if (navigator.share)
        await navigator.share({ title, url });
      else {
        await navigator.clipboard.writeText(url);
        setShareMessage("Listing link copied.");
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError")
        return;
      setShareMessage(`Copy this listing link: ${url}`);
    }
  }
  return <div className="detail-action-controls">
    <FavouriteButton id={id} title={title} />
    <button type="button" className="detail-share" onClick={() => void share()}>Share listing ↗</button>
    <span role="status" aria-live="polite">
      {shareMessage}
    </span>
  </div>;
}

export function PropertyViewCounter({ slug, initial }: {
  slug: string;
  initial: string;
}) {
  const [count, setCount] = useState(initial);
  useEffect(() => {
    const key = `prime-haven-view:${slug}`;
    try {
      if (sessionStorage.getItem(key))
        return;
      sessionStorage.setItem(key, "1");
    } catch {
      return;
    }
    let mounted = true;
    fetch(`/api/v1/public/properties/${slug}/views`, { method: "POST", headers: { "Content-Type": "application/json", "X-Prime-Haven-CSRF": "1" }, body: "{}" })
      .then(async (response) => {
        if (!response.ok)
          throw new Error("View not counted"); return response.json();
      })
      .then(payload => {
        if (mounted && typeof payload?.data?.viewCount === "string")
          setCount(payload.data.viewCount);
      })
      .catch(() => {
        try {
          sessionStorage.removeItem(key);
        } catch { }
      });
    return () => { mounted = false; };
  }, [slug]);
  return <span>
    {Number(count).toLocaleString("en-NG")} approximate views</span>;
}
