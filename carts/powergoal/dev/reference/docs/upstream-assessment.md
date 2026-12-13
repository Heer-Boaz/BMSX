# Upstream assessment

Checked 2026-12-04 against
[`DanimanX/Taitof3Decomp` commit `d46cabe3b7dd9f2506da202ec6dfcdaf67554827`](https://github.com/DanimanX/Taitof3Decomp/tree/d46cabe3b7dd9f2506da202ec6dfcdaf67554827).

The repository is real and contains F3 reverse-engineering work, C translations,
capture tooling and differential tests. Its published game sections cover Darius
Gaiden, Elevator Action Returns and Bubble Bobble II. No Power Goal or Hat Trick
Hero '95 game implementation was found in the complete file tree. This pilot
therefore starts from the original Power Goal ROM and MAME's hardware model.

## Interpreting the progress figures

The [README](https://github.com/DanimanX/Taitof3Decomp/blob/d46cabe3b7dd9f2506da202ec6dfcdaf67554827/README.md)
reports 100% for Darius Gaiden and Elevator Action Returns. The denominator is
code in the identified Ghidra functions. For Darius Gaiden, that is 325,124 bytes
out of 403,578 bytes that have been disassembled. The percentage is not a proof
that every instruction, path, data structure or game behavior has been recovered.

The [coverage script](https://github.com/DanimanX/Taitof3Decomp/blob/d46cabe3b7dd9f2506da202ec6dfcdaf67554827/scripts/coverage.py)
uses annotated entry addresses to recognize translations. Its verification set
includes differential-capture cases, routines reached by compiled test coverage,
and special checks for one-instruction functions.

The [differential runner](https://github.com/DanimanX/Taitof3Decomp/blob/d46cabe3b7dd9f2506da202ec6dfcdaf67554827/tests/test_fn.c)
compares selected registers and memory observations, excludes a stack scratch
window, and can report missing capture files as skipped. Such tests are useful
evidence for the cases they exercise. They are not exhaustive proofs over every
input. This pilot has not rerun or independently audited that project's suites.

## Reuse decision

GitHub's repository metadata reports no license, and the complete tree contains
no top-level LICENSE or COPYING file. The README's research notice does not
specify a source-code reuse license. No code from that project has been copied
into this pilot. Its broad workflow is a useful reference; this pilot's concrete
hardware definitions come from the attributed BSD-licensed MAME sources.

The practical next step is to recover and verify individual Power Goal routines
against Power Goal execution. Completion percentages from another F3 game do
not establish the status of this game's football logic.
