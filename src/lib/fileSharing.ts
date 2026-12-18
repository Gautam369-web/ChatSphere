export const MAX_ATTACHMENT_BYTES = 3 * 1024 * 1024; // 3 MB raw (~4.0 MB base64 JSON, fits Vercel Hobby 4.5 MB limit)

export interface PreparedAttachment {
  id: string;
  type: "IMAGE" | "VIDEO" | "AUDIO" | "FILE";
  mediaUrl: string;
  fileName: string;
  fileSize: number;
  isFolderArchive?: boolean;
  folderItemCount?: number;
}

export interface AttachmentPrepProgress {
  phase: "reading" | "zipping" | "compressing";
  label: string;
  percent: number;
  current?: number;
  total?: number;
}

export interface ExtractResult {
  attachments: PreparedAttachment[];
  errors: string[];
}

export type FileCategory =
  | "folder"
  | "pdf"
  | "word"
  | "sheet"
  | "slides"
  | "archive"
  | "code"
  | "audio"
  | "video"
  | "image"
  | "text"
  | "file";

const IMAGE_EXTS = new Set(["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "ico", "avif", "heic", "heif", "tif", "tiff"]);
const VIDEO_EXTS = new Set(["mp4", "webm", "mov", "mkv", "avi", "m4v", "3gp", "ogv"]);
const AUDIO_EXTS = new Set(["mp3", "wav", "ogg", "m4a", "aac", "flac", "opus", "wma"]);
const WORD_EXTS = new Set(["doc", "docx", "rtf", "odt", "pages"]);
const SHEET_EXTS = new Set(["xls", "xlsx", "csv", "tsv", "ods", "numbers"]);
const SLIDES_EXTS = new Set(["ppt", "pptx", "odp", "key"]);
const ARCHIVE_EXTS = new Set(["zip", "rar", "7z", "tar", "gz", "bz2", "xz", "tgz"]);
const CODE_EXTS = new Set([
  "js", "jsx", "ts", "tsx", "py", "java", "c", "cpp", "h", "hpp", "cs", "go", "rs",
  "rb", "php", "html", "htm", "css", "scss", "json", "xml", "yaml", "yml", "sql", "sh", "bat", "ps1",
]);
const TEXT_EXTS = new Set(["txt", "md", "markdown", "log", "env", "ini", "cfg", "conf"]);

export function formatFileSize(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return "Attachment";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function getExtension(fileName?: string | null): string {
  if (!fileName) return "";
  const clean = fileName.split("?")[0].trim();
  const idx = clean.lastIndexOf(".");
  return idx >= 0 && idx < clean.length - 1 ? clean.slice(idx + 1).toLowerCase() : "";
}

export function getFileBadgeInfo(
  fileName?: string | null,
  content?: string | null
): { label: string; category: FileCategory } {
  const ext = getExtension(fileName);
  const looksLikeFolder =
    Boolean(content && content.toLowerCase().startsWith("folder:")) ||
    Boolean(fileName && ext === "zip" && content && content.toLowerCase().includes("folder"));

  if (looksLikeFolder) return { label: "FOLDER", category: "folder" };
  if (ext === "pdf") return { label: "PDF", category: "pdf" };
  if (WORD_EXTS.has(ext)) return { label: ext.toUpperCase(), category: "word" };
  if (SHEET_EXTS.has(ext)) return { label: ext.toUpperCase(), category: "sheet" };
  if (SLIDES_EXTS.has(ext)) return { label: ext.toUpperCase(), category: "slides" };
  if (ARCHIVE_EXTS.has(ext)) return { label: ext.toUpperCase(), category: "archive" };
  if (CODE_EXTS.has(ext)) return { label: ext.toUpperCase(), category: "code" };
  if (AUDIO_EXTS.has(ext)) return { label: ext.toUpperCase(), category: "audio" };
  if (VIDEO_EXTS.has(ext)) return { label: ext.toUpperCase(), category: "video" };
  if (IMAGE_EXTS.has(ext)) return { label: ext.toUpperCase(), category: "image" };
  if (TEXT_EXTS.has(ext)) return { label: ext.toUpperCase(), category: "text" };
  return { label: ext ? ext.toUpperCase().slice(0, 6) : "FILE", category: "file" };
}

export function classifyAttachmentType(file: File): "IMAGE" | "VIDEO" | "AUDIO" | "FILE" {
  const mime = (file.type || "").toLowerCase();
  const ext = getExtension(file.name);

  if (mime.startsWith("image/") || IMAGE_EXTS.has(ext)) return "IMAGE";
  if (mime.startsWith("video/") || VIDEO_EXTS.has(ext)) return "VIDEO";
  if (mime.startsWith("audio/") || AUDIO_EXTS.has(ext)) return "AUDIO";
  return "FILE";
}

function readAsDataURL(
  blob: Blob,
  onProgress?: (percent: number) => void
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onprogress = (ev) => {
      if (onProgress && ev.lengthComputable && ev.total > 0) {
        onProgress(Math.min(100, Math.round((ev.loaded / ev.total) * 100)));
      }
    };
    reader.onload = () => {
      onProgress?.(100);
      resolve(String(reader.result || ""));
    };
    reader.onerror = () => reject(new Error("Failed to read file data"));
    reader.readAsDataURL(blob);
  });
}

async function maybeCompressImage(file: File): Promise<Blob> {
  const mime = (file.type || "").toLowerCase();
  if (
    !mime.startsWith("image/") ||
    mime === "image/gif" ||
    mime === "image/svg+xml" ||
    file.size <= 600 * 1024 ||
    typeof document === "undefined"
  ) {
    return file;
  }

  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const maxSide = 1440;
        let { width, height } = img;
        if (width > maxSide || height > maxSide) {
          const ratio = Math.min(maxSide / width, maxSide / height);
          width = Math.max(1, Math.round(width * ratio));
          height = Math.max(1, Math.round(height * ratio));
        }

        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          URL.revokeObjectURL(objectUrl);
          resolve(file);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);

        const targetMime = mime === "image/png" ? "image/png" : "image/jpeg";
        canvas.toBlob(
          (compressed) => {
            URL.revokeObjectURL(objectUrl);
            if (compressed && compressed.size < file.size) {
              resolve(compressed);
            } else {
              resolve(file);
            }
          },
          targetMime,
          0.78
        );
      } catch {
        URL.revokeObjectURL(objectUrl);
        resolve(file);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(file);
    };
    img.src = objectUrl;
  });
}

