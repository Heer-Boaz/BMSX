#!/usr/bin/env bash
# Build a self-contained SNES Mini measurement set from this checkout.
set -euo pipefail
usage() {
	cat <<'HELP'
Usage: build_set.sh --out DIR [--sysroot DIR] GAME[=TIMELINE]...

Build the Release core and host for the SNES Mini, the BIOS and the
named carts from this checkout, and gather them in DIR as
paced_runs.sh expects:
  DIR/libretro_bmsx.so, DIR/bmsx_libretro_host, DIR/system/bmsx-bios.rom,
  DIR/GAME.rom and, given TIMELINE, DIR/GAME.json.

The SDK sysroot and the builder image come from scripts/snesmini/build.sh.
A worktree has no sysroot of its own: pass the main checkout's
.snesmini/sdk-sysroot with --sysroot. It is mounted read-only. The build
and ccache directories are this checkout's .snesmini/build and
.snesmini/ccache. Carts with untracked generated assets (2026) need
those copied into this checkout first.
HELP
}
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
OUT= SYSROOT="$ROOT_DIR/.snesmini/sdk-sysroot"
while [ "$#" -gt 0 ]; do
	case $1 in
		-h|--help) usage; exit 0 ;;
		--out) OUT=$2; shift 2 ;;
		--sysroot) SYSROOT=$(cd "$2" && pwd); shift 2 ;;
		*) break ;;
	esac
done
if [ -z "$OUT" ] || [ "$#" -eq 0 ]; then usage >&2; exit 2; fi
IMAGE="bmsx-snesmini-builder:$(python3 "$ROOT_DIR/scripts/snesmini/sdk_recipe_id.py" "$ROOT_DIR")"
IMAGE_ID="$(docker image inspect "$IMAGE" --format '{{.Id}}')"
[ -d "$SYSROOT/usr" ] || { echo "no SDK sysroot at $SYSROOT (run scripts/snesmini/build.sh --sysroot-only)" >&2; exit 1; }

# Create the writable directories as this user: docker would create them as root.
mkdir -p "$ROOT_DIR/.snesmini/build" "$ROOT_DIR/.snesmini/ccache" "$OUT/system"
for target in libretro-snesmini-build-inner libretro-host-snesmini-build-inner; do
	docker run --rm --user "$(id -u):$(id -g)" --network=none \
		--env HOME=/tmp --env CCACHE_DIR=/src/.snesmini/ccache --env SNESMINI_BUILD_TYPE=Release \
		--env BMSX_SNESMINI_BUILDER_IMAGE_ID="$IMAGE_ID" \
		--volume "$ROOT_DIR:/src:ro" --tmpfs /src/.snesmini:rw,noexec,nosuid,nodev,size=64k \
		--volume "$SYSROOT:/src/.snesmini/sdk-sysroot:ro" \
		--volume "$ROOT_DIR/.snesmini/build:/src/.snesmini/build" \
		--volume "$ROOT_DIR/.snesmini/ccache:/src/.snesmini/ccache" \
		--tmpfs /usr/arm-linux-gnueabihf/include:rw,noexec,nosuid,nodev,size=64k \
		--tmpfs /usr/arm-linux-gnueabihf/lib:rw,noexec,nosuid,nodev,size=64k \
		--tmpfs /usr/local/include:rw,noexec,nosuid,nodev,size=64k \
		--workdir /src "$IMAGE_ID" make "$target" > "$OUT/$target.log" 2>&1 \
		|| { tail -20 "$OUT/$target.log" >&2; exit 1; }
done
cp "$ROOT_DIR/.snesmini/build/core/libretro_bmsx.so" "$ROOT_DIR/.snesmini/build/host/bmsx_libretro_host" "$OUT/"

cd "$ROOT_DIR"
npm run build:bios -- --force --output-dir "$OUT/bios" > "$OUT/bios.log" 2>&1 || { tail -20 "$OUT/bios.log" >&2; exit 1; }
cp "$OUT/bios/system/bmsx-bios.rom" "$OUT/system/"
rm -rf "${OUT:?}/bios"
for spec in "$@"; do
	game=${spec%%=*}
	npm run build:cart -- "$game" --force --output-dir "$OUT" > "$OUT/$game.build.log" 2>&1 \
		|| { tail -20 "$OUT/$game.build.log" >&2; exit 1; }
	[ "$spec" = "$game" ] || cp "${spec#*=}" "$OUT/$game.json"
done
ls -l "$OUT" "$OUT/system"
