# Original goalkeeper positioning, catch and release

`logic/recovered_keeper.c` now translates a continuous ordinary goalkeeper
path: its original position target, original shot prediction and reaction
selection, movement toward the intercept, waiting for the ball, contact,
possession transfer, catch animation, held-ball state13, the original throw
or kick, recovery and return to normal state1. The shot planner preserves
all six observed result modes; movement
through ordinary low mode`0x40` and the reached alternate dive`0x1cc36` now
continues through its original recovery and dispatch. Remaining original
choices stop at an explicit ROM entry address.

M8 also implements the actually reached deflection helper`0x2162e`, its
caller-specific same/next-update recoil, original get-up sequence and state9
return toward normal dispatch. The exact contracts, assembly ranges,
9,172 new instruction comparisons and105-interval independent MAME capture
are documented in [keeper-deflect.md](keeper-deflect.md).

M9 continues the reached alternate dive`0x1cc36`, its own`0x213ce` contact,
caught/missed/deflected variants, held-ball get-up and carrying reposition
`0x1cace`. It preserves the exact original render order, including two
body/ball pairs plus a ground shadow during one get-up transition. The
31,479 instruction comparisons and239 independently captured MAME intervals
are documented in [keeper-reaction.md](keeper-reaction.md).

M10 adds the actually reached jumping deflection`0x1cfc6`, its private
`0x21514` angle/team/seed selection, original contact and the distinct
matchstate-dependent endings. The32,369 original-instruction comparisons
and79 natural MAME intervals are documented in [keeper-jump.md](keeper-jump.md).

M11 adds the reached non-mode2 lofted-ball approach`0x1e364`, its true
state13 caller, target/contact loop,29 catch-drawing intervals and the
original drawing-free RTS to held entry`0x1e60a`. State13 also describes
this pre-possession approach; the earlier packed0d01e60a deliberately
bypasses it. The21,942 original-instruction comparisons and two98-interval
natural MAME runs are documented in [keeper-approach.md](keeper-approach.md).

The implementation uses the supplied Power Goal2.5O program, whose first
1MiB SHA256 is
`3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d`.
It uses no replacement goalkeeping heuristic or host trigonometry.

## Source routines and translated behavior

| Original entry | Recovered behavior |
|---|---|
| `0x1be9a` | Actor continuation/state dispatch after the separate projection stage |
| `0x1bf5c`, `0x1bf86` | Normal-state initialization, original stat-table selection and animation reset |
| `0x1bfa8` | Normal keeper decisions, target following and transition to the shot reaction |
| `0x22a86` | Position target on the original radius512 arc around the goal mouth |
| `0x4dce`, `0x4ea8` | Older keeper direction/distance calculation and scratch-byte updates |
| `0x4ef4`, `0x23406` | Perpendicular intercept, direction check and goal-line extension fallback |
| `0x4f84` | Original integer prediction of ball height |
| `0x22eea` | Shot planner, including movement, waiting and jump-time fields |
| `0x2313a` | Original discrete adjustment for curved shots |
| `0x213aa` | Keeper contact guards, height and hitbox tests, team comparison |
| `0x1c370`, `0x1c3d4` | Reaction initialization and movement phase |
| `0x1c598`, `0x1c714`, `0x1c7ae` | Waiting and ordinary low ready/catch phase |
| `0x1c964`, `0x1ca34` | Catch initialization, held-ball positioning,20-tick continuation |
| `0x1fcda` | Original eight-direction hand offsets and asymmetric X clamp |
| `0x1cc36`, `0x1cce6`, `0x1cf1a` | Alternate dive guards, catch/deflect intervals and original recovery |
| `0x213ce`, `0x1fa2e`, `0x22b32` | Dive contact and33-step predicted-position eligibility |
| `0x1ceb0`, `0x1cace` | Held-ball get-up and original carrying reposition toward state13 |
| `0x5514` | Conditional match-state5 publication; scheduler wake remains an event |
| `0x1e364`, `0x1e384` | Non-mode2 state13 approach toward the original lofted-ball target and actual contact/claim |
| `0x1e520`, `0x1e5ac`, `0x1fa78` | Catch settlement, predecremented30-count and exact low-byte facing turn |
| `0x1e60a` | Held-state13 initialization and original holding-style choice |
| `0x1e760`, `0x1e7ea`, `0x1e93c`, `0x1e878` | Holding, optional ball bounce, input/timer decisions |
| `0x1e9e8`, `0x1ea2a` | Original throw preparation, release gate and follow-through |
| `0x1eb16`, `0x1eb5c` | Original kick preparation, falling ball, release gate and follow-through |
| `0x1f978`, `0x1f9cc` | Task/audio release callers around the exact ball-launch kernels |
| `0x1eab0`, `0x1ec00`, `0x1e18e` | Recovery counter and state12 return toward normal play |
| `0x22c1c`, `0x22de4`, `0x22e5a` | Lofted-ball prediction needed while the released ball remains in flight |

