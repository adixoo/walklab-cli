// Projects and settings, in one SQLite file in the user's config folder (built-in node:sqlite, no native install).
import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { withKnownFont } from "../engine/fonts.js";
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
      CREATE TABLE IF NOT EXISTS step_runs (
        project_id INTEGER NOT NULL,
        step TEXT NOT NULL,
        inputs TEXT NOT NULL,
        finished_at INTEGER NOT NULL,
        PRIMARY KEY (project_id, step)
      );
      CREATE TABLE IF NOT EXISTS versions (
        project_id INTEGER NOT NULL,
        number INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        script TEXT NOT NULL,
        note TEXT NOT NULL,
        video TEXT,
        PRIMARY KEY (project_id, number)
      );
    `);
    // shortcut: hand-written migrations that are safe to run on every start; use numbered migrations once one is not.
    const columns = this.db.prepare("PRAGMA table_info(versions)").all() as { name: string }[];
    if (!columns.some((c) => c.name === "inputs")) this.db.exec("ALTER TABLE versions ADD COLUMN inputs TEXT");
    // The setting captionFont is now font. Moving it in the last render's inputs too keeps that render up to date.
    this.db.exec(`
      UPDATE OR IGNORE settings SET key = 'font' WHERE key = 'captionFont';
      DELETE FROM settings WHERE key = 'captionFont';
      UPDATE step_runs SET inputs = json_remove(json_set(inputs, '$.settings.font', json_extract(inputs, '$.settings.captionFont')), '$.settings.captionFont')
        WHERE json_extract(inputs, '$.settings.captionFont') IS NOT NULL;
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
    this.db.prepare("DELETE FROM step_runs WHERE project_id = ?").run(id);
    this.db.prepare("DELETE FROM versions WHERE project_id = ?").run(id);
    this.db.prepare("DELETE FROM projects WHERE id = ?").run(id);
  }

  settings(scope: Scope): Settings {
    const rows = this.db.prepare("SELECT key, value FROM settings WHERE scope = ?").all(scopeKey(scope)) as { key: string; value: string }[];
    return withKnownFont(Object.fromEntries(rows.map((r) => [r.key, JSON.parse(r.value) as unknown])));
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

  /** What a step last ran with, when it finished successfully. */
  runs(projectId: number): Record<string, StepRun> {
    const rows = this.db.prepare("SELECT step, inputs, finished_at FROM step_runs WHERE project_id = ?").all(projectId) as Row[];
    return Object.fromEntries(rows.map((r) => [String(r.step), { inputs: JSON.parse(String(r.inputs)) as Settings, at: Number(r.finished_at) }]));
  }

  saveRun(projectId: number, step: string, inputs: Settings): void {
    this.db
      .prepare("INSERT INTO step_runs (project_id, step, inputs, finished_at) VALUES (?, ?, ?, ?) ON CONFLICT(project_id, step) DO UPDATE SET inputs = excluded.inputs, finished_at = excluded.finished_at")
      .run(projectId, step, JSON.stringify(inputs), Date.now());
  }

  /** Newest first. */
  versions(projectId: number): Version[] {
    return (this.db.prepare("SELECT * FROM versions WHERE project_id = ? ORDER BY number DESC").all(projectId) as Row[]).map(toVersion);
  }

  version(projectId: number, number: number): Version | null {
    const row = this.db.prepare("SELECT * FROM versions WHERE project_id = ? AND number = ?").get(projectId, number);
    return row ? toVersion(row) : null;
  }

  /** Adds the next version (v1, v2, ...) after the highest one left, and returns its number. video(number) names its file. inputs: null until it is rendered. */
  addVersion(projectId: number, script: Settings, inputs: Settings | null, note: string, video: (number: number) => string | null): number {
    const last = this.db.prepare("SELECT MAX(number) AS n FROM versions WHERE project_id = ?").get(projectId) as { n: number | null };
    const number = (last.n ?? 0) + 1;
    this.db
      .prepare("INSERT INTO versions (project_id, number, created_at, script, inputs, note, video) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(projectId, number, Date.now(), JSON.stringify(script), inputs && JSON.stringify(inputs), note, video(number));
    return number;
  }

  /** Gives a version saved before it was rendered its render inputs and video. */
  setVideo(projectId: number, number: number, inputs: Settings, video: string): void {
    this.db.prepare("UPDATE versions SET inputs = ?, video = ? WHERE project_id = ? AND number = ?").run(JSON.stringify(inputs), video, projectId, number);
  }

  deleteVersion(projectId: number, number: number): void {
    this.db.prepare("DELETE FROM versions WHERE project_id = ? AND number = ?").run(projectId, number);
  }

  close(): void {
    this.db.close();
  }
}

export type StepRun = { readonly inputs: Settings; readonly at: number };
/** inputs: what its render ran with, so a version whose inputs match the current ones needs no new render. */
export type Version = { readonly number: number; readonly createdAt: number; readonly script: Settings; readonly inputs: Settings | null; readonly note: string; readonly video: string | null };

type Row = Record<string, unknown>;
const toVersion = (r: Row): Version => ({
  number: Number(r.number),
  createdAt: Number(r.created_at),
  script: JSON.parse(String(r.script)) as Settings,
  inputs: r.inputs === null ? null : (JSON.parse(String(r.inputs)) as Settings),
  note: String(r.note),
  video: r.video === null ? null : String(r.video),
});
const toProject = (r: Row): Project => ({
  id: Number(r.id),
  name: String(r.name),
  path: String(r.path),
  createdAt: Number(r.created_at),
  openedAt: r.opened_at === null ? null : Number(r.opened_at),
});
