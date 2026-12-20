# BMSX Studio

Install the Studio tarball once in your developer tools, not in every game.
Use Node.js 22.13 or newer and npm. Run these commands in a cart checkout
with the project's own dependencies installed:

```sh
npm run build -- --debug
bmsx-studio
```

Open http://127.0.0.1:8080/. Studio listens on loopback only by default.
No certificate, OpenSSL, native helper or WSL is required.

With a separate tools directory you can run its `node_modules/.bin/bmsx-studio`
by path. Use `--workspace <cart>` to select another directory, or `--port <port>`
to run another server. The cart manifest supplies the ROM shortname.

Studio runs the project's `npm run build -- --debug`. The project owns the build
tools and optimization settings. It supplies the debug cartridge, BIOS and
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
needs the native chat package.

## Optional embedded Codex chat

Install the matching `bmsx-studio-chat` tarball **beside Studio** in the same
npm installation, then restart Studio. The helper manages the lifetime of the
Codex process started by the browser's Connect command.

- Linux x64: `bmsx-studio-chat-linux-x64.tgz`, a systemd user session and
  `codex` on PATH.
- Windows x64: `bmsx-studio-chat-win32-x64.tgz` and the native `codex.exe`
  on PATH, not just the npm `codex.cmd` launcher.

## Testing on a trusted LAN

Only use `bmsx-studio --host 0.0.0.0` on a trusted network. Clients can read
and edit files and run project commands. Non-loopback listeners always use
HTTPS; `--https` also enables it locally. HTTPS requires OpenSSL. Trust only
the public `BMSX.cer` at the printed path on your own devices.
