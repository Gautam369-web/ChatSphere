"use client";

import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Download, X, ZoomIn, ZoomOut } from "lucide-react";
import { formatFileSize } from "@/lib/fileSharing";

interface MediaLightboxProps {
  src: string | null;
  fileName?: string | null;
  fileSize?: number | null;
  onClose: () => void;
}

/** Fullscreen responsive image lightbox with zoom and reliable direct download. */
export function MediaLightbox({ src, fileName, fileSize, onClose }: MediaLightboxProps) {
  const [zoomed, setZoomed] = useState(false);

  useEffect(() => {
    setZoomed(false);
    if (!src) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [src, onClose]);

  if (!src || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[100] bg-slate-950/90 backdrop-blur-md flex flex-col animate-in fade-in duration-150"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={fileName || "Image preview"}
    >
      {/* Top Bar */}
      <div
        className="flex items-center justify-between gap-3 px-4 py-3 border-b border-white/10 bg-slate-950/60 shrink-0"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-white truncate">
            {fileName || "Shared Picture"}
          </p>
          {fileSize ? (
            <p className="text-xs text-slate-400 tabular-nums">{formatFileSize(fileSize)}</p>
          ) : null}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setZoomed((z) => !z)}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
            title={zoomed ? "Zoom out" : "Zoom in"}
          >
            {zoomed ? <ZoomOut className="w-4 h-4" /> : <ZoomIn className="w-4 h-4" />}
          </button>

          <a
            href={src}
            download={fileName || "picture.png"}
            className="min-h-[40px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors"
            title="Download Picture"
          >
            <Download className="w-4 h-4 shrink-0" />
            <span className="hidden sm:inline">Download</span>
          </a>

          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-white/10 hover:bg-rose-500/80 text-white transition-colors cursor-pointer"
            title="Close preview"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Image Viewport */}
      <div
        className="flex-1 overflow-auto flex items-center justify-center p-4 sm:p-8"
        onClick={onClose}
      >
        <img
          src={src}
          alt={fileName || "Shared picture"}
          onClick={(e) => {
            e.stopPropagation();
            setZoomed((z) => !z);
          }}
          className={`rounded-xl shadow-2xl object-contain transition-transform duration-200 select-none ${
            zoomed
              ? "max-w-none max-h-none scale-125 cursor-zoom-out"
              : "max-w-full max-h-[82dvh] cursor-zoom-in"
          }`}
        />
      </div>
    </div>,
    document.body
  );
}
