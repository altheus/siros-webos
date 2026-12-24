import { execSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { resolveBuildVersion } from "./src/platform/buildVersion";
import { classicScriptsHtml } from "./src/platform/classicScripts";
import { licensesText, readLicenses, unlistedPackages } from "./scripts/licenses.mjs";
import { crispText } from "./src/platform/crispText";
import { flexGapFallback } from "./src/platform/flexGapFallback";

/**
 * Siros's version comes from package.json (src/platform/buildVersion.ts). Builds are told apart by the
 * build number, the count of commits on the branch being built, and the commit hash, with "+" when the
 * working tree has uncommitted changes. Without git (a source archive) both are empty. Nothing here
 * needs the network.
 */
function buildVersion() {
  const { version, beta } = resolveBuildVersion(JSON.parse(readFileSync(resolve(__dirname, "package.json"), "utf8")).version);
  const git = (command: string) => execSync(`git ${command}`, { cwd: __dirname, stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  try {
    const commit = git("rev-parse --short HEAD") + (git("status --porcelain") ? "+" : "");
    return { version, beta, build: git("rev-list --count HEAD"), commit };
  } catch {
    return { version, beta, build: "", commit: "" };
  }
}

const build = buildVersion();

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(build.version),
    __APP_BUILD__: JSON.stringify(build.build),
    __APP_BETA__: JSON.stringify(build.beta),
    __APP_COMMIT__: JSON.stringify(build.commit)
  },
  css: { postcss: { plugins: [crispText()] } },
  plugins: [
    react(),
    {
      // Stamp the packaged manifest, which is what the TV's app list and ares-install report.
      name: "hopper-appinfo-version",
      apply: "build",
      closeBundle() {
        const file = resolve(__dirname, "dist/appinfo.json");
        const appinfo = JSON.parse(readFileSync(file, "utf8"));
        appinfo.version = build.version;
        writeFileSync(file, `${JSON.stringify(appinfo, null, 2)}\n`);
      }
    },
    {
      // The stand-in for flex gap on Chrome 79 (webOS 6), loaded only there (platform/flexGap.ts).
      // After Vite's own plugins: with cssCodeSplit off, Vite emits the one stylesheet in its
      // generateBundle.
      name: "hopper-flex-gap-fallback",
      apply: "build",
      enforce: "post",
      generateBundle(_options, bundle) {
        const css = Object.values(bundle).filter(file => file.type === "asset" && file.fileName.endsWith(".css"));
        if (css.length !== 1) this.error(`expected one stylesheet in the bundle, found ${css.length}`);
        const source = (css[0] as { source: string | Uint8Array }).source;
        this.emitFile({ type: "asset", fileName: "flex-gap.css", source: flexGapFallback(typeof source === "string" ? source : new TextDecoder().decode(source)) });
      }
    },
    {
      // webOS 6 won't load an installed app's module scripts or crossorigin tags (#223), so the
      // built page loads the SystemJS chunks with plain scripts (platform/classicScripts.ts).
      name: "hopper-classic-scripts",
      apply: "build",
      transformIndexHtml: {
        order: "post",
        handler: html => classicScriptsHtml(html, readFileSync(resolve(__dirname, "node_modules/systemjs/dist/s.min.js"), "utf8"))
      }
    },
    {
      // The licences of the bundled third-party code (#388): `virtual:licenses` for the app's
      // Licenses dialog and licenses.txt in the IPK. A bundled package that isn't listed in
      // scripts/licenses.mjs fails the build.
      name: "hopper-licenses",
      resolveId: id => id === "virtual:licenses" ? "\0virtual:licenses" : undefined,
      load: id => id === "\0virtual:licenses" ? `export default ${JSON.stringify(readLicenses(__dirname))};` : undefined,
      generateBundle(_options, bundle) {
        const missing = unlistedPackages(Object.values(bundle).flatMap(file => file.type === "chunk" ? Object.keys(file.modules) : []));
        if (missing.length) this.error(`add to BUNDLED_PACKAGES in scripts/licenses.mjs: ${missing.join(", ")}`);
        this.emitFile({ type: "asset", fileName: "licenses.txt", source: licensesText(readLicenses(__dirname)) });
      }
    },
    {
      name: "hopper-client-log",
      configureServer(server) {
        server.middlewares.use("/__client-log", (request, response) => {
          if (request.method !== "POST") {
            response.statusCode = 405;
            response.end();
            return;
          }
          let body = "";
          request.on("data", (chunk) => { body += String(chunk); });
          request.on("end", () => {
            console.error(`[Hopper client] ${body}`);
            response.statusCode = 204;
            response.end();
          });
        });
      }
    }
  ],
  base: "./",
  server: {
    proxy: {
      "/__silo": {
        target: process.env.SILO_DEV_SERVER,
        changeOrigin: true,
        secure: false,
        ws: true,
        rewrite: (path) => path.replace(/^\/__silo/, ""),
        configure: (proxy) => {
          proxy.on("proxyReqWs", (proxyReq) => {
            proxyReq.setHeader("Origin", process.env.SILO_DEV_SERVER);
          });
        }
      }
    }
  },
  build: {
    // webOS 6 (Chrome 79) is the oldest supported TV. esbuild lowers newer syntax (optional
    // chaining, ??) and simple CSS such as `inset: 0` for it; see docs/DECISIONS.md.
    target: "chrome79",
    // SystemJS chunks, not ES modules: webOS 6 won't load an installed app's module scripts (#223).
    // Lazy screens and hls.js stay separate files. One stylesheet, linked from index.html, so no
    // chunk loads CSS of its own.
    cssCodeSplit: false,
    modulePreload: false,
    rollupOptions: { output: { format: "system" } },
    outDir: "dist",
    emptyOutDir: true
  }
});
