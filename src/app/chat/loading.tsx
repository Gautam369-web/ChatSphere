import { ConversationListSkeleton } from "@/components/ui/Skeleton";

export default function ChatLoading() {
  return (
    <div className="fixed inset-0 flex w-full overflow-hidden bg-[#f6f7f8] dark:bg-[#0b141a] text-slate-900 dark:text-slate-100">
      <div className="hidden md:flex md:w-[68px] md:m-2 md:mr-0 md:h-[calc(100%-1rem)] rounded-[28px] glass-panel shrink-0" />
      <div className="w-full md:w-80 lg:w-96 h-full border-r border-slate-200/80 dark:border-white/10 flex flex-col p-4 gap-4">
        <div className="flex items-center justify-between pt-2">
          <div className="h-8 w-24 rounded-full macos-glass-pill" />
          <div className="flex gap-2">
            <div className="size-10 rounded-full macos-glass-pill" />
            <div className="size-10 rounded-full bg-[#25D366]/70" />
          </div>
        </div>
        <div className="h-10 w-full rounded-full macos-glass-pill" />
        <ConversationListSkeleton count={7} />
      </div>
      <div className="relative isolate hidden md:flex flex-1 h-full overflow-hidden">
        <div className="liquid-backdrop">
          <div className="liquid-backdrop-grid" />
        </div>
      </div>
    </div>
  );
}
