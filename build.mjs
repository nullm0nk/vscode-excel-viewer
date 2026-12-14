import { build } from "esbuild";
const shared = { bundle: true, outdir: "dist", target: "es2022", legalComments: "inline" };
await build({
  ...shared,
  entryPoints: ["src/extension.ts", "src/worker.ts"],
  platform: "node",
  external: ["vscode"],
});
await build({ ...shared, entryPoints: ["src/view.ts", "src/view.css"], platform: "browser" });
