"use client";

import React, { createContext, useContext } from "react";
import {
  GlassButton,
  GlassButtonGroup,
  GlassButtonGroupItem,
  GlassCard,
  GlassTabs,
  type GlassOptics,
} from "@/components/liquid-glass";
import { GlassInput } from "@/components/liquid-glass/glass-input";
import { SurfaceCard } from "@/components/ui/SurfaceCard";
import { useAdaptiveGlass } from "@/lib/useDesktopGlass";

const GroupDesktopCtx = createContext(false);

const PILL_SURFACE =
  "macos-glass-pill text-slate-800 dark:text-slate-100 hover:brightness-[1.03] transition-[filter,transform]";

/**
 * macOS Tahoe-inspired optical tuning: true 3D bezel bending, chromatic dispersion,
 * Fresnel rim specular, top glass reflection, and live cursor rim light.
 * Note: GlassCard sets light: 0 and cursorLight: false by default, so we explicitly
 * re-enable optical lighting here for genuine WebGL Liquid Glass sheen.
 */
export const MACOS_CLEAR_OPTICS: GlassOptics = {
  bendMode: "bezel",
  bendDepth: 0.18,
  refraction: 2.15,
  zoom: 1.015,
  dispersion: 0.65,
  saturation: 1.75,
  light: 1,
  cursorLight: true,
  rim: 1.35,
  rimWidth: 1.25,
  rimShine: 0.65,
  fresnel: 1.25,
  inner: 0.75,
  reflection: 1.15,
  caustic: 1.15,
  borderColor: "#ffffff",
  borderAlpha: 0.58,
  borderWidth: 1,
  outlineColor: "#000000",
  outlineAlpha: 0.08,
  outlineWidth: 0.5,
  dark: {
    tintColor: "#111a24",
    tint: 0.28,
    borderColor: "#ffffff",
    borderAlpha: 0.34,
    outlineColor: "#000000",
    outlineAlpha: 0.22,
  },
};

export const MACOS_CONTROL_OPTICS: GlassOptics = {
  refraction: 1.45,
  dispersion: 0.48,
  saturation: 1.65,
  light: 1.15,
  cursorLight: true,
  rim: 1.35,
  rimWidth: 1.15,
  fresnel: 1.25,
  inner: 0.9,
  reflection: 1.1,
  caustic: 1.15,
  borderColor: "#ffffff",
  borderAlpha: 0.55,
  borderWidth: 0.9,
  dark: {
    tintColor: "#17222d",
    tint: 0.22,
    borderColor: "#ffffff",
    borderAlpha: 0.3,
  },
};

export interface AdaptiveGlassCardProps
  extends React.HTMLAttributes<HTMLDivElement> {
  children?: React.ReactNode;
  tint?: number;
  blur?: number;
  live?: boolean;
  material?: "clear" | "tinted";
}

export function AdaptiveGlassCard({
  children,
  className = "",
  tint = 0.18,
  blur = 0,
  live = false,
  material = "clear",
  ...rest
}: AdaptiveGlassCardProps) {
  const glass = useAdaptiveGlass();
  if (glass.enableWebGL) {
    return (
      <GlassCard
        material={material}
        tint={tint}
        blur={blur}
        live={Boolean(live && glass.enableLiveBackdrop)}
        optics={MACOS_CLEAR_OPTICS}
        className={className}
        {...rest}
      >
        {children}
      </GlassCard>
    );
  }
  return (
    <SurfaceCard className={className} {...rest}>
      {children}
    </SurfaceCard>
  );
}

export interface AdaptiveButtonProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "onClick"> {
  onClick?: (event: React.MouseEvent<HTMLElement>) => unknown;
  size?: "sm" | "md" | "lg";
  material?: "clear" | "tinted";
  tint?: number;
  icon?: React.ReactNode;
  iconPosition?: "start" | "end";
}

export function AdaptiveGlassButton({
  size = "md",
  material = "clear",
  tint = 0.14,
  icon,
  iconPosition = "start",
  className = "",
  children,
  type = "button",
  onClick,
  ...rest
}: AdaptiveButtonProps) {
  const { enableWebGL } = useAdaptiveGlass();
  if (enableWebGL) {
    return (
      <GlassButton
        size={size}
        material={material}
        tint={material === "clear" ? tint : undefined}
        icon={icon}
        iconPosition={iconPosition}
        className={className}
        type={type}
        onClick={onClick}
        {...rest}
      >
        {children}
      </GlassButton>
    );
  }
  const h =
    size === "sm"
      ? "h-8 px-3 text-xs"
      : size === "lg"
      ? "h-12 px-4 text-sm"
      : "h-10 px-4 text-xs";
  const isTinted = material === "tinted" || /\bbg-/.test(className);
  return (
    <button
      type={type}
      onClick={onClick}
      className={`inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full font-semibold transition active:scale-[0.97] disabled:opacity-45 disabled:pointer-events-none cursor-pointer ${h} ${
        isTinted ? "shadow-sm" : PILL_SURFACE
      } ${className}`}
      {...rest}
    >
      {iconPosition === "start" && icon}
      {children}
      {iconPosition === "end" && icon}
    </button>
  );
}

export interface AdaptiveTabOption<T extends string> {
  value: T;
  label: React.ReactNode;
  icon?: React.ReactNode;
  "aria-label"?: string;
}

