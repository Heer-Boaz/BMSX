# Studio program installation tools

This extends the source lifecycle with ordinary Lua program Reboot. Hot Resume
and non-Lua asset rebuild orchestration remain separate, open integration gates;
Reboot must not impersonate either of them.

Complete cartridge production and publication use the
[build-job owners](studio_build_jobs.md). Reboot installs an admitted artifact;
it is not another build route.

## Owner audit and production references

Before implementation, the live BootService, HotResumeService, runtime pipeline,
debugger execution, source snapshots, host-frame admission and isolated Scenario
Lab media build were inspected. Their boundaries are different:

- BootService captures retained program documents, reads workspace overrides,
  builds, installs and physically resets. It does not Save or run guest code.
- Hot Resume additionally owns relocation, supervisor return and physical init
  completion batches. Its deferred plans and suspended init roots require
  explicit workbench execution/control; routing it through Reboot or pretending
  admission is completion would be wrong.
- RuntimeDebuggerExecution and frame navigation already execute the authoring
  target behind an open IDE. Reboot need not close the chat or invent a runner.
- ScenarioRunService builds separate physical test targets. A test pass cannot
  prove which code is installed in the authoring target; installed-source reads
  and execution observations must establish that separately.
- The end-to-end test exposed two source-layer ownership defects. Derived ROM
  entries lost their payload domain after generic layout; the layer producer
  now assigns its domain before publishing its in-memory index. Forked builds
  also shared mutable layer containers with authoring; each fork now owns its
  bytes/index/header references while sharing immutable backing bytes. A later
  authoring install cannot retarget an already admitted test build. Neither fix
  adds a fallback in source discovery or test execution.
- The real WebGPU path also exposed an image-admission race: Terminal return
  had completed, but background history readback still held the task queue.
  RuntimeInspectionService now waits for that admitted readback before observing
  the stopped target and handing off to host GPU capture. Execution/replacement
  invalidates the wait; pending mutation or failure rejects it. No provider retry,
  heap inspection allocation or extra machine frame is used.

References studied before implementation:
[VS Code restart orchestration](https://github.com/microsoft/vscode/blob/main/src/vs/workbench/contrib/debug/browser/debugService.ts)
separates preparation from restarting the debug session, while its
[debug task runner](https://github.com/microsoft/vscode/blob/main/src/vs/workbench/contrib/debug/browser/debugTaskRunner.ts)
does not interpret cancelled preparation as successful launch. MAME's
[reset scheduler and notifier](https://github.com/mamedev/mame/blob/mame0280/src/emu/machine.cpp#L895-L920)
separate the reset request from actual physical reset. BMSX retains its own
exclusive queue and source/runtime representations, not their compatibility or
fallback policies.
MAME's [snapshot ownership and pixel lock](https://github.com/mamedev/mame/blob/mame0280/src/emu/video.cpp#L1027-L1060)
were also reviewed: BMSX keeps its existing retained-frame readback and task
admission, rather than moving image production into the assistant or borrowing
MAME's substitute-render path.

## Contract

`studio_reboot_runtime(target)` calls the same BootService as ordinary Reboot.
It captures **current** retained writable Lua program models at admission, not
old chat text, proposed edits or a previously read source receipt. It reads
remaining source overrides through ordinary workspace preparation. Captured
document domain/path/version and the accepted operation ID are returned with the
actual terminal result. Later typing remains dirty and does not enter this
operation's captured documents. Source-only test modules are not program images.

The tool is destructive to current gameplay and history, as ordinary Reboot is.
It does not approve edits, Save, rebuild YAML assets, hide the editor, change
requested pause or silently Continue. `reset` means physical reset only, not
successful guest initialization. Existing debugger-source reads, execution,
Terminal, images and Scenario Lab tools supply subsequent evidence.

BootService accepts an optional cancellation signal for any caller. Pre-aborted
requests do not supersede existing work. Cancellation before installation
retires queued/asynchronous preparation; the existing queue still drains its
admitted IO. Installation/reset are synchronous physical writes: there is no
rollback after them. Cancellation listeners detach on terminal completion and
cannot cancel a later request. The conversation's prompt/request lifetime binds
this signal, so Stop prevents a pending Reboot rather than only hiding its reply.

`studio_runtime_status` includes the same owner's latest Boot operation, also
for ordinary manual commands. This is historical acknowledgement, not a claim
that later gameplay, source edits or external state still match it. External
machine replacement retains the existing owner's retirement behavior.

## Representation and performance

| Representation | TypeScript owner | C++ | Changes |
| --- | --- | --- | --- |
| Captured program source | LuaTextModelSourceSnapshot | no native IDE working copies | unchanged |
| Accepted Reboot and result | BootService | no native IDE BootService | request ID and cancellation lifetime |
| Compiled/installable media | existing Lua pipeline | existing native runtime media | unchanged |
| Derived tooling asset entries | buildBlua32Tail / RomSourceLayer | no native tooling layer; packed ABI unchanged | producer publishes the owning payload domain |
| Forked build input | forkRuntimeSourceState | no native IDE source build | private layer containers, shared immutable bytes/index |
| Stopped image observation | RuntimeInspectionService / GameImageCapture | native synchronous capture unchanged | await existing history work, invalidate on execution/replacement |
| CPU/registers/guest globals | physical Runtime | physical native Runtime | unchanged |
| Reset/step/Terminal execution | existing owners | existing mirrored machine/BIOS paths | unchanged |

No mirrored-runtime edit, per-instruction hook, host-frame callback, per-frame
renderer allocation or polling is added. IDs/listeners are per accepted Reboot; document
and error formatting is performed only for explicit tool results/status reads.
The assistant does not retain a second program, build queue or reset owner.
