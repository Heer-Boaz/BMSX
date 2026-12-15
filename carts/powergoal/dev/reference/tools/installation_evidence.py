"""Verify the retained installation experiment against its actual tested inputs.

The installer and manifests remain current. Its native smoke used the M14
game sources, retained here verbatim; new game code is tested by the game
suites, without pretending a fresh full tool installation was repeated.
"""
from __future__ import annotations

import hashlib
import json


def verified_installation_sources(root, report):
    def checked(name, digest):
        path = root / name
        if not path.resolve().is_relative_to(root.resolve()):
            raise ValueError('Installation evidence path escapes project: ' + name)
        if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
            raise ValueError('Installation evidence changed: ' + name)

    if not report.get('passed'):
        raise ValueError('Retained installation experiment did not pass')
    sources = report.get('source_sha256', {})
    smoke = report.get('smoke_input_sha256', {})
    if not sources or not smoke:
        raise ValueError('Installation experiment has no source/smoke input hashes')
    inventory_name = 'reference/installation-m14/source-inventory.json'
    inventory = json.loads((root / inventory_name).read_text())
    if inventory['files'] != {**sources, **smoke}:
        raise ValueError('Preserved installation inputs differ from the original receipt')
    verified = {}
    for name, digest in sources.items():
        checked(name, digest)
        verified[name] = digest
    for name, digest in smoke.items():
        original = 'reference/installation-m14/tested-source/' + name
        checked(original, digest)
        verified[original] = digest
    verified[inventory_name] = hashlib.sha256((root / inventory_name).read_bytes()).hexdigest()
    return verified
