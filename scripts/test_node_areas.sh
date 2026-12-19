#!/usr/bin/env bash
set -euo pipefail

readonly -a source_loader=(--import tsx --import ./tests/helpers/test_setup.ts)

case "${1-}" in
	selected)
		shift
		if [[ $# == 0 ]]; then
			echo 'Usage: npm test -- [node test options] <test files>; name a suite such as lua for all three areas.' >&2
			exit 2
		fi
		# Build workers inherit the loader config but operate in their workspace.
		TSX_TSCONFIG_PATH="$PWD/tsconfig.base.json" exec node "${source_loader[@]}" \
			--test --test-concurrency=1 "$@"
		;;
	all|headless)
		files=(tests/{machine,toolchain}/*.test.ts ide/tests/*.test.ts)
		if [[ $1 == headless ]]; then files+=(tests/rompacker/*.ts); fi
		;;
	rompacker) files=(tests/rompacker/*.ts) ;;
	cartlib-tools) files=(cartlib/tests/*.test.ts) ;;
	browser-platform) files=(tests/platform/browser_*.test.ts) ;;
	machine|toolchain) files=(tests/"$1"/*.test.ts) ;;
	studio) files=(ide/tests/*.test.ts) ;;
	*) echo 'Expected a Node test area: all, headless, machine, toolchain, studio, rompacker, cartlib-tools or browser-platform' >&2; exit 2 ;;
esac
if [[ $# != 1 ]]; then
	echo 'For selected files or test-name patterns, use npm test -- <node options> <test files>.' >&2
	exit 2
fi

readonly shards=8
mkdir -p .bmsx
# Keep Node's native dependencies in scope and compiled tests out of dist.
reports=$(mktemp -d "$PWD/.bmsx/test-node.XXXXXX")
readonly reports
pids=()
labels=()
trap 'rm -rf -- "$reports"' EXIT

interrupt() {
	trap '' INT TERM
	local pid
	for pid in $(jobs -pr); do kill -TERM "$pid" 2>/dev/null || :; done
	wait
	exit "$1"
}
trap 'interrupt 130' INT
trap 'interrupt 143' TERM

start_lane() {
	local slot=${#pids[@]}
	labels+=("$1")
	shift
	node --enable-source-maps "$@" >"$reports/$slot.tap" 2>&1 &
	pids+=("$!")
}

start_shards() {
	local label=$1 count=$2 index
	shift 2
	for ((index = 1; index <= count; index++)); do
		start_lane "$label $index/$count" --test --max-old-space-size=768 --experimental-test-isolation=none \
			"--test-shard=$index/$count" "$@"
	done
}

if [[ $1 == browser-platform ]]; then
	export TSX_TSCONFIG_PATH="$PWD/tsconfig.base.json"
	start_lane 'Browser platform' "${source_loader[@]}" --test "${files[@]}"
else
	readonly compiled="$reports/js"
	node scripts/build_node_tests.mjs "$compiled" "${files[@]}"
	export BMSX_PROGRAM_CHECK_WORKER="$compiled/ide/node/program_check_worker.mjs"

	case $1 in
		all|headless)
			# The ROM packer keeps its own process lifetimes, within the eight
			# non-Studio worker slots.
			if [[ $1 == headless ]]; then
				start_lane 'ROM packer' --test --test-concurrency=2 "$compiled"/tests/rompacker/*.mjs
			fi
			start_shards 'Machine and toolchain' 6 "$compiled"/tests/{machine,toolchain}/*.test.mjs
			;;
		machine|toolchain)
			start_shards "$1" "$shards" "$compiled"/tests/"$1"/*.test.mjs
			;;
		studio) ;;
		cartlib-tools)
			start_lane 'cartlib tools' --test --test-concurrency=16 "$compiled"/cartlib/tests/*.test.mjs
			;;
		*)
			start_lane "$1" --test --test-concurrency=16 "$compiled"/tests/"$1"/*.mjs
			;;
	esac
	if [[ $1 == all || $1 == headless || $1 == studio ]]; then
		# One process per Studio file: the runner keeps finished tests and their
		# closures, so a flow's Studio stays alive until its process ends.
		start_lane 'Studio' --test --max-old-space-size=768 --test-concurrency="$shards" "$compiled"/ide/tests/*.test.mjs
	fi
fi

status=0
for slot in "${!pids[@]}"; do
	if wait "${pids[slot]}"; then
		printf '\n=== %s ===\n' "${labels[slot]}"
	else
		result=$?
		printf '\n=== %s (exit %d) ===\n' "${labels[slot]}" "$result"
		status=$result
	fi
	cat "$reports/$slot.tap"
done
exit "$status"
