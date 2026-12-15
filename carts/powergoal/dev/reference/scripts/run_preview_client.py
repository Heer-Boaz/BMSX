#!/usr/bin/env python3
"""Run the actual preview server and Node client check in one process environment.

This also works in executors whose localhost endpoints are isolated between
separate commands. Requires Node and @napi-rs/canvas as described in handoff.md.
It neither installs dependencies nor changes the reconstructed game sources.
"""
from __future__ import annotations

import argparse
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import time
from urllib.error import URLError
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--node', default=shutil.which('node'))
    args = parser.parse_args()
    if not args.node:
        parser.error('Node is unavailable; install the dependencies in docs/handoff.md or pass --node')
    with socket.socket() as reservation:
        reservation.bind(('127.0.0.1', 0))
        port = reservation.getsockname()[1]
    base = f'http://127.0.0.1:{port}'
    log_path = ROOT / 'build/pwrgoal/native-preview/client-server.log'
    log_path.parent.mkdir(parents=True, exist_ok=True)
    with log_path.open('w') as log:
        server = subprocess.Popen([sys.executable, str(ROOT / 'scripts/play_pilot.py'),
                                   '--mode', 'keeper', '--port', str(port)],
                                  cwd=ROOT, stdout=log, stderr=subprocess.STDOUT)
        try:
            deadline = time.monotonic() + 30
            while True:
                if server.poll() is not None:
                    raise RuntimeError(f'Preview server exited; inspect {log_path}')
                try:
                    with urlopen(base + '/api/state', timeout=1) as response:
                        if response.status == 200:
                            break
                except (URLError, TimeoutError):
                    pass
                if time.monotonic() >= deadline:
                    raise RuntimeError(f'Preview server did not start; inspect {log_path}')
                time.sleep(0.1)
            subprocess.run([args.node, str(ROOT / 'scripts/validate_preview_client.cjs'), base],
                           cwd=ROOT, check=True)
        finally:
            server.terminate()
            try:
                server.wait(timeout=5)
            except subprocess.TimeoutExpired:
                server.kill()
                server.wait()


if __name__ == '__main__':
    main()