The preexisting exact movement routine`0x23448`, possession transfer`0x2b22a`
and player bounds`0x16f6e` are called through their existing native modules.
The keeper animation interpreter`0x228e2` and hand-ball overlay`0x22a2e` are
implemented separately in`recovered_keeper_animation.c`. Their original
sequence and queue evidence is documented in
[keeper-animation.md](keeper-animation.md).

The older geometry is deliberately separate from`recovered_geometry.c`:
that module represents the later513-entry angle lookup at`0x2bc3a`.
Keeper decisions here call the65-entry ratio lookup at`0x4e66` and write
the original quadrant/swap flags to`0x40fc94`. Even a zero vector retains
the older routine's angle64 result.

## Actor and private context

The two keeper actor records are`0x412dc8` and`0x4138c8`; the team records
are`0x4139c8` and`0x413a48`. Keeper initialization at`0x1be26` allocates
58 bytes on the original coroutine stack and places their address in A6.
This context is separate from the256-byte actor record. Its address depends
on the active coroutine slot and must be obtained from the capture registers.

For example, the right keeper uses A6=`0x40bf3c` in
`keeper-reaction-001`, but A6=`0x40c13c` in
`keeper-native-setup-001`. Assuming one fixed address for both captures
would read another coroutine's data.

| Location | Original role used here |
|---|---|
| Actor`+0x40` /`+0xfa` | Ordinary / alternate reaction movement speed |
| Actor`+0x58` /`+0x5a` | Animation frame index / countdown |
| Actor`+0x5e` | Movement/reaction facing angle |
| Actor`+0xde` | Continuation pointer; its high byte can request a state change |
| Actor`+0xe2` /`+0xe4` | Requested state / last dispatched state |
| Actor`+0xe6` /`+0xec` | Sequence pointer / directional graphic offset |
| Actor`+0xf0` | Most recently assigned shot direction |
| Actor`+0xf2` /`+0xf6` | Contact height threshold / hand-ball graphic sequence |
| Context`+0` /`+1` | Current / previous movement latch |
| Context`+3` | Shot-planner mode |
| Context`+0x12` | Current reaction-phase counter |
| Context`+0x16..0x1a` | Intercept X/Y and predicted ball height |
| Context`+0x1c..0x22` | Keeper travel distance, ball arrival time, movement time, waiting time |
| Context`+0x24` /`+0x26` | Jump timing / reaction movement speed |
| Context`+0x28` | Original saved coroutine stack address |
| Context`+0x33..0x38` | Original branch flags, retained without a guessed AI interpretation |

The shot-direction field has concrete write evidence: original ground kick
`0x2afb4` writes its angle to`0x412eb8` and`0x4139b8`. Those are exactly
the two keeper records plus`0xf0`; the existing native ground-kick function
already performs both writes. A host should not synthesize this field from
the keeper's goal side.

## Planner and complete low catch

The original target is computed from the ball, or from the current ball owner
while possession is set. Normal following uses hysteresis: a distance above
256 sets the moving latch, and a distance below32 clears it. Movement uses
the original angle table, speed and integer rounding. It is not a continuous
host interpolation toward the ball.

For a shot, the planner calculates the intersect point and ball arrival time,
compares it with the keeper's movement time, and evaluates the original
height tables. Modes`0x40` through`0x44` and rejection mode`0x48` are all
preserved and exercised in the differential tests. Curved-shot prediction
retains the original inclusive loop and direction change every fourth step.

The fully translated low path moves for the planned duration, waits for the
planned duration, and then enters the original ready/contact phase. Contact
uses the original three speed/possession-dependent rectangles and threshold
height544. An eligible opposing-team ball is passed to the existing
possession routine, including owner flags and possession history. The
same-team branches expose the original separate clearance calls instead.

Catch initialization chooses`0x21f24` or`0x21f2c` according to the original
LOD word and sets the hand-ball pointer to`0x226f0`. Every continuation
positions the ball from the original directional offset table at`0x1e72c`,
requests the hand-ball graphic before the keeper body graphic, and performs
the original small movement/effect request. After20 countdown ticks and the
completion tick, actor`+0xde` becomes`0x0d01e60a`. This is the original
request for state13 at entry`0x1e60a`. The subsequent native release route is
described below.

