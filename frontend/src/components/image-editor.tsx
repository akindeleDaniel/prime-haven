"use client";

import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { imageContentType, imageFileError, safeImageFileName } from "@/lib/property-gallery";
import { imageDragDelta, PREVIEW_HEIGHT, PREVIEW_WIDTH } from "@/lib/image-editor-drag";
import "./image-editor.css";

type Mode = "profile" | "property";

type Props = {
  file: File;
  mode: Mode;
  onSave: (file: File) => void;
  onCancel: () => void;
  onSkip?: () => void;
  position?: string;
};

type Frame = {
  width: number;
  height: number;
  left: number;
  top: number;
};

export function cropFrame(mode: Mode, widthPercent: number, heightPercent: number): Frame {
  const width = mode === "profile" ? 370 : Math.round(PREVIEW_WIDTH * widthPercent / 100);
  const height = mode === "profile" ? 370 : Math.round(PREVIEW_HEIGHT * heightPercent / 100);
  return { width, height, left: (PREVIEW_WIDTH - width) / 2, top: (PREVIEW_HEIGHT - height) / 2 };
}

export function outputSize(frame: Frame, sourceWidth: number, sourceHeight: number, rotation: number, zoom: number) {
  const turned = rotation % 180 !== 0;
  const rotatedWidth = turned ? sourceHeight : sourceWidth;
  const rotatedHeight = turned ? sourceWidth : sourceHeight;
  const scale = Math.max(frame.width / rotatedWidth, frame.height / rotatedHeight) * zoom;
  const width = Math.min(3200, Math.max(1, Math.round(frame.width / scale)));
  return { width, height: Math.max(1, Math.round(width * frame.height / frame.width)), scale };
}

export function panLimits(frame: Frame, sourceWidth: number, sourceHeight: number, rotation: number, zoom: number) {
  const scale = outputSize(frame, sourceWidth, sourceHeight, rotation, zoom).scale;
  const turned = rotation % 180 !== 0;
  return {
    x: Math.max(0, ((turned ? sourceHeight : sourceWidth) * scale - frame.width) / 2),
    y: Math.max(0, ((turned ? sourceWidth : sourceHeight) * scale - frame.height) / 2)
  };
}

function paint(canvas: HTMLCanvasElement, image: ImageBitmap, frame: Frame, rotation: number, zoom: number, x: number, y: number, exportMode = false) {
  const context = canvas.getContext("2d");
  if (!context)
    throw new Error("This image could not be prepared. Try another image.");
  const factor = exportMode ? canvas.width / frame.width : 1;
  const output = outputSize(frame, image.width, image.height, rotation, zoom);
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.save();
  try {
    if (exportMode) {
      context.scale(factor, factor);
      context.translate(-frame.left, -frame.top);
    }
    context.beginPath();
    context.rect(frame.left, frame.top, frame.width, frame.height);
    context.clip();
    const limits = panLimits(frame, image.width, image.height, rotation, zoom);
    context.translate(PREVIEW_WIDTH / 2 + Math.max(-limits.x, Math.min(limits.x, x)), PREVIEW_HEIGHT / 2 + Math.max(-limits.y, Math.min(limits.y, y)));
    context.rotate(rotation * Math.PI / 180);
    context.scale(output.scale, output.scale);
    context.drawImage(image, -image.width / 2, -image.height / 2);
  } finally {
    context.restore();
  }
  if (!exportMode) {
    context.fillStyle = "rgba(16, 15, 15, .56)";
    context.fillRect(0, 0, PREVIEW_WIDTH, frame.top);
    context.fillRect(0, frame.top + frame.height, PREVIEW_WIDTH, PREVIEW_HEIGHT - frame.top - frame.height);
    context.fillRect(0, frame.top, frame.left, frame.height);
    context.fillRect(frame.left + frame.width, frame.top, PREVIEW_WIDTH - frame.left - frame.width, frame.height);
    context.strokeStyle = "#fff";
    context.lineWidth = 2;
    context.strokeRect(frame.left + 1, frame.top + 1, frame.width - 2, frame.height - 2);
  }
}

function paintOriginalPreview(canvas: HTMLCanvasElement, image: ImageBitmap) {
  const context = canvas.getContext("2d");
  if (!context)
    throw new Error("This image could not be previewed. Try another image.");
  const scale = Math.min(canvas.width / image.width, canvas.height / image.height);
  const width = image.width * scale;
  const height = image.height * scale;
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);
}

