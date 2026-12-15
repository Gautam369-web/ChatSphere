"use client";

import React from "react";
import { FolderArchive, FileText, Image as ImageIcon, UploadCloud } from "lucide-react";
import { SurfaceCard } from "@/components/ui/SurfaceCard";

interface DropzoneOverlayProps {
  visible: boolean;
  accent?: "indigo" | "emerald";
}

/** Non-blocking visual overlay displayed while dragging files or folders over a chat panel. */
export function DropzoneOverlay({ visible, accent = "indigo" }: DropzoneOverlayProps) {
  if (!visible) return null;

  const borderClass =
    accent === "emerald"
      ? "border-[#BC25FA]/80"
      : "border-[#9102E0]/80";
  const iconBgClass =
    accent === "emerald"
      ? "bg-[#7C02C0] shadow-[#7C02C0]/30"
      : "bg-[#9102E0] shadow-[#9102E0]/30";

  return (
    <SurfaceCard
      variant="elevated"
      className={`pointer-events-none absolute inset-3 z-50 border-2 border-dashed ${borderClass} flex flex-col items-center justify-center p-6 text-center animate-in fade-in duration-150`}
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
        <span className="bg-black/[0.05] dark:bg-white/[0.08] border border-black/[0.08] dark:border-white/[0.12] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium text-slate-700 dark:text-slate-200">
          <ImageIcon className="w-3.5 h-3.5" />
          Pictures & Videos
        </span>
        <span className="bg-black/[0.05] dark:bg-white/[0.08] border border-black/[0.08] dark:border-white/[0.12] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium text-slate-700 dark:text-slate-200">
          <FileText className="w-3.5 h-3.5" />
          PDF / Docs / All Files
        </span>
        <span className="bg-black/[0.05] dark:bg-white/[0.08] border border-black/[0.08] dark:border-white/[0.12] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium text-slate-700 dark:text-slate-200">
          <FolderArchive className="w-3.5 h-3.5" />
          Folders
        </span>
      </div>
    </SurfaceCard>
  );
}
