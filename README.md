# Claude ↔ Codex Bridge

Build a local website from a regular Claude Desktop chat on macOS. Claude plans the change and sends a task through a local [MCP server](https://support.claude.com/en/articles/10949351-getting-started-with-local-mcp-servers-on-claude-desktop). Codex CLI edits a project on your Mac and runs checks. The bridge serves a snapshot of the result on a temporary loopback port.

**Use your own accounts.** Sign in to Claude Desktop and Codex CLI on your Mac. The bridge uses your local ChatGPT login. No shared subscription, API keys or exported cookies are required. Never copy another person's Claude settings or Codex login files.

**Example prompt for Claude Desktop**

> Use codex-local to create a project called focus-timer. Send Codex an edit task to build a responsive 25-minute timer with pause, reset, and keyboard controls in public/index.html. Use plain HTML, CSS and JavaScript with local assets. Check job_status until it finishes, start_preview, and give me the URL.

For a follow-up, ask Claude to add a five-minute break mode to the same project and refresh the preview. To end the session, ask Claude to stop the preview. Files stay on disk.

## Accounts and requirements

- macOS or Windows 10/11 (Windows support is new and untested: see below) with Git, Node.js 22 or newer and a current Claude Desktop app with local MCP enabled.
- Codex CLI 0.172.0 or newer. Tested with the native Homebrew installation on macOS and Node 24. If needed, run `brew install --cask codex`, then `codex login` and choose ChatGPT.
- No Claude Code subscription or API key is used by the bridge. [ChatGPT Free includes local Codex](https://help.openai.com/en/articles/11369540-using-codex-with-your-chatgpt-plan). [Claude Free includes desktop chat and tool connections](https://claude.com/pricing). Account policies and usage limits apply to both services. Confirm local MCP is available in your desktop app. Free-to-free operation has not been verified on a pair of Free accounts.
- Use the desktop app. [Web connectors run from Anthropic's cloud](https://support.claude.com/en/articles/11176164-use-connectors-to-extend-claude-s-capabilities) and cannot connect to this private stdio server.

## Windows (untested)

The code now handles Windows paths, the Claude settings file in `%APPDATA%\Claude`, and ending Codex's child processes with `taskkill`. It has not been run on a Windows PC. Things to know:

- Set `CODEX_BIN` to the absolute path of `codex.exe`. npm's `codex.cmd` shim is refused on purpose, because starting it needs a shell.
- Run `npm run sandbox` first. It must print two PASS lines. If it fails, Codex's file limits do not work on your PC, so do not connect the bridge.
- The unit tests that use a fake CLI are skipped on Windows.

## Try it without changing Claude

Download the release ZIP, unzip it and keep the folder somewhere permanent. Open Terminal in that folder. If you cloned the repository, open Terminal in the clone instead.

After installing the prerequisites above, run these checks.

```sh
npm ci --ignore-scripts
npm run doctor
npm test
npm run sandbox
```

The doctor checks the local prerequisites and ChatGPT login. The test suite uses mock CLI responses, temporary settings and real loopback requests. The sandbox check uses the installed Codex sandbox on disposable files without calling a model.

For one live task, run `npm run smoke`. This consumes Codex usage. An MCP client creates a temporary project, asks Codex to write a page, checks it on disk and over HTTP, stops the server and removes the temporary project. It does not launch or configure Claude.

## Connect when ready

1. Quit Claude Desktop completely with **⌘Q**. From this repo, run `npm run setup`.
2. Reopen Claude Desktop. In a new chat, check **+ → Connectors** for **codex-local**. If needed, check local MCP servers under **Settings → Desktop app → Extensions → Manage**, or **Settings → Developer** on older versions.
3. Paste the example prompt above. Review the tool arguments before approving each action. Keep edit requests scoped to changes you want.
4. Open the returned URL on this Mac. Run `start_preview` again after edits, then reload the page.

Setup merges one entry into `~/Library/Application Support/Claude/claude_desktop_config.json`. It saves a private, uniquely named backup beside an existing settings file before changing it. Keep backups private because other connectors may store credentials. The entry uses absolute paths, so keep the repo and Node installation in place. Run setup again after upgrading Node. Remove the old registration before moving the repo.

To disconnect, quit Claude Desktop, run `npm run remove` here and reopen the app. Projects remain in `~/Claude-Projects/`.

## Tools

| Tool | Behavior |
| --- | --- |
| `list_projects` | Returns project names, active job and preview URL. |
| `codex_task` | Accepts `project`, `task` and `mode`. Defaults to `review` for an existing project. `edit` creates a missing project and allows changes. Returns a job ID. |
| `job_status` | Pass `jobId` and optionally `waitSeconds` (0–20, default 15). Repeat while running. Read Codex's final report to confirm what succeeded. |
| `cancel_job` | Stops the specified job. Already written changes remain. |
| `start_preview` | Pass `project` to load or refresh a snapshot of `public/`. Returns a URL like `http://127.0.0.1:52134`. |
| `stop_preview` | Closes the preview. Exiting the MCP server closes it too. |

One active job and one preview per bridge process. Jobs time out after ten minutes. The last 20 job records are kept in memory until the process exits. A new task starts a fresh Codex session with the project's existing files. Ask Claude to repeat any relevant constraints.

## Access and limits

- Reserve `~/Claude-Projects` for this bridge. Each project is a Git directory named with 1–48 lowercase letters, digits or hyphens, starting with a letter or digit. Anyone using this connector can request work on matching projects in that folder. Keep secrets and unrelated repos out of it. Record your own Git commits for rollback.
- Only the preview opens an HTTP port. The MCP connection uses standard input and output. The bridge passes the task as text, with fixed CLI options. It checks ChatGPT login, ignores user Codex configuration, disables plugins, hooks and web search, and requests a restricted filesystem profile with command networking disabled. Local CLI commands still run within that profile. Review generated code before executing it outside the sandbox.
- The models run online. Task text and project context can reach OpenAI, and results return to Claude. Do not put credentials in prompts, project files or previews. Treat tool output as untrusted.
- The preview serves **static sites**. It supports local HTML, CSS, JavaScript, JSON, common images and fonts. It skips dotfiles, links and node_modules and caps snapshots at 32 MiB. Browsers can run the page's JavaScript. Other processes on the same Mac can access the preview. Avoid concurrent changes to the project while capturing a snapshot.
- There is no public tunnel, arbitrary shell tool, dependency installer or long-running backend runner. Ask for a self-contained frontend. If a patch or tool is unavailable in the sandbox, ask Codex to use ordinary local file operations and report any checks it could not run.

If jobs fail, run `npm run doctor`, then `npm run sandbox` to check local permissions. Check usage limits and connectivity. If Claude cannot find the server, confirm the repo hasn't moved and inspect `~/Library/Logs/Claude/mcp-server-codex-local.log` locally.

## Credits

Built with AI help. The first version was written by Codex (OpenAI's ChatGPT coding agent). The Windows support was added by Claude (Anthropic). Both were directed by the repository owner, who is responsible for the project.
