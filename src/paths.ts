import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** The installed package's root folder (holds remotion/, registry/, web/). Same depth from src/ and dist/. */
export const ROOT = fileURLToPath(new URL("..", import.meta.url));
export const REGISTRY_DIR = fileURLToPath(new URL("../registry/", import.meta.url));
export const WEB_DIR = fileURLToPath(new URL("../web/", import.meta.url));
// Resolved, not ROOT/node_modules: npm hoists dependencies out of the package folder.
export const REMOTION_CLI = path.join(path.dirname(createRequire(import.meta.url).resolve("@remotion/cli/package.json")), "remotion-cli.js");
export const VERSION = (JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string }).version;
