import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConfirmDialog } from "./ConfirmDialog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLElement;
beforeEach(() => {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

const show = (onConfirm: () => void, onCancel: () => void) => act(async () => {
  root.render(createElement(ConfirmDialog, { title: "Sign out?", body: "Body", confirm: "Sign out", onConfirm, onCancel }));
});

describe("questions before something destructive (#441)", () => {
  it("open on the answer that changes nothing", async () => {
    const confirm = vi.fn();
    const cancel = vi.fn();
    await show(confirm, cancel);
    expect(document.activeElement?.textContent).toBe("Cancel");
    await act(async () => (document.activeElement as HTMLElement).click());
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(confirm).not.toHaveBeenCalled();
  });

  it("take the remote's Back before the screen does", async () => {
    const cancel = vi.fn();
    const screen = vi.fn();
    window.addEventListener("keydown", screen);
    await show(vi.fn(), cancel);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "GoBack", cancelable: true }));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Unidentified" }));
    window.removeEventListener("keydown", screen);
    expect(cancel).toHaveBeenCalledTimes(1);
    // Only the other key got past the question.
    expect(screen).toHaveBeenCalledTimes(1);
  });
});
