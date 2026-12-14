"use client";

import React, { Children, createContext, isValidElement, useContext, useState } from "react";
import { ArrowRight, Check, ChevronRight, Loader2 } from "lucide-react";
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuSub,
  MenuSubContent,
  MenuSubTrigger,
  MenuTrigger,
} from "@ui-sdk/react/menu";
import {
  GlassActionButton,
  GlassButton,
  GlassButtonGroup,
  GlassButtonGroupItem,
  GlassCard,
  GlassTabs,
  type GlassActionButtonProps,
  type GlassOptics,
} from "@/components/liquid-glass";
import {
  GlassMenu,
  GlassMenuContent,
  GlassMenuItem,
  GlassMenuSeparator,
  GlassMenuSub,
  GlassMenuSubContent,
  GlassMenuSubTrigger,
  GlassMenuTrigger,
} from "@/components/liquid-glass/glass-menu";
import { Checkbox, type CheckboxProps } from "@/components/liquid-glass/controls/Checkbox";
import { GlassInput } from "@/components/liquid-glass/glass-input";
import { SurfaceCard } from "@/components/ui/SurfaceCard";
import { useAdaptiveGlass } from "@/lib/useDesktopGlass";

const GroupDesktopCtx = createContext(false);
const MenuDesktopCtx = createContext(false);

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
  highlightClassName = "bg-white text-neutral-950 shadow-sm dark:bg-white/15 dark:text-white",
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
  orientation = "horizontal",
  tint = 0.14,
  tempo = "quick",
  className = "",
  "aria-label": ariaLabel,
  children,
}: {
  size?: "sm" | "md" | "lg";
  material?: "clear" | "tinted";
  orientation?: "horizontal" | "vertical";
  tint?: number;
  tempo?: "default" | "quick";
  className?: string;
  "aria-label"?: string;
  children: React.ReactNode;
}) {
  const { enableWebGL } = useAdaptiveGlass();
  const vertical = orientation === "vertical";

  const hasNestedContainer = Children.toArray(children).some(
    (child) =>
      isValidElement(child) &&
      (child.type === AdaptiveGlassButtonGroup ||
        child.type === GlassButtonGroup ||
        child.type === AdaptiveGlassMenu ||
        child.type === GlassMenu)
  );

  if (hasNestedContainer) {
    return (
      <div
        role="toolbar"
        aria-orientation={orientation}
        aria-label={ariaLabel}
        className={`inline-flex shrink-0 gap-1.5 sm:gap-2 ${
          vertical ? "flex-col items-stretch" : "items-center"
        } ${className}`}
      >
        {children}
      </div>
    );
  }

  if (enableWebGL) {
    return (
      <GroupDesktopCtx.Provider value>
        <GlassButtonGroup
          aria-label={ariaLabel}
          orientation={orientation}
          size={size}
          material={material}
          tempo={tempo}
          tint={material === "clear" ? tint : undefined}
          className={className}
        >
          {children}
        </GlassButtonGroup>
      </GroupDesktopCtx.Provider>
    );
  }
  const h = size === "sm" ? "h-8" : size === "lg" ? "h-12" : "h-10";
  const surface =
    material === "tinted"
      ? /\bbg-/.test(className)
        ? "shadow-sm"
        : "bg-white text-neutral-900 shadow-sm border border-black/8"
      : PILL_SURFACE;
  return (
    <GroupDesktopCtx.Provider value={false}>
      <div
        role="group"
        aria-label={ariaLabel}
        className={`inline-flex shrink-0 items-center ${
          vertical ? "flex-col items-stretch divide-y" : "divide-x"
        } divide-black/10 dark:divide-white/10 rounded-full overflow-hidden ${h} ${surface} ${className}`}
      >
        {children}
      </div>
    </GroupDesktopCtx.Provider>
  );
}

export interface AdaptiveButtonGroupItemProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "children"> {
  asChild?: boolean;
  reveal?: string;
  className?: string;
  children: React.ReactNode;
}

export function AdaptiveGlassButtonGroupItem({
  asChild,
  reveal,
  className = "",
  children,
  onClick,
  title,
  "aria-label": ariaLabel,
  type = "button",
  ...rest
}: AdaptiveButtonGroupItemProps) {
  const desktop = useContext(GroupDesktopCtx);
  const label = ariaLabel ?? reveal;
  if (desktop) {
    if (asChild) {
      return (
        <GlassButtonGroupItem
          asChild
          aria-label={label}
          title={title ?? reveal}
          className={className}
          {...rest}
        >
          {children}
        </GlassButtonGroupItem>
      );
    }
    return (
      <GlassButtonGroupItem
        onClick={onClick}
        reveal={reveal}
        aria-label={label}
        title={title ?? reveal}
        className={className}
        type={type}
        {...rest}
      >
        {children}
      </GlassButtonGroupItem>
    );
  }
  const cls = `inline-flex h-full items-center justify-center gap-1.5 px-2.5 sm:px-3 text-xs font-medium hover:bg-black/[0.06] dark:hover:bg-white/[0.08] transition-colors cursor-pointer disabled:opacity-45 disabled:pointer-events-none ${className}`;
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
      "aria-label": label ?? children.props["aria-label"],
      title: title ?? reveal ?? children.props.title,
    });
  }
  return (
    <button
      type={type}
      onClick={onClick}
      aria-label={label}
      title={title ?? reveal}
      className={cls}
      {...rest}
    >
      {children}
    </button>
  );
}

