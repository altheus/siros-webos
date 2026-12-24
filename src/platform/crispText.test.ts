import { existsSync, readFileSync } from "node:fs";
import postcss from "postcss";
import { describe, expect, it } from "vitest";
import { crispText, FITTED, FITTED_WEIGHTS } from "./crispText";

const run = (css: string) => postcss([crispText()]).process(css, { from: undefined }).css;

describe("text on whole pixels", () => {
  it("moves px sizes to a shared size, with its own font", () => {
    const css = run(".a { font-size: 24.08px; }");
    expect(css).toMatch(/\.a \{ font-size: 24px; font-family: var\(--own-face, "Siros 24", Inter/);
    expect(css).toContain('url("/fonts/fitted/24-600.ttf")');
    expect(run(".a { font-size: 25.8px; }")).toContain("font-size: 27px");
  });

  it("is a shared size at every text scale", () => {
    const css = run(".a { font-size: 1.505rem; }");
    expect(css).toContain(".a { font-size: var(--text-1_505rem); font-family: var(--own-face, var(--face-1_505rem)); }");
    for (const px of [24, 27, 32]) expect(css).toContain(`--text-1_505rem: ${px}px`);
    expect(css).toContain('html[data-text-scale="x-large"]');
  });

  it("goes no smaller than 22 px", () => expect(run(".a { font-size: 1rem; }")).toContain("--text-1rem: 22px"));

  it("leaves other fonts alone and sizes that depend on the parent in plain Inter", () => {
    expect(run('.a { font-family: ui-monospace; font-size: 1.75rem; }')).toContain("font-family: ui-monospace");
    expect(run(".a { font-size: .9em; }")).toContain("font-size: .9em; font-family: var(--own-face, Inter,");
    expect(run(".a { font-size: 4rem; }")).toMatch(/font-family: var\(--own-face, Inter,/);
  });

  it("works out clamp()", () => {
    const css = run(".a { font-size: clamp(2rem, 3vw, 3rem); }");
    for (const px of [48, 54, 58]) expect(css).toContain(`: ${px}px`);
  });

  it("puts lengths on whole pixels at every scale", () => {
    const css = run(".a { margin: -1.29rem 0 .5px; width: 18.76vw; stroke-width: 1.8; }");
    expect(css).toContain("margin: var(--len-m1_29) 0 .5px; width: 360px; stroke-width: 1.8;");
    for (const px of [-21, -23, -26]) expect(css).toContain(`--len-m1_29: ${px}px`);
    expect(run(".a { height: 6.29rem; }")).toContain("--len-6_29: 101px");
  });

  it("keeps a font that another rule gives the element", () => {
    const css = run(".title { font-family: var(--font-title); } .hero h1 { font-size: clamp(2rem, 3vw, 3rem); }");
    expect(css).toContain("--own-face: var(--font-title)");
    expect(css).toContain("font-family: var(--own-face, Inter,");
  });

  it("reads the font shorthand and rounds letter spacing", () => {
    expect(run(".a { font: calc(500 + var(--b)) 1.25rem/1.5rem Inter, Arial, sans-serif; }")).toContain("font: calc(500 + var(--b)) var(--text-1_25rem)/var(--len-1_5) var(--face-1_25rem)");
    expect(run(".a { font-size: 24px; letter-spacing: .125em; line-height: 1.35; }")).toContain("letter-spacing: 3px; line-height: 32px");
  });

  it("has every font file the real stylesheet asks for", () => {
    const files = [...run(readFileSync("src/styles.css", "utf8")).matchAll(/\/fonts\/fitted\/[\w-]+\.ttf/g)].map(m => m[0]);
    expect(files.length).toBe(FITTED.length * FITTED_WEIGHTS.length);
    expect(files.filter(file => !existsSync(`public${file}`))).toEqual([]);
  });
});
