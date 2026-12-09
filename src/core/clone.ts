// Clones a repository into a folder so it can become a project.
// Uses the GitHub CLI when it is signed in (private repos clone without a prompt), otherwise git.
import { existsSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import { notInstalled, run } from "./run.js";

/** A repo the user pasted. github is "owner/name" for github.com repos, so the GitHub CLI can clone it. */
export type Repo = { readonly source: string; readonly name: string; readonly github: string | null };
export type CloneTool = "gh" | "git";

const PART = "[\\w.][\\w.-]*"; // never starts with "-", so it cannot be read as a command-line option
const SLUG = new RegExp(`^(${PART})/(${PART}?)(?:\\.git)?$`);
const GITHUB = new RegExp(`^(?:https://github\\.com/|git@github\\.com:)(${PART})/(${PART}?)(?:\\.git)?$`, "i");
const OTHER = /^(?:https:\/\/[\w.-]+(?::\d+)?\/|git@[\w.-]+:)[\w.~/-]+$/i; // https and ssh only: no file:// or ext:: transports
const CLONE_TIMEOUT_MS = 10 * 60_000;
const SIGN_IN = "Sign in to GitHub: install GitHub CLI from cli.github.com, run `gh auth login` in a terminal, then try again.";

/** Reads "owner/name", a GitHub link, or another https/ssh git link. Throws a message for the user otherwise. */
export function parseRepo(input: unknown): Repo {
  const text = typeof input === "string" ? input.trim().replace(/\/+$/, "") : "";
  if (!text || text.length > 300) throw new Error("Paste a GitHub repo, like owner/name or https://github.com/owner/name.");
  const gh = SLUG.exec(text) ?? GITHUB.exec(text);
  if (gh) return { source: `https://github.com/${gh[1]}/${gh[2]}.git`, name: gh[2], github: `${gh[1]}/${gh[2]}` };
  const name = text.split(/[/:]/).pop()?.replace(/\.git$/i, "") ?? "";
  if (!OTHER.test(text) || !/^[\w.][\w.-]*$/.test(name) || /^\.+$/.test(name)) {
    throw new Error("That does not look like a repo. Use owner/name, https://github.com/owner/name or a git@ link.");
  }
  return { source: text, name, github: null };
}

/** The command line for a clone. */
export function cloneCommand(repo: Repo, target: string, tool: CloneTool): [string, string[]] {
  return tool === "gh" && repo.github ? ["gh", ["repo", "clone", repo.github, target]] : ["git", ["clone", "--", repo.source, target]];
}

/** Turns git or gh output from a failed clone into what the user should do. */
export function cloneError(output: string): string {
  if (/could not read (username|password)|terminal prompts disabled|authentication failed|permission denied \(publickey\)|gh auth login|requires authentication/i.test(output)) {
    return `GitHub asked for a sign-in: the repo is private, or the name is wrong. ${SIGN_IN}`;
  }
  if (/repository not found|could not resolve to a repository|repository .* (does not exist|not found)/i.test(output)) {
    return `Repo not found. Check the name. If it is private: ${SIGN_IN}`;
  }
  if (/could not resolve host|failed to connect|connection (refused|timed out)|network is unreachable/i.test(output)) {
    return "Could not reach the server. Check your internet connection and try again.";
  }
  const last = output.trim().split(/\r?\n/).filter(Boolean).at(-1);
  return `Cloning failed${last ? `: ${last.replace(/^(fatal|error):\s*/i, "")}` : "."}`;
}

// No prompts: the server has no terminal, so a prompt would wait forever. Sign-in problems come back as errors.
const NO_PROMPTS = { GIT_TERMINAL_PROMPT: "0", GH_PROMPT_DISABLED: "1" };

/** True when the GitHub CLI is installed and signed in. */
async function ghSignedIn(): Promise<boolean> {
  return run("gh", ["auth", "token"], { env: NO_PROMPTS, timeout: 15_000 }).then((r) => r.code === 0, () => false);
}

/** Clones into parent/<repo name> and returns that folder. Throws a message for the user when it cannot. */
export async function cloneRepo(repo: Repo, parent: string): Promise<string> {
  const target = path.join(parent, repo.name);
  const existed = existsSync(target);
  if (existed && readdirSync(target).length) throw new Error(`${target} already exists. Clone into another folder, or add that folder as a project.`);

  const tool: CloneTool = repo.github && (await ghSignedIn()) ? "gh" : "git";
  const [cmd, args] = cloneCommand(repo, target, tool);
  const result = await run(cmd, args, { env: NO_PROMPTS, timeout: CLONE_TIMEOUT_MS }).catch((err: unknown) => {
    throw notInstalled(err) ? new Error("Git is not installed. Install it from git-scm.com, then try again.") : err;
  });
  if (result.code === 0) return target;
  if (!existed) rmSync(target, { recursive: true, force: true }); // leave no half-cloned folder behind
  throw new Error(result.code === null ? "Cloning took longer than 10 minutes and was stopped." : cloneError(result.stderr + result.stdout));
}
