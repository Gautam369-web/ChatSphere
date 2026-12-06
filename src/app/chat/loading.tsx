import { ConversationListSkeleton } from "@/components/ui/Skeleton";

export default function ChatLoading() {
  return (
    <div className="fixed inset-0 flex w-full overflow-hidden bg-[#f6f7f8] dark:bg-[#0b141a] text-slate-900 dark:text-slate-100">
      <div className="w-full md:w-80 lg:w-96 h-full border-r border-slate-200/80 dark:border-white/10 flex flex-col p-4 gap-4">
        <div className="flex items-center justify-between pt-2">
          <div className="h-8 w-24 rounded-xl bg-slate-200 dark:bg-white/10" />
          <div className="flex gap-2">
            <div className="size-10 rounded-full bg-slate-200 dark:bg-white/10" />
            <div className="size-10 rounded-full bg-[#25D366]/60" />
          </div>
        </div>
        <div className="h-10 w-full rounded-full bg-slate-200/80 dark:bg-white/10" />
        <ConversationListSkeleton count={7} />
      </div>
      <div className="hidden md:flex flex-1 h-full bg-slate-50 dark:bg-[#0b141a]" />
    </div>
  );
}
