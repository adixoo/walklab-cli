// Projects and settings, in one SQLite file in the user's config folder (built-in node:sqlite, no native install).
import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { configDir } from "./keys.js";

export type Project = { readonly id: number; readonly name: string; readonly path: string; readonly createdAt: number; readonly openedAt: number | null };
export type Settings = Record<string, unknown>;

/** "global": video settings for every project. A number: one project's overrides. "machine": this computer (recording browser). */
export type Scope = "global" | "machine" | number;
const scopeKey = (scope: Scope) => (typeof scope === "number" ? `project:${scope}` : scope);

export class Store {
  private readonly db: DatabaseSync;

  constructor(file: string = path.join(configDir(), "studio.db")) {
    if (file !== ":memory:") mkdirSync(path.dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS projects (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        path TEXT NOT NULL UNIQUE,
        created_at INTEGER NOT NULL,
        opened_at INTEGER
      );
      CREATE TABLE IF NOT EXISTS settings (
        scope TEXT NOT NULL,
        key TEXT NOT NULL,
        value TEXT NOT NULL,
        PRIMARY KEY (scope, key)
      );
    `);
  }

  projects(): Project[] {
    const rows = this.db.prepare("SELECT id, name, path, created_at, opened_at FROM projects ORDER BY COALESCE(opened_at, created_at) DESC").all();
    return rows.map(toProject);
  }

  project(id: number): Project | null {
    const row = this.db.prepare("SELECT id, name, path, created_at, opened_at FROM projects WHERE id = ?").get(id);
    return row ? toProject(row) : null;
  }

  /** Adds a project folder, or returns the existing one for that folder. */
  addProject(folder: string, name: string): Project {
    this.db.prepare("INSERT INTO projects (name, path, created_at) VALUES (?, ?, ?) ON CONFLICT(path) DO NOTHING").run(name, folder, Date.now());
    return toProject(this.db.prepare("SELECT id, name, path, created_at, opened_at FROM projects WHERE path = ?").get(folder) as Row);
  }

  renameProject(id: number, name: string): void {
    this.db.prepare("UPDATE projects SET name = ? WHERE id = ?").run(name, id);
  }

  touchProject(id: number): void {
    this.db.prepare("UPDATE projects SET opened_at = ? WHERE id = ?").run(Date.now(), id);
  }

  /** Forgets a project and its overrides. Its folder and files are left alone. */
  removeProject(id: number): void {
    this.db.prepare("DELETE FROM settings WHERE scope = ?").run(scopeKey(id));
    this.db.prepare("DELETE FROM projects WHERE id = ?").run(id);
  }

  settings(scope: Scope): Settings {
    const rows = this.db.prepare("SELECT key, value FROM settings WHERE scope = ?").all(scopeKey(scope)) as { key: string; value: string }[];
    return Object.fromEntries(rows.map((r) => [r.key, JSON.parse(r.value) as unknown]));
  }

  /** Applies a patch to one scope in a single transaction. A null value removes the key (back to the inherited value). */
  patchSettings(scope: Scope, patch: Settings): void {
    const set = this.db.prepare("INSERT INTO settings (scope, key, value) VALUES (?, ?, ?) ON CONFLICT(scope, key) DO UPDATE SET value = excluded.value");
    const unset = this.db.prepare("DELETE FROM settings WHERE scope = ? AND key = ?");
    this.db.exec("BEGIN");
    try {
      for (const [key, value] of Object.entries(patch)) {
        if (value === null || value === undefined) unset.run(scopeKey(scope), key);
        else set.run(scopeKey(scope), key, JSON.stringify(value));
      }
      this.db.exec("COMMIT");
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
  }

  close(): void {
    this.db.close();
  }
}

type Row = Record<string, unknown>;
const toProject = (r: Row): Project => ({
  id: Number(r.id),
  name: String(r.name),
  path: String(r.path),
  createdAt: Number(r.created_at),
  openedAt: r.opened_at === null ? null : Number(r.opened_at),
});
