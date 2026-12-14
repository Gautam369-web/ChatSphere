"use client";

import React from "react";
import {
  Archive,
  Code2,
  Download,
  FileSpreadsheet,
  FileText,
  FolderArchive,
  Music,
  Presentation,
} from "lucide-react";
import { FileCategory, formatFileSize, getFileBadgeInfo } from "@/lib/fileSharing";

interface AttachmentBadgeCardProps {
  fileName?: string | null;
  fileSize?: number | null;
  mediaUrl?: string | null;
  content?: string | null;
  isMine?: boolean;
}

const CATEGORY_STYLES: Record<FileCategory, { bg: string; text: string }> = {
  folder: { bg: "bg-amber-500/20", text: "text-amber-400" },
  pdf: { bg: "bg-rose-500/20", text: "text-rose-400" },
  word: { bg: "bg-blue-500/20", text: "text-blue-400" },
  sheet: { bg: "bg-emerald-500/20", text: "text-emerald-400" },
  slides: { bg: "bg-orange-500/20", text: "text-orange-400" },
  archive: { bg: "bg-amber-500/20", text: "text-amber-300" },
  code: { bg: "bg-violet-500/20", text: "text-violet-400" },
  audio: { bg: "bg-teal-500/20", text: "text-teal-400" },
  video: { bg: "bg-indigo-500/20", text: "text-indigo-400" },
  image: { bg: "bg-pink-500/20", text: "text-pink-400" },
  text: { bg: "bg-slate-500/20", text: "text-slate-300" },
  file: { bg: "bg-indigo-500/20", text: "text-indigo-300" },
};

function CategoryIcon({ category, className }: { category: FileCategory; className: string }) {
  switch (category) {
    case "folder":
      return <FolderArchive className={className} />;
    case "sheet":
      return <FileSpreadsheet className={className} />;
    case "slides":
      return <Presentation className={className} />;
    case "archive":
      return <Archive className={className} />;
    case "code":
      return <Code2 className={className} />;
    case "audio":
      return <Music className={className} />;
    default:
      return <FileText className={className} />;
  }
}

/** Color-coded document / folder / archive card with reliable filename download. */
export function AttachmentBadgeCard({
  fileName,
  fileSize,
  mediaUrl,
  content,
  isMine = false,
}: AttachmentBadgeCardProps) {
  const { label, category } = getFileBadgeInfo(fileName, content);
  const style = CATEGORY_STYLES[category];
  const resolvedName = fileName || "Attachment";

  return (
    <div
      className={`w-full min-w-0 max-w-full overflow-hidden flex items-center gap-2.5 sm:gap-3 p-2 sm:p-2.5 rounded-xl my-1 border ${
        isMine
          ? "bg-black/[0.05] dark:bg-black/25 border-black/[0.06] dark:border-white/[0.08]"
          : "bg-slate-200/60 dark:bg-black/25 border-black/[0.06] dark:border-white/[0.08]"
      }`}
    >
      <div
        className={`w-10 h-10 rounded-xl ${style.bg} ${style.text} flex items-center justify-center shrink-0`}
      >
        <CategoryIcon category={category} className="w-5 h-5" />
      </div>

      <div className="flex-1 min-w-0 text-xs">
        <p className="font-semibold truncate">{resolvedName}</p>
        <p className="opacity-75 text-[10px] tabular-nums truncate">
          {label} • {formatFileSize(fileSize)}
        </p>
      </div>

      {mediaUrl && (
        <a
          href={mediaUrl}
          download={resolvedName}
          className="macos-glass-pill min-h-[36px] min-w-[36px] flex items-center justify-center rounded-full transition-colors shrink-0"
          title={`Download ${resolvedName}`}
        >
          <Download className="w-4 h-4" />
        </a>
      )}
    </div>
  );
}
