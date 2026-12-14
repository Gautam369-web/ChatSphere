"use client";

import React from "react";
import { cn } from "@/lib/utils";

interface SkeletonProps extends React.HTMLAttributes<HTMLDivElement> {
  rounded?: "sm" | "md" | "lg" | "xl" | "2xl" | "full";
}

export function Skeleton({ className, rounded = "xl", ...props }: SkeletonProps) {
  const radiusClass =
    rounded === "full"
      ? "rounded-full"
      : rounded === "2xl"
      ? "rounded-2xl"
      : rounded === "lg"
      ? "rounded-lg"
      : rounded === "md"
      ? "rounded-md"
      : rounded === "sm"
      ? "rounded-sm"
      : "rounded-xl";

  return (
    <div
      aria-hidden="true"
      className={cn(
        "skeleton-shimmer bg-[#E3E5EB]/80 dark:bg-[#1E1530]/80",
        radiusClass,
        className
      )}
      {...props}
    />
  );
}

export function ConversationListSkeleton({ count = 6 }: { count?: number }) {
  return (
    <div className="space-y-1.5 p-2" aria-label="Loading conversations">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="p-3 rounded-2xl flex items-center gap-3">
          <Skeleton rounded="2xl" className="w-12 h-12 shrink-0" />
          <div className="flex-1 min-w-0 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <Skeleton rounded="md" className="h-3.5 w-28" />
              <Skeleton rounded="md" className="h-2.5 w-10" />
            </div>
            <Skeleton rounded="md" className="h-3 w-44 max-w-full" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function MessageListSkeleton() {
  const rows = [
    { mine: false, width: "w-44" },
    { mine: false, width: "w-60" },
    { mine: true, width: "w-36" },
    { mine: true, width: "w-52" },
    { mine: false, width: "w-48" },
    { mine: true, width: "w-64" },
    { mine: false, width: "w-32" },
  ];

  return (
    <div className="h-full overflow-hidden px-3 sm:px-4 py-4 space-y-3" aria-label="Loading messages">
      <div className="flex justify-center my-2">
        <Skeleton rounded="lg" className="h-5 w-20" />
      </div>
      {rows.map((row, idx) => (
        <div
          key={idx}
          className={`flex w-full ${row.mine ? "justify-end" : "justify-start"}`}
        >
          <Skeleton
            rounded="lg"
            className={`h-9 ${row.width} max-w-[75%] ${
              row.mine
                ? "!bg-[#9102E0]/15 dark:!bg-[#430281]/50"
                : "!bg-[#FAFAFB]/80 dark:!bg-[#171024]/80"
            }`}
          />
        </div>
      ))}
    </div>
  );
}

export function ContactsSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2" aria-label="Loading contacts">
      {Array.from({ length: count }).map((_, i) => (
        <div
          key={i}
          className="p-3.5 rounded-2xl bg-white/80 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 flex items-center justify-between"
        >
          <div className="flex items-center gap-3">
            <Skeleton rounded="2xl" className="w-11 h-11 shrink-0" />
            <div className="space-y-2">
              <Skeleton rounded="md" className="h-3.5 w-28" />
              <Skeleton rounded="md" className="h-2.5 w-20" />
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <Skeleton rounded="xl" className="w-8 h-8" />
            <Skeleton rounded="xl" className="w-8 h-8" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function SettingsSkeleton() {
  return (
    <div className="space-y-6" aria-label="Loading settings">
      <div className="p-6 rounded-3xl bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 space-y-4">
        <Skeleton rounded="md" className="h-4 w-32" />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-16 w-full md:col-span-2" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      </div>
      <div className="p-6 rounded-3xl bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 space-y-4">
        <Skeleton rounded="md" className="h-4 w-40" />
        <div className="grid grid-cols-3 gap-3">
          <Skeleton rounded="2xl" className="h-20 w-full" />
          <Skeleton rounded="2xl" className="h-20 w-full" />
          <Skeleton rounded="2xl" className="h-20 w-full" />
        </div>
      </div>
    </div>
  );
}

export function AdminSkeleton() {
  return (
    <div className="space-y-6" aria-label="Loading admin analytics">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div
            key={i}
            className="p-5 rounded-3xl bg-slate-900/80 border border-slate-800 space-y-3"
          >
            <Skeleton rounded="md" className="h-3 w-24" />
            <Skeleton rounded="lg" className="h-8 w-16" />
          </div>
        ))}
      </div>
      <div className="p-5 rounded-3xl bg-slate-900/80 border border-slate-800 space-y-3">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-12 w-full" />
        ))}
      </div>
    </div>
  );
}

export function UserSearchSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="space-y-2 py-2" aria-label="Searching users">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="p-2.5 rounded-xl flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Skeleton rounded="xl" className="w-10 h-10 shrink-0" />
            <div className="space-y-1.5">
              <Skeleton rounded="md" className="h-3.5 w-28" />
              <Skeleton rounded="md" className="h-2.5 w-20" />
            </div>
          </div>
          <Skeleton rounded="lg" className="w-14 h-7" />
        </div>
      ))}
    </div>
  );
}

export function AuthFormSkeleton() {
  return (
    <div className="w-full max-w-md bg-white/90 dark:bg-slate-900/80 p-8 rounded-3xl border border-slate-200 dark:border-white/10 space-y-4">
      <div className="flex flex-col items-center space-y-2">
        <Skeleton rounded="2xl" className="w-14 h-14" />
        <Skeleton rounded="lg" className="h-6 w-44" />
        <Skeleton rounded="md" className="h-3 w-56" />
      </div>
      <Skeleton className="h-11 w-full" />
      <Skeleton className="h-11 w-full" />
      <Skeleton className="h-12 w-full" />
    </div>
  );
}
