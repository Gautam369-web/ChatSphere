"use client";

import React, {
  Children,
  createContext,
  isValidElement,
  useContext,
  useState,
  type ComponentProps,
  type CSSProperties,
} from "react";
import { ArrowRight, Check, ChevronRight, Loader2, Moon, Search, Sun, X } from "lucide-react";
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@ui-sdk/react/alert-dialog";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@ui-sdk/react/dialog";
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
  GlassCounter,
  GlassTabs,
  type GlassActionButtonProps,
  type GlassCounterProps,
  type GlassOptics,
} from "@/components/liquid-glass";
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogIcon,
  GlassDialogTitle,
  GlassDialogTrigger,
} from "@/components/liquid-glass/glass-dialog";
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
import {
  GlassSearch,
  type GlassSearchItem,
  type GlassSearchLayer,
  type GlassSearchProps,
} from "@/components/liquid-glass/glass-search";
import {
  GlassSelect,
  type GlassSelectOption,
  type GlassSelectProps,
} from "@/components/liquid-glass/glass-select";
import { Checkbox, type CheckboxProps } from "@/components/liquid-glass/controls/Checkbox";
import { Switch, type SwitchProps } from "@/components/liquid-glass/controls/Switch";
import { GlassInput } from "@/components/liquid-glass/glass-input";
import { SurfaceCard } from "@/components/ui/SurfaceCard";
import { useAdaptiveGlass } from "@/lib/useDesktopGlass";
import { useBackHandler } from "@/hooks/useBackHandler";
import { BACK_PRIORITY } from "@/lib/backNavigation";
import { useTheme } from "@/components/providers/ThemeProvider";

const GroupWebGLCtx = createContext(false);
const MenuWebGLCtx = createContext(false);
const DialogCtx = createContext<{ webgl: boolean; alert: boolean; modal: boolean }>({
  webgl: false,
  alert: false,
  modal: true,
});

const PILL_SURFACE =
  "macos-glass-pill text-slate-800 dark:text-slate-100 hover:brightness-[1.03] glass-spring-press";
const TINTED_NEUTRAL_BG =
  "bg-[#FAFAFB]/90 text-[#1A1625] border border-[#D0D2DC] dark:bg-[#171024]/92 dark:text-[#FAFAFB] dark:border-[#C0C2D0]/15";
const TINTED_CLEAR_MOBILE_BG =
  "bg-[#EFF0F4]/88 text-[#1A1625] border border-[#D0D2DC] dark:bg-[#140D20]/90 dark:text-[#FAFAFB] dark:border-[#C0C2D0]/15";
const APPLE_DIALOG_MOTION =
  "transform-gpu will-change-[transform,opacity] [transition:opacity_.13s_ease-out,transform_.22s_cubic-bezier(0.2,1.14,0.3,1)] data-[starting-style]:scale-[0.94] data-[starting-style]:opacity-0 data-[ending-style]:scale-[0.97] data-[ending-style]:opacity-0 data-[ending-style]:[transition:opacity_.1s_cubic-bezier(0.23,1,0.32,1),transform_.1s_cubic-bezier(0.23,1,0.32,1)] motion-reduce:scale-100!";
const APPLE_ACTION_BTN =
  "inline-flex h-12 cursor-pointer items-center justify-center gap-2 rounded-full px-5 text-[15px] font-semibold whitespace-nowrap outline-none transition-[background-color,scale,filter] duration-150 select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#BC25FA] active:scale-[0.97] motion-reduce:active:scale-100 disabled:cursor-not-allowed disabled:opacity-40 data-[pending]:opacity-60 [&_svg]:size-4 [&_svg]:shrink-0";
