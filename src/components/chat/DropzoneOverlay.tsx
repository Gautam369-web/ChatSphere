"use client";

import React from "react";
import { FolderArchive, FileText, Image as ImageIcon, UploadCloud } from "lucide-react";

interface DropzoneOverlayProps {
  visible: boolean;
  accent?: "indigo" | "emerald";
}

/** Non-blocking visual overlay displayed while dragging files or folders over a chat panel. */
export function DropzoneOverlay({ visible, accent = "indigo" }: DropzoneOverlayProps) {
  if (!visible) return null;

  const borderClass =
    accent === "emerald"
      ? "border-emerald-500 bg-emerald-500/10"
      : "border-indigo-500 bg-indigo-500/10";
  const iconBgClass =
    accent === "emerald"
      ? "bg-emerald-600 shadow-emerald-600/30"
      : "bg-indigo-600 shadow-indigo-600/30";

  return (
    <div
      className={`pointer-events-none absolute inset-3 z-50 rounded-3xl border-2 border-dashed ${borderClass} backdrop-blur-md bg-white/85 dark:bg-slate-950/85 flex flex-col items-center justify-center p-6 text-center shadow-2xl animate-in fade-in duration-150`}
    >
      <div
        className={`w-16 h-16 rounded-2xl ${iconBgClass} text-white flex items-center justify-center shadow-xl mb-4`}
      >
        <UploadCloud className="w-8 h-8" />
      </div>
      <h3 className="text-lg font-bold text-slate-900 dark:text-white">
        Drop to share instantly
      </h3>
      <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-1.5 max-w-sm leading-relaxed">
        Supports pictures, videos, documents, any file type, and entire folders (auto-zipped cleanly).
      </p>

      <div className="flex flex-wrap items-center justify-center gap-2 mt-4">
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-200/80 dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200">
          <ImageIcon className="w-3.5 h-3.5" />
          Pictures & Videos
        </span>
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-200/80 dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200">
          <FileText className="w-3.5 h-3.5" />
          PDF / Docs / All Files
        </span>
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-200/80 dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200">
          <FolderArchive className="w-3.5 h-3.5" />
          Folders
        </span>
      </div>
    </div>
  );
}
