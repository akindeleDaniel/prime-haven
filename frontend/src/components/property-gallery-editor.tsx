"use client";

import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { agentRequest, AgentRequestError, agentError } from "@/lib/agent-client";
import { galleryErrors, imageLabel, MAX_IMAGES, moveImage, removeImage, safeImageFileName, selectImageFiles, sendImageBytes, verifyImage, type GalleryItem, type SignedUpload } from "@/lib/property-gallery";
import { ArchLoader } from "./arch-loader";
import { ImageEditor } from "./image-editor";

export function PropertyGalleryEditor({ items, setItems, ensureDraft, disabled, errors, onBusyChange, submissionOnly = false }: {
  items: GalleryItem[];
  setItems: Dispatch<SetStateAction<GalleryItem[]>>;
  ensureDraft: () => Promise<string>;
  disabled: boolean;
  errors: Record<string, string>;
  onBusyChange: (busy: boolean) => void;
  submissionOnly?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [dropActive, setDropActive] = useState(false);
  const [selectionErrors, setSelectionErrors] = useState<string[]>([]);
  const [announcement, setAnnouncement] = useState("");
  const [selection, setSelection] = useState<{
    files: File[];
    index: number;
    prepared: File[];
  } | null>(null);
  const lock = useRef(false);
  const controller = useRef<AbortController | null>(null);
  const objectUrls = useRef(new Set<string>());
  useEffect(() => {
    // Abort in-flight uploads and release previews when the editor unmounts.
    const urls = objectUrls.current;
    return () => {
      controller.current?.abort(); for (const url of urls)
        URL.revokeObjectURL(url);
    };
  }, []);
  useEffect(() => {
    const inUse = new Set(items.map(item => item.url));
    for (const url of objectUrls.current) {
      if (inUse.has(url))
        continue;
      URL.revokeObjectURL(url);
      objectUrls.current.delete(url);
    }
  }, [items]);
  function patch(key: string, changes: Partial<GalleryItem>) { setItems(previous => previous.map(item => item.key === key ? { ...item, ...changes } : item)); }
  async function upload(queue: GalleryItem[]) {
    if (lock.current || disabled)
      return;
    lock.current = true;
    setBusy(true);
    onBusyChange(true);
    const abort = new AbortController();
    controller.current = abort;
    try {
      const propertyId = await ensureDraft();
      for (const item of queue) {
        if (abort.signal.aborted)
          break;
        let assetId = item.assetId;
        try {
          // Retry verification first: a provider upload may have succeeded before the response failed.
          patch(item.key, { state: "verifying", error: undefined });
          // A timed-out byte upload may have succeeded: verify that same scoped asset first.
          if (assetId) {
            try {
              const verified = await verifyImage(propertyId, assetId, abort.signal);
              patch(item.key, { state: "ready", assetId, url: verified.url, progress: 100, file: undefined });
              continue;
            } catch (caught) {
              if (!(caught instanceof AgentRequestError) || ![409, 422].includes(caught.status))
                throw caught;
            }
          }
          if (!item.file)
            throw new Error("Reselect this image to upload it again.");
          patch(item.key, { state: "uploading", progress: 0 });
          const { payload } = await agentRequest<{
            data: SignedUpload;
          }>(`/api/v1/properties/${propertyId}/uploads`, { method: "POST", body: { fileName: safeImageFileName(item.file.type), byteSize: item.file.size, mimeType: item.file.type } }, abort.signal);
          assetId = payload.data.assetId;
          patch(item.key, { assetId });
          await sendImageBytes(payload.data, item.file, progress => patch(item.key, { progress }), abort.signal);
          patch(item.key, { state: "verifying", progress: 100 });
          const verified = await verifyImage(propertyId, assetId, abort.signal);
          patch(item.key, { state: "ready", url: verified.url, progress: 100, file: undefined });
        } catch (caught) {
          if (!abort.signal.aborted)
            patch(item.key, { state: "failed", assetId, error: caught instanceof AgentRequestError ? caught.status >= 500 ? "The image service is temporarily unavailable. Your draft is saved; retry later." : agentError(caught) : "The image could not be processed. Your draft is saved. Retry or remove this image." });
          if (caught instanceof AgentRequestError && [401, 403, 404, 429].includes(caught.status)) {
            for (const remaining of queue.slice(queue.indexOf(item) + 1))
              patch(remaining.key, { state: "failed", error: "Upload paused. Check your session or wait a minute before retrying." });
            break;
          }
        }
      }
    } catch (caught) {
      for (const item of queue)
        patch(item.key, { state: "failed", error: agentError(caught) });
    } finally {
      if (!abort.signal.aborted) {
        setBusy(false);
        onBusyChange(false);
      }
      lock.current = false;
    }
  }
  function queueFiles(selected: File[]) {
    const queue = selected.map((file, index): GalleryItem => {
      const url = URL.createObjectURL(file);
      objectUrls.current.add(url);
      return { key: crypto.randomUUID(), file, url, caption: "", altText: "", isCover: !items.length && index === 0, state: "queued", progress: 0 };
    });
    setItems(previous => [...previous, ...queue]);
    if (queue.length)
      void upload(queue);
  }
  function choose(files: FileList | File[]) {
    if (busy || disabled || lock.current)
      return;
    const { accepted, errors } = selectImageFiles(Array.from(files), MAX_IMAGES - items.length);
    setSelectionErrors(errors);
    if (accepted.length)
      setSelection({ files: accepted, index: 0, prepared: [] });
  }
  function advanceSelection(preparedFile?: File) {
    if (!selection)
      return;
    const prepared = preparedFile ? [...selection.prepared, preparedFile] : selection.prepared;
    if (selection.index + 1 === selection.files.length) {
      setSelection(null);
      queueFiles(prepared);
    } else
      setSelection({ ...selection, index: selection.index + 1, prepared });
  }
  function move(index: number, direction: -1 | 1) {
    setItems(previous => moveImage(previous, index, direction));
    setAnnouncement(`Image moved to position ${index + direction + 1}.`);
  }
  const localErrors = galleryErrors(items);
  const failedUploads = items.filter(item => item.state === "failed").length;
  return <section className="admin-card agent-form-section property-gallery-editor" aria-labelledby="gallery-title" id="draft-gallery" tabIndex={-1}>
    <div className="admin-section-heading">
      <div>
        <p className="admin-eyebrow">05 · PROPERTY IMAGES</p>
        <h2 id="gallery-title">Tell the story in pictures</h2>
      </div>
      <span className="admin-badge">
        {items.filter(item => item.state === "ready").length} ready / {items.length} selected</span>
    </div>
    <p className="admin-fine-print">JPEG, PNG or WebP · Up to 5 MB each · Maximum 15 images. Submission requires at least 3 uploaded images and one cover. Use fictional or licensed images.</p>
    <div className={`property-upload-zone${dropActive ? " is-dragging" : ""}`} onDragOver={event => {
      event.preventDefault(); if (!disabled && !busy && !selection)
        setDropActive(true);
    }} onDragLeave={() => setDropActive(false)} onDrop={event => { event.preventDefault(); setDropActive(false); choose(event.dataTransfer.files); }}>
      <svg viewBox="0 0 32 32" fill="none" aria-hidden="true">
        <path d="M7 22v5h18v-5M16 23V5m-7 7 7-7 7 7" />
      </svg>
      <strong>Drag images here</strong>
      <span>or select several files from your device</span>
      <label className="admin-button secondary property-file-label">Select images<input type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={disabled || busy || !!selection || items.length >= MAX_IMAGES} aria-label="Select property images" onChange={event => {
        if (event.target.files)
          choose(event.target.files); event.target.value = "";
      }} />
      </label>
    </div>
    {selectionErrors.length > 0 && <div className="admin-alert error" role="alert">
      <p>
        {selectionErrors.length} {selectionErrors.length === 1 ? "image was" : "images were"} skipped. See the reasons below.</p>
      <ul>
        {selectionErrors.map((message, index) => <li key={index}>
          {message}
        </li>)}
      </ul>
    </div>}
    {failedUploads > 0 && <p className="admin-alert error" role="alert">
      {failedUploads} {failedUploads === 1 ? "image needs" : "images need"} attention. Retry each image below or remove it.</p>}
    {errors.gallery && <p className="admin-alert error" role="alert">
      {errors.gallery}
    </p>}
    <p className="property-gallery-hint">
      {submissionOnly ? "Images are checked before they can be added. Gallery changes appear after you submit the full listing for review." : "Images are checked before they can be added. Save the draft to keep gallery changes. If an upload fails, your property details stay in the editor."}
    </p>
    <p className="property-sr-only" role="status" aria-live="polite">
      {announcement}
    </p>
    {selection && <ImageEditor
      key={selection.index}
      file={selection.files[selection.index]!}
      mode="property"
      position={`${selection.index + 1} of ${selection.files.length}`}
      onCancel={() => setSelection(null)}
      onSkip={() => { setSelectionErrors(previous => [...previous, `${imageLabel(selection.files[selection.index]!.name, selection.index)}: This image could not be opened or prepared. Export it again, then retry.`]); advanceSelection(); }}
      onSave={file => advanceSelection(file)}
     />}
    <ol className="property-gallery-grid">
      {items.map((item, index) => <li key={item.key} className="property-image-card">
      <figure>
          {/* Blob previews and server-verified delivery URLs must not pass through the public image optimizer. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={item.url}
          alt={item.altText.trim() || item.caption.trim() || "Selected image awaiting a descriptive caption"}
          width={480}
          height={320}
         />
        <figcaption>
            {index + 1}. {item.caption || "Caption needed"}
            {item.isCover && <span className="admin-badge">Cover</span>}
          </figcaption>
      </figure>
      <div className="property-image-fields">
          <div className="property-upload-status" role="status">
            {item.state === "ready" ? submissionOnly ? "Ready to submit" : "Ready to save" : item.state === "failed" ? "Upload failed" : item.state === "queued" ? "Waiting to upload…" : item.state === "verifying" ? <>
              <ArchLoader label="Checking image" />Checking the uploaded image…</> : <>
              <ArchLoader label="Uploading image" />
              {item.progress < 100 ? `Uploading image: ${item.progress}%` : "Upload sent · checking image…"}
            </>}
          </div>
        {item.state === "uploading" && <progress max={100} value={item.progress} aria-label={`Upload progress for image ${index + 1}`} />}
        {item.error && <div className="property-image-error" role="alert">
            <p>Image {index + 1}: {item.error}
            </p>
            <button className="admin-button secondary" type="button" disabled={disabled || busy} onClick={() => void upload([item])}>Retry upload</button>
          </div>}
        <div className="admin-field">
            <label htmlFor={`draft-gallery.${index}.caption`}>Caption</label>
            <input
          id={`draft-gallery.${index}.caption`}
          value={item.caption}
          maxLength={200}
          disabled={disabled}
          placeholder="e.g. Master bedroom or Garage"
          aria-invalid={!!errors[`gallery.${index}.caption`]}
          aria-describedby={errors[`gallery.${index}.caption`] ? `gallery-caption-error-${index}` : undefined}
          onChange={event => patch(item.key, { caption: event.target.value })}
         />
            {errors[`gallery.${index}.caption`] && <small className="admin-field-error" id={`gallery-caption-error-${index}`}>
              {errors[`gallery.${index}.caption`]}
            </small>}
          </div>
        <div className="admin-field">
            <label htmlFor={`draft-gallery.${index}.altText`}>Alternative text</label>
            <input
          id={`draft-gallery.${index}.altText`}
          value={item.altText}
          maxLength={200}
          disabled={disabled}
          aria-invalid={!!errors[`gallery.${index}.altText`]}
          aria-describedby={`gallery-alt-help-${index}`}
          placeholder="Defaults to the descriptive caption"
          onChange={event => patch(item.key, { altText: event.target.value })}
         />
            <small id={`gallery-alt-help-${index}`} className={errors[`gallery.${index}.altText`] ? "admin-field-error" : undefined}>
              {errors[`gallery.${index}.altText`] || "Describe the room or feature for people using screen readers. Leave blank to use the caption."}
            </small>
          </div>
        <label className="agent-check">
            <input
          type="radio"
          name="gallery-cover"
          checked={item.isCover}
          disabled={disabled || busy}
          onChange={() => setItems(previous => previous.map(image => ({ ...image, isCover: image.key === item.key })))}
         />Use as cover image</label>
        <div className="property-image-actions">
            <button
          className="admin-button secondary"
          type="button"
          disabled={disabled || busy || index === 0}
          onClick={() => move(index, -1)}
          aria-label={`Move image ${index + 1} earlier`}
        >↑ Earlier</button>
            <button
          className="admin-button secondary"
          type="button"
          disabled={disabled || busy || index === items.length - 1}
          onClick={() => move(index, 1)}
          aria-label={`Move image ${index + 1} later`}
        >↓ Later</button>
            <button
          className="admin-text-link"
          type="button"
          disabled={disabled || busy}
          onClick={() => { setItems(previous => removeImage(previous, item.key)); setAnnouncement(`Image ${index + 1} removed from the gallery. ${submissionOnly ? "Submit for review" : "Save"} to apply this change.`); }}
        >Remove</button>
          </div>
        {!!localErrors[`gallery.${index}.caption`] && !errors[`gallery.${index}.caption`] && <p className="admin-fine-print">A descriptive caption is needed before {submissionOnly ? "submitting" : "saving"} this gallery.</p>}
      </div>
      </li>)}
    </ol>
  </section>;
}
