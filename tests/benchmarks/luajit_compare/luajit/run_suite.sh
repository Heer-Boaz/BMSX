#!/usr/bin/env bash
set -euo pipefail
# Invoke through npm run test:exec.
if (($# < 3)); then
  echo "Usage: run_suite.sh OUTPUT_DIR QEMU_BINARY WITH_PLUGIN [CASE ...]" >&2
  exit 2
fi
script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
output_dir=$1
qemu_binary=$2
with_plugin=$3
shift 3
fixture_dir=${LUAJIT_COMPARE_FIXTURES:-$script_dir/../fixtures}
luajit_source=${LUAJIT_SOURCE:-$script_dir/../../../../third_party/luajit}
luajit_binary=${LUAJIT_BINARY:-$luajit_source/src/luajit}
runtime_sysroot=${ARM_RUNTIME_SYSROOT:?set ARM_RUNTIME_SYSROOT to the ARMhf runtime sysroot}
plugin_binary=${LUAJIT_COMPARE_PLUGIN:-$script_dir/count_plugin.so}
mkdir -p "$output_dir"
output_dir=$(cd "$output_dir" && pwd)
if (($# == 0)); then
  set -- empty scalar_loop field_loop actor_update_inline actor_update_calls record_construction
fi
jit_options=()
if [[ ${LUAJIT_COMPARE_INTERPRETER:-0} == 1 ]]; then jit_options=(-joff); fi
for fixture in "$@"; do
  if [[ -v LUAJIT_COMPARE_WARMUPS ]]; then
    warmups=$LUAJIT_COMPARE_WARMUPS
  elif [[ "$fixture" == record_construction ]]; then
    warmups=16
  else
    warmups=8
  fi
  plugin_options=()
  if [[ "$with_plugin" == 1 ]]; then
    plugin_options=(-plugin "$plugin_binary,out=$output_dir/$fixture.counts.tsv")
  fi
  env "LUA_PATH=$luajit_source/src/?.lua" \
    "$qemu_binary" -cpu cortex-a7 -L "$runtime_sysroot" "${plugin_options[@]}" \
    "$luajit_binary" "${jit_options[@]}" "$script_dir/run_fixture.lua" "$fixture_dir/$fixture.lua" \
    "$output_dir/$fixture" "$warmups"
  if [[ "${LUAJIT_COMPARE_EXITS:-0}" == 1 ]]; then
    env "LUA_PATH=$luajit_source/src/?.lua" \
      "$qemu_binary" -cpu cortex-a7 -L "$runtime_sysroot" "$luajit_binary" \
      "$script_dir/trace_exits.lua" "$fixture_dir/$fixture.lua" "$output_dir/$fixture" "$warmups"
  fi
done
