import { fileURLToPath } from "node:url";

/** The installed package's root folder (holds remotion/, registry/, web/). Same depth from src/ and dist/. */
export const ROOT = fileURLToPath(new URL("..", import.meta.url));
export const REGISTRY_DIR = fileURLToPath(new URL("../registry/", import.meta.url));
export const WEB_DIR = fileURLToPath(new URL("../web/", import.meta.url));
