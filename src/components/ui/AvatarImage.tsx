"use client";

import React, { useEffect, useState } from "react";
import {
  buildInitialsAvatarDataUri,
  isGeneratedPlaceholderAvatar,
} from "@/lib/utils";

export { buildInitialsAvatarDataUri, isGeneratedPlaceholderAvatar };

const failedAvatarUrls = new Set<string>();

interface AvatarImageProps
  extends Omit<React.ImgHTMLAttributes<HTMLImageElement>, "src"> {
  src?: string | null;
  alt: string;
  fallbackName?: string;
}

export function AvatarImage({
  src,
  alt,
  fallbackName,
  onError,
  ...rest
}: AvatarImageProps) {
  const normalizedSrc =
    src && !isGeneratedPlaceholderAvatar(src) && !failedAvatarUrls.has(src)
      ? src
      : null;
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const effectiveSrc =
    normalizedSrc && !failed
      ? normalizedSrc
      : buildInitialsAvatarDataUri(fallbackName || alt);

  return (
    <img
      src={effectiveSrc}
      alt={alt}
      onError={(e) => {
        if (normalizedSrc) {
          failedAvatarUrls.add(normalizedSrc);
        }
        setFailed(true);
        onError?.(e);
      }}
      {...rest}
    />
  );
}
