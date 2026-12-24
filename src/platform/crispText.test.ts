import { existsSync, readFileSync } from "node:fs";
import postcss from "postcss";
import { describe, expect, it } from "vitest";
import { crispText } from "./crispText";

const run = (css: string) => postcss([crispText()]).process(css, { from: undefined }).css;

describe("text on whole pixels", () => {
  it("rounds px sizes and gives them their own font", () => {
    const css = run(".a { font-size: 24.08px; }");
    expect(css).toMatch(/\.a \{ font-size: 24px; font-family: var\(--own-face, "Siros 24", Inter/);
    expect(css).toContain('url("/fonts/fitted/24-600.ttf")');
  });

  it("is whole at every text scale", () => {
    const css = run(".a { font-size: 1.505rem; }");
    expect(css).toContain(".a { font-size: var(--text-1_505); font-family: var(--own-face, var(--face-1_505)); }");
    for (const px of [24, 27, 30]) expect(css).toContain(`--text-1_505: ${px}px`);
  });

  it("avoids 20 px", () => expect(run(".a { font-size: 1.25rem; }")).toContain("--text-1_25: 21px"));

  it("leaves other fonts alone and gives sizes it can't know plain Inter", () => {
    expect(run(".a { font: 600 1.25rem/1 monospace; }")).toBe(".a { font: 600 1.25rem/1 monospace; --own-face: monospace; }");
    expect(run('.a { font-family: ui-monospace; font-size: 1.75rem; }')).toContain("font-family: ui-monospace");
    expect(run(".a { font-size: clamp(2rem, 3vw, 3rem); }")).toContain("font-size: clamp(2rem, 3vw, 3rem); font-family: var(--own-face, Inter,");
    expect(run(".a { font-size: 4rem; }")).toMatch(/--face-4: Inter,/);
  });

  it("keeps a font that another rule gives the element", () => {
    const css = run(".title { font-family: var(--font-title); } .hero h1 { font-size: clamp(2rem, 3vw, 3rem); }");
    expect(css).toContain("--own-face: var(--font-title)");
    expect(css).toContain("font-family: var(--own-face, Inter,");
  });

  it("reads the font shorthand and rounds letter spacing", () => {
    expect(run(".a { font: calc(500 + var(--b)) 1.25rem/1.5rem Inter, Arial, sans-serif; }")).toContain("font: calc(500 + var(--b)) var(--text-1_25)/1.5rem var(--face-1_25)");
    expect(run(".a { font-size: 1.25rem; letter-spacing: .16em; }")).toContain("letter-spacing: 3px");
  });

  it("has every font file the real stylesheet asks for", () => {
    const files = [...run(readFileSync("src/styles.css", "utf8")).matchAll(/\/fonts\/fitted\/[\w-]+\.ttf/g)].map(m => m[0]);
    expect(files.length).toBeGreaterThan(50);
    expect(files.filter(file => !existsSync(`public${file}`))).toEqual([]);
  });
});
