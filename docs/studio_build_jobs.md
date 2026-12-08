# Workspace builds, publication and recovery

This covers the offline producer/package workflow,
server-owned jobs, and the Studio window connection. It does **not** implement
full-media replacement inside a running emulator or change embedded chat lifetime.

## Commands and surfaces

- `npm run build:cart -- cpu_soak --debug -O3` captures saved inputs,
  resolves its BIOS dependency, publishes one complete immutable bundle, and
  exports those exact files to `dist`. No server or assistant is required.
- `--store-dir` selects the artifact store (default `.bmsx/builds`);
  `--output-dir` selects the mutable export. `--mode bios` publishes a system-only
  bundle. `-respath` still supports authored resources outside the worktree.
- BIOS ROMs and sidecars live under `<output-dir>/system/`; cartridge files remain
  at `<output-dir>/<name>[.debug].rom`. The conventional layout is also used inside
  newly published bundles. Browser product pages and Node launch defaults use it;
  libretro launch scripts pass `<output-dir>/system` as the frontend system directory.
- Build the browser host separately with `npm run build:product -- --target browser-player --debug`.
  Then package an **existing** artifact and host:
  ```sh
  npx tsx scripts/products/deploy_builder.ts -- --artifact <id> --host-dir dist --output-dir /tmp/game-export
  ```
  The destination must be new/empty. Packaging neither recompiles a ROM nor builds
  a missing host. The package includes its artifact ID and selected host hashes.
- On the existing `scripts/serve.sh` server, use **Studio: Build Cartridge** and
  **Studio: Build Jobs**. Build means saved files, not implicit Save. Choose the
  cartridge and debug/release/optimization recipe. Job details offer current
  status, on-demand bounded logs, cancellation and the exact artifact ID.
- **File: New Cartridge** creates a new saved project from the workspace's
  `carts/emptycart/entry.lua` and ROM manifest, with the new target as its title.
  Creation exclusively claims the directory; existing projects are never
  overwritten and `.bmsx` recovery is not copied. Building is a separate choice.
  The same operation is `studio_create_cartridge {target}` in external and
  embedded tools. It needs the workspace project service, not a live runtime.
- **File: Import Files into Cartridge** copies new files from the native browser
  picker into a selected cartridge's workspace. It preserves bytes and never
  overwrites existing paths. [Import](studio_file_import.md), build and opening
  the published media are separate operations; import does not hot-install assets.
- A completed job with source-project admission offers **Open published build in new Studio window**.
  The URL retains its build request UUID, so opening resolves both its exact
  source admission and published artifact. Equal artifact bytes do not establish
  source-context identity. That window loads both ROMs through the authorized
  API, without first exporting anything to `dist`. Its initial boot runs installed
  media even if newer saved files or recovered drafts exist. They remain visible
  as pending source changes; explicit **Reboot** applies them. The original window
  and its machine/drafts remain untouched. This is cold startup, not in-place
  full-media replacement or Hot Resume. The build URL contains no credential.
  Artifact-only historical receipts remain inspectable, but do not authorize
  an authoring Studio; create a new project build before opening one.
- External agents use the same server's MCP tools: `studio_build_targets`,
  `studio_build_cart`, `studio_list_builds`, `studio_read_build`,
  `studio_cancel_build`, `studio_read_artifact`. They need neither a browser tool
  context nor a Studio Codex login. A completed build is **available**, not installed.
- Embedded Studio Codex receives these same definitions as dynamic tools. The
  Node adapter dispatches them directly to the same jobs owner; they never travel
  through a browser runtime context. Closing a chat does not cancel admitted work.
- Standalone Studio declares no server/build capability. Local source editing,
  Terminal and the IDE remain independent; they do not probe for missing services.

