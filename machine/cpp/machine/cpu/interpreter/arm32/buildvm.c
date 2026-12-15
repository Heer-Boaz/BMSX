/*
 * ARM ELF subset of LuaJIT src/host/buildvm.c and buildvm_asm.c.
 * Copyright (C) 2005-2026 Mike Pall. MIT license, see third_party/luajit/COPYRIGHT.
 */
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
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
#define OP(name) BC_##name,
#include "machine/cpu/interpreter/dispatch_op_list.inl"
#undef OP
	BC_IFUNCF, BC_IFUNCV,
	SPECIAL,  /* One past the last internal dispatch op. */
	FF_BASE = 256,
	FF_FIRST = FF_BASE - 1,
#define BUILTIN(name, cycles) FF_##name,
#include "spec/blua32/builtin_list.inl"
#undef BUILTIN
	DISPATCH_COUNT
};

#include "buildvm_arch.h"

static const char *const bc_names[DISPATCH_COUNT] = {
	[BC_IFUNCF] = "BC_IFUNCF", [BC_IFUNCV] = "BC_IFUNCV",
#define BC(name) [BC_##name] = "BC_" #name,
#include "spec/blua32/bytecode_list.inl"
#undef BC
#define OP(name) [BC_##name] = "BC_" #name,
#include "machine/cpu/interpreter/dispatch_op_list.inl"
#undef OP
#define BUILTIN(name, cycles) [FF_##name] = "ff_" #name,
#include "spec/blua32/builtin_list.inl"
#undef BUILTIN
};

static const char *const special_names[] = {
#define BC(name) [BC_##name] = "BC_SPECIAL_" #name,
#include "spec/blua32/bytecode_list.inl"
#undef BC
};

/* LuaJIT host/buildvm.c: order the PC and global labels by code offset.
   One ARM VM, so no target-specific symbol decoration or BuildCtx. */
static struct { int32_t ofs; const char *name; } sym[DISPATCH_COUNT + GLOB__MAX + 1];
static int nsym;

static void sym_insert(int32_t ofs, const char *name)
{
	int i = nsym++;
	while (i > 0) {
		if (sym[i-1].ofs <= ofs)
			break;
		sym[i] = sym[i-1];
		i--;
	}
	sym[i].ofs = ofs;
	sym[i].name = name;
}

static void emit_asm_label(FILE *fp, const char *name, int size)
{
	fprintf(fp, "\n\t.globl bmsx_%s\n"
	            "\t.hidden bmsx_%s\n"
	            "\t.type bmsx_%s, %%function\n"
	            "\t.size bmsx_%s, %d\n"
	            "bmsx_%s:\n", name, name, name, name, size, name);
}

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

	/* Only name real handlers. Unimplemented PC labels share a runtime
	   entry, which has its own global symbol. */
	int32_t bc_ofs[DISPATCH_COUNT];
	for (int i = 0; i < DISPATCH_COUNT; i++) {
		int32_t ofs = dasm_getpclabel(Dst, i);
		if (ofs == -2) ofs = (uint8_t *)glob[i >= FF_BASE ? GLOB_fff_runtime : GLOB_done] - (uint8_t *)code;
		else if (i >= SPECIAL && i < FF_BASE) sym_insert(ofs, special_names[i - SPECIAL]);
		else sym_insert(ofs, bc_names[i]);
		bc_ofs[i] = ofs;
	}
	for (int i = 0; i < GLOB__MAX; i++) {
		const char *gl = globnames[i];
		size_t len = strlen(gl);
		if (!(len >= 2 && gl[len-2] == '_' && gl[len-1] == 'Z'))
			sym_insert((uint8_t *)glob[i] - (uint8_t *)code, gl);
	}
	sym_insert(codesz, "");
	nsym--;

	FILE *fp = fopen(argv[1], "w");
	if (!fp) { perror(argv[1]); return 1; }
	fputs(".syntax unified\n.arm\n.text\n.balign 16\n"
	      ".global bmsx_vm_arm\n.hidden bmsx_vm_arm\n.type bmsx_vm_arm, %function\nbmsx_vm_arm:\n"
	      ".fnstart\n.save {r4-r11, lr}\n.pad #12\n", fp);
	int label = 0;
	for (size_t i = 0; i < codesz / 4; i++) {
		while (label < nsym && sym[label].ofs == i * 4) {
			emit_asm_label(fp, sym[label].name, sym[label+1].ofs - sym[label].ofs);
			label++;
		}
		/* External calls need ELF relocations for ARM/Thumb interworking. */
		if (calls[i]) fprintf(fp, "\tbl %s\n", calls[i]);
		else fprintf(fp, "\t.inst 0x%08x\n", code[i]);
	}
	fputs(".fnend\n.size bmsx_vm_arm, .-bmsx_vm_arm\n"
	      ".section .rodata,\"a\",%progbits\n.balign 4\n"
	      ".global bmsx_bc_ofs\n.hidden bmsx_bc_ofs\n"
	      ".type bmsx_bc_ofs, %object\nbmsx_bc_ofs:\n", fp);
	for (int i = 0; i < DISPATCH_COUNT; i++)
		fprintf(fp, "\t.short %d\n", bc_ofs[i]);
	fputs(".size bmsx_bc_ofs, .-bmsx_bc_ofs\n.section .note.GNU-stack,\"\",%progbits\n", fp);
	dasm_free(Dst);
	free(calls);
	free(code);
	return fclose(fp) != 0;
}
