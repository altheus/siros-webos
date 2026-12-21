import { describe, expect, it } from "vitest";
import { BUNDLED_PACKAGES, cleanLicense, licensesText, packageOfModule, readLicenses, unlistedPackages } from "./licenses.mjs";

const root = process.cwd();

describe("packageOfModule", () => {
  it("names the package, scoped or nested, and ignores Hopper's own code", () => {
    expect(packageOfModule("/x/node_modules/react-dom/client.js")).toBe("react-dom");
    expect(packageOfModule("\0/x/node_modules/qrcode/lib/browser.js?commonjs-exports")).toBe("qrcode");
    expect(packageOfModule("/x/node_modules/a/node_modules/@scope/b/index.js")).toBe("@scope/b");
    expect(packageOfModule("\0vite/preload-helper.js")).toBe("vite");
    expect(packageOfModule("/x/src/App.tsx")).toBeNull();
  });
});

describe("unlistedPackages", () => {
  it("finds a bundled package the list lacks", () => {
    expect(unlistedPackages(["/x/node_modules/react/index.js", "/x/node_modules/new-one/a.js", "/x/node_modules/new-one/b.js"])).toEqual(["new-one"]);
  });
});

describe("cleanLicense", () => {
  it("keeps only Vite's own licence and drops code fences", () => {
    expect(cleanLicense("vite", "# Vite core license\nMIT\n\n# Licenses of bundled dependencies\nothers")).toBe("MIT");
    expect(cleanLicense("dijkstrajs", "```\nCopyright\n```\n")).toBe("Copyright");
  });
});

describe("readLicenses", () => {
  const entries = readLicenses(root);
  it("covers every listed package, the code inside hls.js and the font", () => {
    const titles = entries.map(entry => entry.title).join("\n");
    for (const name of BUNDLED_PACKAGES) expect(titles).toContain(`${name} `);
    expect(entries.find(entry => entry.title === "Inside hls.js")?.text).toContain("Arnout Kazemier");
    expect(titles).toContain("Inter");
    expect(entries.every(entry => /copyright|apache license/i.test(entry.text))).toBe(true);
  });
  it("writes React's shared text once", () => {
    expect(entries.filter(entry => entry.title.includes("react")).length).toBe(1);
    expect(licensesText(entries)).toContain("react-dom");
  });
});
