/* SPDX-License-Identifier: GPL-2.0-or-later
 * QEMU 10.0.13/API-v4 ARM32 marker-envelope instruction observer.
 *
 * Each guest instruction has an execution callback and a memory callback.
 * Counts only the interval between exact write(2) BEGIN and END messages.
 * Memory counters are actual QEMU guest transactions, not mnemonic guesses.
 * Per-instruction-version records preserve JIT branch patches at the same PC.
 */
#include "qemu-plugin.h"
#include <stdatomic.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

QEMU_PLUGIN_EXPORT int qemu_plugin_version = QEMU_PLUGIN_VERSION;

typedef struct {
    uint64_t address;
    size_t size;
    unsigned char bytes[16];
    char *disassembly;
    _Atomic uint64_t executions, reads, writes, read_bytes, write_bytes;
    _Atomic uint64_t nonsequential_successors;
} InsnRecord;

static GHashTable *instructions;
static GMutex records_mutex;
static _Atomic bool active;
static _Atomic unsigned int begins, ends, memory_read_failures;
static char *output_path;
static FILE *edge_stream;
static unsigned int marker_vcpu;
static uint64_t first_pc, last_pc;
static _Thread_local InsnRecord *previous_instruction;

static void instruction_exec(unsigned int vcpu_index, void *userdata)
{
    if (atomic_load_explicit(&active, memory_order_relaxed)) {
        if (edge_stream && vcpu_index != marker_vcpu) { fputs("decision stream requires one measured thread\n", stderr); abort(); }
        InsnRecord *record = userdata;
        if (previous_instruction && record->address != previous_instruction->address + previous_instruction->size) {
            atomic_fetch_add_explicit(&previous_instruction->nonsequential_successors, 1, memory_order_relaxed);
            if (edge_stream) {
                uint32_t pair[2] = {GUINT32_TO_LE((uint32_t)previous_instruction->address), GUINT32_TO_LE((uint32_t)record->address)};
                if (fwrite(pair, sizeof(pair), 1, edge_stream) != 1) abort();
            }
        }
        if (edge_stream && !previous_instruction) first_pc = record->address;
        atomic_fetch_add_explicit(&record->executions, 1, memory_order_relaxed);
        previous_instruction = record;
    } else {
        previous_instruction = NULL;
    }
}

static void memory_access(unsigned int vcpu_index, qemu_plugin_meminfo_t info,
                          uint64_t address, void *userdata)
{
    (void)vcpu_index;
    (void)address;
    if (atomic_load_explicit(&active, memory_order_relaxed)) {
        InsnRecord *record = userdata;
        uint64_t bytes = UINT64_C(1) << qemu_plugin_mem_size_shift(info);
        if (qemu_plugin_mem_is_store(info)) {
            atomic_fetch_add_explicit(&record->writes, 1, memory_order_relaxed);
            atomic_fetch_add_explicit(&record->write_bytes, bytes, memory_order_relaxed);
        } else {
            atomic_fetch_add_explicit(&record->reads, 1, memory_order_relaxed);
            atomic_fetch_add_explicit(&record->read_bytes, bytes, memory_order_relaxed);
        }
    }
}

