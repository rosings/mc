import fs from "node:fs";
import path from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

/*
 * pdf.js loads some data at run time: wasm image decoders (JPEG 2000 figures render
 * blank without them), standard fonts, ICC profiles, and CMaps. Serve them under
 * /pdfjs/ in dev and copy them into dist/pdfjs/ on build.
 */
function pdfjsAssets(): Plugin {
  const root = path.resolve("node_modules/pdfjs-dist");
  const dirs = ["wasm", "standard_fonts", "iccs", "cmaps"];
  return {
    name: "pdfjs-assets",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const m = /^\/pdfjs\/([a-z_]+)\/([^/?#]+)/.exec(req.url ?? "");
        const file = m && dirs.includes(m[1]) ? path.join(root, m[1], path.basename(decodeURIComponent(m[2]))) : null;
        if (!file || !fs.existsSync(file)) return next();
        if (file.endsWith(".wasm")) res.setHeader("Content-Type", "application/wasm");
        fs.createReadStream(file).pipe(res);
      });
    },
    generateBundle() {
      for (const d of dirs)
        for (const f of fs.readdirSync(path.join(root, d)))
          if (!f.startsWith("LICENSE"))
            this.emitFile({ type: "asset", fileName: `pdfjs/${d}/${f}`, source: fs.readFileSync(path.join(root, d, f)) });
    },
  };
}

export default defineConfig({
  plugins: [react(), pdfjsAssets()],
  base: "./",
});
