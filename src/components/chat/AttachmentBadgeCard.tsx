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
  folder: { bg: "bg-[#9102E0]/20", text: "text-[#9102E0] dark:text-[#BC25FA]" },
  pdf: { bg: "bg-[#6002A1]/20", text: "text-[#7C02C0] dark:text-[#BC25FA]" },
  word: { bg: "bg-[#7C02C0]/20", text: "text-[#7C02C0] dark:text-[#BC25FA]" },
  sheet: { bg: "bg-[#430281]/20", text: "text-[#6002A1] dark:text-[#C0C2D0]" },
  slides: { bg: "bg-[#9102E0]/15", text: "text-[#9102E0] dark:text-[#BC25FA]" },
  archive: { bg: "bg-[#50028F]/20", text: "text-[#6002A1] dark:text-[#C0C2D0]" },
  code: { bg: "bg-[#9102E0]/20", text: "text-[#9102E0] dark:text-[#BC25FA]" },
  audio: { bg: "bg-[#7C02C0]/20", text: "text-[#7C02C0] dark:text-[#BC25FA]" },
  video: { bg: "bg-[#9102E0]/20", text: "text-[#9102E0] dark:text-[#BC25FA]" },
  image: { bg: "bg-[#BC25FA]/20", text: "text-[#9102E0] dark:text-[#BC25FA]" },
  text: { bg: "bg-[#C0C2D0]/25", text: "text-slate-600 dark:text-[#C0C2D0]" },
  file: { bg: "bg-[#9102E0]/15", text: "text-[#7C02C0] dark:text-[#BC25FA]" },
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
