"use client";

import React, { useEffect, useRef, useState } from "react";
import { FileText, FolderArchive, Image as ImageIcon, Paperclip } from "lucide-react";
import {
  ExtractResult,
  prepareSelectedFiles,
  prepareSelectedFolderInput,
} from "@/lib/fileSharing";

interface AttachmentMenuProps {
  onAttachmentsReady: (result: ExtractResult) => void;
  onProcessingChange?: (processing: boolean) => void;
  direction?: "up" | "down";
  buttonClassName?: string;
}

/** Unified Paperclip picker menu supporting Pictures/Videos, Any Document/File, and Folder ZIP upload. */
export function AttachmentMenu({
  onAttachmentsReady,
  onProcessingChange,
  buttonClassName = "",
}: AttachmentMenuProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const mediaInputRef = useRef<HTMLInputElement>(null);
  const anyFileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    function handleOutside(e: MouseEvent | TouchEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    if (open) {
      document.addEventListener("mousedown", handleOutside);
      document.addEventListener("touchstart", handleOutside);
      window.addEventListener("keydown", handleKey);
    }
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("touchstart", handleOutside);
      window.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setOpen(false);
    onProcessingChange?.(true);
    try {
      const result = await prepareSelectedFiles(files);
      onAttachmentsReady(result);
    } finally {
      onProcessingChange?.(false);
      e.target.value = "";
    }
  };

  const handleFolderSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setOpen(false);
    onProcessingChange?.(true);
    try {
      const result = await prepareSelectedFolderInput(files);
      onAttachmentsReady(result);
    } finally {
      onProcessingChange?.(false);
      e.target.value = "";
    }
  };

  return (
    <div className="relative" ref={containerRef}>
      <input
        type="file"
        ref={mediaInputRef}
        onChange={handleFilesSelected}
        accept="image/*,video/*"
        multiple
        className="hidden"
      />
      <input
        type="file"
        ref={anyFileInputRef}
        onChange={handleFilesSelected}
        multiple
        className="hidden"
      />
      <input
        type="file"
        ref={folderInputRef}
        onChange={handleFolderSelected}
        // @ts-expect-error webkitdirectory and directory are standard folder selection attributes
        webkitdirectory=""
        directory=""
        multiple
        className="hidden"
      />

      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title="Attach pictures, documents, files, or folders"
        className={`min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl transition-colors cursor-pointer ${
          buttonClassName ||
          "text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/80"
        }`}
      >
        <Paperclip className="w-5 h-5" />
      </button>

      {open && (
        <div className="absolute bottom-full left-0 mb-2 w-[min(15.5rem,calc(100vw-2rem))] bg-white dark:bg-[#1f2c34] rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700/80 p-1.5 z-50 animate-in fade-in zoom-in-95 duration-150">
          <button
            type="button"
            onClick={() => mediaInputRef.current?.click()}
            className="w-full min-h-[42px] px-3 py-2 rounded-xl text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-3 transition-colors cursor-pointer"
          >
            <span className="w-8 h-8 rounded-lg bg-pink-500/15 text-pink-600 dark:text-pink-400 flex items-center justify-center shrink-0">
              <ImageIcon className="w-4 h-4" />
            </span>
            <span className="min-w-0">
              <span className="block font-semibold">Pictures & Videos</span>
              <span className="block text-[10px] text-slate-500 dark:text-slate-400">
                Select one or multiple photos
              </span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => anyFileInputRef.current?.click()}
            className="w-full min-h-[42px] px-3 py-2 rounded-xl text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-3 transition-colors cursor-pointer"
          >
            <span className="w-8 h-8 rounded-lg bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
              <FileText className="w-4 h-4" />
            </span>
            <span className="min-w-0">
              <span className="block font-semibold">Documents & Any File</span>
              <span className="block text-[10px] text-slate-500 dark:text-slate-400">
                PDF, Word, Excel, ZIP, code, all types
              </span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => folderInputRef.current?.click()}
            className="w-full min-h-[42px] px-3 py-2 rounded-xl text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-3 transition-colors cursor-pointer"
          >
            <span className="w-8 h-8 rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <FolderArchive className="w-4 h-4" />
            </span>
            <span className="min-w-0">
              <span className="block font-semibold">Share Folder</span>
              <span className="block text-[10px] text-slate-500 dark:text-slate-400">
                Auto-packages folder as ZIP
              </span>
            </span>
          </button>
        </div>
      )}
    </div>
  );
}
