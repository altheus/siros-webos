import type { AtRule, ChildNode, Declaration, Plugin, Rule } from "postcss";

/**
 * A build step that puts the stylesheet's text on whole pixels (the TV draws the page at 1920x1080 and
 * enlarges it, so every half-lit pixel shows). It turns each plain text size into a whole number of
 * pixels at all three text scales, and gives it the font made for that size (scripts/fit-fonts.py).
 * Sizes that depend on the window or on the parent, and sizes over LARGEST, keep plain Inter.
 */
const SCALES = [["", 16], ["large", 18], ["x-large", 20]] as const;
export const SMALLEST = 20;
export const LARGEST = 40;
export const FITTED_WEIGHTS: Array<[file: number, descriptor: string]> = [[400, "400"], [500, "500"], [600, "600"], [700, "700 899"], [900, "900"]];
const PLAIN = "Inter, ui-sans-serif, system-ui, sans-serif";

/** Regular Inter is at its softest at 20 px and among its sharpest at 21. */
export const wholePixels = (px: number) => { const whole = Math.round(px); return whole === 20 ? 21 : whole; };
const familyFor = (px: number) => px >= SMALLEST && px <= LARGEST ? `"Siros ${px}", ${PLAIN}` : PLAIN;
const SIZE = /^(\d*\.?\d+)(rem|px)$/;
const ours = (family: string) => /^(Inter\b|var\(--font-(body|display)\))/.test(family.trim());

export function crispText(): Plugin {
  return {
    postcssPlugin: "siros-crisp-text",
    // Once, and with a source: Vite rewrites the font addresses after this, only in declarations that have one.
    Once(root, { decl, rule, atRule }) {
      const rems = new Map<string, number>();
      const used = new Set<number>();
      const family = (px: number) => { if (px >= SMALLEST && px <= LARGEST) used.add(px); return familyFor(px); };
      const names = (value: string): { size: string; family: string; px: number } | null => {
        const match = SIZE.exec(value.trim());
        if (!match) return null;
        const number = Number(match[1]);
        if (match[2] === "px") { const px = wholePixels(number); return { size: `${px}px`, family: family(px), px }; }
        const key = match[1].replace(".", "_");
        rems.set(key, number);
        return { size: `var(--text-${key})`, family: `var(--face-${key})`, px: wholePixels(number * 16) };
      };
      root.walkRules(node => {
        if (node.parent?.type === "atrule" && /keyframes$/.test((node.parent as AtRule).name)) return;
        if (/^html\[data-text-scale/.test(node.selector)) return;
        const own = (prop: string) => node.nodes.filter((n: ChildNode): n is Declaration => n.type === "decl" && n.prop === prop).pop();
        const size = own("font-size"), font = own("font"), face = own("font-family");
        let px: number | undefined;
        if (size) {
          const to = names(size.value);
          if (to) { size.value = to.size; px = to.px; }
          // Another rule may give the same element a font of its own (the film's name, codes): that one stays.
          if (!face && size.value !== "inherit") size.after(decl({ prop: "font-family", value: `var(--own-face, ${to?.family ?? PLAIN})`, important: size.important }));
          else if (face && to && ours(face.value)) face.value = to.family;
        }
        if (face && face.value !== "inherit") face.after(decl({ prop: "--own-face", value: ours(face.value) || face.value.startsWith("var(--face-") ? "initial" : face.value }));
        else if (font && font.value !== "inherit") font.after(decl({ prop: "--own-face", value: /\sInter\b/.test(font.value) ? "initial" : font.value.replace(/^.*?\d(?:rem|px|em)(?:\/\S+)?\s+/, "") }));
        const short = font && /^(.*?)(\d*\.?\d+(?:rem|px))(\/\S+)?\s+(Inter\b.*)$/.exec(font.value);
        if (font && short) {
          const to = names(short[2]);
          if (to) { font.value = `${short[1]}${to.size}${short[3] ?? ""} ${to.family}`; px = to.px; }
        }
        // Spacing between letters moves each one off the pixels again unless it is whole too.
        const spacing = own("letter-spacing");
        const em = spacing && /^(-?\d*\.?\d+)em$/.exec(spacing.value);
        if (spacing && em && px !== undefined && px <= LARGEST) spacing.value = `${Math.round(Number(em[1]) * px) || 0}px`;
      });
      const head: Rule[] = !rems.size ? [] : SCALES.map(([scale, unit]) => rule({
        selector: scale ? `html[data-text-scale="${scale}"]` : ":root",
        nodes: [...rems].flatMap(([key, rem]) => {
          const px = wholePixels(rem * unit);
          return [decl({ prop: `--text-${key}`, value: `${px}px` }), decl({ prop: `--face-${key}`, value: family(px) })];
        })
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