There is a relevant arithmetic detail in the original goal-extension helper:
zero horizontal ball velocity sets D2.w=`0xffff`, leaving the negative flag
set although D0.w is zero. The planner tests that flag and rejects this
fallback. The native implementation preserves that condition.

## Scheduler and renderer boundaries

`powergoal_keeper_tick` handles one original yield interval after the outer
projection/facing-copy stage. It returns ordered call events rather than
running the complete original sprite allocator, sound producer or scheduler.

| Event | Original call | Meaning of the returned data |
|---|---|---|
| Sound | `0x1886` | Exact requested sound command |
| Task stop | `0x9e4` | Original task ID, including ball task`0x1f` at a catch |
| Match wake | `0x0aee` | Original task ID`0x21` after successful match-state publication |
| Effect | `0x52be` | Effect kind and original world X/Y/Z arguments |
| Render | `0x31a0` | Graphic ID, render word, projected X/Y, draw word and sort word |
| Task resume | `0x0a36` | Original task ID, including ball task`0x1f` during bounce and release |
| Sound stop | `0x1a4e` | Exact requested sound ID, including`0xa8` at release |
| Task create | `0x0a8a` | Task ID and entry pointer; controller aiming UI requests task7 at`0x1091a` |
| Ground shadow | `0x3220` | Separate graphic`0x3d5`, render word0, world X/Y before movement and ground height0 |

The original task table at`0x0cfe + 0x1f*4` points to`0x2a40c`, the ball
coroutine. The catch path calls`0x9e4` with ID`0x1f`; that routine increments
the matching task's status byte. An initial active status`0xff01` becomes
`0x0001`; the usual yielded status`0xffff` becomes`0x00ff`.
The scheduler at`0x942/0x944` skips a nonnegative status. Consequently the
native host can pause the entire ball coroutine, including its relations
update, in direct response to the returned task-stop event. It need not
invent a generic rule to skip physics whenever a keeper owns the ball.
The independent scheduler-boundary checks are maintained with the contact
work described in[contact.md](contact.md).

`powergoal_keeper_continue` also accepts an explicit original entry address
for replaying an inner capture. This distinction matters: an instruction
breakpoint can catch a fall-through label before actor`+0xde` has been
updated. `keeper-catch-001` stops at`0x1ca34` while the actor still contains
the older`0x1c3d4` continuation; replaying the old pointer would repeat a
different portion of the action. Likewise the normal setup capture stops
at`0x1bfa8` after falling through initialization, while its pointer still
reads`0x1bf86`.

## Validation

Run the reproducible validator from the project directory:

```sh
PYTHONPATH=../powergoal-deps python3 scripts/validate_keeper.py
```

The current receipt is`build/pwrgoal/keeper/validation.json`. It records
**4,679 original MC68020 comparison cases**, **66,204 observed memory writes**,
**1,029 ordered external-call events**, and zero unexpected writes. Each
case compares the entire128KiB Work RAM image except a bounded256-byte
synthetic call-stack area and return slot. Geometry also compares D0.w/D1.w;
contact compares the result and exposed ball-launch arguments. Every
completed original call must return with the expected stack pointer.

Coverage includes signed-coordinate extremes, original rectangle edges,
height/speed and possession guards, all256 angle bytes with height and
curve variants, all planner modes,600 continuation branch cases, and a
45-tick continuous shot/catch example. Only the five listed external call
entries are patched to return while recording their arguments. The
instructions inside recovered routines remain original. Unrecovered
branches stop before executing their original entry.

Four independent MAME captures also run the untouched original code:

| Capture | Comparison with native C |
|---|---|
| `keeper-normal-002` | Complete128KiB RAM outside the bounded original call stack |
| `keeper-reaction-001` | Complete128KiB RAM outside the bounded original call stack |
| `keeper-contact-001` | Complete128KiB RAM outside the bounded original call stack; this observed contact is a rejection |
| `keeper-catch-001` | All256 keeper bytes,58 context bytes,256 ball bytes and geometry scratch byte |

The catch capture invokes the real sprite/effect allocators, whose separate
queue/scheduler state is outside the final row's state comparison. Its two
new original sprite queue nodes are independently compared in
`build/pwrgoal/keeper-animations/queue-capture-validation.json`: overlay
graphic`0x2325`, render word0, followed by body graphic`0x1fab`, render word2.
That check compares all six render arguments and both allocation/list order.