static void translate(qemu_plugin_id_t id, struct qemu_plugin_tb *tb)
{
    (void)id;
    size_t count = qemu_plugin_tb_n_insns(tb);
    for (size_t index = 0; index < count; index++) {
        struct qemu_plugin_insn *insn = qemu_plugin_tb_get_insn(tb, index);
        uint64_t address = qemu_plugin_insn_vaddr(insn);
        size_t size = qemu_plugin_insn_size(insn);
        if (size > 16) {
            fprintf(stderr, "comparison plugin: unexpected instruction size %zu\n", size);
            abort();
        }
        unsigned char bytes[16] = {0};
        if (qemu_plugin_insn_data(insn, bytes, size) != size) abort();
        char hex[33];
        for (size_t n = 0; n < size; n++) sprintf(hex + n*2, "%02x", bytes[n]);
        hex[size*2] = '\0';
        char *disassembly = qemu_plugin_insn_disas(insn);
        for (char *p = disassembly; *p; p++) {
            if (*p == '\t' || *p == '\n' || *p == '\r') *p = ' ';
        }
        char *key = g_strdup_printf("%016" PRIx64 ":%s:%s", address, hex, disassembly);
        g_mutex_lock(&records_mutex);
        InsnRecord *record = g_hash_table_lookup(instructions, key);
        if (!record) {
            record = g_new0(InsnRecord, 1);
            record->address = address;
            record->size = size;
            memcpy(record->bytes, bytes, size);
            record->disassembly = disassembly;
            g_hash_table_insert(instructions, key, record);
        } else {
            g_free(key);
            g_free(disassembly);
        }
        g_mutex_unlock(&records_mutex);
        qemu_plugin_register_vcpu_insn_exec_cb(insn, instruction_exec,
                                               QEMU_PLUGIN_CB_NO_REGS, record);
        qemu_plugin_register_vcpu_mem_cb(insn, memory_access,
                                         QEMU_PLUGIN_CB_NO_REGS,
                                         QEMU_PLUGIN_MEM_RW, record);
    }
}

static bool matches(const GByteArray *data, const char *marker)
{
    size_t length = strlen(marker);
    return (data->len == length || (data->len == length + 1 && data->data[length] == '\n'))
        && memcmp(data->data, marker, length) == 0;
}

static void syscall_enter(qemu_plugin_id_t id, unsigned int vcpu_index,
                          int64_t number, uint64_t a1, uint64_t a2,
                          uint64_t a3, uint64_t a4, uint64_t a5,
                          uint64_t a6, uint64_t a7, uint64_t a8)
{
    (void)id; (void)vcpu_index; (void)a4; (void)a5; (void)a6; (void)a7; (void)a8;
    /* ARM EABI __NR_write == 4. Require fd 2 and exact marker lengths. */
    if (number != 4 || a1 != 2 || a3 < 16 || a3 > 19) return;
    GByteArray *data = g_byte_array_new();
    if (!qemu_plugin_read_memory_vaddr(a2, data, a3)) {
        atomic_fetch_add_explicit(&memory_read_failures, 1, memory_order_relaxed);
        g_byte_array_unref(data);
        return;
    }
    if (matches(data, "BMSX_COMPARE_BEGIN")) {
        marker_vcpu = vcpu_index;
        atomic_fetch_add_explicit(&begins, 1, memory_order_relaxed);
        atomic_store_explicit(&active, true, memory_order_relaxed);
    } else if (matches(data, "BMSX_COMPARE_END")) {
        if (edge_stream && previous_instruction) last_pc = previous_instruction->address;
        atomic_store_explicit(&active, false, memory_order_relaxed);
        atomic_fetch_add_explicit(&ends, 1, memory_order_relaxed);
    }
    g_byte_array_unref(data);
}

static gint compare_records(gconstpointer a, gconstpointer b)
{
    const InsnRecord *left = a, *right = b;
    if (left->address != right->address) return left->address < right->address ? -1 : 1;
    if (left->size != right->size) return left->size < right->size ? -1 : 1;
    int byte_order = memcmp(left->bytes, right->bytes, left->size);
    return byte_order ? byte_order : strcmp(left->disassembly, right->disassembly);
}