export function AdaptiveGlassActionButton({
  children,
  onAction,
  onActionError,
  pendingLabel,
  successLabel,
  errorLabel,
  resetAfter = 0,
  resetKey,
  icon,
  sweep = false,
  material = "tinted",
  size = "md",
  tint = 0.14,
  disabled = false,
  className = "",
  type = "button",
  ...rest
}: GlassActionButtonProps) {
  const { enableWebGL } = useAdaptiveGlass();
  const [fallbackState, setFallbackState] = useState<"idle" | "pending" | "success">("idle");

  if (enableWebGL) {
    return (
      <GlassActionButton
        onAction={onAction}
        onActionError={onActionError}
        pendingLabel={pendingLabel}
        successLabel={successLabel}
        errorLabel={errorLabel}
        resetAfter={resetAfter}
        resetKey={resetKey}
        icon={icon}
        sweep={sweep}
        material={material}
        size={size}
        tint={material === "clear" ? tint : undefined}
        disabled={disabled}
        className={className}
        type={type}
        {...rest}
      >
        {children}
      </GlassActionButton>
    );
  }

  const sizeClass =
    size === "sm"
      ? "h-8 px-3.5 text-xs"
      : size === "lg"
      ? "h-12 px-5 text-sm"
      : "h-10 px-4 text-xs";
  const label =
    fallbackState === "pending"
      ? pendingLabel ?? children
      : fallbackState === "success"
      ? successLabel ?? children
      : children;

  return (
    <button
      type={type}
      disabled={disabled || fallbackState !== "idle"}
      onClick={async () => {
        if (fallbackState !== "idle" || disabled) return;
        setFallbackState("pending");
        try {
          await onAction();
          setFallbackState("success");
          if (typeof sweep === "object" && sweep?.change) {
            sweep.change();
          }
          if (resetAfter > 0) {
            window.setTimeout(() => setFallbackState("idle"), resetAfter);
          }
        } catch (err) {
          setFallbackState("idle");
          onActionError?.(err);
        }
      }}
      className={`inline-flex shrink-0 items-center justify-center gap-2 rounded-full font-semibold transition active:scale-[0.97] disabled:opacity-60 cursor-pointer ${sizeClass} ${
        material === "clear" ? PILL_SURFACE : "shadow-sm"
      } ${className}`}
      {...rest}
    >
      <span>{label}</span>
      {fallbackState === "pending" ? (
        <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
      ) : fallbackState === "success" ? (
        <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      ) : (
        icon ?? <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      )}
    </button>
  );
}

export function AdaptiveGlassCheckbox({
  checked = false,
  onChange,
  label,
  description,
  color = "#0a6cff",
  shape = "rounded",
  size = "md",
  disabled = false,
  name,
}: CheckboxProps) {
  const { enableWebGL } = useAdaptiveGlass();
  if (enableWebGL) {
    return (
      <Checkbox
        checked={checked}
        onChange={onChange}
        label={label}
        description={description}
        color={color}
        shape={shape}
        size={size}
        disabled={disabled}
        name={name}
      />
    );
  }
  const boxPx = size === "sm" ? "size-[18px]" : size === "lg" ? "size-7" : "size-[22px]";
  const radius = shape === "circle" ? "rounded-full" : "rounded-[7px]";
  return (
    <label className="inline-flex items-start gap-3 cursor-pointer select-none">
      <button
        type="button"
        role="checkbox"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange?.(!checked)}
        className={`${boxPx} ${radius} shrink-0 flex items-center justify-center border transition-colors cursor-pointer disabled:opacity-40 ${
          checked
            ? "bg-[#0a6cff] border-[#0a6cff] text-white shadow-xs"
            : "macos-glass-pill border-black/15 dark:border-white/20 text-transparent"
        }`}
      >
        {checked && <Check className="w-3.5 h-3.5 stroke-[2.5]" aria-hidden="true" />}
      </button>
      {label && (
        <span className="flex flex-col justify-center min-h-[22px]">
          <span className="text-[13px] leading-5 font-medium text-neutral-900 dark:text-white">
            {label}
          </span>
          {description && (
            <span className="text-[12px] text-neutral-500">{description}</span>
          )}
        </span>
      )}
    </label>
  );
}

const FALLBACK_MENU_ROW =
  "relative flex min-h-9 cursor-pointer items-center gap-2.5 rounded-xl px-3 py-1.5 text-xs sm:text-[13px] font-medium whitespace-nowrap outline-none select-none transition-colors data-[disabled]:opacity-40 data-[disabled]:cursor-not-allowed data-[highlighted]:bg-black/[0.06] dark:data-[highlighted]:bg-white/[0.08] [&_svg]:size-4 [&_svg]:shrink-0";

