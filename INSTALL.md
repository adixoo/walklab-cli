# Installing walklab (instructions for AI agents)

You are an AI coding agent and the user asked you to install walklab, a tool that turns their web app into a narrated
walkthrough video. Follow these steps in order. Do not ask the user for anything except where a step says so.

## 1. Check Node.js

Run `node --version`. walklab needs **22.13 or newer** (or 24+). If it is older or missing, stop and tell the user to
install the LTS from https://nodejs.org, then try again.

## 2. Pick the command that starts walklab

- **Published package (normal case):** the command is `npx` with arguments `-y walklab mcp`.
- **From a local copy (before walklab is on npm, or for development):** if the user gave you a folder with walklab's
  source, run `npm install` and `npm run build` in it. The command is then `node` with arguments
  `<that folder>/dist/cli.js mcp`, using the full absolute path.

Below, `COMMAND` and `ARGS` mean the pair you picked.

## 3. Register walklab as an MCP server in the app you are running in

Add it once, for the user (not inside the project), so it works in every project. Use the section for your own app.
If the file already exists, add the `walklab` entry and keep everything else in it. Do not put API keys in any file.

**Claude Code**

```sh
claude mcp add walklab --scope user -- COMMAND ARGS
```

**Cursor** - `~/.cursor/mcp.json`

```json
{ "mcpServers": { "walklab": { "command": "COMMAND", "args": ["ARGS"] } } }
```

**Windsurf** - `~/.codeium/windsurf/mcp_config.json`

```json
{ "mcpServers": { "walklab": { "command": "COMMAND", "args": ["ARGS"] } } }
```

**VS Code (GitHub Copilot)** - `.vscode/mcp.json` in the project, or the user's `mcp.json` (command palette:
*MCP: Open User Configuration*)

```json
{ "servers": { "walklab": { "type": "stdio", "command": "COMMAND", "args": ["ARGS"] } } }
```

**Codex CLI** - `~/.codex/config.toml`

```toml
[mcp_servers.walklab]
command = "COMMAND"
args = ["ARGS"]
```

**Gemini CLI** - `~/.gemini/settings.json`

```json
{ "mcpServers": { "walklab": { "command": "COMMAND", "args": ["ARGS"] } } }
```

**Claude Desktop** - `claude_desktop_config.json` (Settings > Developer > Edit Config)

```json
{ "mcpServers": { "walklab": { "command": "COMMAND", "args": ["ARGS", "<full path of the app's folder>"] } } }
```

Claude Desktop has no open project, so add the app's folder as the last argument.

**Any other MCP client:** a stdio server with the same command and arguments.

`ARGS` is a list: `-y walklab mcp` becomes `["-y", "walklab", "mcp"]`.

**On Windows**, if the server fails to start with `npx`, use `"command": "cmd"` and put `"/c", "npx"` in front of the
arguments: `["/c", "npx", "-y", "walklab", "mcp"]`.

## 4. Tell the user what happens next

Most apps only load a new MCP server after a restart or in a new chat. Tell the user:

> walklab is installed. Restart <your app> (or open a new chat), then ask: "Make a walkthrough video of this app with walklab."

If your app reloads MCP servers by itself and the walklab tools (`get_state`, `save_script`, `run_step`, ...) are
already available to you, skip the restart and carry on with the user's request.

## How walklab finds the project

walklab uses the workspace folder your app reports to MCP servers. If your app reports none, it uses the folder the
server was started in. To pin a project, add its full path as the last argument after `mcp`.

## Optional: the dashboard

`npx -y walklab` (or `node <folder>/dist/cli.js` from a local copy), run in the app's folder, opens a local
dashboard where the user picks captions, background, voice and music and adds API keys for paid voices. The agent can
also open it with the `open_dashboard` tool. API keys are entered only there, by the user.

## Uninstall

Remove the `walklab` entry you added (`claude mcp remove walklab --scope user` in Claude Code). walklab's own data
is in `%APPDATA%\walklab` (Windows), `~/Library/Application Support/walklab` (macOS) or `~/.config/walklab` (Linux).
Rendered videos stay in each project's `.walklab/` folder.
