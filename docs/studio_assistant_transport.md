# Studio assistant connection: a local lease, not an RPC proxy

The browser and Node transport are composed with the
[workspace conversation and account controls](studio_assistant_contribution.md)
in the existing development server. Ordinary `npm run serve`, direct
`node scripts/serve-dist.mjs` and the LAN/WSL launcher expose the same endpoints.
There is no separate assistant command or flag. The entry loads its existing
TypeScript dependency itself; no extra Node loader argument is required.
Starting the server opens no account profile, checks no Codex executable and
sends no model request. Explicit chat/history/account use owns coalesced process admission; no Connect toolbar is needed.

## Owners and authority

- `StudioHttpSession` owns one coalesced same-origin server admission and keeps its
  capability in memory. Files and assistant transport can share that instance.
  A late rejection cannot expire a newer admission. The existing file provider
  retains its single retry after an explicit pre-operation 401; assistant
  commands never inherit that retry policy.
- `scripts/serve-dist.mjs` authorizes Host, origin, Fetch Metadata and capability
  with the existing platform owner **before** invoking `CodexHttpApi`. There is
  no CORS, URL token, alternate unauthenticated listener or public Codex stdio.
  Its shutdown joins both the process and accepted HTTP IO, rather than
  killing an in-flight source-save socket.
- `CodexHttpApi` owns one process/stream lease. The platform chooses the private
  profile under `$XDG_STATE_HOME/bmsx/studio-codex` (or the normal per-user local
  state directory), and fixes the source/diagnostic/review and test-evidence tools. No browser-supplied cwd,
  provider, executable, configuration, permissions or method name is forwarded.
- `AssistantHttpConnection` owns the browser lease's AbortSignal. Workspace/view
  composition must bind its lifetime before connecting. Closing it retires
  local tool/review rights immediately; its `closed` promise joins local stream
  consumption, not remote process exit. The server independently joins actual
  exit and releases the private process lease before admitting a replacement.
- `hosts/common/assistant_protocol.ts` describes Studio operations/events.
  `json_lines.ts` owns incremental UTF-8/JSON framing: fragments are joined once
  per message, including split Unicode; corrupt/truncated frames end the stream,
  never skip or repair an event. No per-frame/game/runtime polling is involved.

## Wire and lifetime

`POST /__bmsx__/assistant/connect` returns an NDJSON event stream. The first event
contains a new opaque connection lease and account availability, never tokens.
A competing live connection gets 409. An explicitly requested replacement may
wait for an already retired process to drain; it cannot take over a live lease.

Account quota belongs to `CodexSession`, not the HTTP connection. Its first
account observation or native `account/updated` transition initializes quota;
subsequent account reads do not create another quota request. After publishing
`connected`, HTTP publishes the session's retained usage snapshot, followed by
ordinary live updates. This preserves observations received during startup
without fetching them again merely because the browser stream became ready.
The installed app-server can announce saved-account routing during startup, as
documented in its [account lifecycle](https://github.com/openai/codex/blob/main/codex-rs/app-server/README.md#selected-workspace-routing).
An isolated real-process trace reproduced two Studio quota RPCs on reconnect;
the corrected owner issues one, and the browser still receives the weekly value.

`POST /__bmsx__/assistant/command` additionally requires that lease in
`X-BMSX-Assistant-Lease`. Fixed operations are start, steer, queue, queue-update,
queue-delete, queue-continue, history, open, older, new, interrupt, tool-result,
login-start, login-cancel and sign-out; no arbitrary provider method is accepted. Login IDs remain process-owned; the browser receives only a
one-time code and a public account snapshot, never credentials or arbitrary URLs.
Each tool request receives a new one-shot reply identity, not the external
provider's RPC/call ID. Interrupt/disconnect removes pending reply rights; a late,
duplicate, foreign-connection or retargeted reply is rejected.

Start carries the user's prompt plus typed review observations captured by the
workbench. The process owner converts those observations to a separate text input
item beside the unchanged prompt, with explicit historical-outcome versus current
source/Save semantics. These are not injected provider methods or edit rights.
Review actions never send start; only an explicit prompt can submit observations.
Acknowledgement means prompt admission, not proof that the model used that context.

There is no transport reconnect/replay queue. The native user-message queue is
durable Codex state, not a transport retry mechanism (see [lifecycle](studio_assistant_conversations.md)). Even a 401 does not automatically renew and
repeat an assistant command. A lost response **or interrupted response body**
may follow an accepted prompt; the client retires its lease rather than guessing
whether it was accepted. Known operation rejection can leave the connection live.

Tool waits do not block stdio dispatch. HTTP event backpressure pauses the owned
process's stdout and `drain` resumes it, following Node's stream pipe contract.
A large image is a valid frame, not an overflow that revokes the connection.
Closing resumes stdout before interrupt/EOF so a vanished consumer cannot prevent
queue suspension or process shutdown. Events are neither dropped nor replayed.
This follows [Node's pipe backpressure](https://github.com/nodejs/node/blob/main/lib/internal/streams/legacy.js),
not a larger arbitrary message-size budget or a secondary event queue.
Source proposals remain governed by the [source-tool context](studio_source_tools.md)
and ordinary workspace review, not by transport IDs.
