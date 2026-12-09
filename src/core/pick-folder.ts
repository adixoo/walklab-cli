// Opens the system's own folder picker. The dashboard server runs on the user's computer, so the dialog appears on their screen.
import { existsSync } from "node:fs";
import { notInstalled, run } from "./run.js";

export type Picker = { readonly cmd: string; readonly args: string[]; readonly env?: NodeJS.ProcessEnv };

const TITLE = "Choose a folder for walklab";
const PICK_TIMEOUT_MS = 10 * 60_000;

// The start folder reaches PowerShell through an environment variable, never inside the script text.
// Windows keeps windows of background programs behind the active one, so the dialog gets a shown, always-on-top owner
// that briefly shares the active window's input to take the foreground. Without this it opens behind the browser.
const WINDOWS_SCRIPT = `
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName System.Windows.Forms
Add-Type -Namespace Walklab -Name Win -MemberDefinition @'
[DllImport("user32.dll")] public static extern System.IntPtr GetForegroundWindow();
[DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(System.IntPtr h, System.IntPtr pid);
[DllImport("user32.dll")] public static extern bool AttachThreadInput(uint from, uint to, bool attach);
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(System.IntPtr h);
[DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
'@
$owner = New-Object System.Windows.Forms.Form -Property @{ TopMost = $true; ShowInTaskbar = $false; FormBorderStyle = 'None'; StartPosition = 'Manual'; Location = New-Object System.Drawing.Point(-32000, -32000); Size = New-Object System.Drawing.Size(1, 1) }
$owner.Show()
$me = [Walklab.Win]::GetCurrentThreadId()
$active = [Walklab.Win]::GetWindowThreadProcessId([Walklab.Win]::GetForegroundWindow(), [System.IntPtr]::Zero)
[void][Walklab.Win]::AttachThreadInput($me, $active, $true)
[void][Walklab.Win]::SetForegroundWindow($owner.Handle)
[void][Walklab.Win]::AttachThreadInput($me, $active, $false)
$d = New-Object System.Windows.Forms.FolderBrowserDialog
$d.Description = '${TITLE}'
$d.ShowNewFolderButton = $true
if ($env:WALKLAB_PICK_START) { $d.SelectedPath = $env:WALKLAB_PICK_START }
if ($d.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Out.Write($d.SelectedPath) }
`;

/** Pickers to try on this platform, in order. The first one that is installed is used. */
export function pickers(platform: NodeJS.Platform, start: string | null): Picker[] {
  if (platform === "win32") {
    // -EncodedCommand (UTF-16LE base64) so the script's quotes reach PowerShell unchanged.
    const encoded = Buffer.from(WINDOWS_SCRIPT, "utf16le").toString("base64");
    return [{ cmd: "powershell.exe", args: ["-NoProfile", "-NonInteractive", "-STA", "-EncodedCommand", encoded], env: { WALKLAB_PICK_START: start ?? "" } }];
  }
  if (platform === "darwin") return [{ cmd: "osascript", args: ["-e", `POSIX path of (choose folder with prompt "${TITLE}")`] }];
  const from = start ? [`--filename=${start.replace(/\/?$/, "/")}`] : [];
  return [
    { cmd: "zenity", args: ["--file-selection", "--directory", `--title=${TITLE}`, ...from] },
    { cmd: "kdialog", args: ["--getexistingdirectory", start ?? ".", "--title", TITLE] },
  ];
}

let open = false;

/** The folder the user chose, or null when they cancelled. Throws when no picker is available or one is already open. */
export async function pickFolder(start: string | null = null): Promise<string | null> {
  if (open) throw new Error("A folder picker is already open. Look for it behind this window.");
  open = true;
  try {
    for (const p of pickers(process.platform, start && existsSync(start) ? start : null)) {
      try {
        const result = await run(p.cmd, p.args, { env: p.env, timeout: PICK_TIMEOUT_MS });
        const chosen = result.stdout.trim();
        // Cancelling exits with an error code (macOS, Linux) or prints nothing (Windows).
        return result.code === 0 && chosen ? chosen.replace(/(.)[\\/]$/, "$1") : null;
      } catch (err) {
        if (!notInstalled(err)) throw err;
      }
    }
    throw new Error("This computer has no folder picker. Type the folder path instead.");
  } finally {
    open = false;
  }
}
