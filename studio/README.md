# BMSX Studio

Install the Studio tarball once in your developer tools, not in every game.
Use Node.js 22.13 or newer and npm. Run these commands in a cart checkout
with the project's own dependencies installed and the SDK commands on PATH:

```sh
npm run build
bmsx-studio
```

Open http://127.0.0.1:8080/. Studio listens on loopback only by default.
No certificate, OpenSSL, native helper or WSL is required.

If you don't need headless MP4 recording, install the Studio tarball in a
dedicated tools directory with `npm install --omit=optional <tarball>` to skip
the native video codecs. Both MCP launchers work without them.

With a separate tools directory you can run its `node_modules/.bin/bmsx-studio`
by path. Use `--workspace <cart>` to select another directory, or `--port <port>`
to run another server. The cart manifest supplies the ROM shortname.

For several checkouts on one port, repeat `--workspace`:

```sh
bmsx-studio --workspace ../racer --workspace ../blocks
```

Open `/` for the list, `/racer/` for Studio or `/racer/player` for the browser
player (install `bmsx-player` alongside Studio). Each URL selects a checkout
by folder name. The ROM name still comes from its manifest. Each checkout
has its own builds and documents. All share one MCP endpoint. With one checkout
the routes are simply `/` and `/player`.

Studio runs the project's `npm run build`. The project chooses the build
command and optimization settings. It supplies the cartridge, BIOS and
companion files in `dist/`. The IDE does not install or update them.

## MCP

Register **one server** at `http://127.0.0.1:8080/__bmsx__/mcp`, regardless
of the number of checkouts. Use the server URL, not a cart URL. The client
working directory does not select a cart. Every client of this endpoint can
work with all checkouts on this server. No browser or built-in chat is needed.

For a single invocation, use the installed CLI of your choice:

```sh
bmsx-studio-claude --server http://127.0.0.1:8080 -- --continue
bmsx-studio-codex --server http://127.0.0.1:8080 -- resume <thread-id>
```

For persistent use (including editor clients), register once **instead of**
using the launchers. Configure the helper with its installed absolute path
if your editor does not inherit your shell PATH. It obtains a fresh header
when connecting; do not copy credentials into configuration.

Claude Code:

```sh
claude mcp add-json --scope user bmsx '{"type":"http","url":"http://127.0.0.1:8080/__bmsx__/mcp","headersHelper":"bmsx-studio-mcp-headers http://127.0.0.1:8080"}'
```

Codex (`~/.codex/config.toml`):

```toml
[mcp_servers.bmsx]
url = "http://127.0.0.1:8080/__bmsx__/mcp"
http_headers_helper = "bmsx-studio-mcp-headers http://127.0.0.1:8080"
```

Call `studio_list_workspaces` to see checkout names and roots. Supply the
`workspace` name to build, profile and start operations. For example,
`studio_build_targets({"workspace":"racer"})` lists the cart shortnames in
that checkout. Two checkouts can build the same shortname independently.

### Reuse a headless Studio

1. Call `studio_list_sessions`. Reuse the session matching the workspace and cart.
   Otherwise call `studio_start_headless` with
   `{"workspace":"racer","target":"racer","requestId":"<new UUID>"}`. The target is the shortname
   from `studio_build_targets`. The server opens `dist/racer.rom` with its BIOS
   and companion files, even if you built them before starting the server.
   Only retry the same start UUID to recover a lost response.
2. Call `studio_open_context` with the session ID. Pass the returned
   `toolContext` to live tools. Headless sessions support `studio_play`, `studio_ui_input`
   and applying proposals with `studio_resolve_review`. In a browser the user
   controls input and approves proposals in Studio.
3. After editing an existing Lua module, call `studio_runtime_status`, then
   `studio_reboot_runtime` with its **runtime target**, not the shortname.
   This resets gameplay and history in the same session. It reads workspace
   files again; unsaved Studio edits take precedence. Check the result before
   stepping frames. Open a fresh tool context for new source receipts.
4. For changed assets or a missing ROM, run the project build or wait for
   `studio_build_cart` to complete. A build writes files, not live media.
   To load a rebuilt ROM, close your old headless session and open the new
   output. Closing a tool context alone leaves the session running.

### Play a headless game

Call `studio_play` with the open `toolContext` and a line of `moves`:

```text
down 2 wait 42 a 2 wait 200
```

This holds Down for two video frames, releases it for 42, holds A for two and
releases it for 200. Studio pauses the game, plays the sequence, returns the
final game image and stays paused. No separate runtime target or UI capture is
needed. The optional `player` selects the gamepad and is 1 by default.

Keyboard keys go in the same line, by their `KeyboardEvent.code` name:

```text
ShiftLeft Digit3 2 wait 60 ControlLeft ShiftLeft ArrowRight 2 wait 30 right KeyZ 12
```

A chord can mix keys and buttons. Names are case-sensitive: `home` is the button and
`Home` the key. Keys go to the game only, so they never trigger Studio's own shortcuts.
An unknown name rejects the whole line before anything is played.

To play until something happens, add `until` with a Lua expression instead of guessing
a number of frames:

```json
{ "moves": "a 2 wait 4", "until": "story.text_done" }
```

After the moves the game plays on with nothing held until the expression is true.
`untilFrames` says how many frames that took. Leave out `moves` to only wait. A Lua error stops play: `status` is
`lua-error` and `luaError` has the message. The expression reads the cart's globals, as
in `studio_evaluate_lua`, but runs on a copy of the game: it changes nothing in the game,
its timing or its recorded history. It is checked right after the moves, so give the game
time to react first (`wait 4` above) when the expression can still be true from before.

After a start or reboot the cart has yet to create its objects. Check for the object first, and
the expression is simply false until then:

```lua
require('cartlib/registry'):get('quiz_text') and not require('cartlib/registry'):get('quiz_text'):is_typing()
```

Each number is the duration of the preceding chord or wait; `wait` holds nothing. For example,
`right a 12` holds both buttons together. There are no implicit gaps: use
`a 2 wait 2 a 2` for two taps. These are video frames, not controller samples;
a game that reads input every other frame can miss a one-frame press.
A chord at the end of the line stays visible to the paused game until its next frame.

Check `status` and `completedFrames` for early stops; `fault` has the message and source
location when the cart faulted. After rewinding, use
`studio_finish_history_review` to choose where to continue before sending new input.

To operate Studio itself by keyboard and pointer use `studio_ui_input` instead. It counts
host frames. Reuse the latest `studio_capture_ui` receipt in that context across calls;
capture again when the layout changes before clicking.

### Profile a built cart

Call `studio_profile_cpu` with `{"workspace":"racer","target":"racer","inputTimeline":"tests/demo.json","ttlSeconds":180}`.
Only the workspace and target are required. Install `bmsx-player` alongside `bmsx-studio`
in your tools directory. Studio runs that player's `bmsx-profile` on the cart's
existing ROM and returns the text report.
It does not build the cart or use a live Studio session. Timeline paths are relative
to the workspace; capture events write screenshots beside the timeline.
Without a timeline the default one virtual second may cover only BIOS startup.
Use e.g. `{"workspace":"racer","target":"racer","ttlSeconds":5}` to include the cart's opening frames.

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
