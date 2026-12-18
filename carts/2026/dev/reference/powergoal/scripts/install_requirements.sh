#!/usr/bin/env bash
# Bootstrap Python, then use the pinned, inspectable project installer.
set -euo pipefail
script_directory="$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
may_install=1
bootstrap_only=0
plan=0
for argument in "$@"; do
  case "$argument" in
    --plan|--check|--offline|--no-system-packages) may_install=0 ;;
  esac
  [[ "$argument" == --bootstrap-only ]] && bootstrap_only=1
  [[ "$argument" == --plan ]] && plan=1
done
if ! command -v python3 >/dev/null 2>&1 || ! python3 -c 'import sys,lzma,ssl,venv; raise SystemExit(sys.version_info < (3,10))' >/dev/null 2>&1; then
  if [[ "$may_install" != 1 ]]; then
    printf '%s\n' 'Python 3.10+ with venv, ssl and lzma is required. No OS installation is allowed by the selected flags.' >&2
    exit 1
  fi
  if ! command -v apt-get >/dev/null 2>&1; then
    printf '%s\n' 'Install Python 3.10+ with venv using your OS package manager, then rerun this script.' >&2
    exit 1
  fi
  privilege=()
  if [[ "$(id -u)" != 0 ]]; then
    command -v sudo >/dev/null 2>&1 || { printf '%s\n' 'Installing Python requires root or sudo.' >&2; exit 1; }
    privilege=(sudo)
  fi
  "${privilege[@]}" apt-get update
  "${privilege[@]}" apt-get install -y --no-install-recommends python3 python3-venv ca-certificates
fi
if [[ "$bootstrap_only" == 1 ]]; then
  needed=()
  command -v cc >/dev/null 2>&1 || needed+=(build-essential)
  command -v make >/dev/null 2>&1 || needed+=(make)
  command -v dpkg-deb >/dev/null 2>&1 || needed+=(dpkg)
  python3 -m ensurepip --version >/dev/null 2>&1 || needed+=(python3-venv)
  if [[ "${#needed[@]}" -gt 0 ]]; then
    if [[ "$plan" == 1 ]]; then
      printf 'Missing base packages:'; printf ' %s' "${needed[@]}"; printf '\n'
      exit 0
    fi
    [[ "$may_install" == 1 ]] || { printf 'Missing base packages: %s\n' "${needed[*]}" >&2; exit 1; }
    command -v apt-get >/dev/null 2>&1 || { printf '%s\n' 'Install the listed base tools with your OS package manager.' >&2; exit 1; }
    privilege=()
    if [[ "$(id -u)" != 0 ]]; then
      command -v sudo >/dev/null 2>&1 || { printf '%s\n' 'Installing base packages requires root or sudo.' >&2; exit 1; }
      privilege=(sudo)
    fi
    "${privilege[@]}" apt-get update
    "${privilege[@]}" apt-get install -y --no-install-recommends ca-certificates "${needed[@]}"
  fi
  python3 -c 'import sys,lzma,ssl,venv; assert sys.version_info >= (3,10); print("Base Python ready: "+sys.version.split()[0])'
  printf '%s\n' 'Base tools ready. The compact archive can now be restored; install the full analysis environment from the restored project.'
  exit 0
fi
exec python3 "$script_directory/install_requirements.py" "$@"