### Continuous reproducible scenario

`build/pwrgoal/keeper/ground-shot-workram.bin` is the exact native scenario
input after the original ground-kick function has run. The validation receipt
contains its SHA256 and complete setup metadata. It is an explicit isolated
exercise assembled from original captured records, not an unmodified whole
match replay.

The opposing keeper actor/context come from`keeper-native-setup-001`, retaining
the captured ordinary speed20 and alternate speed24. The exercise places it
at(-6600,3900,0), with the ball at(-5200,4096,0). The original ground kick uses
angle128, speed60 and vertical velocity`0x00100000`. The random word is0.
Each free-ball step uses the existing native ball kernel, including gravity,
bounce and drag. Each subsequent keeper interval is independently compared
with the original instructions on that exact RAM input.

The keeper selects mode`0x40`, moves laterally to Y4080, and catches on tick24.
Its task-stop event pauses the original ball-task abstraction. Catch animation
continues until tick44, when state13 is requested. The keeper then owns the
ball at match state5, with ball speed0. No external action branch is needed
for this continuous example.

## Remaining explicit boundaries

This is a coherent ordinary save, not the complete keeper controller.
The following branches remain external and are returned by original address:
`0x1c7e6` (a separate jump rendering/height continuation),`0x1e006` (the
separate state10 body), and`0x1ec66` (the independent mode2 lofted action).
The reached non-mode2`0x1e364` continuation is implemented through its
original catch and held entry; see[keeper-approach.md](keeper-approach.md).
Jumping deflection`0x1cfc6`, alternate dive
`0x1cc36`, carrying continuation`0x1cace`, deflection`0x2162e` and the
incoming-ball planner`0x231ce` are implemented and have their own current
validation reports. The same-team contact callers still report their original
`0x2b0f0`/`0x2b01e` boundaries; the native throw/kick kernels themselves are
now implemented and used by the complete held-ball release path.
Other dispatch states preserve their original entries and stop explicitly.
Normal loose-ball chasing, full restart/match rules, the separately requested
controller aiming UI, complete camera projection and the full coroutine
scheduler still require their own work.

## Held ball, throw/kick and return to normal

The next milestone continues directly through the state13 request. It retains
the original random/input decisions and timers rather than choosing a fixed
release after a host delay.

On entry`0x1e60a`, matchstate5 is required or conditionally published through
the original`0x5514` rule. The keeper holds the ball with flag3 set, chooses
the forward angle from its original team bit, and initializes its counters.
For a team whose record byte`+0x16` is zero, the holding timer is
`60 + (word[0x408114] & 63)`. The low bits of that same word select the
original holding variants. The controller path initializes240 and requests
the original task7 aiming UI; activation is returned as an event, while that
UI task's renderer remains a separate boundary.

Two holding variants continuously run their body/ball animation tables.
The third variant alternates holding with the original ball bounce. It
resumes ball task`0x1f`, moves the held ball in front of the keeper, applies
the original per-step height/high-word velocity arithmetic, requests sound
`0x7e` at the bounce and pauses the ball task again when the ball is caught.
Consequently a task-resume event can occur **before** the final release.
The host responds to each pause/resume event in order.

When its timer or controller choice requests a release, the AI path calls
the original`0x30460` angle/distance selector in
`recovered_ball_launch.c`. That helper preserves its original random branch
and first/second teammate-pointer fallback. The keeper selects a throw for
signed distance at most`0x1300`, or a kick above that boundary. The original
throw and kick entry paths can redirect into each other after this decision.
The selected sequence and its actual frame counter determine release:

| Action | Release gate | Original ball caller | Sound request |
|---|---|---|---|
| Throw | Actor frame`+0x58 == 4`, once | `0x1f978` →`0x2b0f0` | `0x5b` |
| Kick | Actor frame`+0x58 == 6`, once | `0x1f9cc` →`0x2b01e` | `0x7c` |

Both callers set`0x41033b` to`0xff`, request stop for sound`0xa8`, resume
ball task`0x1f`, and invoke the exact distance-based launch routine. The
normal AI speed is48; its distance comes from context`+0x2c`. The controller
throw uses distance4096/speed48, and the controller kick distance6144/speed64.
The launch routines release ownership and calculate the original impulse,
velocity, destination and timer. The keeper caller then clears`0x41015d`
and matchstate`0x410090` at the actual release frame. It continues the
original body animation and movement after the ball is free.

