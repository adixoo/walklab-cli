// API keys live in the user's config folder, never in the project, the prompt or the agent's context.
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

export const KEY_NAMES = ["ELEVENLABS_API_KEY", "SARVAM_API_KEY"] as const;
export type KeyName = (typeof KEY_NAMES)[number];
export type Keys = Partial<Record<KeyName, string>>;
export type KeyStatus = { readonly set: boolean; readonly hint: string | null; readonly from: "file" | "env" | null };

/** %APPDATA%, ~/Library/Application Support or $XDG_CONFIG_HOME, plus our folder. */
export function configDir(): string {
  if (process.env.WALKLAB_HOME) return process.env.WALKLAB_HOME;
  const home = os.homedir();
  if (process.platform === "win32") return path.join(process.env.APPDATA ?? path.join(home, "AppData", "Roaming"), "walklab");
  if (process.platform === "darwin") return path.join(home, "Library", "Application Support", "walklab");
  return path.join(process.env.XDG_CONFIG_HOME ?? path.join(home, ".config"), "walklab");
}

const keysFile = () => path.join(configDir(), "keys.json");
export const isKeyName = (name: unknown): name is KeyName => KEY_NAMES.includes(name as KeyName);

export function readKeys(): Keys {
  if (!existsSync(keysFile())) return {};
  const raw = JSON.parse(readFileSync(keysFile(), "utf8")) as Record<string, unknown>;
  return Object.fromEntries(KEY_NAMES.filter((k) => typeof raw[k] === "string").map((k) => [k, raw[k] as string]));
}

/** Saves or (with null) removes one key. Rejects anything that is not a plausible single-line token. */
export function setKey(name: KeyName, value: string | null): void {
  if (value !== null && !/^[\x21-\x7e]{8,512}$/.test(value)) {
    throw new Error("That does not look like an API key. Paste it as one line, without spaces.");
  }
  const keys: Keys = { ...readKeys() };
  if (value === null) delete keys[name];
  else keys[name] = value;
  mkdirSync(configDir(), { recursive: true });
  writeFileSync(keysFile(), JSON.stringify(keys, null, 2), { mode: 0o600 });
  if (process.platform !== "win32") chmodSync(keysFile(), 0o600); // mode only applies when the file is created
}

/** What the dashboard may show: whether each key is set and its last 4 characters. Environment variables count too. */
export function maskedKeys(): Record<KeyName, KeyStatus> {
  const stored = readKeys();
  const status = (k: KeyName): KeyStatus => {
    const value = stored[k] ?? process.env[k];
    return { set: !!value, hint: value ? `•••• ${value.slice(-4)}` : null, from: stored[k] ? "file" : process.env[k] ? "env" : null };
  };
  return { ELEVENLABS_API_KEY: status("ELEVENLABS_API_KEY"), SARVAM_API_KEY: status("SARVAM_API_KEY") };
}

/** Environment for engine processes: stored keys added; variables already set in the environment win. */
export const envWithKeys = (): NodeJS.ProcessEnv => ({ ...readKeys(), ...process.env });