const APPLE_ACTION_LOOK = {
  quiet: "bg-black/8 text-[#1A1625] hover:bg-black/12 dark:bg-white/10 dark:text-[#FAFAFB] dark:hover:bg-white/15",
  solid: "bg-[#9102E0] text-[#FAFAFB] hover:bg-[#7C02C0]",
  destructive: "bg-black/8 text-[#ff383c] hover:bg-black/12 dark:bg-white/10 dark:text-[#ff4245] dark:hover:bg-white/15",
} as const;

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
    tintColor: "#140d21",
    tint: 0.28,
    borderColor: "#C0C2D0",
    borderAlpha: 0.3,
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
  borderColor: "#FAFAFB",
  borderAlpha: 0.55,
  borderWidth: 0.9,
  dark: {
    tintColor: "#1b122b",
    tint: 0.22,
    borderColor: "#C0C2D0",
    borderAlpha: 0.28,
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
  const { enableWebGL, enableWebGLControls } = useAdaptiveGlass();
  const effectiveMaterial = enableWebGL ? material : "tinted";
  const hasExplicitBg = /\bbg-/.test(className);
  const resolvedClass =
    effectiveMaterial === "tinted" && !hasExplicitBg
      ? `${TINTED_NEUTRAL_BG} ${className}`
      : className;

  if (enableWebGL && enableWebGLControls) {
    return (
      <GlassButton
        size={size}
        material={effectiveMaterial}
        tint={effectiveMaterial === "clear" ? tint : undefined}
        icon={icon}
        iconPosition={iconPosition}
        tempo="quick"
        className={resolvedClass}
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
  const isTinted = material === "tinted" || hasExplicitBg;
  return (
    <button
      type={type}
      onClick={onClick}
      className={`inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full font-semibold glass-spring-press disabled:opacity-45 disabled:pointer-events-none cursor-pointer ${h} ${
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
  fullWidth = false,
  className = "",
  highlightClassName = "bg-[#F1DFFD] text-[#240251] shadow-sm dark:bg-[#430281] dark:text-[#FAFAFB]",
  "aria-label": ariaLabel,
}: {
  size?: "sm" | "md";
  value: T;
  onValueChange: (value: T) => void;
  options: AdaptiveTabOption<T>[];
  fullWidth?: boolean;
  className?: string;
  highlightClassName?: string;
  "aria-label": string;
}) {
  const { enableWebGLControls } = useAdaptiveGlass();
  if (enableWebGLControls) {
    return (
      <GlassTabs
        aria-label={ariaLabel}
        size={size}
        value={value}
        onValueChange={onValueChange}
        fullWidth={fullWidth}
        highlightClassName={highlightClassName}
        className={className}
        options={options}
      />
    );
  }
  const pad = fullWidth
    ? size === "sm"
      ? "h-7 px-1.5 sm:px-2.5 text-[11px] sm:text-xs"
      : "h-8 px-2 sm:px-3 text-xs"
    : size === "sm"
    ? "h-7 px-2.5 text-xs"
    : "h-8 px-3 text-xs";
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`${fullWidth ? "flex w-full gap-0.5 sm:gap-1" : "inline-flex gap-1"} items-center rounded-full p-1 ${PILL_SURFACE} ${className}`}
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
            className={`inline-flex ${fullWidth ? "flex-auto min-w-0 justify-center" : "shrink-0"} items-center gap-1.5 rounded-full font-semibold transition-colors whitespace-nowrap cursor-pointer ${pad} ${
              active
                ? highlightClassName
                : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
            }`}
          >
            {opt.icon}
            <span className={fullWidth ? "truncate" : undefined}>{opt.label}</span>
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
  const { enableWebGL, enableWebGLControls } = useAdaptiveGlass();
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
        className={`inline-flex shrink-0 gap-2 sm:gap-2.5 ${
          vertical ? "flex-col items-stretch" : "items-center"
        } ${className}`}
      >
        {children}
      </div>
    );
  }

  const effectiveMaterial = enableWebGL ? material : "tinted";
  const hasExplicitBg = /\bbg-/.test(className);
  const mobileClearCoerced =
    !enableWebGL && material === "clear" && !hasExplicitBg;
  const resolvedClass =
    effectiveMaterial === "tinted" && !hasExplicitBg
      ? `${TINTED_NEUTRAL_BG} ${className}`
      : mobileClearCoerced
      ? `${TINTED_CLEAR_MOBILE_BG} ${className}`
      : className;

  if (enableWebGL && enableWebGLControls) {
    return (
      <GroupWebGLCtx.Provider value>
        <GlassButtonGroup
          aria-label={ariaLabel}
          orientation={orientation}
          size={size}
          material={effectiveMaterial}
          tempo={tempo}
          tint={effectiveMaterial === "clear" ? tint : undefined}
          className={resolvedClass}
        >
          {children}
        </GlassButtonGroup>
      </GroupWebGLCtx.Provider>
    );
  }
  const h = size === "sm" ? "h-8" : size === "lg" ? "h-12" : "h-10";
  const surface =
    material === "tinted"
      ? hasExplicitBg
        ? "shadow-sm"
        : `${TINTED_NEUTRAL_BG} shadow-sm`
      : enableWebGL
      ? PILL_SURFACE
      : `${TINTED_CLEAR_MOBILE_BG} shadow-[inset_0_1px_0_rgba(255,255,255,0.65)] dark:shadow-[inset_0_1px_0_rgba(250,250,251,0.12)]`;
  return (
    <GroupWebGLCtx.Provider value={false}>
      <div
        role="group"
        aria-label={ariaLabel}
        className={`inline-flex shrink-0 items-center glass-spring-press ${
          vertical ? "flex-col items-stretch divide-y" : "divide-x"
        } divide-black/10 dark:divide-white/10 rounded-full overflow-hidden ${h} ${surface} ${className}`}
      >
        {children}
      </div>
    </GroupWebGLCtx.Provider>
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
  const webgl = useContext(GroupWebGLCtx);
  const label = ariaLabel ?? reveal;
  if (webgl) {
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
  const cls = `inline-flex h-full min-w-8 items-center justify-center gap-1.5 px-2.5 sm:px-3 text-xs font-medium hover:bg-black/[0.06] dark:hover:bg-white/[0.08] transition-colors cursor-pointer disabled:opacity-45 disabled:pointer-events-none ${className}`;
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
  const { enableWebGL, enableWebGLControls } = useAdaptiveGlass();
  const [fallbackState, setFallbackState] = useState<"idle" | "pending" | "success">("idle");
  const effectiveMaterial = enableWebGL ? material : "tinted";
  const hasExplicitBg = /\bbg-/.test(className);
  const resolvedClass =
    effectiveMaterial === "tinted" && !hasExplicitBg
      ? `${TINTED_NEUTRAL_BG} ${className}`
      : className;

  if (enableWebGL && enableWebGLControls) {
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
        material={effectiveMaterial}
        size={size}
        tint={effectiveMaterial === "clear" ? tint : undefined}
        disabled={disabled}
        className={resolvedClass}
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
  color = "#9102E0",
  shape = "rounded",
  size = "md",
  disabled = false,
  name,
}: CheckboxProps) {
  const { enableWebGLControls } = useAdaptiveGlass();
  if (enableWebGLControls) {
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
        className={`${boxPx} ${radius} shrink-0 flex items-center justify-center border glass-spring-press cursor-pointer disabled:opacity-40 ${
          checked
            ? "bg-[#9102E0] border-[#9102E0] text-[#FAFAFB] shadow-xs"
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

export function AdaptiveGlassSwitch({
  checked = false,
  onChange,
  label = "",
  description,
  color = "#9102E0",
  size = "md",
  labelSide = "right",
  disabled = false,
  name,
}: SwitchProps) {
  const { enableWebGLControls } = useAdaptiveGlass();
  if (enableWebGLControls) {
    return (
      <Switch
        checked={checked}
        onChange={onChange}
        label={label}
        description={description}
        color={color}
        size={size}
        labelSide={labelSide}
        disabled={disabled}
        name={name}
      />
    );
  }
  const trackSize = size === "sm" ? "w-10 h-6" : size === "lg" ? "w-14 h-8" : "w-12 h-7";
  const thumbSize = size === "sm" ? "size-4.5" : size === "lg" ? "size-6" : "size-5";
  const shift = checked ? "translate-x-5" : "translate-x-0.5";
  return (
    <label className={`inline-flex items-center gap-2.5 cursor-pointer select-none ${labelSide === "left" ? "flex-row-reverse" : ""}`}>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label || "Toggle setting"}
        disabled={disabled}
        onClick={() => onChange?.(!checked)}
        style={checked ? { backgroundColor: color } : undefined}
        className={`relative inline-flex ${trackSize} shrink-0 items-center rounded-full transition-colors duration-200 cursor-pointer disabled:opacity-40 ${
          checked ? "text-white" : "bg-black/15 dark:bg-white/20"
        }`}
      >
        <span
          className={`pointer-events-none block ${thumbSize} rounded-full bg-white shadow-sm transition-transform duration-200 ease-[cubic-bezier(0.22,1.25,0.36,1)] ${shift}`}
        />
      </button>
      {label && (
        <span className="flex flex-col">
          <span className="text-[13px] font-medium text-neutral-900 dark:text-white">{label}</span>
          {description && <span className="text-[12px] text-neutral-500">{description}</span>}
        </span>
      )}
    </label>
  );
}

export function AdaptiveGlassSelect({
  label,
  options,
  value,
  defaultValue,
  onValueChange,
  placeholder,
  disabled,
  name,
  tempo = "quick",
  className = "",
}: GlassSelectProps) {
  const { enableWebGLControls } = useAdaptiveGlass();
  if (enableWebGLControls) {
    return (
      <GlassSelect
        label={label}
        options={options}
        value={value}
        defaultValue={defaultValue}
        onValueChange={onValueChange}
        placeholder={placeholder}
        disabled={disabled}
        name={name}
        tempo={tempo}
        className={className}
      />
    );
  }
  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      {label && (
        <span className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
          {label}
        </span>
      )}
      <select
        name={name}
        disabled={disabled}
        value={value ?? undefined}
        defaultValue={value === undefined ? defaultValue ?? undefined : undefined}
        onChange={(e) => onValueChange?.(e.target.value)}
        className="macos-glass-pill h-10 rounded-full px-4 text-xs font-semibold text-neutral-900 dark:text-white outline-none cursor-pointer"
      >
        {placeholder && (
          <option value="" disabled className="bg-white text-slate-900 dark:bg-[#171024] dark:text-white">
            {placeholder}
          </option>
        )}
        {options.map((opt: GlassSelectOption) => (
          <option key={opt.value} value={opt.value} disabled={opt.disabled} className="bg-white text-slate-900 dark:bg-[#171024] dark:text-white">
            {typeof opt.label === "string" ? opt.label : opt.value}
          </option>
        ))}
      </select>
    </div>
  );
}

export function AdaptiveGlassCounter(props: GlassCounterProps) {
  return <GlassCounter {...props} />;
}

export function AdaptiveGlassDialog({
  alert = false,
  modal = true,
  children,
  ...props
}: {
  alert?: boolean;
  modal?: boolean | "trap-focus";
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean, reason?: unknown) => void;
  children: React.ReactNode;
}) {
  const { enableWebGL } = useAdaptiveGlass();
  const isModal = modal !== false;

  useBackHandler(
    Boolean(props.open && props.onOpenChange),
    () => {
      props.onOpenChange?.(false);
      return true;
    },
    BACK_PRIORITY.DIALOG
  );

  if (enableWebGL) {
    return (
      <DialogCtx.Provider value={{ webgl: true, alert, modal: isModal }}>
        {alert ? (
          <GlassDialog alert {...props}>
            {children}
          </GlassDialog>
        ) : (
          <GlassDialog modal={modal} {...props}>
            {children}
          </GlassDialog>
        )}
      </DialogCtx.Provider>
    );
  }

  return (
    <DialogCtx.Provider value={{ webgl: false, alert, modal: isModal }}>
      {alert ? (
        <AlertDialog {...props}>{children}</AlertDialog>
      ) : (
        <Dialog modal={modal} {...props}>
          {children}
        </Dialog>
      )}
    </DialogCtx.Provider>
  );
}

export function AdaptiveGlassDialogTrigger({
  asChild = false,
  children,
  className = "",
  ...props
}: ComponentProps<typeof GlassDialogTrigger>) {
  const { webgl, alert } = useContext(DialogCtx);
  if (webgl) {
    return (
      <GlassDialogTrigger asChild={asChild} className={className} {...props}>
        {children}
      </GlassDialogTrigger>
    );
  }
  const TriggerComp = (alert ? AlertDialogTrigger : DialogTrigger) as typeof DialogTrigger;
  if (asChild) {
    return <TriggerComp render={Children.only(children) as React.ReactElement} {...props} />;
  }
  return (
    <TriggerComp
      render={<AdaptiveGlassButton material="tinted" className={className} />}
      {...props}
    >
      {children}
    </TriggerComp>
  );
}

export function AdaptiveGlassDialogContent({
  children,
  className = "",
  dim = 0.38,
  tint,
  blur,
  inline = false,
  onKeyDown,
  ...props
}: ComponentProps<typeof GlassDialogContent>) {
  const { webgl, alert, modal } = useContext(DialogCtx);
  if (webgl) {
    return (
      <GlassDialogContent
        dim={dim}
        tint={tint}
        blur={blur}
        inline={inline}
        onKeyDown={onKeyDown}
        className={`z-[95] ${className}`}
        {...props}
      >
        {children}
      </GlassDialogContent>
    );
  }
  const BackdropComp = (alert ? AlertDialogBackdrop : DialogBackdrop) as typeof DialogBackdrop;
  const ContentComp = (alert ? AlertDialogContent : DialogContent) as typeof DialogContent;
  const place = inline ? "absolute z-[95]" : "fixed z-[95]";
  const within = inline ? "max-h-[calc(100%-2rem)]" : "max-h-[calc(100dvh-2rem)]";
  const widthCls = alert
    ? "w-[min(22rem,calc(100%-2rem))]"
    : "w-[min(28rem,calc(100%-2rem))]";

  return (
    <>
      {modal && dim > 0 && (
        <BackdropComp
          className={`${place} inset-0 m-0 size-auto border-0 bg-black/(--glass-dialog-dim) backdrop-blur-[4px] p-0 transition-opacity duration-200 ease-out data-[ending-style]:opacity-0 data-[ending-style]:duration-150 data-[starting-style]:opacity-0`}
          style={{ "--glass-dialog-dim": `${Math.min(1, dim) * 100}%` } as CSSProperties}
        />
      )}
      <ContentComp
        inline={inline}
        onKeyDown={(event) => {
          if (event.metaKey && event.key === ".") {
            event.preventDefault();
            event.currentTarget.dispatchEvent(
              new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true })
            );
          }
          onKeyDown?.(event);
        }}
        render={
          <SurfaceCard
            variant="elevated"
            className={`${place} inset-0 m-auto flex ${/(^|\s)!?h-/.test(className) ? "" : "h-fit"} flex-col gap-4 ${within} ${widthCls} rounded-[32px] p-5 sm:p-6 text-[15px] text-neutral-900 dark:text-white outline-none overflow-visible ${APPLE_DIALOG_MOTION} ${className}`}
          />
        }
        {...props}
      >
        {children}
      </ContentComp>
    </>
  );
}

export function AdaptiveGlassDialogIcon({
  className = "",
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  const { webgl } = useContext(DialogCtx);
  if (webgl) return <GlassDialogIcon className={className}>{children}</GlassDialogIcon>;
  return (
    <div
      aria-hidden
      className={`-mb-1 flex size-12 shrink-0 items-center justify-center rounded-full bg-black/[0.06] dark:bg-white/[0.08] [&_svg]:size-6 [&_svg]:shrink-0 ${className}`}
    >
      {children}
    </div>
  );
}

export function AdaptiveGlassDialogTitle({
  className = "",
  ...props
}: ComponentProps<typeof GlassDialogTitle>) {
  const { webgl, alert } = useContext(DialogCtx);
  if (webgl) return <GlassDialogTitle className={className} {...props} />;
  const TitleComp = (alert ? AlertDialogTitle : DialogTitle) as typeof DialogTitle;
  return (
    <TitleComp
      className={`text-[17px] leading-[22px] font-semibold text-pretty ${className}`}
      {...props}
    />
  );
}

export function AdaptiveGlassDialogDescription({
  className = "",
  ...props
}: ComponentProps<typeof GlassDialogDescription>) {
  const { webgl, alert } = useContext(DialogCtx);
  if (webgl) return <GlassDialogDescription className={className} {...props} />;
  const DescComp = (alert ? AlertDialogDescription : DialogDescription) as typeof DialogDescription;
  return (
    <DescComp
      className={`-mt-2 text-[14px] leading-5 text-slate-600 dark:text-slate-300 text-pretty ${className}`}
      {...props}
    />
  );
}

export function AdaptiveGlassDialogFooter({
  className = "",
  stack,
  children,
  ...rest
}: ComponentProps<typeof GlassDialogFooter>) {
  const { webgl } = useContext(DialogCtx);
  if (webgl) {
    return (
      <GlassDialogFooter stack={stack} className={className} {...rest}>
        {children}
      </GlassDialogFooter>
    );
  }
  const stacked = stack ?? Children.toArray(children).length > 2;
  const layout = stacked
    ? "flex-col-reverse"
    : "flex-wrap-reverse *:grow *:basis-[calc(50%-5px)]";
  return (
    <div className={`mt-2 flex gap-2.5 ${layout} ${className}`} {...rest}>
      {children}
    </div>
  );
}

export function AdaptiveGlassDialogClose({
  variant = "quiet",
  className = "",
  type,
  action,
  ...props
}: ComponentProps<typeof GlassDialogClose>) {
  const { webgl, alert } = useContext(DialogCtx);
  if (webgl) {
    return (
      <GlassDialogClose
        variant={variant}
        type={type}
        action={action}
        className={className}
        {...props}
      />
    );
  }
  const look = `${APPLE_ACTION_BTN} ${APPLE_ACTION_LOOK[variant]} ${className}`;
  if (type === "submit") {
    return (
      <button
        type="submit"
        className={look}
        {...(props as React.ButtonHTMLAttributes<HTMLButtonElement>)}
      />
    );
  }
  const CloseComp = (alert ? AlertDialogClose : DialogClose) as typeof DialogClose;
  return <CloseComp action={action} className={look} {...props} />;
}

export type { GlassSearchItem, GlassSearchLayer };

export function AdaptiveGlassSearch({
  material = "clear",
  tempo = "quick",
  className = "",
  layers,
  placeholder = "Search",
  label,
  onAction,
  ...props
}: GlassSearchProps) {
  const { enableWebGL, enableWebGLControls } = useAdaptiveGlass();
  const [fallbackQuery, setFallbackQuery] = useState("");
  const [fallbackLayer, setFallbackLayer] = useState<string | null>(null);

  if (enableWebGLControls) {
    const effectiveMaterial = enableWebGL ? material : "tinted";
    const resolvedClass =
      effectiveMaterial === "tinted" && !/\bbg-/.test(className)
        ? `${TINTED_NEUTRAL_BG} ${className}`
        : className;
    return (
      <GlassSearch
        material={effectiveMaterial}
        tempo={tempo}
        layers={layers}
        placeholder={placeholder}
        label={label}
        onAction={onAction}
        className={resolvedClass}
        {...props}
      />
    );
  }

  const visibleLayers = fallbackLayer
    ? layers.filter((l) => l.value === fallbackLayer)
    : layers;
  const q = fallbackQuery.trim().toLowerCase();
  const results = visibleLayers.flatMap((layer) =>
    (layer.items || [])
      .filter((item) => {
        if (!q) return true;
        return (
          item.label.toLowerCase().includes(q) ||
          item.description?.toLowerCase().includes(q) ||
          item.keywords?.some((k) => k.toLowerCase().includes(q))
        );
      })
      .map((item) => ({ layer, item }))
  );

  return (
    <div className={`w-full space-y-2 ${className}`}>
      <div className={`flex h-12 items-center gap-2.5 rounded-full px-4 ${PILL_SURFACE}`}>
        <Search className="w-4 h-4 opacity-60 shrink-0" aria-hidden="true" />
        <input
          type="text"
          value={fallbackQuery}
          onChange={(e) => setFallbackQuery(e.target.value)}
          placeholder={placeholder}
          aria-label={label}
          autoFocus={props.arrive}
          className="w-full bg-transparent text-base sm:text-sm text-neutral-900 dark:text-white placeholder:text-neutral-400 focus:outline-none"
        />
        {fallbackQuery && (
          <button
            type="button"
            onClick={() => setFallbackQuery("")}
            aria-label="Clear search"
            className="p-1 rounded-full hover:bg-black/10 dark:hover:bg-white/10"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        )}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {layers.map((layer) => (
          <button
            key={layer.value}
            type="button"
            onClick={() => setFallbackLayer((prev) => (prev === layer.value ? null : layer.value))}
              className={`inline-flex items-center gap-1.5 h-7 px-3 rounded-full text-xs font-medium cursor-pointer transition ${
                fallbackLayer === layer.value
                  ? "bg-[#9102E0] text-[#FAFAFB]"
                  : "bg-black/[0.06] dark:bg-white/[0.08] text-neutral-700 dark:text-neutral-200"
              }`}
          >
            {layer.icon}
            <span>{layer.label}</span>
          </button>
        ))}
      </div>
      <div className="max-h-64 overflow-y-auto space-y-1">
        {results.length === 0 ? (
          <p className="py-6 text-center text-xs text-neutral-500">No matches found</p>
        ) : (
          results.slice(0, 24).map(({ layer, item }) => (
            <button
              key={`${layer.value}:${item.value}`}
              type="button"
              onClick={() => onAction?.(item, layer)}
              className="w-full px-3 py-2 rounded-2xl flex items-center justify-between text-left text-xs hover:bg-black/[0.06] dark:hover:bg-white/[0.08] transition cursor-pointer"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="shrink-0 opacity-75">{item.icon ?? layer.icon}</span>
                <div className="min-w-0">
                  <p className="font-medium text-neutral-900 dark:text-white truncate">{item.label}</p>
                  {item.description && (
                    <p className="text-[11px] text-neutral-500 truncate">{item.description}</p>
                  )}
                </div>
              </div>
              <span className="text-[10px] text-neutral-400 shrink-0 ml-2">{layer.label}</span>
            </button>
          ))
        )}
      </div>
    </div>
  );
}

const FALLBACK_MENU_ROW =
  "relative flex min-h-9 cursor-pointer items-center gap-2.5 rounded-xl px-3 py-1.5 text-xs sm:text-[13px] font-medium whitespace-nowrap outline-none select-none transition-[background-color,transform] duration-100 ease-out active:scale-[0.98] data-[disabled]:opacity-40 data-[disabled]:cursor-not-allowed data-[highlighted]:bg-black/[0.06] dark:data-[highlighted]:bg-white/[0.08] [&_svg]:size-4 [&_svg]:shrink-0";

export function AdaptiveGlassMenu({
  children,
  tempo: _tempo = "quick",
  ...props
}: React.ComponentProps<typeof GlassMenu>) {
  // Always render GPU-composited MenuContent so 3-dot and attach popups appear on frame 1 (~90-135ms) without main-thread DOM-snapshot stalls, while triggers inside ButtonGroups keep WebGL glass.
  return (
    <MenuWebGLCtx.Provider value={false}>
      <Menu {...props}>{children}</Menu>
    </MenuWebGLCtx.Provider>
  );
}

export function AdaptiveGlassMenuTrigger({
  asChild = false,
  className = "",
  children,
  ...props
}: React.ComponentProps<typeof GlassMenuTrigger>) {
  const webgl = useContext(MenuWebGLCtx);
  if (webgl) {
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
      className={`macos-glass-pill glass-spring-press inline-flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-full text-slate-700 dark:text-slate-200 outline-none focus-visible:ring-2 focus-visible:ring-[#BC25FA] disabled:opacity-40 [&_svg]:size-4 [&_svg]:shrink-0 ${className}`}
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
  const webgl = useContext(MenuWebGLCtx);
  if (webgl) {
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
      className={`glass-dropdown z-[90] min-w-44 rounded-2xl p-1.5 text-neutral-900 dark:text-white outline-none origin-(--transform-origin) transform-gpu will-change-[transform,opacity] [transition:opacity_85ms_cubic-bezier(0.16,1,0.3,1),transform_135ms_cubic-bezier(0.18,1.15,0.3,1)] data-[starting-style]:scale-[0.93] data-[starting-style]:opacity-0 data-[side=top]:data-[starting-style]:translate-y-1 data-[side=bottom]:data-[starting-style]:-translate-y-1 data-[ending-style]:scale-[0.96] data-[ending-style]:opacity-0 data-[ending-style]:[transition:opacity_75ms_ease-out,transform_75ms_ease-out] motion-reduce:transition-none ${className}`}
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
  const webgl = useContext(MenuWebGLCtx);
  if (webgl) {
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
  const webgl = useContext(MenuWebGLCtx);
  if (webgl) return <GlassMenuSeparator className={className} />;
  return <MenuSeparator className={`mx-2.5 my-1 h-px shrink-0 bg-black/10 dark:bg-white/10 ${className}`} />;
}

export function AdaptiveGlassMenuSub(props: React.ComponentProps<typeof GlassMenuSub>) {
  const webgl = useContext(MenuWebGLCtx);
  return webgl ? <GlassMenuSub {...props} /> : <MenuSub {...props} />;
}

export function AdaptiveGlassMenuSubTrigger({
  children,
  className = "",
  ...props
}: React.ComponentProps<typeof GlassMenuSubTrigger>) {
  const webgl = useContext(MenuWebGLCtx);
  if (webgl) {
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
  const webgl = useContext(MenuWebGLCtx);
  if (webgl) {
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
      className={`glass-dropdown z-[95] min-w-40 rounded-2xl p-1.5 text-neutral-900 dark:text-white outline-none origin-(--transform-origin) transform-gpu will-change-[transform,opacity] [transition:opacity_85ms_cubic-bezier(0.16,1,0.3,1),transform_135ms_cubic-bezier(0.18,1.15,0.3,1)] data-[starting-style]:scale-[0.93] data-[starting-style]:opacity-0 data-[ending-style]:scale-[0.96] data-[ending-style]:opacity-0 data-[ending-style]:[transition:opacity_75ms_ease-out,transform_75ms_ease-out] motion-reduce:transition-none ${className}`}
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
  material,
  ...rest
}: {
  size?: "sm" | "md" | "lg";
  start?: React.ReactNode;
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  className?: string;
  inputClassName?: string;
  type?: string;
  placeholder?: string;
  "aria-label"?: string;
  material?: "clear" | "tinted";
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, "size" | "value" | "defaultValue" | "onChange">) {
  const { enableWebGL, enableWebGLControls } = useAdaptiveGlass();
  const effectiveMaterial = enableWebGL ? material ?? "clear" : "tinted";
  const resolvedClass =
    effectiveMaterial === "tinted" && !/\bbg-/.test(className)
      ? `${TINTED_NEUTRAL_BG} ${className}`
      : className;

  if (enableWebGLControls) {
    return (
      <GlassInput
        size={size}
        type={type}
        material={effectiveMaterial}
        tint={effectiveMaterial === "clear" ? 0.32 : undefined}
        blur={effectiveMaterial === "clear" ? 2.5 : undefined}
        start={start}
        value={value}
        onValueChange={onValueChange}
        placeholder={placeholder}
        aria-label={ariaLabel}
        className={resolvedClass}
        inputClassName={inputClassName}
        {...rest}
      />
    );
  }
  const h = size === "lg" ? "h-12" : size === "sm" ? "h-8" : "h-10";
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
        {...rest}
      />
    </div>
  );
}

export function AdaptiveGlassThemeButton({
  size = "sm",
  showLabel = false,
  className = "",
}: {
  size?: "sm" | "md";
  showLabel?: boolean;
  className?: string;
}) {
  const { resolvedTheme, setTheme } = useTheme();
  const isDark = resolvedTheme === "dark";
  const label = isDark ? "Light" : "Dark";

  return (
    <AdaptiveGlassButton
      size={size}
      material="tinted"
      onClick={(e) => setTheme(isDark ? "light" : "dark", e.currentTarget)}
      aria-label={isDark ? "Switch to Light Mode" : "Switch to Dark Mode"}
      title={isDark ? "Switch to Light Mode" : "Switch to Dark Mode"}
      className={`${showLabel ? "px-3" : "!w-9 !px-0"} ${className}`}
    >
      {isDark ? (
        <Sun className="w-4 h-4 text-[#BC25FA] shrink-0" aria-hidden="true" />
      ) : (
        <Moon className="w-4 h-4 text-[#9102E0] shrink-0" aria-hidden="true" />
      )}
      {showLabel && <span className="text-xs font-semibold">{label}</span>}
    </AdaptiveGlassButton>
  );
}

export function AdaptiveGlassThemeMenuItem() {
  const { resolvedTheme, setTheme } = useTheme();
  const isDark = resolvedTheme === "dark";
  return (
    <AdaptiveGlassMenuItem
      onSelect={() => {
        const anchorEl =
          typeof document !== "undefined"
            ? document.querySelector('[aria-label="Conversation options"], [aria-label="Room options"]')
            : null;
        const origin =
          anchorEl ||
          ({
            x: typeof window !== "undefined" ? Math.max(0, window.innerWidth - 34) : 0,
            y: 30,
          } as const);
        if (typeof requestAnimationFrame === "function") {
          requestAnimationFrame(() => {
            setTheme(isDark ? "light" : "dark", origin);
          });
        } else {
          setTheme(isDark ? "light" : "dark", origin);
        }
      }}
    >
      {isDark ? (
        <Sun className="text-[#BC25FA]" aria-hidden="true" />
      ) : (
        <Moon className="text-[#9102E0]" aria-hidden="true" />
      )}
      <span>{isDark ? "Switch to Light Mode" : "Switch to Dark Mode"}</span>
    </AdaptiveGlassMenuItem>
  );
}
