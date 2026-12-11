# Test contracts

Tests protect the behaviour listed here and nothing else. The list states what
the product must do today. It does not protect earlier behaviour: when a
contract changes, its tests change with it, and no test keeps an old cart or
an old result working.

A test checks what a cart, a program author or a Studio user can observe. It
does not check how the product produces that result.

## Machine

Form: test carts. Every cart runs on the TypeScript and the C++ machine and
must give the same outcome on both: values, faults, picture and the order of
events that a cart can observe.

1. Language: every construct does what the language manual says.
2. CPU: instructions and interrupts; a fault is raised synchronously, in the
   instruction that causes it.
3. Memory, as far as a cart can see it: allocation works, live objects stay
   alive, and exhausted memory gives a fault.
4. BIOS library.
5. Devices.
6. Cart contract: boot, and the reset validation with its fault codes.
7. Determinism: the same start state and the same input give the same result.

## Compiler and language help

Form: one corpus of programs with their expected outcome.

8. A valid program gives the same result at every optimisation level.
9. An invalid program gives the right error at the right place. Diagnostics,
   completion and go-to-definition in the Studio give the right answer for the
   same corpus. Language help may use its own analysis; only its answer is
   checked.
10. A built cart boots on the BIOS it was linked against.

## Cartlib

Form: cases in test carts.

11. The public contract of each part, not every variant of its implementation.

## Studio

Form: a small number of flows in the Node host.

12. No lost work: save, undo, and the workspace after a restart. Opening a
    document, saving it unchanged and opening it again keeps its meaning; the
    bytes may differ. A visual editor shows what the source says, and writes
    valid source that gives the intended result.
13. Edit, build, restart: the new code runs. One flow.
14. Debugger: a few representative cases of breakpoint, step, stack and locals.
15. Commands and navigation: the functional result, with a small set of cases.
16. Assistant tools: each tool contract, called directly on a running machine.
    No conversations.

## Hosts

17. Three smoke tests: input reaches the machine, the libretro core runs a
    cart, the browser host shows a picture.

## Not protected

- Earlier behaviour and existing carts.
- Focus, hover, menus, layout and wording.
- Internal caches, internal ordering and placement in memory.
- Cycle prices. Timing is protected only as the order a cart can observe.
- The protocol of an agent CLI.
- Save state, while it is frozen.

## Budget

The fast suite should finish within a few seconds. Its ceiling is 20 s of
summed run time, measured on the bundled suites. Run time alone is no reason to
remove a contract test: report what exceeds the budget and why it must stay.
