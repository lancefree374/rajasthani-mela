import path from "node:path";
import fs from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith("@/")) {
    const file = path.resolve(process.cwd(), `${specifier.slice(2)}.ts`);
    return nextResolve(pathToFileURL(file).href, context);
  }
  if (specifier.startsWith(".") && !path.extname(specifier) && context.parentURL?.startsWith("file:")) {
    const file = path.resolve(path.dirname(fileURLToPath(context.parentURL)), `${specifier}.ts`);
    if (fs.existsSync(file)) return nextResolve(pathToFileURL(file).href, context);
  }
  return nextResolve(specifier, context);
}