export function ImageEditor({ file, mode, onSave, onCancel, onSkip, position }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const preview = useRef<HTMLCanvasElement>(null);
  const image = useRef<ImageBitmap | null>(null);
  const pointer = useRef<{
    id: number;
    x: number;
    y: number;
  } | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [rotation, setRotation] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [x, setX] = useState(0);
  const [y, setY] = useState(0);
  const [widthPercent, setWidthPercent] = useState(90);
  const [heightPercent, setHeightPercent] = useState(88);
  const [keepOriginal, setKeepOriginal] = useState(mode === "property");
  const frame = useMemo(() => cropFrame(mode, widthPercent, heightPercent), [mode, widthPercent, heightPercent]);
  useEffect(() => {
    const element = dialog.current;
    const active = document.activeElement as HTMLElement | null;
    if (element && !element.open)
      element.showModal();
    return () => { element?.close(); active?.focus(); };
  }, []);
  useEffect(() => {
    let active = true;
    createImageBitmap(file).then(bitmap => {
      if (!active) {
        bitmap.close();
        return;
      }
      image.current = bitmap;
      setReady(true);
      setError("");
    }).catch(() => {
      if (active)
        setError("This image could not be opened. Choose a valid JPEG, PNG or WebP file.");
    });
    return () => { active = false; image.current?.close(); image.current = null; };
  }, [file]);
  useEffect(() => {
    if (!ready || !image.current || !canvas.current)
      return;
    try {
      if (mode === "property" && keepOriginal)
        paintOriginalPreview(canvas.current, image.current);
      else
        paint(canvas.current, image.current, frame, rotation, zoom, x, y);
      if (mode === "profile" && preview.current) {
        const previewCanvas = preview.current;
        const ctx = previewCanvas.getContext("2d");
        if (!ctx)
          throw new Error("This image could not be previewed. Try another image.");
        const temp = document.createElement("canvas");
        temp.width = frame.width;
        temp.height = frame.height;
        try {
          paint(temp, image.current, frame, rotation, zoom, x, y, true);
          ctx.clearRect(0, 0, previewCanvas.width, previewCanvas.height);
          ctx.save();
          try {
            ctx.beginPath();
            ctx.arc(64, 64, 64, 0, 2 * Math.PI);
            ctx.clip();
            ctx.drawImage(temp, 0, 0, 128, 128);
          } finally {
            ctx.restore();
          }
        } finally {
          temp.width = 0;
          temp.height = 0;
        }
      }
    } catch {
      image.current?.close();
      image.current = null;
      setReady(false);
      setError("This image could not be previewed. Try another image or skip it. Your other changes are still here.");
    }
  }, [ready, mode, keepOriginal, frame, rotation, zoom, x, y]);
  function reset() { setRotation(0); setZoom(1); setX(0); setY(0); setWidthPercent(90); setHeightPercent(88); setKeepOriginal(mode === "property"); }
  function drag(event: PointerEvent<HTMLCanvasElement>) {
    const previous = pointer.current;
    if (keepOriginal || !previous || previous.id !== event.pointerId)
      return;
    const bounds = event.currentTarget.getBoundingClientRect();
    if (!bounds.width || !bounds.height)
      return;
    const delta = imageDragDelta(previous, { x: event.clientX, y: event.clientY }, bounds.width, bounds.height);
    pointer.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
    setX(value => value + delta.x);
    setY(value => value + delta.y);
  }
  async function save() {
    if (saving || !image.current)
      return;
    setSaving(true);
    setError("");
    try {
      const size = outputSize(frame, image.current.width, image.current.height, rotation, zoom);
      const longest = mode === "profile" ? 512 : 2400;
      const sourceWidth = keepOriginal && mode === "property" ? image.current.width : size.width;
      const sourceHeight = keepOriginal && mode === "property" ? image.current.height : size.height;
      // Limit output dimensions without enlarging smaller source images.
      const factor = Math.min(1, longest / Math.max(sourceWidth, sourceHeight));
      const output = document.createElement("canvas");
      output.width = Math.max(1, Math.round(sourceWidth * factor));
      output.height = Math.max(1, Math.round(sourceHeight * factor));
      let blob: Blob | null;
      try {
        if (keepOriginal && mode === "property") {
          const context = output.getContext("2d");
          if (!context)
            throw new Error("This image could not be prepared.");
          context.drawImage(image.current, 0, 0, output.width, output.height);
        } else
          paint(output, image.current, frame, rotation, zoom, x, y, true);
        // Canvas export strips source EXIF/GPS. Stop as soon as the quality target is met.
        const target = mode === "profile" ? 150_000 : 800_000;
        blob = null;
        for (const quality of [.86, .8, .74, .68]) {
          blob = await new Promise<Blob | null>(resolve => output.toBlob(resolve, "image/webp", quality));
          if (!blob || blob.type !== "image/webp")
            blob = await new Promise<Blob | null>(resolve => output.toBlob(resolve, "image/jpeg", quality));
          if (blob && blob.size <= target)
            break;
        }
      } finally {
        output.width = 0;
        output.height = 0;
      }
      if (!blob || !["image/jpeg", "image/png", "image/webp"].includes(blob.type) || await imageContentType(blob) !== blob.type)
        throw new Error("Your browser could not export this image in a supported format.");
      const edited = new File([blob], safeImageFileName(blob.type), { type: blob.type });
      const validation = imageFileError(edited);
      if (validation)
        throw new Error(validation);
      onSave(edited);
    } catch (caught) {
      setError(caught instanceof DOMException ? "The edited image could not be prepared. Try a smaller crop or keep the original." : caught instanceof Error ? caught.message : "The edited image could not be prepared. Try a smaller crop or keep the original.");
      setSaving(false);
    }
  }
  return <dialog ref={dialog} className="image-editor-dialog" aria-labelledby="image-editor-title" onCancel={event => {
    event.preventDefault(); if (!saving)
      onCancel();
  }}>
    <div className="image-editor-body">
    <div className="image-editor-heading">
      <div>
        <p className="admin-eyebrow">IMAGE PREPARATION{position ? ` · ${position}` : ""}
        </p>
        <h2 id="image-editor-title">
          {mode === "profile" ? "Edit profile photo" : "Prepare property image"}
        </h2>
        <p>
          {mode === "profile" ? "Move and zoom the image to choose what appears in your round avatar." : "Crop the image or keep its original framing. Captions and cover selection come next."}
        </p>
      </div>
      <button type="button" className="image-editor-close" aria-label="Cancel image editing" disabled={saving} onClick={onCancel}>×</button>
    </div>
    <div className="image-editor-layout">
      <div className="image-editor-workspace">
        <canvas ref={canvas} width={PREVIEW_WIDTH} height={PREVIEW_HEIGHT} className="image-editor-canvas" role="img" tabIndex={keepOriginal ? -1 : 0} aria-label={keepOriginal ? "Full image preview with original framing." : "Image crop preview. Drag to reposition, or focus and use arrow keys."} onKeyDown={event => {
      if (keepOriginal)
        return; if (event.key === "ArrowLeft")
        setX(value => value - 10);
      else if (event.key === "ArrowRight")
        setX(value => value + 10);
      else if (event.key === "ArrowUp")
        setY(value => value - 10);
      else if (event.key === "ArrowDown")
        setY(value => value + 10);
      else
        return; event.preventDefault();
    }} onPointerDown={event => {
      if (keepOriginal)
        return; event.currentTarget.setPointerCapture(event.pointerId); pointer.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
    }} onPointerMove={drag} onPointerUp={() => { pointer.current = null; }} onPointerCancel={() => { pointer.current = null; }} />
      </div>
      <div className="image-editor-controls">
        {mode === "profile" && <div className="image-editor-round-preview">
          <canvas ref={preview} width={128} height={128} aria-label="Circular profile preview" role="img" />
          <span>Profile preview</span>
        </div>}
        {mode === "property" && <label className="agent-check">
          <input type="checkbox" checked={keepOriginal} onChange={event => setKeepOriginal(event.target.checked)} />Keep original image</label>}
        <fieldset disabled={!ready || keepOriginal}>
          <legend>Adjust image</legend>
          <div className="image-editor-rotate">
            <button className="admin-button secondary" type="button" onClick={() => setRotation(value => (value + 270) % 360)}>↶ Rotate left</button>
            <button className="admin-button secondary" type="button" onClick={() => setRotation(value => (value + 90) % 360)}>Rotate right ↷</button>
          </div>
          <label>Zoom <input type="range" min="1" max="3" step="0.05" value={zoom} onChange={event => setZoom(Number(event.target.value))} />
            <span>
              {Math.round(zoom * 100)}%</span>
          </label>
          {mode === "property" && <>
            <label>Crop width <input type="range" min="40" max="100" step="1" value={widthPercent} onChange={event => setWidthPercent(Number(event.target.value))} />
              <span>
                {widthPercent}%</span>
            </label>
            <label>Crop height <input type="range" min="40" max="100" step="1" value={heightPercent} onChange={event => setHeightPercent(Number(event.target.value))} />
              <span>
                {heightPercent}%</span>
            </label>
          </>}
        </fieldset>
        <button className="admin-button secondary" type="button" onClick={reset} disabled={!ready || saving}>Reset edits</button>
      </div>
    </div>
    {error && <p className="admin-alert error" role="alert">
      {error}
    </p>}
    </div>
    <div className="image-editor-actions">
      <button className="admin-button secondary" type="button" disabled={saving} onClick={onCancel}>Cancel</button>
      {error && onSkip && <button className="admin-button secondary" type="button" disabled={saving} onClick={onSkip}>Skip this image</button>}
      <button className="admin-button" type="button" disabled={!ready || saving} onClick={() => void save()}>
        {saving ? "Preparing…" : mode === "profile" ? "Use this photo" : "Use this image"}
      </button>
    </div>
  </dialog>;
}