export function AdaptiveGlassTabs<T extends string>({
  size = "md",
  value,
  onValueChange,
  options,
  className = "",
  highlightClassName = "bg-[#D9FDD3] text-[#0B5D2E] dark:bg-[#103629] dark:text-[#25D366]",
  "aria-label": ariaLabel,
}: {
  size?: "sm" | "md";
  value: T;
  onValueChange: (value: T) => void;
  options: AdaptiveTabOption<T>[];
  className?: string;
  highlightClassName?: string;
  "aria-label": string;
}) {
  const { enableWebGL } = useAdaptiveGlass();
  if (enableWebGL) {
    return (
      <GlassTabs
        aria-label={ariaLabel}
        size={size}
        value={value}
        onValueChange={onValueChange}
        highlightClassName={highlightClassName}
        className={className}
        options={options}
      />
    );
  }
  const pad = size === "sm" ? "h-7 px-2.5 text-xs" : "h-8 px-3 text-xs";
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`inline-flex items-center gap-1 rounded-full p-1 ${PILL_SURFACE} ${className}`}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            aria-label={opt["aria-label"]}
            onClick={() => onValueChange(opt.value)}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-full font-semibold transition-colors whitespace-nowrap cursor-pointer ${pad} ${
              active
                ? highlightClassName
                : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
            }`}
          >
            {opt.icon}
            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export function AdaptiveGlassButtonGroup({
  size = "md",
  material = "clear",
  tint = 0.14,
  className = "",
  "aria-label": ariaLabel,
  children,
}: {
  size?: "sm" | "md" | "lg";
  material?: "clear" | "tinted";
  tint?: number;
  className?: string;
  "aria-label"?: string;
  children: React.ReactNode;
}) {
  const { enableWebGL } = useAdaptiveGlass();
  if (enableWebGL) {
    return (
      <GroupDesktopCtx.Provider value>
        <GlassButtonGroup
          aria-label={ariaLabel}
          size={size}
          material={material}
          tint={material === "clear" ? tint : undefined}
          className={className}
        >
          {children}
        </GlassButtonGroup>
      </GroupDesktopCtx.Provider>
    );
  }
  const h = size === "sm" ? "h-8" : size === "lg" ? "h-12" : "h-10";
  return (
    <GroupDesktopCtx.Provider value={false}>
      <div
        role="group"
        aria-label={ariaLabel}
        className={`inline-flex shrink-0 items-center divide-x divide-slate-200/70 dark:divide-white/10 rounded-full overflow-hidden ${h} ${PILL_SURFACE} ${className}`}
      >
        {children}
      </div>
    </GroupDesktopCtx.Provider>
  );
}

export function AdaptiveGlassButtonGroupItem({
  asChild,
  className = "",
  children,
  onClick,
  title,
  "aria-label": ariaLabel,
}: {
  asChild?: boolean;
  className?: string;
  children: React.ReactNode;
  onClick?: React.MouseEventHandler<HTMLButtonElement>;
  title?: string;
  "aria-label"?: string;
}) {
  const desktop = useContext(GroupDesktopCtx);
  if (desktop) {
    if (asChild) {
      return (
        <GlassButtonGroupItem
          asChild
          aria-label={ariaLabel}
          title={title}
          className={className}
        >
          {children}
        </GlassButtonGroupItem>
      );
    }
    return (
      <GlassButtonGroupItem
        onClick={onClick}
        aria-label={ariaLabel}
        title={title}
        className={className}
      >
        {children}
      </GlassButtonGroupItem>
    );
  }
  const cls = `inline-flex h-full items-center justify-center gap-1.5 px-3 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100/70 dark:hover:bg-white/[0.08] transition-colors cursor-pointer ${className}`;
  if (
    asChild &&
    React.isValidElement<{
      className?: string;
      "aria-label"?: string;
      title?: string;
    }>(children)
  ) {
    return React.cloneElement(children, {
      className: `${cls} ${children.props.className ?? ""}`.trim(),
      "aria-label": ariaLabel ?? children.props["aria-label"],
      title: title ?? children.props.title,
    });
  }
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={ariaLabel}
      title={title}
      className={cls}
    >
      {children}
    </button>
  );
}

export function AdaptiveGlassInput({
  size = "md",
  start,
  value,
  onValueChange,
  className = "",
  inputClassName = "",
  type = "text",
  placeholder,
  "aria-label": ariaLabel,
}: {
  size?: "md" | "lg";
  start?: React.ReactNode;
  value?: string;
  onValueChange?: (value: string) => void;
  className?: string;
  inputClassName?: string;
  type?: string;
  placeholder?: string;
  "aria-label"?: string;
}) {
  const { enableWebGL } = useAdaptiveGlass();
  if (enableWebGL) {
    return (
      <GlassInput
        size={size}
        type={type}
        tint={0.32}
        blur={2.5}
        start={start}
        value={value}
        onValueChange={onValueChange}
        placeholder={placeholder}
        aria-label={ariaLabel}
        className={className}
        inputClassName={inputClassName}
      />
    );
  }
  const h = size === "lg" ? "h-12" : "h-10";
  return (
    <div
      className={`relative flex items-center rounded-full px-3.5 ${h} ${PILL_SURFACE} ${className}`}
    >
      {start && (
        <span className="text-slate-400 dark:text-slate-400 mr-2.5 shrink-0">
          {start}
        </span>
      )}
      <input
        type={type}
        value={value}
        onChange={(e) => onValueChange?.(e.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel}
        className={`w-full bg-transparent text-base sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none ${inputClassName}`}
      />
    </div>
  );
}