The throw uses the height-corrected launch and preserves the original curve.
The kick clears the curve and uses its separate original arc calculation.
The release caller exposes an original divide-fault PC if an arbitrary input
would fault; it does not fabricate a viable launch. The bound gameplay flows
tested here do not fault.

After the sequence terminates, the keeper runs the recovery sequence and
original counter. Values0 through60 increment; the next interval with61
requests state12. State12 continues to interpret the released lofted ball,
using the newly recovered`0x22c1c` and its backwards curved-flight helpers,
and moves toward the original goal-position target. When the original ball
flag/timer conditions permit, it requests state1 and reenters the existing
normal initialization. No host reset is required.

### Release validation and independent capture evidence

```sh
PYTHONPATH=../powergoal-deps python3 scripts/validate_keeper_release.py
```

`build/pwrgoal/keeper/release-validation.json` records **4,464 additional
original MC68020 cases**, **79,744 memory writes**, **6,458 ordered call
events**, and zero unexpected writes. The earlier4,679-case suite remains
separate and also passes against the expanded module. These totals therefore
represent9,143 checks for keeper logic, without adding the animation,
ball-launch or scheduler modules' separate counts to this module.

The new checks compare the complete128KiB RAM outside the bounded256-byte
stack area and return slot, all eight event kinds in order, and return SP.
The lofted helper also compares its original D0.w/D1.w pair. Coverage
includes600 lofted prediction cases (all modes`0xff`,0,1,2 and`0x10`),
holding timers and input boundaries, animation release gates, recovery
counters, the release callers, and **3,112 consecutive keeper intervals**
across16 complete AI flows. Those flows cover both team directions, all four
low-bit holding choices, and both throw and kick.

The native ball kernel is interleaved whenever the original task events
permit it. Every keeper interval is checked against the original instructions
on that same RAM input. Throw scenarios release on zero-based ticks84–87
and return to normal on181–184; kick scenarios release on96–99 and return
on203–206. All16 finish with ball ownership released, matchstate0, the ball
task running and the keeper in its normal continuation`0x1bfa8`.

Three new MAME captures execute the untouched original code:

| Capture | Original interval |
|---|---|
| `keeper-held-001` | `0x1e60a` → outer return`0x1bed0` |
| `keeper-throw-001` | `0x1f978` → caller`0x1ea56` |
| `keeper-kick-001` | `0x1f9cc` → caller`0x1ebb0` |

All256 actor bytes,58 private-context bytes,256 ball bytes and the explicitly
listed match, aiming, target and keeper-shot globals match native C. The
original scheduler slots, audio queues and sprite allocator execute in MAME
and are outside this memory comparison; native code returns their exact
call events instead. The separate visible throw capture and its full frame
validation are documented in[keeper-animation.md](keeper-animation.md).

The matchstate5 dispatcher and the pause/resume semantics are independently
checked in`build/pwrgoal/match/validation.json`, described in
[match.md](match.md). Matchstate5 itself does not contain a hidden release
routine: the keeper publishes the release and restores matchstate0.

## M6: normal lofted-ball caller and interception planner

The 22-player kickoff host exposed a previously explicit boundary in the
normal keeper continuation: `0x1c130` called the recovered `0x22c1c` planner,
but its following decisions were not connected. The complete caller through
`0x1c1bc` now stores the planner's original D0/D1 pair, preserves the mode-FF
rejection, handles mode-10 interception, and chooses the original state 12/13
request from the signed speed product and unsigned distance comparison.

`powergoal_keeper_lofted_intercept_plan` reconstructs `0x231ce..0x2327a` and
the non-linear shared tail `0x23056..0x23138`. The caller in the return state
at `0x1e296..0x1e2ce` is connected as well. The shared tail receives different
values from its two callers: predicted height from the shot planner, but the
original timing deficit from `0x231ce`. Recomputing a height there would
change the original result.

[`validate_keeper_lofted.py`](../scripts/validate_keeper_lofted.py) adds
**3,100 unmodified original-instruction comparisons**: 1,600 interception
planner cases, 1,200 normal-caller cases and 300 return-caller cases. Every caller decision branch is
exercised. Complete 128 KiB RAM agrees outside 128 bounded call-stack bytes and
the synthetic return word; original write destinations, widths and return SP
are checked. The receipt is
[`lofted-caller-validation.json`](../build/pwrgoal/keeper/lofted-caller-validation.json).
The earlier 4,679 keeper cases and 4,464 release cases still pass.

These additions implement the missing planner/caller chain. The separately
chosen aerial, dive or special recovery states retain their existing explicit
boundaries; this is not a claim that every keeper reaction is complete.
