import { mkdir, copyFile } from "node:fs/promises";
import { rollup } from "rollup";
process.env.SERVE = "false";
const {
  default: { output, ...options },
} = await import("./rollup.config.js");
await mkdir("dist", { recursive: true });
const bundle = await rollup({ ...options, output });
try {
  for (const opts of output) await bundle.write(opts);
} finally {
  await bundle.close();
}
await copyFile("package.json", "dist/package.json");
