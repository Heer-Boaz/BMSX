"""Record the exact local C build inputs used by an original-code validator.

Hashes are taken before compilation and checked again after the full suite.
They are never attached to an older receipt without executing its tests.
"""
import hashlib
from pathlib import Path
import shlex
import subprocess


def source_snapshot(root, c_sources, validator, additional=()):
    root = Path(root).resolve()
    sources = [Path(p).resolve() for p in c_sources]
    # -MM asks the same C compiler for project headers actually included by
    # these translation units, excluding system/toolchain header internals.
    result = subprocess.run(['cc', '-MM', *map(str, sources)], check=True,
                            capture_output=True, text=True, cwd=root)
    dependencies = set(sources)
    for line in result.stdout.replace('\\\n', ' ').splitlines():
        target, separator, inputs = line.partition(':')
        if not separator:
            raise ValueError('Malformed compiler dependency record: ' + line)
        for name in shlex.split(inputs):
            dependencies.add((root / name).resolve())
    dependencies.update([Path(validator).resolve(), Path(__file__).resolve(),
                         *(Path(p).resolve() for p in additional)])
    return {str(p.relative_to(root)): hashlib.sha256(p.read_bytes()).hexdigest()
            for p in sorted(dependencies)}


def verify_source_snapshot(root, snapshot):
    root = Path(root).resolve()
    changed = [name for name, digest in snapshot.items()
               if hashlib.sha256((root / name).read_bytes()).hexdigest() != digest]
    if changed:
        raise AssertionError('Validation sources changed during this run: ' + ', '.join(changed))
    return snapshot
