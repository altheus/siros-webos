import type { AtRule, ChildNode, Declaration, Plugin, Rule } from "postcss";

/**
 * A build step that puts the stylesheet on whole pixels. The TV draws the page at 1920x1080 and enlarges
 * it, so every half-lit pixel shows.
 * - Text sizes: each one becomes a size from SIZES (or a whole number above them) at each of the three text
 *   scales, with the font made for that size (scripts/fit-fonts.py). A size that depends on its parent keeps
 *   plain Inter.
 * - Lengths: anything in rem, vw, vh or part pixels becomes whole pixels at each text scale.
 * The stylesheet itself keeps the sizes it came with, so it still merges.
 */
const SCALES = [["", 16], ["large", 18], ["x-large", 20]] as const;
/** The text sizes in use, and what each becomes at the larger scales. Each is sharp for the weights it is used in. */
export const SIZES: Record<number, [number, number, number]> = { 22: [22, 24, 27], 24: [24, 27, 32], 27: [27, 32, 36], 32: [32, 36, 40], 36: [36, 40, 45], 40: [40, 45, 50] };
export const FITTED = Object.keys(SIZES).map(Number);
export const FITTED_WEIGHTS: Array<[file: number, descriptor: string]> = [[400, "400"], [500, "500"], [600, "600"], [700, "700 899"], [900, "900"]];
const PLAIN = "Inter, ui-sans-serif, system-ui, sans-serif";

/** A text size, asked for at the normal scale, at all three. */
export const textSizes = (px: number): number[] => {
  const base = Math.round(px);
  if (base === 0) return [0, 0, 0];
  if (base > 43) return SCALES.map(([, unit]) => Math.round(px * unit / 16));
  return SIZES[base < 23 ? 22 : base < 26 ? 24 : base < 30 ? 27 : base < 34 ? 32 : base < 38 ? 36 : 40];
};
const familyFor = (px: number) => FITTED.includes(px) ? `"Siros ${px}", ${PLAIN}` : PLAIN;
const ours = (family: string) => /^(Inter\b|var\(--font-(body|display)\))/.test(family.trim());

/** A length such as `1.5rem` or `clamp(2rem, 3vw, 3rem)` in pixels, or null when it depends on more than the text scale. */
export function pixels(value: string, unit: number): number | null {
  const plain = value.replace(/(\d*\.?\d+)(rem|px|vw|vh)\b/g, (_, n: string, u: string) => String(Number(n) * { rem: unit, px: 1, vw: 19.2, vh: 10.8 }[u]!));
  if (!/^(?:[\d.,+\-*/()\s]|clamp|calc|min|max)+$/.test(plain)) return null;
  try {
    const result: unknown = new Function("min", "max", "clamp", "calc", `return ${plain}`)(Math.min, Math.max, (a: number, b: number, c: number) => Math.max(a, Math.min(b, c)), (n: number) => n);
    return typeof result === "number" && Number.isFinite(result) ? result : null;
  } catch {
    return null;
  }
}

const whole = (px: number) => Math.sign(px) * Math.max(px === 0 ? 0 : 1, Math.round(Math.abs(px)));
const LENGTH = /(?<![\w.-])(-?\d*\.?\d+)(rem|vw|vh|px|em)\b/g;
/** Not lengths on the page's own grid. */
const LEAVE = /^(stroke|filter|backdrop-filter|src$|-webkit-filter)/;

