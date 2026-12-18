type BackHandlerEntry = {
  id: number;
  priority: number;
  handler: () => boolean | void;
};

let nextHandlerId = 1;
const entries: BackHandlerEntry[] = [];

export const BACK_PRIORITY = {
  TAB: 20,
  INSTANT_ROOM: 30,
  CHAT: 40,
  LIST_SUBVIEW: 50,
  INFO_PANEL: 60,
  CHAT_MODE: 70,
  OVERLAY: 80,
  DIALOG: 85,
  LIGHTBOX: 90,
  MENU: 95,
  CALL: 100,
} as const;

export function dispatchBackNavigation(): boolean {
  if (entries.length === 0) return false;
  const ordered = [...entries].sort(
    (a, b) => b.priority - a.priority || b.id - a.id
  );
  for (const entry of ordered) {
    if (entry.handler() !== false) {
      return true;
    }
  }
  return false;
}

function syncGlobalBridge() {
  if (typeof window === "undefined") return;
  const win = window as Window & { __chatsphereHandleAndroidBack?: () => boolean };
  if (entries.length > 0) {
    win.__chatsphereHandleAndroidBack = dispatchBackNavigation;
  } else if (win.__chatsphereHandleAndroidBack === dispatchBackNavigation) {
    delete win.__chatsphereHandleAndroidBack;
  }
}

export function registerBackHandler(
  priority: number,
  handler: () => boolean | void
): () => void {
  const entry: BackHandlerEntry = { id: nextHandlerId++, priority, handler };
  entries.push(entry);
  syncGlobalBridge();
  return () => {
    const idx = entries.indexOf(entry);
    if (idx >= 0) {
      entries.splice(idx, 1);
      syncGlobalBridge();
    }
  };
}

export function clearBackHistoryMarker(markers: readonly string[]): void {
  if (typeof window === "undefined" || !window.history) return;
  const state = window.history.state;
  const current = state?.chatsphere;
  if (typeof current === "string" && markers.includes(current)) {
    const nextState = { ...state, chatsphere: "root" };
    window.history.replaceState(nextState, "");
  }
}

/** Dispatches Escape to close any open dropdown/menu/select popup without closing the view beneath it. */
export function closeOpenPopupWithEscape(): boolean {
  if (typeof document === "undefined") return false;
  const popup = document.querySelector('[role="menu"], [role="listbox"]');
  if (!popup) return false;
  const evt = new KeyboardEvent("keydown", {
    key: "Escape",
    code: "Escape",
    bubbles: true,
    cancelable: true,
  });
  popup.dispatchEvent(evt);
  if (!evt.defaultPrevented && document.body.contains(popup)) {
    document.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        code: "Escape",
        bubbles: true,
        cancelable: true,
      })
    );
  }
  return true;
}
