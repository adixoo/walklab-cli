import assert from "node:assert/strict";
import { test } from "node:test";
import { cloneCommand, cloneError, parseRepo } from "./clone.js";

test("GitHub repos are read from owner/name, https and ssh links", () => {
  for (const input of ["octocat/Hello-World", "https://github.com/octocat/Hello-World", "https://github.com/octocat/Hello-World.git/", "git@github.com:octocat/Hello-World.git"]) {
    assert.deepEqual(parseRepo(input), { source: "https://github.com/octocat/Hello-World.git", name: "Hello-World", github: "octocat/Hello-World" }, input);
  }
  assert.deepEqual(parseRepo("https://gitlab.com/group/sub/app.git"), { source: "https://gitlab.com/group/sub/app.git", name: "app", github: null });
});

test("anything that could run code or escape the folder is refused", () => {
  for (const input of ["", "-o/evil", "ext::sh -c touch% /tmp/x", "file:///etc/repo", "http://github.com/a/b", "https://example.com/..", "a/b c", 42]) {
    assert.throws(() => parseRepo(input), Error, String(input));
  }
});

test("the GitHub CLI is used only for GitHub repos, and git gets the repo after --", () => {
  const gh = parseRepo("octocat/Hello-World");
  assert.deepEqual(cloneCommand(gh, "D:/p/Hello-World", "gh"), ["gh", ["repo", "clone", "octocat/Hello-World", "D:/p/Hello-World"]]);
  assert.deepEqual(cloneCommand(gh, "D:/p/Hello-World", "git"), ["git", ["clone", "--", "https://github.com/octocat/Hello-World.git", "D:/p/Hello-World"]]);
  assert.equal(cloneCommand(parseRepo("https://gitlab.com/a/b"), "/p/b", "gh")[0], "git");
});

test("clone failures become instructions", () => {
  assert.match(cloneError("fatal: could not read Username for 'https://github.com': terminal prompts disabled"), /sign-in.*gh auth login/);
  assert.match(cloneError("GraphQL: Could not resolve to a Repository with the name 'a/b'."), /Repo not found/);
  assert.match(cloneError("fatal: unable to access 'https://github.com/a/b.git/': Could not resolve host: github.com"), /internet/);
  assert.equal(cloneError("fatal: destination path 'x' is weird"), "Cloning failed: destination path 'x' is weird");
});