export function AdaptiveGlassMenu({
  children,
  tempo = "quick",
  ...props
}: React.ComponentProps<typeof GlassMenu>) {
  const { enableWebGL } = useAdaptiveGlass();
  return (
    <MenuDesktopCtx.Provider value={enableWebGL}>
      {enableWebGL ? (
        <GlassMenu tempo={tempo} {...props}>
          {children}
        </GlassMenu>
      ) : (
        <Menu {...props}>{children}</Menu>
      )}
    </MenuDesktopCtx.Provider>
  );
}

export function AdaptiveGlassMenuTrigger({
  asChild = false,
  className = "",
  children,
  ...props
}: React.ComponentProps<typeof GlassMenuTrigger>) {
  const desktop = useContext(MenuDesktopCtx);
  if (desktop) {
    return (
      <GlassMenuTrigger asChild={asChild} className={className} {...props}>
        {children}
      </GlassMenuTrigger>
    );
  }
  if (asChild) {
    return (
      <MenuTrigger
        render={Children.only(children) as React.ReactElement}
        {...props}
      />
    );
  }
  return (
    <MenuTrigger
      className={`macos-glass-pill inline-flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-full text-slate-700 dark:text-slate-200 outline-none focus-visible:ring-2 focus-visible:ring-[#3291FF] disabled:opacity-40 [&_svg]:size-4 [&_svg]:shrink-0 ${className}`}
      {...props}
    >
      {children}
    </MenuTrigger>
  );
}

export function AdaptiveGlassMenuContent({
  className = "",
  children,
  side = "bottom",
  align = "start",
  sideOffset = 8,
  ...props
}: React.ComponentProps<typeof GlassMenuContent>) {
  const desktop = useContext(MenuDesktopCtx);
  if (desktop) {
    return (
      <GlassMenuContent
        side={side}
        align={align}
        sideOffset={sideOffset}
        className={`z-[90] ${className}`}
        {...props}
      >
        {children}
      </GlassMenuContent>
    );
  }
  return (
    <MenuContent
      side={side}
      align={align}
      sideOffset={sideOffset}
      className={`glass-dropdown z-[90] min-w-44 rounded-2xl p-1.5 text-neutral-900 dark:text-white outline-none animate-in fade-in zoom-in-95 duration-150 ${className}`}
      {...props}
    >
      <div className="flex flex-col">{children}</div>
    </MenuContent>
  );
}

export function AdaptiveGlassMenuItem({
  className = "",
  destructive,
  ...props
}: React.ComponentProps<typeof GlassMenuItem>) {
  const desktop = useContext(MenuDesktopCtx);
  if (desktop) {
    return (
      <GlassMenuItem
        destructive={destructive}
        className={className}
        {...props}
      />
    );
  }
  return (
    <MenuItem
      destructive={destructive}
      className={`${FALLBACK_MENU_ROW} data-[destructive]:text-rose-600 dark:data-[destructive]:text-rose-400 ${className}`}
      {...props}
    />
  );
}

export function AdaptiveGlassMenuSeparator({ className = "" }: { className?: string }) {
  const desktop = useContext(MenuDesktopCtx);
  if (desktop) return <GlassMenuSeparator className={className} />;
  return <MenuSeparator className={`mx-2.5 my-1 h-px shrink-0 bg-black/10 dark:bg-white/10 ${className}`} />;
}

export function AdaptiveGlassMenuSub(props: React.ComponentProps<typeof GlassMenuSub>) {
  const desktop = useContext(MenuDesktopCtx);
  return desktop ? <GlassMenuSub {...props} /> : <MenuSub {...props} />;
}

export function AdaptiveGlassMenuSubTrigger({
  children,
  className = "",
  ...props
}: React.ComponentProps<typeof GlassMenuSubTrigger>) {
  const desktop = useContext(MenuDesktopCtx);
  if (desktop) {
    return (
      <GlassMenuSubTrigger className={className} {...props}>
        {children}
      </GlassMenuSubTrigger>
    );
  }
  return (
    <MenuSubTrigger className={`${FALLBACK_MENU_ROW} ${className}`} {...props}>
      {children}
      <ChevronRight className="ml-auto w-3.5 h-3.5 opacity-60" aria-hidden="true" />
    </MenuSubTrigger>
  );
}

export function AdaptiveGlassMenuSubContent({
  children,
  className = "",
  sideOffset = 10,
  alignOffset = -4,
  ...props
}: React.ComponentProps<typeof GlassMenuSubContent>) {
  const desktop = useContext(MenuDesktopCtx);
  if (desktop) {
    return (
      <GlassMenuSubContent
        sideOffset={sideOffset}
        alignOffset={alignOffset}
        className={`z-[95] ${className}`}
        {...props}
      >
        {children}
      </GlassMenuSubContent>
    );
  }
  return (
    <MenuSubContent
      sideOffset={sideOffset}
      alignOffset={alignOffset}
      className={`glass-dropdown z-[95] min-w-40 rounded-2xl p-1.5 text-neutral-900 dark:text-white outline-none animate-in fade-in zoom-in-95 duration-150 ${className}`}
      {...props}
    >
      <div className="flex flex-col">{children}</div>
    </MenuSubContent>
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
