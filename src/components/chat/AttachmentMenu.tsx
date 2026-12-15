"use client";

import React, { useRef } from "react";
import {
  Archive,
  FileText,
  FolderArchive,
  Image as ImageIcon,
  Music,
  Paperclip,
} from "lucide-react";
import {
  AttachmentPrepProgress,
  ExtractResult,
  prepareSelectedFiles,
  prepareSelectedFolderInput,
} from "@/lib/fileSharing";
import {
  AdaptiveGlassButtonGroup,
  AdaptiveGlassButtonGroupItem,
  AdaptiveGlassMenu,
  AdaptiveGlassMenuContent,
  AdaptiveGlassMenuItem,
  AdaptiveGlassMenuSeparator,
  AdaptiveGlassMenuTrigger,
} from "@/components/ui/AdaptiveGlass";

interface AttachmentMenuProps {
  onAttachmentsReady: (result: ExtractResult) => void;
  onProcessingChange?: (processing: boolean) => void;
  onProgress?: (progress: AttachmentPrepProgress | null) => void;
  direction?: "up" | "down";
  buttonClassName?: string;
}

/** Unified Paperclip GlassMenu supporting Pictures/Videos, Documents, Folders (ZIP), and Audio/Archives. */
export function AttachmentMenu({
  onAttachmentsReady,
  onProcessingChange,
  onProgress,
  direction = "up",
  buttonClassName = "",
}: AttachmentMenuProps) {
  const mediaInputRef = useRef<HTMLInputElement>(null);
  const anyFileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const audioInputRef = useRef<HTMLInputElement>(null);
  const archiveInputRef = useRef<HTMLInputElement>(null);

  const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    onProcessingChange?.(true);
    try {
      const result = await prepareSelectedFiles(files, onProgress);
      onAttachmentsReady(result);
    } finally {
      onProgress?.(null);
      onProcessingChange?.(false);
      e.target.value = "";
    }
  };

  const handleFolderSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    onProcessingChange?.(true);
    try {
      const result = await prepareSelectedFolderInput(files, onProgress);
      onAttachmentsReady(result);
    } finally {
      onProgress?.(null);
      onProcessingChange?.(false);
      e.target.value = "";
    }
  };

  return (
    <div className="relative shrink-0">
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
        {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
        multiple
        className="hidden"
      />
      <input
        type="file"
        ref={audioInputRef}
        onChange={handleFilesSelected}
        accept="audio/*"
        multiple
        className="hidden"
      />
      <input
        type="file"
        ref={archiveInputRef}
        onChange={handleFilesSelected}
        accept=".zip,.rar,.7z,.tar,.gz"
        multiple
        className="hidden"
      />

      <AdaptiveGlassMenu tempo="quick">
        <AdaptiveGlassButtonGroup
          size="md"
          material="tinted"
          aria-label="Attachment options"
          className="!h-[38px]"
        >
          <AdaptiveGlassMenuTrigger asChild>
            <AdaptiveGlassButtonGroupItem
              aria-label="Attach pictures, files, or folders"
              title="Attach pictures, documents, files, or folders"
              className={`!h-[38px] !w-[38px] !px-0 touch-manipulation ${buttonClassName}`}
            >
              <Paperclip className="w-4 h-4" aria-hidden="true" />
            </AdaptiveGlassButtonGroupItem>
          </AdaptiveGlassMenuTrigger>
        </AdaptiveGlassButtonGroup>

        <AdaptiveGlassMenuContent
          side={direction === "down" ? "bottom" : "top"}
          align="start"
          sideOffset={8}
        >
          <AdaptiveGlassMenuItem onSelect={() => mediaInputRef.current?.click()}>
            <ImageIcon className="text-[#7C02C0] dark:text-[#BC25FA]" aria-hidden="true" />
            <span>Pictures &amp; Videos</span>
          </AdaptiveGlassMenuItem>

          <AdaptiveGlassMenuItem onSelect={() => anyFileInputRef.current?.click()}>
            <FileText className="text-[#7C02C0] dark:text-[#BC25FA]" aria-hidden="true" />
            <span>Documents &amp; Any File</span>
          </AdaptiveGlassMenuItem>

          <AdaptiveGlassMenuSeparator />

          <AdaptiveGlassMenuItem onSelect={() => folderInputRef.current?.click()}>
            <FolderArchive aria-hidden="true" />
            <span>Share Folder (ZIP)</span>
          </AdaptiveGlassMenuItem>

          <AdaptiveGlassMenuItem onSelect={() => audioInputRef.current?.click()}>
            <Music aria-hidden="true" />
            <span>Audio Files</span>
          </AdaptiveGlassMenuItem>

          <AdaptiveGlassMenuItem onSelect={() => archiveInputRef.current?.click()}>
            <Archive aria-hidden="true" />
            <span>Archives (.zip, .7z)</span>
          </AdaptiveGlassMenuItem>
        </AdaptiveGlassMenuContent>
      </AdaptiveGlassMenu>
    </div>
  );
}
