# BMSX Studio

Install the Studio tarball once in your developer tools, not in every game.
Use Node.js 22.13 or newer, npm and OpenSSL. Run these commands in a cart checkout
with the project's own dependencies installed:

```sh
npm run build -- --debug
bmsx-studio
```

Open https://localhost:8080/. On first use the server creates a local
development certificate. For browser trust, use the public BMSX.cer at the
printed path on your own development machine. Keep the private keys private.
The default listener is loopback only. The server grants access to workspace
files and can run project commands; don't expose it to untrusted clients.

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
`bmsx-studio-codex --server https://127.0.0.1:8127`.

The optional embedded Codex chat uses a native process manager. The SDK build
ships it for Linux x64 and requires a systemd user session for that feature.
External MCP clients do not need this helper.
