import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import postcss, { type Rule } from "postcss";
import { describe, expect, it } from "vitest";
import { crispText, SIZES } from "./crispText";

/** What can be held to the interface principles without a browser. The pixel check covers the rest. */
const sheets = ["src/styles.css", "src/crisp.css"].map(file => postcss([crispText()]).process(readFileSync(file, "utf8"), { from: undefined }).root);
const vars = new Map<string, string[]>();
const rules: Rule[] = [];
for (const sheet of sheets) sheet.walkRules(rule => {
  if (rule.parent?.type === "atrule" && /keyframes$/.test((rule.parent as postcss.AtRule).name)) return;
  if (!/^html\[data-text-scale/.test(rule.selector)) rules.push(rule);
  rule.walkDecls(/^--/, d => { vars.set(d.prop, [...vars.get(d.prop) ?? [], d.value]); });
});
const each = (check: (prop: string, value: string, selector: string) => string | false | undefined) => rules.flatMap(rule => rule.nodes.flatMap(node => {
  const bad = node.type === "decl" && check(node.prop, node.value, rule.selector);
  return bad ? [`${rule.selector.replace(/\s+/g, " ").slice(0, 120)} { ${bad} }`] : [];
}));
const sources = (folder: string): string[] => readdirSync(folder, { withFileTypes: true }).flatMap(f => f.isDirectory() ? sources(join(folder, f.name)) : /\.tsx$/.test(f.name) && !/\.test\./.test(f.name) ? [join(folder, f.name)] : []);

describe("interface principles", () => {
  it("uses only the shared text sizes, all whole and none under 22 px", () => {
    const shared = new Set(Object.values(SIZES).flat());
    expect(each((prop, value) => {
      if (prop !== "font-size") return;
      const name = /^var\((--text-[\w-]+)\)$/.exec(value)?.[1];
      const sizes = (name ? vars.get(name) ?? ["missing"] : [value]).filter(v => v !== "0" && v !== "0px" && v !== "inherit");
      return sizes.some(v => { const px = /^(\d+)px$/.exec(v); return !px || (Number(px[1]) <= 43 && !shared.has(Number(px[1]))); }) && `font-size: ${sizes.join(" / ")}`;
    }).filter(line => !RELATIVE.some(known => line.startsWith(known)))).toEqual([]);
  });

  it("never enlarges anything that holds text when it has the focus", () => {
    expect(each((prop, value, selector) => prop === "transform" && /scale\((?!calc\(1 \/)/.test(value) && /:focus|\.selected/.test(selector) && !/^scale\(1(\.0+)?\)$/.test(value) && `transform: ${value}`)
      .filter(line => !PICTURES.test(line) && !overridden(line))).toEqual([]);
  });

  it("leaves no part-pixel lengths", () => {
    expect(each((prop, value) => !/^(filter|backdrop-filter|-webkit-filter|stroke.*)$/.test(prop) && !prop.startsWith("--text") && /(?<![\w.-])-?\d*\.\d+(px|rem)\b/.test(value.replace(/(?<![\w.])-?0?\.\d+px/g, "")) && `${prop}: ${value}`)).toEqual([]);
  });

  it("sets no text sizes in components, where the build can't fit them", () => {
    expect(sources("src").filter(file => /fontSize\s*:/.test(readFileSync(file, "utf8")))).toEqual(["src/screens/SettingsScreen.tsx"]); // Its picture of the subtitles.
  });

  it("uses nothing the TV's Chrome 87 lacks in the whole-pixel rules", () => {
    expect(readFileSync("src/crisp.css", "utf8")).not.toMatch(/:is\(|:where\(|:has\(|(?<!-)inset:|aspect-ratio:/);
  });

  it("has every fitted font file", () => {
    const files = sheets.flatMap(sheet => [...sheet.toString().matchAll(/\/fonts\/fitted\/[\w-]+\.ttf/g)].map(m => m[0]));
    expect(files.filter(file => !existsSync(`public${file}`))).toEqual([]);
  });
});

/** `small` is given a size in crisp.css. Badges on posters are 14 px and as large as the poster leaves room for. */
const RELATIVE = ["small {", ".card-badge {", ".card-badges-minimal .card-badge {", ".card-badges-square .card-badge {"];
/** These grow a picture with no words in it. */
const PICTURES = /^[^{]*(-art|\.artwork-full|\.profile-form-avatar:focus|\.party-suggestion-poster)[^{]*\{/;
/** styles.css still has the rules it came with; crisp.css turns them off. */
const off = rules.filter(rule => rule.nodes.some(n => n.type === "decl" && n.prop === "transform" && n.value === "none")).flatMap(rule => rule.selectors.map(s => s.replace(/^html(\[[^\]]*\])?\s+/, "")));
const overridden = (line: string) => line.split(" {")[0].split(",").every(s => off.includes(s.trim().replace(/^(html\[[^\]]*\]|\.webos)\s+/, "")));
