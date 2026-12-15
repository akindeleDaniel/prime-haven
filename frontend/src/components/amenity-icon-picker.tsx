"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { amenityIconKey, amenityIconOptions, OutlineIcon } from "./property-icons";

type Props = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
};

type Position = { top: number; left: number; width: number; maxHeight: number };

export function AmenityIconPicker({ label, value, onChange, disabled = false }: Props) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<Position | null>(null);
  const selected = amenityIconOptions.find(option => option.key === value);

  useLayoutEffect(() => {
    if (!open)
      return;

    function place() {
      const rect = trigger.current?.getBoundingClientRect();
      if (!rect)
        return;
      const margin = 12;
      const gap = 6;
      const desiredHeight = 252;
      const below = window.innerHeight - rect.bottom - margin - gap;
      const above = rect.top - margin - gap;
      const openAbove = below < desiredHeight && above > below;
      const available = Math.max(0, openAbove ? above : below);
      const height = Math.min(desiredHeight, available);
      const width = Math.min(288, window.innerWidth - margin * 2);
      const left = Math.max(margin, Math.min(rect.left, window.innerWidth - width - margin));
      const top = openAbove ? rect.top - gap - height : rect.bottom + gap;
      setPosition({ top, left, width, maxHeight: height });
    }

    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open)
      return;

    function outside(event: PointerEvent) {
      const target = event.target as Node;
      if (!trigger.current?.contains(target) && !panel.current?.contains(target))
        setOpen(false);
    }

    function escape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        trigger.current?.focus();
      }
    }

    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    panel.current?.querySelector<HTMLButtonElement>("[aria-pressed='true']")?.focus();
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  function choose(key: string) {
    onChange(key);
    setOpen(false);
    trigger.current?.focus();
  }

  return <div className="admin-field staff-amenity-icon-field">
    <span className="staff-amenity-icon-label">{label}</span>
    <button
      ref={trigger}
      type="button"
      className="staff-amenity-picker-trigger"
      aria-label={`${label}: ${selected?.label ?? "No icon"}. Choose icon`}
      aria-expanded={open}
      aria-controls={id}
      disabled={disabled}
      onClick={() => { setPosition(null); setOpen(current => !current); }}
    >
      <OutlineIcon name={amenityIconKey(value)} />
      <span>{selected?.label ?? "No icon"}</span>
    </button>
    {open && position && createPortal(<div
      id={id}
      ref={panel}
      className="staff-amenity-picker-popover"
      role="group"
      aria-label={label}
      style={position}
    >
      <button
        type="button"
        title="No icon"
        aria-label="No icon"
        aria-pressed={!value}
        onClick={() => choose("")}
      ><OutlineIcon name="feature" /></button>
      {amenityIconOptions.map(option => <button
        key={option.key}
        type="button"
        title={option.label}
        aria-label={option.label}
        aria-pressed={value === option.key}
        onClick={() => choose(option.key)}
      ><OutlineIcon name={option.key} /></button>)}
    </div>, document.body)}
  </div>;
}
