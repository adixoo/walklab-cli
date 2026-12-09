import assert from "node:assert/strict";
import { test } from "node:test";
import { pickers } from "./pick-folder.js";

test("Windows gets the start folder through the environment, never in the script", () => {
  const [p] = pickers("win32", "C:\\Users\\me\\it's here; Remove-Item x");
  assert.equal(p.cmd, "powershell.exe");
  assert.ok(p.args.includes("-STA"));
  assert.equal(p.env?.WALKLAB_PICK_START, "C:\\Users\\me\\it's here; Remove-Item x");
  assert.ok(!p.args.join(" ").includes("Remove-Item"));
});

test("macOS uses osascript, Linux tries zenity then kdialog with the start folder as its own argument", () => {
  assert.equal(pickers("darwin", null)[0].cmd, "osascript");
  const linux = pickers("linux", "/home/me/code");
  assert.deepEqual(linux.map((p) => p.cmd), ["zenity", "kdialog"]);
  assert.ok(linux[0].args.includes("--filename=/home/me/code/"));
  assert.equal(linux[1].args[1], "/home/me/code");
});
