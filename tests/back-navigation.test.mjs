import test from "node:test";
import assert from "node:assert/strict";
import {
  BACK_PRIORITY,
  clearBackHistoryMarker,
  dispatchBackNavigation,
  registerBackHandler,
} from "../src/lib/backNavigation.ts";

test("back navigation dispatches highest priority first, then LIFO on ties, and falls through on false", () => {
  const log = [];
  const uTab = registerBackHandler(BACK_PRIORITY.TAB, () => {
    log.push("tab");
  });
  const uChat = registerBackHandler(BACK_PRIORITY.CHAT, () => {
    log.push("chat");
  });
  const uSub = registerBackHandler(BACK_PRIORITY.LIST_SUBVIEW, () => {
    log.push("calls");
  });
  const uDialog1 = registerBackHandler(BACK_PRIORITY.DIALOG, () => {
    log.push("dialog1");
  });
  const uDialog2 = registerBackHandler(BACK_PRIORITY.DIALOG, () => {
    log.push("dialog2");
  });
  const uMenu = registerBackHandler(BACK_PRIORITY.MENU, () => {
    log.push("menu-miss");
    return false;
  });
  const uCall = registerBackHandler(BACK_PRIORITY.CALL, () => {
    log.push("call");
  });

  try {
    assert.equal(dispatchBackNavigation(), true);
    assert.deepEqual(log, ["call"]);

    uCall();
    log.length = 0;
    assert.equal(dispatchBackNavigation(), true);
    assert.deepEqual(log, ["menu-miss", "dialog2"]);

    uDialog2();
    log.length = 0;
    assert.equal(dispatchBackNavigation(), true);
    assert.deepEqual(log, ["menu-miss", "dialog1"]);

    uDialog1();
    log.length = 0;
    assert.equal(dispatchBackNavigation(), true);
    assert.deepEqual(log, ["menu-miss", "calls"]);

    uSub();
    log.length = 0;
    assert.equal(dispatchBackNavigation(), true);
    assert.deepEqual(log, ["menu-miss", "chat"]);

    uChat();
    log.length = 0;
    assert.equal(dispatchBackNavigation(), true);
    assert.deepEqual(log, ["menu-miss", "tab"]);

    uTab();
    uMenu();
    assert.equal(dispatchBackNavigation(), false);
  } finally {
    uCall();
    uMenu();
    uDialog2();
    uDialog1();
    uSub();
    uChat();
    uTab();
  }
});

test("registerBackHandler keeps global Android bridge attached until the final handler unregisters", () => {
  const prevWindow = globalThis.window;
  const mockWin = { history: { state: { chatsphere: "call" }, replaceState(next) { this.state = next; } } };
  globalThis.window = mockWin;
  try {
    const u1 = registerBackHandler(BACK_PRIORITY.CHAT, () => true);
    const u2 = registerBackHandler(BACK_PRIORITY.DIALOG, () => true);
    assert.equal(typeof mockWin.__chatsphereHandleAndroidBack, "function");

    u2();
    assert.equal(typeof mockWin.__chatsphereHandleAndroidBack, "function");

    clearBackHistoryMarker(["modal"]);
    assert.equal(mockWin.history.state.chatsphere, "call");

    clearBackHistoryMarker(["call"]);
    assert.equal(mockWin.history.state.chatsphere, "root");

    u1();
    assert.equal(mockWin.__chatsphereHandleAndroidBack, undefined);
  } finally {
    globalThis.window = prevWindow;
  }
});
