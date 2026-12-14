"use client";

import React from "react";
import { formatFileSize } from "@/lib/fileSharing";

interface UploadProgressBarProps {
  percent: number;
  label?: string;
  fileSize?: number | null;
  subtle?: boolean;
}

/** Shared compact progress bar rendered while preparing or sending files, media, and folders. */
export function UploadProgressBar({
  percent,
  label = "Sending",
  fileSize,
  subtle = false,
}: UploadProgressBarProps) {
  const clamped = Math.max(2, Math.min(100, Math.round(percent)));
  const uploadedSize =
    fileSize && fileSize > 0
      ? `${formatFileSize(Math.round((clamped / 100) * fileSize))} / ${formatFileSize(fileSize)}`
      : null;

  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={clamped}
      className={`w-full min-w-[140px] space-y-1 ${subtle ? "" : "mt-1.5"}`}
    >
      <div className="flex items-center justify-between gap-2 text-[10.5px] font-medium leading-none tabular-nums opacity-85">
        <span className="truncate">
          {label}
          {uploadedSize ? ` • ${uploadedSize}` : ""}
        </span>
        <span className="shrink-0 font-semibold">{clamped}%</span>
      </div>
      <div className="h-1.5 w-full rounded-full bg-black/10 dark:bg-white/15 overflow-hidden">
        <div
          className="h-full rounded-full bg-[#1DAB61] dark:bg-[#25D366] transition-[width] duration-150 ease-out"
          style={{ width: `${clamped}%` }}
        />
      </div>
    </div>
  );
}
