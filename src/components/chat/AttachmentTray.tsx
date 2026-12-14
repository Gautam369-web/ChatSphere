"use client";

import React from "react";
import { Film, FolderArchive, FileText, Music, X } from "lucide-react";
import {
  AttachmentPrepProgress,
  formatFileSize,
  getFileBadgeInfo,
  PreparedAttachment,
} from "@/lib/fileSharing";
import { UploadProgressBar } from "./UploadProgressBar";
import { SurfaceCard } from "@/components/ui/SurfaceCard";

interface AttachmentTrayProps {
  attachments: PreparedAttachment[];
  onRemove: (id: string) => void;
  onClearAll: () => void;
  isProcessing?: boolean;
  progress?: AttachmentPrepProgress | null;
}

/** Preview tray shown above chat composer when pictures, documents, or folders are staged. */
export function AttachmentTray({
  attachments,
  onRemove,
  onClearAll,
  isProcessing = false,
  progress = null,
}: AttachmentTrayProps) {
  if (attachments.length === 0 && !isProcessing) return null;

  return (
    <SurfaceCard className="w-full min-w-0 overflow-hidden mb-2.5 p-2 sm:p-2.5 !rounded-2xl space-y-2">
      <div className="flex items-center justify-between gap-2 px-1">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400 tabular-nums truncate">
          {isProcessing
            ? progress?.label || "Preparing files..."
            : `${attachments.length} ${attachments.length === 1 ? "attachment" : "attachments"} ready`}
        </span>
        {attachments.length > 1 && !isProcessing && (
          <button
            type="button"
            onClick={onClearAll}
            className="text-[11px] font-medium text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
          >
            Clear all
          </button>
        )}
      </div>

      {isProcessing && (
        <div className="px-1">
          <UploadProgressBar
            percent={progress?.percent ?? 15}
            label={progress?.label || "Preparing files..."}
            subtle
          />
        </div>
      )}

      <div className="flex items-center gap-2 overflow-x-auto pb-1 min-w-0">
        {attachments.map((att) => {
          const badge = getFileBadgeInfo(
            att.fileName,
            att.isFolderArchive ? "Folder:" : undefined
          );
          return (
            <div
              key={att.id}
              className="relative group shrink-0 flex items-center gap-2 p-1.5 pr-7 rounded-xl bg-white/75 dark:bg-white/[0.06] border border-black/[0.07] dark:border-white/[0.1] max-w-[200px] sm:max-w-[240px] shadow-xs"
            >
              {att.type === "IMAGE" ? (
                <img
                  src={att.mediaUrl}
                  alt={att.fileName}
                  className="w-11 h-11 rounded-lg object-cover shrink-0 bg-slate-200 dark:bg-slate-900"
                />
              ) : (
                <div className="w-11 h-11 rounded-lg bg-slate-100 dark:bg-slate-900 flex items-center justify-center shrink-0 text-slate-600 dark:text-slate-300">
                  {att.isFolderArchive || badge.category === "folder" ? (
                    <FolderArchive className="w-5 h-5 text-[#9102E0] dark:text-[#BC25FA]" />
                  ) : att.type === "VIDEO" ? (
                    <Film className="w-5 h-5 text-[#7C02C0] dark:text-[#BC25FA]" />
                  ) : att.type === "AUDIO" ? (
                    <Music className="w-5 h-5 text-[#9102E0] dark:text-[#BC25FA]" />
                  ) : (
                    <FileText className="w-5 h-5 text-[#6002A1] dark:text-[#C0C2D0]" />
                  )}
                </div>
              )}

              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                  {att.fileName}
                </p>
                <p className="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums truncate">
                  {att.isFolderArchive && att.folderItemCount
                    ? `${att.folderItemCount} files • ${formatFileSize(att.fileSize)}`
                    : `${badge.label} • ${formatFileSize(att.fileSize)}`}
                </p>
              </div>

              <button
                type="button"
                onClick={() => onRemove(att.id)}
                className="macos-glass-pill absolute top-1.5 right-1.5 w-5 h-5 rounded-full hover:bg-rose-500 hover:text-white text-slate-600 dark:text-slate-200 flex items-center justify-center transition-colors cursor-pointer"
                title="Remove attachment"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          );
        })}
      </div>
    </SurfaceCard>
  );
}
