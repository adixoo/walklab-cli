---
"walklab": major
---

The MCP server is replaced by plain commands that any agent with a terminal can run in the app's folder: `walklab state`, `walklab set key=value`, `walklab script <file>`, `walklab run <step>` (waits for the step and prints its output), `walklab job [id]` and `walklab restore <n>`. `walklab mcp` is gone, and so are the `@modelcontextprotocol/sdk` and `zod` dependencies. The agent instructions moved out of the package into the separate walklab skill (`walklab-skill`), which installs as a Claude Code plugin or as an Agent Skill or instructions file for other agents. INSTALL.md is removed: the skill's README covers setup.
