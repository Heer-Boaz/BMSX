# Runtime measurement probes

These sources exercise the currently installed compiler/runtime. They include
Table, record, array and Buffer kernels, a world workload, production gameplay
oracles and cycle/allocation observers. Some ordinary tests import these sources.

The active project work and its validation scope are defined in
[the recovery plan](../../../plans/blua32-recovery-plan.md).
These probes do not define additional product features or acceptance phases.

Run a needed probe through the repository's existing bounded npm routes. Drivers
accept explicit output paths/directories; inspect the selected driver's arguments
and match it to the runtime being tested. Keep source identity, actual completed
work and the observer's cost definitions with any result. Do not treat results
from different workloads or cost models as a direct performance comparison.
