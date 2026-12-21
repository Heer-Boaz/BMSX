# BMSX Studio

Install the Studio tarball once in your developer tools, not in every game.
Use Node.js 22.13 or newer and npm. Run these commands in a cart checkout
with the project's own dependencies installed:

```sh
npm run build
bmsx-studio
```

Open http://127.0.0.1:8080/. Studio listens on loopback only by default.
No certificate, OpenSSL, native helper or WSL is required.

With a separate tools directory you can run its `node_modules/.bin/bmsx-studio`
by path. Use `--workspace <cart>` to select another directory, or `--port <port>`
to run another server. The cart manifest supplies the ROM shortname.

Studio runs the project's `npm run build`. The project owns the build
tools and optimization settings. It supplies the cartridge, BIOS and
companion files in `dist/`. The IDE does not install or update them.

## MCP

The same server hosts Studio MCP at `/__bmsx__/mcp`, including headless Studio
sessions. A browser window is not required. To connect an installed Codex CLI,
run `bmsx-studio-codex` from the same cart directory. For a different port, use
`bmsx-studio-codex --server http://127.0.0.1:8127`.

For Claude Code, run this once in the trusted cart checkout with Studio's
commands on PATH:

```sh
claude mcp add-json studio '{"type":"http","url":"http://127.0.0.1:8080/__bmsx__/mcp","headersHelper":"bmsx-studio-mcp-headers http://127.0.0.1:8080"}'
claude mcp list
```

The headers command obtains the running server's session token for this
workspace. Don't copy the token into configuration. Neither external client
uses the native process supervisor.

### Profile a built cart

Call `studio_profile_cpu` with `{"target":"mycart","inputTimeline":"tests/demo.json","ttlSeconds":180}`.
Only the target shortname is required. Studio runs the cart project's installed
`bmsx-profile` (from `bmsx-player`) on its existing ROM and returns the text report.
It does not build the cart or use a live Studio session. Timeline paths are relative
to the workspace; capture events write screenshots beside the timeline.
Without a timeline the default one virtual second may cover only BIOS startup.
Use e.g. `{"target":"mycart","ttlSeconds":5}` to include the cart's opening frames.

## Optional embedded Codex chat

Studio includes the process supervisor for Linux and Windows x64. It owns
the embedded Codex session and its child processes, including when the server
exits unexpectedly. No extra npm package is required.

- Linux x64: a systemd user session and `codex` on PATH.
- Windows x64: the native `codex.exe` on PATH, not just the npm `codex.cmd` launcher.

When building Studio from source, `npm run build:product -- --target studio-chat`
builds the supervisor for the current host. The `studio` target packages the
supervisors built in `studio/node/codex/process_scope/bin/`. Without them, the workspace, debugger
and external MCP clients work independently.

## Testing on a trusted LAN

Only use `bmsx-studio --host 0.0.0.0` on a trusted network. Clients can read
and edit files and run project commands. Non-loopback listeners always use
HTTPS; `--https` also enables it locally. HTTPS requires OpenSSL. Trust only
the public `BMSX.cer` at the printed path on your own devices.
