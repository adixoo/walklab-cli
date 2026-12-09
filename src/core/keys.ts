// API keys live in the user's config folder, never in the project, the prompt or the agent's context.
import { randomUUID } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

/** Paid voice providers that need a key, and the environment variable the voice step reads it from. */
export const KEY_PROVIDERS = {
  elevenlabs: { label: "ElevenLabs", env: "ELEVENLABS_API_KEY" },
  sarvam: { label: "Sarvam", env: "SARVAM_API_KEY" },
} as const;
export type KeyProvider = keyof typeof KEY_PROVIDERS;
export const isKeyProvider = (p: unknown): p is KeyProvider => typeof p === "string" && Object.hasOwn(KEY_PROVIDERS, p);

type StoredKey = { id: string; provider: KeyProvider; label: string; value: string };
type KeyFile = { keys: StoredKey[]; active: Partial<Record<KeyProvider, string>> };
export type KeyInfo = { readonly id: string; readonly label: string; readonly hint: string; readonly active: boolean };
export type ProviderKeys = { readonly id: KeyProvider; readonly label: string; readonly env: string; readonly envHint: string | null; readonly keys: KeyInfo[] };

/** %APPDATA%, ~/Library/Application Support or $XDG_CONFIG_HOME, plus our folder. */
export function configDir(): string {
  if (process.env.WALKLAB_HOME) return process.env.WALKLAB_HOME;
  const home = os.homedir();
  if (process.platform === "win32") return path.join(process.env.APPDATA ?? path.join(home, "AppData", "Roaming"), "walklab");
  if (process.platform === "darwin") return path.join(home, "Library", "Application Support", "walklab");
  return path.join(process.env.XDG_CONFIG_HOME ?? path.join(home, ".config"), "walklab");
}

const keysFile = () => path.join(configDir(), "keys.json");
const hint = (value: string) => `•••• ${value.slice(-4)}`;
const providers = () => Object.keys(KEY_PROVIDERS) as KeyProvider[];

function readKeyFile(): KeyFile {
  if (!existsSync(keysFile())) return { keys: [], active: {} };
  const raw = JSON.parse(readFileSync(keysFile(), "utf8")) as Record<string, unknown>;
  if (!Array.isArray(raw.keys)) {
    // The first version kept one key per provider: { "ELEVENLABS_API_KEY": "..." }.
    const keys = providers().flatMap((p): StoredKey[] => {
      const value = raw[KEY_PROVIDERS[p].env];
      return typeof value === "string" ? [{ id: `${p}-1`, provider: p, label: "Key 1", value }] : [];
    });
    return { keys, active: Object.fromEntries(keys.map((k) => [k.provider, k.id])) };
  }
  const keys = (raw.keys as Partial<StoredKey>[]).filter(
    (k): k is StoredKey => typeof k?.id === "string" && isKeyProvider(k.provider) && typeof k.label === "string" && typeof k.value === "string",
  );
  const active = (raw.active ?? {}) as KeyFile["active"];
  return { keys, active: Object.fromEntries(providers().filter((p) => keys.some((k) => k.id === active[p] && k.provider === p)).map((p) => [p, active[p]])) };
}

function writeKeyFile(file: KeyFile): void {
  mkdirSync(configDir(), { recursive: true });
  writeFileSync(keysFile(), JSON.stringify(file, null, 2), { mode: 0o600 });
  if (process.platform !== "win32") chmodSync(keysFile(), 0o600); // mode only applies when the file is created
}

/** Saves a new key. The first key of a provider is the one used; later ones are picked with useKey. */
export function addKey(provider: KeyProvider, label: string, value: string): void {
  if (!/^[\x21-\x7e]{8,512}$/.test(value)) throw new Error("That does not look like an API key. Paste it as one line, without spaces.");
  const file = readKeyFile();
  const same = file.keys.find((k) => k.provider === provider && k.value === value);
  if (same) throw new Error(`This key is already saved as "${same.label}".`);
  const name = label.trim().slice(0, 40) || `Key ${file.keys.filter((k) => k.provider === provider).length + 1}`;
  const key: StoredKey = { id: randomUUID().slice(0, 8), provider, label: name, value };
  file.keys.push(key);
  file.active[provider] ??= key.id;
  writeKeyFile(file);
}

/** Makes a saved key the one its provider uses, unless a project picks another. */
export function useKey(id: string): void {
  const file = readKeyFile();
  const key = file.keys.find((k) => k.id === id);
  if (!key) throw new Error("That key is no longer saved.");
  file.active[key.provider] = id;
  writeKeyFile(file);
}

/** Deletes a saved key. When it was the one in use, the provider's next key takes over. */
export function removeKey(id: string): void {
  const file = readKeyFile();
  const key = file.keys.find((k) => k.id === id);
  if (!key) return;
  file.keys = file.keys.filter((k) => k.id !== id);
  const next = file.keys.find((k) => k.provider === key.provider);
  if (file.active[key.provider] === id) {
    if (next) file.active[key.provider] = next.id;
    else delete file.active[key.provider];
  }
  writeKeyFile(file);
}

/** What the dashboard may show: labels and the last 4 characters, never a whole key. */
export function maskedKeys(): ProviderKeys[] {
  const file = readKeyFile();
  return providers().map((p) => {
    const env = process.env[KEY_PROVIDERS[p].env];
    return {
      id: p,
      label: KEY_PROVIDERS[p].label,
      env: KEY_PROVIDERS[p].env,
      envHint: env ? hint(env) : null,
      keys: file.keys.filter((k) => k.provider === p).map((k) => ({ id: k.id, label: k.label, hint: hint(k.value), active: file.active[p] === k.id })),
    };
  });
}

/**
 * Environment for engine processes. Each provider gets the key the project picked (projectKey),
 * else the one marked in use; with no saved key, an environment variable that is already set is used.
 */
export function envWithKeys(projectKey?: string): NodeJS.ProcessEnv {
  const file = readKeyFile();
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const p of providers()) {
    const key = file.keys.find((k) => k.provider === p && k.id === projectKey) ?? file.keys.find((k) => k.id === file.active[p]);
    if (key) env[KEY_PROVIDERS[p].env] = key.value;
  }
  return env;
}
