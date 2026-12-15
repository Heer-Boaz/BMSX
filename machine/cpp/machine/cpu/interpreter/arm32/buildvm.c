/*
 * ARM ELF subset of LuaJIT src/host/buildvm.c and buildvm_asm.c.
 * Copyright (C) 2005-2026 Mike Pall. MIT license, see third_party/luajit/COPYRIGHT.
 */
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#define DASM_CHECKS
#include "dasm_proto.h"

static uint32_t *code;
static const char **calls;
static int collect_reloc(void *end, int idx);
#define DASM_EXTERN(ctx, end, idx, type) collect_reloc(end, idx)
#include "dasm_arm.h"

enum {
#define BC(name) BC_##name,
#include "spec/blua32/bytecode_list.inl"
#undef BC
	CHAIN = 128,
	FF_BASE = 2 * CHAIN,
	FF_FIRST = FF_BASE - 1,
#define BUILTIN(name, cycles) FF_##name,
#include "spec/blua32/builtin_list.inl"
#undef BUILTIN
	DISPATCH_COUNT
};

#include "buildvm_arch.h"

static int collect_reloc(void *end, int idx)
{
	calls[(uint32_t *)end - code - 1] = extnames[idx];
	return 0;
}

static void check(int status)
{
	if (status) {
		fprintf(stderr, "DynASM error %08x\n", status);
		exit(1);
	}
}

int main(int argc, char **argv)
{
	dasm_State *state, **Dst = &state;
	void *glob[GLOB__MAX] = {0};
	size_t codesz;

	dasm_init(Dst, DASM_MAXSECTION);
	dasm_setupglobal(Dst, glob, GLOB__MAX);
	dasm_setup(Dst, build_actionlist);
	dasm_growpc(Dst, DISPATCH_COUNT);
	build_backend(Dst);
	check(dasm_checkstep(Dst, -1));
	check(dasm_link(Dst, &codesz));
	code = malloc(codesz);
	calls = calloc(codesz / 4, sizeof(*calls));
	check(dasm_encode(Dst, code));

	FILE *fp = fopen(argv[1], "w");
	if (!fp) { perror(argv[1]); return 1; }
	fputs(".syntax unified\n.arm\n.text\n.balign 16\n"
	      ".global bmsx_vm_arm\n.hidden bmsx_vm_arm\n.type bmsx_vm_arm, %function\nbmsx_vm_arm:\n"
	      ".fnstart\n.save {r4-r11, lr}\n.pad #12\n", fp);
	for (size_t i = 0; i < codesz / 4; i++) {
		/* External calls need ELF relocations for ARM/Thumb interworking. */
		if (calls[i]) fprintf(fp, "\tbl %s\n", calls[i]);
		else fprintf(fp, "\t.inst 0x%08x\n", code[i]);
	}
	fputs(".fnend\n.size bmsx_vm_arm, .-bmsx_vm_arm\n"
	      ".section .data.rel.ro.local,\"aw\",%progbits\n.balign 4\n"
	      ".global bmsx_vm_dispatch\n.hidden bmsx_vm_dispatch\n"
	      ".type bmsx_vm_dispatch, %object\nbmsx_vm_dispatch:\n", fp);
	for (int i = 0; i < DISPATCH_COUNT; i++) {
		int ofs = dasm_getpclabel(Dst, i);
		/* Builtins without an assembly body go directly to their
		   runtime entry, not back through bytecode dispatch. */
		if (ofs == -2) ofs = (uint8_t *)glob[i >= FF_BASE ? GLOB_fff_runtime : GLOB_done] - (uint8_t *)code;
		fprintf(fp, "\t.word bmsx_vm_arm+%d\n", ofs);
	}
	fputs(".size bmsx_vm_dispatch, .-bmsx_vm_dispatch\n.section .note.GNU-stack,\"\",%progbits\n", fp);
	dasm_free(Dst);
	free(calls);
	free(code);
	return fclose(fp) != 0;
}