export function crispText(): Plugin {
  return {
    postcssPlugin: "siros-crisp-text",
    // Once, and with a source: Vite rewrites the font addresses after this, only in declarations that have one.
    Once(root, { decl, rule, atRule }) {
      const vars = new Map<string, string[]>();
      const used = new Set<number>();
      const family = (px: number) => { if (FITTED.includes(px)) used.add(px); return familyFor(px); };
      /** The value itself when it is the same at every scale, else a variable that changes with the scale. */
      const scaled = (name: string, values: string[]) => {
        if (values.every(value => value === values[0])) return values[0];
        const key = `--${name.replace(/--/, "-m").replace(/[^\w-]+/g, "_").replace(/_+$/, "")}`;
        vars.set(key, values);
        return `var(${key})`;
      };
      const names = (value: string): { size: string; family: string; px: number[] } | null => {
        const at = SCALES.map(([, unit]) => pixels(value.trim(), unit));
        if (at.some(px => px === null)) return null;
        // A size in plain px doesn't follow the text scale (the player's).
        const px = at[0] === at[2] ? [0, 0, 0].map(() => textSizes(at[0]!)[0]) : /^\d*\.?\d+rem$/.test(value.trim()) || at[0]! < 43 ? textSizes(at[0]!) : at.map(n => Math.round(n!));
        return { size: scaled(`text-${value}`, px.map(n => `${n}px`)), family: scaled(`face-${value}`, px.map(family)), px };
      };
      root.walkRules(node => {
        if (node.parent?.type === "atrule" && /keyframes$/.test((node.parent as AtRule).name)) return;
        if (/^html\[data-text-scale/.test(node.selector)) return;
        const own = (prop: string) => node.nodes.filter((n: ChildNode): n is Declaration => n.type === "decl" && n.prop === prop).pop();
        const size = own("font-size"), font = own("font"), face = own("font-family");
        let px: number[] | undefined;
        if (size) {
          const to = names(size.value);
          if (to) { size.value = to.size; px = to.px; }
          // Another rule may give the same element a font of its own (the film's name, codes): that one stays.
          if (!face && size.value !== "inherit") size.after(decl({ prop: "font-family", value: `var(--own-face, ${to?.family ?? PLAIN})`, important: size.important }));
          else if (face && to && ours(face.value)) face.value = to.family;
        }
        if (face && face.value !== "inherit") face.after(decl({ prop: "--own-face", value: ours(face.value) || face.value.startsWith("var(--face-") || face.value.startsWith('"Siros ') ? "initial" : face.value }));
        else if (font && font.value !== "inherit") font.after(decl({ prop: "--own-face", value: /\sInter\b/.test(font.value) ? "initial" : font.value.replace(/^.*?\d(?:rem|px|em)(?:\/\S+)?\s+/, "") }));
        const short = font && /^(.*?)(\d*\.?\d+(?:rem|px))(\/\S+)?\s+(Inter\b.*)$/.exec(font.value);
        if (font && short) {
          const to = names(short[2]);
          if (to) { font.value = `${short[1]}${to.size}${short[3] ?? ""} ${to.family}`; px = to.px; }
        }
        // Spacing between letters moves each one off the pixels again unless it is whole too.
        const spacing = own("letter-spacing");
        const em = spacing && /^(-?\d*\.?\d+)em$/.exec(spacing.value);
        if (spacing && em && px) spacing.value = scaled(`gap-${em[1]}-${px[0]}`, px.map(n => `${Math.round(Number(em[1]) * n) || 0}px`));
        // Lines a whole number of pixels apart.
        const line = own("line-height");
        if (line && px && /^\d*\.?\d+$/.test(line.value)) line.value = scaled(`line-${line.value}-${px[0]}`, px.map(n => `${Math.round(Number(line.value) * n)}px`));
        // The same rule's other lengths in em, now that its text size is known.
        if (px) node.each(n => {
          if (n.type === "decl" && n !== size && n !== spacing) n.value = n.value.replace(LENGTH, (all, number: string, unit: string) => unit !== "em" ? all : scaled(`em-${number}-${px![0]}`, px!.map(p => `${whole(Number(number) * p)}px`)));
        });
      });
      root.walkDecls(node => {
        if (LEAVE.test(node.prop) || (node.parent as Rule | undefined)?.selector?.startsWith("html[data-text-scale")) return;
        node.value = node.value.replace(LENGTH, (all, number: string, unit: string) => {
          const n = Number(number);
          if (unit === "em" || n === 0 || (unit === "px" && Math.abs(n) < 1)) return all;
          const at = SCALES.map(([, rem]) => n * ({ rem, vw: 19.2, vh: 10.8, px: 1 } as Record<string, number>)[unit]);
          return unit !== "rem" && Math.abs(at[0] - Math.round(at[0])) < 1e-6 ? all : scaled(`len-${number}`, at.map(px => `${whole(px)}px`));
        });
      });
      const head: Rule[] = !vars.size ? [] : SCALES.map(([scale], i) => rule({
        selector: scale ? `html[data-text-scale="${scale}"]` : ":root",
        nodes: [...vars].map(([prop, values]) => decl({ prop, value: values[i] }))
      }));
      const faces = [...used].sort((a, b) => a - b).flatMap(px => FITTED_WEIGHTS.map(([file, descriptor]) => atRule({
        name: "font-face",
        nodes: [["font-family", `"Siros ${px}"`], ["src", `url("/fonts/fitted/${px}-${file}.ttf") format("truetype")`], ["font-style", "normal"], ["font-weight", descriptor], ["font-display", "swap"]]
          .map(([prop, value]) => Object.assign(decl({ prop, value }), { source: root.source }))
      })));
      root.prepend(...faces, ...head);
    }
  };
}