The create/build/open separation follows VS Code's
[workspace creation and entry lifecycle](https://github.com/microsoft/vscode/blob/main/src/vs/workbench/services/workspaces/browser/abstractWorkspaceEditingService.ts)
and MAME's explicit
[image load/reset boundary](https://github.com/mamedev/mame/blob/master/src/emu/diimage.cpp),
not an automatic reset whenever a producer publishes new bytes.

## Saved-input publication

`hosts/node/workspace/files.mjs` owns complete-file publication for both the
workspace HTTP API and `DiskWorkspaceRecordProvider`. Save writes source bytes,
timestamp and existing permission bits to a staged inode on the destination
filesystem before replacing the destination. Exclusive creation publishes with
a no-clobber hard link. Existing write permissions still apply; staging under
`.bmsx/saves` is excluded from ROM inputs and source discovery.

A concurrent build therefore reads the previous complete file or the newly
published complete file, not a truncated or partially written Save. An already
opened descriptor retains its original bytes. A failure before publication
removes the staging file without replacing the previous source. Exclusive
publication subsequently removes its staging alias; a failure of that cleanup
does not undo publication.

This is a per-file guarantee, not a simultaneous snapshot of independently
edited files, automatic Save-before-Build, or a power-loss durability guarantee.
The existing build input capture and immutable artifact publication remain
separate owners. The implementation follows VS Code's
[atomic disk-write boundary](https://github.com/microsoft/vscode/blob/main/src/vs/platform/files/node/diskFileSystemProvider.ts),
without its non-atomic compatibility fallback. The publication regressions pause
actual filesystem writes/timestamp updates while the real ROM input collector
reads, and cover exclusive creation, write failure, permissions and both callers.

## Build output

The producer reports typed phases, item/detail updates and diagnostics through
`scripts/lib/build_reporter.ts`. These are observations, not build-plan or job
state transitions. The CLI and Studio worker consume the same events:

- The CLI uses one width-bounded status line on an interactive terminal. Phase
  numbers denote the current step, and asset/atlas counts come from the actual
  resource lists; there is no estimated overall percentage or synthetic delay.
- Redirected output, CI and `TERM=dumb` print one line per phase. `-v`/`--verbose`
  explicitly includes individual assets and writer details, without overwriting
  lines. Warnings and errors always remain visible; failures retain the complete
  phase/item context even when the live line was shortened.
- `scripts/lib/cli_terminal.ts` owns terminal line replacement and diagnostic
  writes. `task_progress.ts` coalesces live detail updates at 50 ms; it does not
  sleep between build operations or delay compilation for an animation.
- The worker still sends progress over IPC and diagnostics to the job log.
  Studio's job/version/cancellation/publication contracts are unchanged; it
  neither parses terminal text nor receives terminal control sequences.

This separation follows Ninja's
[status reporter](https://github.com/ninja-build/ninja/blob/master/src/status_printer.cc)
and [line printer](https://github.com/ninja-build/ninja/blob/master/src/line_printer.cc),
without replacing the ROM build pipeline with Ninja or reviving its former
CLI-only task list.

## Owners

`build_inputs.ts` captures file bytes, membership, metadata and model dependencies.
`build.ts` resolves/captures both system and cart inputs before compilation;
`compile.ts` consumes that snapshot and is loaded only for actual compilation.
The producer takes an explicit system/cart domain. Cart names are labels, never
hidden mode switches: a cartridge named `system` remains a cartridge. CLI modes
and server jobs construct complete typed build options at their respective boundary.
The cart key binds its effective recipe, source inputs and the **actual selected
system output digests**, including the BIOS import library. It never reads a
mutable `dist` sidecar. Diagnostics use the captured source, not a later disk edit.

`artifacts.ts` owns `.bmsx/builds/{staging,artifacts,actions}`. An entire media bundle
is staged privately and committed by a directory rename. The artifact ID covers
recipes, input identities and output digests. Action indexes contain references,
not another copy of the build. An immutable local result is consumed directly;
mutable exports are checked separately so a no-op does not rewrite them. Ordinary
exports remain separate file replacements, **not** the publication catalog.

`hosts/node/builds/ledger.ts` owns durable request receipts in `jobs.sqlite`.
SQLite exclusive locking keeps one server owner per store, including between
commits; a killed process releases the OS lock. No stale PID-file guessing or
manual lock-directory deletion. This uses Node's built-in SQLite API (Node 22.23
was exercised; that Node release prints its experimental-API warning). There is
no new npm dependency or version pin. [VS Code's SQLite storage owner](https://github.com/microsoft/vscode/blob/main/src/vs/base/parts/storage/node/storage.ts)
is the reference for committed storage, and SQLite documents the precise
[exclusive locking semantics](https://www.sqlite.org/pragma.html#pragma_locking_mode).

`StudioBuildJobs` owns admission, the bounded queue and one worker. Large source
buffers and CPU work stay in the worker. A caller supplies a UUID before admission;
that ID plus the same request yields the same receipt. A different request with
that ID is rejected. Equality compares target, debug and optimization values,
independently of JSON property order, for pending admissions and retained receipts.
The server commits admission **before** acknowledging it.
A lost response is reconciled by that ID, not by creating another build.

`StoredBuildRequests` commits each unacknowledged browser request under its own
storage key before sending it. Other windows observe per-key storage changes;
they never write an older whole-collection snapshot over another window's IDs.
Storage events read the current committed key, so a delayed event cannot resurrect
a receipt this window has already acknowledged. The previous array format is
migrated once. Storage failure prevents submission; there is no in-memory-only
substitute for the recovery record.

HTTP receipts and the observation stream update the same bounded browser job
view. The producer assigns each job observation a `(generation, sequence)` version.
The ledger advances the generation once per server lifetime under its existing
exclusive transaction. Coalesced progress advances only the in-memory sequence;
durable state transitions persist their version along with the receipt. Recovery
therefore supersedes even progress that was observed but never persisted. A late
HTTP response, stream change or snapshot cannot overwrite a newer job observation.
HTTP inspection also returns the newest known observation to its UI caller, not
the older response it just reconciled. Original ledger records receive their
initial version in a schema migration, never through read-time fallback values.

Workers write only private staging files and report structured progress/results;
they cannot publish. Disconnection from their process owner terminates them.
Cancelling waits for worker termination. Once the owner enters publication,
publication wins and cancellation returns its actual result. The ledger records
publication intent before commit. On restart, committed bundles become completed
jobs; other unfinished jobs become interrupted and are **not** restarted.

The server retains 50 recent observations in memory and at most eight waiting
requests. Logs are capped at 256 KiB and fetched only on demand. Progress is
coalesced; it is not an ever-growing event journal. Receipts/artifacts remain on
disk for explicit lookup and exact packaging. There is intentionally no automatic
artifact GC that could delete an ID retained by an external client. A disposable
workspace can use a separate `serve-dist --build-store <directory>`; do not remove
an active store. Cleaning `dist` never deletes published media or job receipts.

## Connection and cooperation

`StudioConfiguration.server` explicitly declares the channel and its independent
tool/build capabilities. `StudioServerConnection` owns one registration/recovery
loop. It observes one `StudioSessions` protocol regardless of active pane, build,
CLI daemon or account state. Server admission still belongs to `StudioHttpSession`.
Tool operations remain in `StudioToolRequests` and lose authority when that
registration retires. No Lua call, source write, prompt or build request is replayed.

The channel carries server incarnation, new window identity, an initial build
snapshot and ordered changes. Snapshot subscription has no initialization gap.
Backpressured build changes coalesce into a replacement snapshot; tool requests
are not coalesced or replayed. ROMs, images and logs do not enter the heartbeat
stream. A subscriber disappearing never stops an admitted job.

Liveness: one ping every 5 seconds, acknowledgement/silence deadlines of 15
seconds, a 10-second registration deadline. Recovery uses jittered 250 ms to
5-second delays with a 60-second retry window; a registration already in progress
can take up to its 10-second deadline. A completed heartbeat round trip resets
backoff and renews the budget on subsequent loss; registration alone does neither.
Permanent admission/format errors stop
recovery. Timing is measured on the local desktop/LAN setup below, **not certified
for phone background scheduling**. Visibility/online are wake hints, not evidence
of health. Freeze/cached navigation retires the registration and restoration opens
a fresh one without replacing editor models or drafts.

The persistent status icon distinguishes local, connecting/reconnecting, connected
and disconnected by shape/color. Click/tap it or run **Studio: Server Connection**
for details and contextual Retry. This reports workspace connectivity, not an
assistant's login. Recovered build snapshots update availability without installing
media, resetting a target, saving drafts or continuing gameplay.

Permanent admission/protocol failure remains stopped across visibility, online
and suspension/restoration hints; only explicit Retry clears it. A temporary
network outage may still recover on those hints. The build capability does not
depend on this observation channel: an explicit build or status read can succeed
while the stream is unavailable. Its actual HTTP receipt remains visible in
Build Jobs, while the connection indicator still reports disconnected. This is
not an automatic HTTP polling fallback or a replay of the build request.

### Focused production-code rereview

The additional review used [VS Code's per-key browser storage and cross-window
notifications](https://github.com/microsoft/vscode/blob/main/src/vs/workbench/services/storage/browser/storageService.ts)
and its [single reconnection loop and permanent-failure handling](https://github.com/microsoft/vscode/blob/main/src/vs/platform/remote/common/remoteAgentConnection.ts).
The [Web Storage specification](https://html.spec.whatwg.org/multipage/webstorage.html)
explicitly warns against assuming a lock across windows; replacing a shared JSON
array was not an adequate request store. BMSX uses atomic independent keys for
these small receipts, rather than adopting VS Code's entire database service or
its in-memory fallback policy.

[Bazel's disk cache](https://github.com/bazelbuild/bazel/blob/master/src/main/java/com/google/devtools/build/lib/remote/disk/DiskCacheClient.java)
was also reread for immutable content, separate action references and temporary-file
publication. The existing media producer still follows that ownership split.
Bazel additionally syncs files for machine-crash durability; BMSX's stated
process-crash publication guarantee below has **not** silently become a power-loss
guarantee as a result of this review.

The [AWS MQTT client](https://github.com/awslabs/aws-c-mqtt/blob/main/source/client.c)
also distinguishes a completed handshake from sufficiently stable recovery before
resetting reconnect backoff. BMSX uses its existing heartbeat round trip as that
evidence, not a new stability timer, MQTT session policy or command replay. The
previous immediate reset on registration let a repeatedly closing stream defeat
both backoff and the finite recovery budget.
