"use client";

import Image from "next/image";
import { cloudinaryDelivery, cloudinarySrcSet } from "@/lib/cloudinary-delivery";
import { useCallback, useEffect, useRef, useState, type TouchEvent } from "react";
import { FavouriteButton } from "./favourite-button";
import type { PublicImage } from "@/lib/public-detail";

export function PublicGallery({ images, title }: {
  images: PublicImage[];
  title: string;
}) {
  const ordered = [...images].sort((a, b) => Number(b.isCover) - Number(a.isCover) || a.position - b.position);
  const [slide, setSlide] = useState({ selected: 0, previous: null as number | null, direction: 1, revision: 0 });
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const swiped = useRef(false);
  const { selected, previous, direction, revision } = slide;

  const selectImage = useCallback((target: number, step?: number) => {
    if (!images.length)
      return;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setSlide(state => {
      const next = step === undefined ? target : (state.selected + step + images.length) % images.length;
      if (next === state.selected)
        return state;
      // Only retain the latest pair; stale animation events cannot clear a newer slide.
      return {
        selected: next,
        previous: reducedMotion ? null : state.selected,
        direction: step ?? (next > state.selected ? 1 : -1),
        revision: state.revision + 1,
      };
    });
  }, [images.length]);

  function closeGallery() {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setClosing(false);
      setOpen(false);
    } else {
      setClosing(true);
    }
  }

  useEffect(() => {
    if (!open)
      return;
    const element = dialog.current;
    const returnFocus = opener.current;
    const originalOverflow = document.body.style.overflow;
    element?.showModal();
    document.body.style.overflow = "hidden";
    const keydown = (event: KeyboardEvent) => {
      if (element?.classList.contains("is-closing"))
        return;
      if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
        event.preventDefault();
        selectImage(0, event.key === "ArrowRight" ? 1 : -1);
      }
    };
    window.addEventListener("keydown", keydown);
    return () => {
      window.removeEventListener("keydown", keydown);
      document.body.style.overflow = originalOverflow;
      element?.close();
      returnFocus?.focus();
    };
  }, [open, selectImage]);

  useEffect(() => {
    if (open) {
      dialog.current?.querySelector<HTMLButtonElement>('.detail-gallery-strip [aria-pressed="true"]')
        ?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
    }
  }, [selected, open]);

  function startSwipe(event: TouchEvent<HTMLElement>) {
    swiped.current = false;
    const touch = event.touches[0];
    touchStart.current = touch ? { x: touch.clientX, y: touch.clientY } : null;
  }

  function endSwipe(event: TouchEvent<HTMLElement>, suppressClick = false) {
    const start = touchStart.current;
    const touch = event.changedTouches[0];
    touchStart.current = null;
    if (!start || !touch || closing)
      return;
    const distance = touch.clientX - start.x;
    if (Math.abs(distance) > 45 && Math.abs(distance) > Math.abs(touch.clientY - start.y)) {
      swiped.current = suppressClick;
      selectImage(0, distance < 0 ? 1 : -1);
    }
  }

  if (!ordered.length)
    return null;
  const current = ordered[selected];

  function renderSlides(fullscreen = false) {
    return <div className="detail-gallery-stage" data-direction={direction > 0 ? "next" : "previous"}>
      {(previous === null ? [selected] : [previous, selected]).map((index, layer) => {
        const image = ordered[index];
        const outgoing = previous !== null && layer === 0;
        return <picture
          key={`${revision}-${outgoing ? "out" : "in"}`}
          className={`detail-gallery-image${previous === null ? "" : outgoing ? " is-outgoing" : " is-incoming"}`}
          aria-hidden={outgoing || undefined}
          onAnimationEnd={() => {
            if (!outgoing) {
              setSlide(state => state.revision === revision && state.previous !== null
                ? { ...state, previous: null }
                : state);
            }
          }}
        >
          <source
            srcSet={cloudinarySrcSet(image.url, [480, 960, 1440, 2400])}
            sizes={fullscreen ? "100vw" : "(max-width: 900px) 100vw, 70vw"}
          />
          <Image
            src={cloudinaryDelivery(image.url, 1440)}
            alt={outgoing ? "" : image.altText || image.caption || title}
            width={image.width}
            height={image.height}
            unoptimized
            priority={!fullscreen && !outgoing}
          />
        </picture>;
      })}
    </div>;
  }

  function renderThumbnails(fullscreen = false) {
    return <div className="detail-gallery-strip" aria-label="Choose an image">
      {ordered.map((image, index) => <button
        key={image.id}
        type="button"
        aria-label={`Show image ${index + 1}: ${image.caption || title}`}
        aria-pressed={selected === index}
        disabled={fullscreen && closing}
        onClick={event => {
          selectImage(index);
          event.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
        }}
      >
        <Image src={cloudinaryDelivery(image.url, 320)} alt="" width={160} height={105} unoptimized sizes="110px" />
      </button>)}
    </div>;
  }

  return <section className="detail-gallery" aria-label="Property images">
    <button
      className="detail-gallery-main"
      ref={opener}
      type="button"
      onClick={() => {
        if (swiped.current) {
          swiped.current = false;
          return;
        }
        setClosing(false);
        setOpen(true);
      }}
      aria-label={`Open image ${selected + 1} of ${ordered.length} in lightbox`}
      onKeyDown={() => { swiped.current = false; }}
      onTouchStart={startSwipe}
      onTouchEnd={event => endSwipe(event, true)}
      onTouchCancel={() => { touchStart.current = null; }}
    >
      {renderSlides()}
      <span>View gallery <span aria-hidden="true">↗</span></span>
    </button>
    {renderThumbnails()}
    <p className="detail-image-caption" aria-live="polite" aria-atomic="true">
      {selected + 1} / {ordered.length}
      {current.caption && ` · ${current.caption}`}
    </p>
    <dialog
      ref={dialog}
      className={`detail-lightbox${closing ? " is-closing" : ""}`}
      aria-label={`${title} image gallery`}
      onCancel={event => { event.preventDefault(); closeGallery(); }}
      onAnimationEnd={event => {
        if (event.target === event.currentTarget && closing) {
          setClosing(false);
          setOpen(false);
        }
      }}
      onClick={event => {
        if (event.target === event.currentTarget)
          closeGallery();
      }}
    >
      <div className="detail-lightbox-inner">
        <header className="detail-lightbox-header">
          <span className="detail-lightbox-title">{title}</span>
          <button className="detail-lightbox-close" type="button" autoFocus onClick={closeGallery} aria-label="Close gallery">
            <span aria-hidden="true">×</span>
          </button>
        </header>
        <div className="detail-lightbox-viewer">
          <button
            className="detail-lightbox-nav detail-lightbox-previous"
            type="button"
            disabled={ordered.length < 2 || closing}
            onClick={() => selectImage(0, -1)}
            aria-label="Previous image"
          ><span aria-hidden="true">‹</span></button>
          <figure>
            <div
              className="detail-lightbox-image"
              onTouchStart={startSwipe}
              onTouchEnd={event => endSwipe(event)}
              onTouchCancel={() => { touchStart.current = null; }}
            >
              {open && renderSlides(true)}
            </div>
            <figcaption aria-live="polite" aria-atomic="true">
              <span className="detail-lightbox-counter">{selected + 1} / {ordered.length}</span>
              {current.caption && <span className="detail-lightbox-caption">{current.caption}</span>}
            </figcaption>
          </figure>
          <button
            className="detail-lightbox-nav detail-lightbox-next"
            type="button"
            disabled={ordered.length < 2 || closing}
            onClick={() => selectImage(0, 1)}
            aria-label="Next image"
          ><span aria-hidden="true">›</span></button>
        </div>
        {renderThumbnails(true)}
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
