import { create } from "zustand";

// Text stays in this tab's memory. Never persist private drafts to disk.
export const useDrafts = create<{
  text: Record<string, string>;
  save: (key: string, value: string) => void;
}>((set) => ({
  text: {},
  save: (key, value) => set(state => {
    const text = { ...state.text };
    if (value) text[key] = value;
    else delete text[key];
    return { text };
  }),
}));
