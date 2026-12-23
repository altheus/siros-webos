import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FirstRunSetupScreen } from "./FirstRunSetupScreen";
import { SignupScreen } from "./SignupScreen";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLElement;
beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

/** Fills the form, presses Create account, and reads the message the viewer gets. */
async function submitted(screen: ReactElement, status: number, body: unknown) {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/problem+json" } })));
  await act(async () => { root.render(screen); });
  await act(async () => {
    for (const input of host.querySelectorAll("input")) {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, input.type === "email" ? "sam@example.com" : "long-enough-1");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
  });
  const button = [...host.querySelectorAll("button")].find(candidate => candidate.textContent === "Create account")!;
  await act(async () => { button.click(); await new Promise(resolve => setTimeout(resolve, 0)); });
  return host.querySelector("[role='alert']")?.textContent;
}
const signup = () => createElement(SignupScreen, { serverUrl: "https://silo.test", onComplete: () => undefined, onBackToLogin: () => undefined });
const setup = () => createElement(FirstRunSetupScreen, { serverUrl: "https://silo.test", onComplete: () => undefined, onChangeServer: () => undefined });
const problem = (detail: string, field: string) => ({ type: "https://siloserver.org/docs/api/v2/problems/validation_failed", title: "Validation failed", status: 422, detail, errors: [{ location: "body.x", code: "invalid", detail: field }] });

describe("creating an account the server refuses (#435)", () => {
  it("sign-up shows the server's reason", async () => {
    expect(await submitted(signup(), 422, problem("Invalid invite code", "Invalid invite code"))).toBe("Invalid invite code");
  });

  it("first-run setup shows the server's reason", async () => {
    expect(await submitted(setup(), 422, problem("Password is too common", "Password is too common"))).toBe("Password is too common");
  });

  it("shows the field's reason where the problem only points to it", async () => {
    expect(await submitted(signup(), 422, problem("The request did not pass validation; see errors.", "Invalid invite code"))).toBe("Invalid invite code");
  });

  it("doesn't show a server failure's own words", async () => {
    expect(await submitted(setup(), 503, { detail: "A required dependency is unavailable." })).toBe("Couldn't set up the server. The server is having trouble. Try again in a moment.");
  });
});