static void finish(qemu_plugin_id_t id, void *userdata)
{
    (void)id; (void)userdata;
    FILE *output = fopen(output_path, "w");
    if (!output) { perror(output_path); return; }
    fprintf(output, "address\tsize\tbytes\texecutions\tread_events\twrite_events\tread_bytes\twrite_bytes\tnonsequential_successors\tdisassembly\n");
    uint64_t total = 0, reads = 0, writes = 0, read_bytes = 0, write_bytes = 0, unique = 0, nonsequential = 0;
    GList *records = g_list_sort(g_hash_table_get_values(instructions), compare_records);
    for (GList *item = records; item; item = item->next) {
        InsnRecord *record = item->data;
        uint64_t executions = atomic_load(&record->executions);
        if (executions == 0) continue;
        uint64_t r = atomic_load(&record->reads), w = atomic_load(&record->writes);
        uint64_t rb = atomic_load(&record->read_bytes), wb = atomic_load(&record->write_bytes);
        uint64_t ns = atomic_load(&record->nonsequential_successors);
        fprintf(output, "0x%08" PRIx64 "\t%zu\t", record->address, record->size);
        for (size_t n = 0; n < record->size; n++) fprintf(output, "%02x", record->bytes[n]);
        fprintf(output, "\t%" PRIu64 "\t%" PRIu64 "\t%" PRIu64 "\t%" PRIu64 "\t%" PRIu64 "\t%" PRIu64 "\t%s\n",
                executions, r, w, rb, wb, ns, record->disassembly);
        total += executions; reads += r; writes += w; read_bytes += rb; write_bytes += wb; unique++;
        nonsequential += ns;
    }
    fclose(output);
    if (edge_stream && fclose(edge_stream)) { perror("decision edges"); exit(1); }
    g_list_free(records);
    char *summary_path = g_strconcat(output_path, ".summary.json", NULL);
    output = fopen(summary_path, "w");
    if (!output) { perror(summary_path); g_free(summary_path); return; }
    unsigned int b = atomic_load(&begins), e = atomic_load(&ends);
    fprintf(output,
      "{\n  \"plugin_api\":%d,\n  \"begin_markers\":%u,\n  \"end_markers\":%u,\n  \"valid_single_envelope\":%s,\n"
      "  \"marker_memory_read_failures\":%u,\n  \"instruction_executions\":%" PRIu64 ",\n"
      "  \"unique_executed_instruction_versions\":%" PRIu64 ",\n  \"read_events\":%" PRIu64 ",\n"
      "  \"write_events\":%" PRIu64 ",\n  \"read_bytes\":%" PRIu64 ",\n  \"write_bytes\":%" PRIu64 ",\n"
      "  \"nonsequential_successors\":%" PRIu64 ",\n  \"first_pc\":%" PRIu64 ",\n  \"last_pc\":%" PRIu64 "\n}\n",
      QEMU_PLUGIN_VERSION, b, e, (b == 1 && e == 1 && !atomic_load(&active)) ? "true" : "false",
      atomic_load(&memory_read_failures), total, unique, reads, writes, read_bytes, write_bytes, nonsequential, first_pc, last_pc);
    fclose(output);
    g_free(summary_path);
}

QEMU_PLUGIN_EXPORT int qemu_plugin_install(qemu_plugin_id_t id, const qemu_info_t *info,
                                           int argc, char **argv)
{
    if (strcmp(info->target_name, "arm") || info->system_emulation) {
        fprintf(stderr, "comparison plugin requires ARM32 user-mode QEMU\n");
        return -1;
    }
    for (int n = 0; n < argc; n++) {
        if (!strncmp(argv[n], "out=", 4)) output_path = g_strdup(argv[n] + 4);
        else if (!strncmp(argv[n], "edges=", 6)) {
            edge_stream = fopen(argv[n] + 6, "wb");
            if (!edge_stream) { perror(argv[n] + 6); return -1; }
        }
        else { fprintf(stderr, "comparison plugin: unknown argument %s\n", argv[n]); return -1; }
    }
    if (!output_path) { fprintf(stderr, "comparison plugin requires out=/absolute/file.tsv\n"); return -1; }
    instructions = g_hash_table_new(g_str_hash, g_str_equal);
    qemu_plugin_register_vcpu_tb_trans_cb(id, translate);
    qemu_plugin_register_vcpu_syscall_cb(id, syscall_enter);
    qemu_plugin_register_atexit_cb(id, finish, NULL);
    return 0;
}