// --- Zero-dependency PKZIP (STORE) builder for Folder Sharing ---
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function getDosDateTime(date: Date): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, date.getFullYear());
  const dosTime =
    ((date.getHours() & 0x1f) << 11) |
    ((date.getMinutes() & 0x3f) << 5) |
    ((date.getSeconds() >> 1) & 0x1f);
  const dosDate =
    (((year - 1980) & 0x7f) << 9) |
    (((date.getMonth() + 1) & 0x0f) << 5) |
    (date.getDate() & 0x1f);
  return { dosTime, dosDate };
}

export async function buildZipBlob(
  entries: Array<{ path: string; file: File }>,
  onProgress?: (info: { done: number; total: number; fileName: string; percent: number }) => void
): Promise<Blob> {
  const encoder = new TextEncoder();
  const localParts: Uint8Array<ArrayBuffer>[] = [];
  const centralParts: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0;
  const totalBytes = entries.reduce((sum, e) => sum + Math.max(1, e.file.size), 0) || 1;
  let processedBytes = 0;

  for (let idx = 0; idx < entries.length; idx++) {
    const entry = entries[idx];
    const cleanPath = entry.path.replace(/^\/+/, "").replace(/\\/g, "/");
    const nameBytes = encoder.encode(cleanPath);
    const buffer = await entry.file.arrayBuffer();
    const data = new Uint8Array(buffer);
    const checksum = crc32(data);
    const { dosTime, dosDate } = getDosDateTime(new Date(entry.file.lastModified || Date.now()));

    // Local File Header (30 bytes + filename)
    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lv.setUint16(8, 0, true); // compression: STORE
    lv.setUint16(10, dosTime, true);
    lv.setUint16(12, dosDate, true);
    lv.setUint32(14, checksum, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, data);

    // Central Directory Header (46 bytes + filename)
    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, dosTime, true);
    cv.setUint16(14, dosDate, true);
    cv.setUint32(16, checksum, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + data.length;
    processedBytes += Math.max(1, entry.file.size);
    if (onProgress) {
      onProgress({
        done: idx + 1,
        total: entries.length,
        fileName: entry.file.name || cleanPath,
        percent: Math.min(100, Math.round((processedBytes / totalBytes) * 100)),
      });
    }
  }

  let centralSize = 0;
  for (const part of centralParts) centralSize += part.length;

  const endRecord = new Uint8Array(22);
  const ev = new DataView(endRecord.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  return new Blob([...localParts, ...centralParts, endRecord], { type: "application/zip" });
}

export async function prepareSingleFileAttachment(
  file: File,
  onProgress?: (progress: AttachmentPrepProgress) => void
): Promise<{
  attachment?: PreparedAttachment;
  error?: string;
}> {
  const type = classifyAttachmentType(file);
  const displayName = file.name || "attachment";
  if (type === "IMAGE") {
    onProgress?.({ phase: "compressing", label: `Preparing ${displayName}...`, percent: 15 });
  }
  const processedBlob = type === "IMAGE" ? await maybeCompressImage(file) : file;

  if (processedBlob.size > MAX_ATTACHMENT_BYTES) {
    return {
      error: `"${file.name}" (${formatFileSize(processedBlob.size)}) exceeds the 3 MB free-plan sharing limit.`,
    };
  }

  onProgress?.({ phase: "reading", label: `Reading ${displayName}...`, percent: 20 });
  const mediaUrl = await readAsDataURL(processedBlob, (pct) => {
    onProgress?.({
      phase: "reading",
      label: `Loading ${displayName}...`,
      percent: Math.max(20, pct),
    });
  });
  return {
    attachment: {
      id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      type,
      mediaUrl,
      fileName: displayName,
      fileSize: processedBlob.size,
    },
  };
}

export async function packageFolderEntries(
  entries: Array<{ path: string; file: File }>,
  folderName: string,
  onProgress?: (progress: AttachmentPrepProgress) => void
): Promise<{ attachment?: PreparedAttachment; error?: string }> {
  if (entries.length === 0) {
    return { error: `Folder "${folderName}" is empty.` };
  }

  const totalRaw = entries.reduce((sum, item) => sum + item.file.size, 0);
  if (totalRaw > MAX_ATTACHMENT_BYTES) {
    return {
      error: `Folder "${folderName}" (${formatFileSize(totalRaw)}) exceeds the 3 MB free-plan sharing limit.`,
    };
  }

  onProgress?.({
    phase: "zipping",
    label: `Zipping "${folderName}" (0/${entries.length})...`,
    percent: 5,
    current: 0,
    total: entries.length,
  });
  const zipBlob = await buildZipBlob(entries, ({ done, total, percent }) => {
    onProgress?.({
      phase: "zipping",
      label: `Zipping "${folderName}" (${done}/${total})...`,
      percent: Math.min(75, Math.max(5, Math.round(percent * 0.75))),
      current: done,
      total,
    });
  });
  if (zipBlob.size > MAX_ATTACHMENT_BYTES) {
    return {
      error: `Zipped folder "${folderName}.zip" (${formatFileSize(zipBlob.size)}) exceeds the 3 MB free-plan limit.`,
    };
  }

  onProgress?.({
    phase: "reading",
    label: `Preparing "${folderName}.zip"...`,
    percent: 78,
  });
  const mediaUrl = await readAsDataURL(zipBlob, (pct) => {
    onProgress?.({
      phase: "reading",
      label: `Preparing "${folderName}.zip"...`,
      percent: Math.min(100, 75 + Math.round(pct * 0.25)),
    });
  });
  return {
    attachment: {
      id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      type: "FILE",
      mediaUrl,
      fileName: `${folderName}.zip`,
      fileSize: zipBlob.size,
      isFolderArchive: true,
      folderItemCount: entries.length,
    },
  };
}

export async function prepareSelectedFolderInput(
  files: FileList,
  onProgress?: (progress: AttachmentPrepProgress) => void
): Promise<ExtractResult> {
  const fileArr = Array.from(files);
  if (fileArr.length === 0) return { attachments: [], errors: [] };

  const firstRel = (fileArr[0] as File & { webkitRelativePath?: string }).webkitRelativePath || "";
  const rootName = firstRel.split("/")[0]?.trim() || "SharedFolder";

  const entries = fileArr.map((f) => {
    const rel = (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
    return { path: rel, file: f };
  });

  const packaged = await packageFolderEntries(entries, rootName, onProgress);
  return {
    attachments: packaged.attachment ? [packaged.attachment] : [],
    errors: packaged.error ? [packaged.error] : [],
  };
}

export async function prepareSelectedFiles(
  files: FileList | File[],
  onProgress?: (progress: AttachmentPrepProgress) => void
): Promise<ExtractResult> {
  const list = Array.from(files);
  const attachments: PreparedAttachment[] = [];
  const errors: string[] = [];

  for (let i = 0; i < list.length; i++) {
    const file = list[i];
    const res = await prepareSingleFileAttachment(file, (p) => {
      const scaled = Math.round(((i + p.percent / 100) / Math.max(1, list.length)) * 100);
      onProgress?.({
        ...p,
        label: list.length > 1 ? `${p.label} (${i + 1}/${list.length})` : p.label,
        percent: Math.min(100, Math.max(1, scaled)),
        current: i + 1,
        total: list.length,
      });
    });
    if (res.attachment) attachments.push(res.attachment);
    if (res.error) errors.push(res.error);
  }
  return { attachments, errors };
}

// --- Recursive WebKit Directory Entry Reader for Drag & Drop ---
function readFileFromEntry(entry: FileSystemFileEntry): Promise<File> {
  return new Promise((resolve, reject) => {
    entry.file(resolve, reject);
  });
}

function readAllDirectoryEntries(reader: FileSystemDirectoryReader): Promise<FileSystemEntry[]> {
  return new Promise((resolve, reject) => {
    const collected: FileSystemEntry[] = [];
    const readNext = () => {
      reader.readEntries(
        (batch) => {
          if (!batch.length) {
            resolve(collected);
          } else {
            collected.push(...batch);
            readNext();
          }
        },
        (err) => reject(err)
      );
    };
    readNext();
  });
}

async function collectDirectoryFiles(
  dirEntry: FileSystemDirectoryEntry,
  prefix: string,
  runningTotal: { bytes: number }
): Promise<Array<{ path: string; file: File }>> {
  const entries = await readAllDirectoryEntries(dirEntry.createReader());
  const results: Array<{ path: string; file: File }> = [];

  for (const entry of entries) {
    const nextPath = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isFile) {
      const file = await readFileFromEntry(entry as FileSystemFileEntry);
      runningTotal.bytes += file.size;
      if (runningTotal.bytes > MAX_ATTACHMENT_BYTES) {
        throw new Error(`Folder exceeds the 3 MB free-plan limit.`);
      }
      results.push({ path: nextPath, file });
    } else if (entry.isDirectory) {
      const nested = await collectDirectoryFiles(
        entry as FileSystemDirectoryEntry,
        nextPath,
        runningTotal
      );
      results.push(...nested);
    }
  }
  return results;
}

export async function extractAttachmentsFromDataTransfer(
  dataTransfer: DataTransfer,
  onProgress?: (progress: AttachmentPrepProgress) => void
): Promise<ExtractResult> {
  const attachments: PreparedAttachment[] = [];
  const errors: string[] = [];

  // Synchronously capture entries and fallback files before DataTransfer expires
  const items = dataTransfer.items ? Array.from(dataTransfer.items) : [];
  const fallbackFiles = dataTransfer.files ? Array.from(dataTransfer.files) : [];

  const capturedEntries: Array<{ entry: FileSystemEntry | null; file: File | null }> = [];
  for (const item of items) {
    if (item.kind !== "file") continue;
    const entry =
      typeof (item as DataTransferItem & { webkitGetAsEntry?: () => FileSystemEntry | null })
        .webkitGetAsEntry === "function"
        ? (
            item as DataTransferItem & { webkitGetAsEntry: () => FileSystemEntry | null }
          ).webkitGetAsEntry()
        : null;
    const file = item.getAsFile();
    capturedEntries.push({ entry, file });
  }

  if (capturedEntries.length === 0) {
    return prepareSelectedFiles(fallbackFiles, onProgress);
  }

  const totalItems = capturedEntries.length;
  for (let i = 0; i < totalItems; i++) {
    const item = capturedEntries[i];
    const scaledProgress = (p: AttachmentPrepProgress) => {
      const scaled = Math.round(((i + p.percent / 100) / Math.max(1, totalItems)) * 100);
      onProgress?.({
        ...p,
        percent: Math.min(100, Math.max(1, scaled)),
      });
    };

    if (item.entry && item.entry.isDirectory) {
      const folderName = item.entry.name || "SharedFolder";
      try {
        onProgress?.({
          phase: "reading",
          label: `Scanning folder "${folderName}"...`,
          percent: Math.max(2, Math.round((i / totalItems) * 100)),
        });
        const collected = await collectDirectoryFiles(
          item.entry as FileSystemDirectoryEntry,
          folderName,
          { bytes: 0 }
        );
        const packaged = await packageFolderEntries(collected, folderName, scaledProgress);
        if (packaged.attachment) attachments.push(packaged.attachment);
        if (packaged.error) errors.push(packaged.error);
      } catch (err) {
        errors.push(
          err instanceof Error
            ? `"${folderName}": ${err.message}`
            : `Failed to package folder "${folderName}".`
        );
      }
    } else if (item.entry && item.entry.isFile) {
      try {
        const file = await readFileFromEntry(item.entry as FileSystemFileEntry);
        const res = await prepareSingleFileAttachment(file, scaledProgress);
        if (res.attachment) attachments.push(res.attachment);
        if (res.error) errors.push(res.error);
      } catch {
        if (item.file) {
          const res = await prepareSingleFileAttachment(item.file, scaledProgress);
          if (res.attachment) attachments.push(res.attachment);
          if (res.error) errors.push(res.error);
        }
      }
    } else if (item.file) {
      const res = await prepareSingleFileAttachment(item.file, scaledProgress);
      if (res.attachment) attachments.push(res.attachment);
      if (res.error) errors.push(res.error);
    }
  }

  return { attachments, errors };
}

/** Returns user-friendly sending label based on message type and folder metadata. */
export function getSendingProgressLabel(
  type?: string | null,
  content?: string | null,
  fileName?: string | null
): string {
  const { category } = getFileBadgeInfo(fileName, content);
  if (category === "folder") return "Sending folder";
  if (type === "IMAGE") return "Sending photo";
  if (type === "VIDEO") return "Sending video";
  if (type === "VOICE" || type === "AUDIO") return "Sending audio";
  return "Sending file";
}

/** Sends JSON via XMLHttpRequest with progress-based stall detection, falling back to timed fetch. */
export async function postJsonWithProgress(
  url: string,
  body: unknown,
  options?: {
    trackProgress?: boolean;
    onProgress?: (percent: number) => void;
    timeoutMs?: number;
    stallTimeoutMs?: number;
  }
): Promise<{ ok: boolean; status: number; data: any }> {
  const serialized = JSON.stringify(body);
  if (!options?.trackProgress || typeof XMLHttpRequest === "undefined") {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.max(1000, options?.timeoutMs ?? 15000));
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: serialized,
        signal: controller.signal,
      });
      const data = await res.json().catch(() => null);
      return { ok: res.ok, status: res.status, data };
    } finally {
      clearTimeout(timer);
    }
  }

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url, true);
    xhr.setRequestHeader("Content-Type", "application/json");
    const stallMs = Math.max(5000, options?.stallTimeoutMs ?? 30000);
    const payloadMb = Math.max(1, serialized.length / (1024 * 1024));
    xhr.timeout = Math.min(240000, Math.max(60000, Math.ceil(payloadMb * 45000)));
    let lastPct = 0;
    let lastLoaded = 0;
    let settled = false;
    let stallTimer: ReturnType<typeof setTimeout> | null = null;

    const clearStall = () => {
      if (stallTimer !== null) {
        clearTimeout(stallTimer);
        stallTimer = null;
      }
    };
    const resetStall = () => {
      clearStall();
      stallTimer = setTimeout(() => {
        if (!settled) {
          xhr.abort();
        }
      }, stallMs);
    };
    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      clearStall();
      reject(err);
    };

    xhr.upload.onprogress = (ev) => {
      if (ev.loaded > lastLoaded) {
        lastLoaded = ev.loaded;
        resetStall();
      }
      if (!ev.lengthComputable || ev.total <= 0) return;
      const pct = Math.min(95, Math.max(1, Math.round((ev.loaded / ev.total) * 95)));
      if (pct - lastPct >= 2 || pct === 95) {
        lastPct = pct;
        options.onProgress?.(pct);
      }
    };
    xhr.upload.onload = () => {
      resetStall();
      if (lastPct < 98) {
        lastPct = 98;
        options.onProgress?.(98);
      }
    };
    xhr.onload = () => {
      if (settled) return;
      settled = true;
      clearStall();
      let data = null;
      try {
        data = xhr.responseText ? JSON.parse(xhr.responseText) : null;
      } catch {}
      resolve({ ok: xhr.status >= 200 && xhr.status < 300, status: xhr.status, data });
    };
    xhr.onerror = () => fail(new Error("Network error"));
    xhr.onabort = () => fail(new Error("Request aborted"));
    xhr.ontimeout = () => fail(new Error("Upload timed out"));
    resetStall();
    xhr.send(serialized);
  });
}
