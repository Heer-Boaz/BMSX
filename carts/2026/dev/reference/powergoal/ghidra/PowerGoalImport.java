// Configure and analyze Power Goal's main CPU image; optionally export Ghidra pseudocode.
// Import as raw binary at zero using 68000:BE:32:MC68020, compiler default.
// Headless: -noanalysis -postScript PowerGoalImport.java EXPORT_DIR BOOTSTRAP_DIR
// BOOTSTRAP_DIR is the output of this project's Capstone disassembler.
// @category PowerGoal

import java.io.BufferedWriter;
import java.io.PrintWriter;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import ghidra.app.decompiler.DecompInterface;
import ghidra.app.decompiler.DecompileResults;
import ghidra.app.script.GhidraScript;
import ghidra.program.model.address.Address;
import ghidra.program.model.data.DWordDataType;
import ghidra.program.model.listing.Data;
import ghidra.program.model.listing.Function;
import ghidra.program.model.listing.FunctionIterator;
import ghidra.program.model.listing.Instruction;
import ghidra.program.model.mem.Memory;
import ghidra.program.model.mem.MemoryBlock;
import ghidra.program.model.symbol.RefType;
import ghidra.program.model.symbol.SourceType;

public class PowerGoalImport extends GhidraScript {
    private static final long PROGRAM_SIZE = 0x100000L;
    private static final int VECTOR_SLOTS = 48; // Code starts at 0xc0 in this game.
    private Memory memory;
    private final Map<Long, String> seeds = new LinkedHashMap<>();
    private final List<Long> observedPCs = new ArrayList<>();
    private final Map<Long, Long> inlineContinuations = new LinkedHashMap<>();

    private boolean codeTarget(long address) {
        return address >= 0xc0L && address < PROGRAM_SIZE && (address & 1) == 0;
    }

    private String vectorName(int index) {
        String[] low = {"initial_sp", "reset", "bus_error", "address_error", "illegal_instruction",
            "divide_by_zero", "chk", "trapv", "privilege_violation", "trace", "line_a", "line_f",
            "reserved_12", "coprocessor_protocol", "format_error", "uninitialized_interrupt"};
        if (index < low.length) return low[index];
        if (index == 24) return "spurious_interrupt";
        if (index >= 25 && index <= 31) return "interrupt_level_" + (index - 24);
        if (index >= 32 && index <= 47) return "trap_" + (index - 32);
        return "reserved_" + index;
    }

    private void label(long address, String name) throws Exception {
        createLabel(toAddr(address), name, false, SourceType.ANALYSIS);
    }

    private MemoryBlock block(String name, long start, long size, boolean read, boolean write, boolean vol) throws Exception {
        MemoryBlock existing = memory.getBlock(toAddr(start));
        if (existing != null) {
            if (existing.getStart().getOffset() != start || existing.getSize() != size)
                throw new IllegalStateException("Conflicting memory block at " + Long.toHexString(start));
            return existing;
        }
        MemoryBlock b = memory.createUninitializedBlock(name, toAddr(start), size, false);
        b.setRead(read);
        b.setWrite(write);
        b.setExecute(false);
        b.setVolatile(vol);
        label(start, name);
        return b;
    }

    private boolean signature(long address, String hex) throws Exception {
        for (int i = 0; i < hex.length() / 2; i++) {
            int expected = Integer.parseInt(hex.substring(i * 2, i * 2 + 2), 16);
            if ((memory.getByte(toAddr(address + i)) & 0xff) != expected) return false;
        }
        return true;
    }

    private long hex(String value) {
        return Long.parseUnsignedLong(value.replace("0x", "").trim(), 16);
    }

    private void readBootstrap(Path dir) throws Exception {
        Path observed = dir.resolve("observed-pcs.txt");
        if (Files.exists(observed)) {
            for (String line : Files.readAllLines(observed, StandardCharsets.UTF_8)) {
                if (line.isBlank()) continue;
                long pc = hex(line);
                if (codeTarget(pc)) observedPCs.add(pc);
            }
        }
        Path candidates = dir.resolve("function-candidates.csv");
        if (Files.exists(candidates)) {
            List<String> rows = Files.readAllLines(candidates, StandardCharsets.UTF_8);
            if (rows.isEmpty() || !rows.get(0).startsWith("entry,direct_call_sites,"))
                throw new IllegalArgumentException("Unexpected candidate CSV header");
            for (String line : rows.subList(1, rows.size())) {
                String[] fields = line.split(",", -1);
                if (fields.length < 5 || !fields[3].equals("True")) continue;
                long address = hex(fields[0]);
                if (codeTarget(address)) seeds.putIfAbsent(address, String.format("sub_candidate_%06x", address));
            }
        }
        Path strings = dir.resolve("inline-strings.csv");
        if (!Files.exists(strings)) return;
        if (!signature(0x2684, "22571c196704310660f8cd895286088600002e86cd894e75"))
            throw new IllegalArgumentException("Inline-text helper signature does not match this ROM");
        List<String> rows = Files.readAllLines(strings, StandardCharsets.UTF_8);
        if (rows.isEmpty() || !rows.get(0).startsWith("call,start,end_including_nul,resume,"))
            throw new IllegalArgumentException("Unexpected inline-string CSV header");
        for (String line : rows.subList(1, rows.size())) {
            String[] fields = line.split(",", 6); // First four fields never contain CSV quotes/commas.
            if (fields.length < 4) continue;
            long call = hex(fields[0]), start = hex(fields[1]), nul = hex(fields[2]), resume = hex(fields[3]);
            if (!codeTarget(call) || start <= call || nul < start || nul >= PROGRAM_SIZE ||
                    resume != ((nul + 2) & ~1L) || memory.getByte(toAddr(nul)) != 0)
                throw new IllegalArgumentException("Invalid inline-string bounds");
            boolean matchingCall = (signature(call, "4eb82684") && start == call + 4) ||
                (signature(call, "4eb900002684") && start == call + 6);
            if (!matchingCall) continue; // Only the two exact verified encodings are imported here.
            clearListing(toAddr(start), toAddr(resume - 1));
            createAsciiString(toAddr(start), (int)(nul - start + 1));
            setPlateComment(toAddr(start), "Inline string consumed by signature-verified helper at 0x2684; caller resumes at " + Long.toHexString(resume));
            if (codeTarget(resume)) inlineContinuations.put(call, resume);
        }
    }

    private void configure() throws Exception {
        if (!currentProgram.getLanguageID().toString().equals("68000:BE:32:MC68020"))
            throw new IllegalArgumentException("Import with language 68000:BE:32:MC68020 first");
        if (currentProgram.getImageBase().getOffset() != 0)
            throw new IllegalArgumentException("Import at base address 0");
        memory = currentProgram.getMemory();
        MemoryBlock rom = memory.getBlock(toAddr(0));
        if (rom == null || !rom.isInitialized() || rom.getStart().getOffset() != 0 ||
                (rom.getSize() != PROGRAM_SIZE && rom.getSize() != 0x200000))
            throw new IllegalArgumentException("Use a fresh raw import of maincpu.bin (1 MiB) or its 2 MiB mapped image");
        if (currentProgram.getListing().getNumInstructions() != 0)
            throw new IllegalArgumentException("Use a fresh import and decline initial automatic analysis; this script configures data before analysis");
        if (rom.getSize() == 0x200000) {
            memory.split(rom, toAddr(PROGRAM_SIZE));
            MemoryBlock upper = memory.getBlock(toAddr(PROGRAM_SIZE));
            upper.setName("ROM_UNPOPULATED"); upper.setRead(true); upper.setWrite(false); upper.setExecute(false);
        } else {
            block("ROM_UNPOPULATED", PROGRAM_SIZE, PROGRAM_SIZE, true, false, false);
        }
        memory.split(memory.getBlock(toAddr(0)), toAddr(0xc0));
        MemoryBlock vectors = memory.getBlock(toAddr(0));
        vectors.setName("INITIAL_VECTORS"); vectors.setRead(true); vectors.setWrite(false); vectors.setExecute(false);
        rom = memory.getBlock(toAddr(0xc0));
        rom.setName("PROGRAM_ROM"); rom.setRead(true); rom.setWrite(false); rom.setExecute(true);

        block("SOUND_BANK_SELECT", 0x300000, 0x80, false, true, true);
        block("WORK_RAM", 0x400000, 0x20000, true, true, false);
        MemoryBlock mirror = memory.createByteMappedBlock("WORK_RAM_MIRROR", toAddr(0x420000), toAddr(0x400000), 0x20000, false);
        mirror.setRead(true); mirror.setWrite(true); mirror.setExecute(false);
        block("PALETTE_RAM", 0x440000, 0x8000, true, true, true);
        block("F3_IO", 0x4a0000, 0x20, true, true, true);
        block("TIMER_CONTROL", 0x4c0000, 4, false, true, true);
        block("SPRITE_RAM", 0x600000, 0x10000, true, true, true);
        block("PLAYFIELD_RAM", 0x610000, 0xc000, true, true, true);
        block("TEXT_RAM", 0x61c000, 0x2000, true, true, true);
        block("CHARACTER_RAM", 0x61e000, 0x2000, true, true, true);
        block("LINE_RAM", 0x620000, 0x10000, true, true, true);
        block("PIVOT_RAM", 0x630000, 0x10000, true, true, true);
        block("VIDEO_CONTROL_0", 0x660000, 0x10, false, true, true);
        block("VIDEO_CONTROL_1", 0x660010, 0x10, false, true, true);
        block("SOUND_DPRAM", 0xc00000, 0x800, true, true, true);
        block("SOUND_RESET_RELEASE", 0xc80000, 4, false, true, true);
        block("SOUND_RESET_ASSERT", 0xc80100, 4, false, true, true);

        for (int i = 0; i < VECTOR_SLOTS; i++) {
            Address slot = toAddr(i * 4L);
            long target = memory.getInt(slot) & 0xffffffffL;
            Data value = createData(slot, DWordDataType.dataType);
            String name = vectorName(i);
            label(i * 4L, "vector_" + name);
            setEOLComment(slot, String.format("Initial %s: 0x%08x", name, target));
            if (i > 0 && !name.startsWith("reserved_") && codeTarget(target)) {
                createMemoryReference(value, toAddr(target), RefType.DATA);
                seeds.putIfAbsent(target, name + "_entry");
            }
        }
        setPlateComment(toAddr(0), "Power Goal uses only 48 initial vector slots here. Executable code starts at 0xc0; do not extend vector data to 0x400.");
        if (signature(0x1ce, "41f9000001d84ef80e02") && signature(0xe20, "4ed0"))
            seeds.putIfAbsent(0x1d8L, "startup_after_ram_test");
        // These names describe directly observed data use, not gameplay fields.
        label(0x408116, "frame_ready_candidate");
        label(0x408118, "irq_pair_active_candidate");
        label(0x408119, "irq_pair_ack_candidate");
        label(0x413c48, "player1_input_state_candidate");
        label(0x413cc8, "player2_input_state_candidate");
        label(0x413d48, "player3_input_state_candidate");
        label(0x413dc8, "player4_input_state_candidate");
    }

    private String csv(String value) {
        return "\"" + value.replace("\"", "\"\"").replace("\r", " ").replace("\n", " ") + "\"";
    }

    private void export(Path directory) throws Exception {
        Files.createDirectories(directory);
        DecompInterface decompiler = new DecompInterface();
        int attempted = 0, succeeded = 0;
        if (!decompiler.openProgram(currentProgram)) throw new IllegalStateException(decompiler.getLastMessage());
        try (PrintWriter code = new PrintWriter(Files.newBufferedWriter(directory.resolve("pwrgoal-ghidra.c"), StandardCharsets.UTF_8));
             PrintWriter functions = new PrintWriter(Files.newBufferedWriter(directory.resolve("functions.csv"), StandardCharsets.UTF_8))) {
            code.println("/* GHIDRA PSEUDOCODE: incomplete, unverified, not original source and not a standalone compilable game. */");
            functions.println("address,name,body_bytes,decompiler_completed,message");
            FunctionIterator it = currentProgram.getFunctionManager().getFunctions(true);
            while (it.hasNext()) {
                monitor.checkCancelled();
                Function function = it.next();
                long entry = function.getEntryPoint().getOffset();
                if (function.isExternal() || !codeTarget(entry)) continue;
                attempted++;
                DecompileResults result = decompiler.decompileFunction(function, 10, monitor);
                boolean ok = result.decompileCompleted() && result.getDecompiledFunction() != null;
                String error = result.getErrorMessage() == null ? "" : result.getErrorMessage();
                functions.printf("0x%06x,%s,%d,%s,%s%n", entry, csv(function.getName()), function.getBody().getNumAddresses(), ok, csv(error));
                code.printf("%n/* ROM 0x%06x: %s */%n", entry, function.getName().replace("*/", "* /"));
                if (ok) {
                    succeeded++;
                    code.println(result.getDecompiledFunction().getC());
                } else code.println("/* No pseudocode: " + error.replace("*/", "* /") + " */");
                if (attempted % 100 == 0) println("Exported " + attempted + " function candidates");
            }
        } finally {
            decompiler.dispose();
        }
        String report = String.format("{\n  \"kind\": \"unverified_ghidra_pseudocode\",\n  \"function_candidates_attempted\": %d,\n  \"decompiler_completed\": %d,\n  \"decompiler_failed\": %d,\n  \"runtime_verified_functions\": 0,\n  \"warning\": \"Decompiler completion is not correctness, complete code coverage, source recovery or a playable port\"\n}\n", attempted, succeeded, attempted - succeeded);
        Files.writeString(directory.resolve("decompiler-report.json"), report, StandardCharsets.UTF_8);
        println("Ghidra pseudocode written: " + succeeded + "/" + attempted + " function candidates; none semantically verified by this script.");
    }

    @Override public void run() throws Exception {
        if (currentProgram == null) throw new IllegalStateException("Import maincpu.bin first");
        String[] args = getScriptArgs();
        if (args.length > 2) throw new IllegalArgumentException("Arguments: [EXPORT_DIR] [BOOTSTRAP_DIR]");
        configure();
        if (args.length >= 2) readBootstrap(Path.of(args[1]));
        for (Map.Entry<Long, String> entry : seeds.entrySet()) {
            monitor.checkCancelled();
            Address address = toAddr(entry.getKey());
            addEntryPoint(address);
            createLabel(address, entry.getValue(), false, SourceType.ANALYSIS);
            disassemble(address);
            if (getFunctionAt(address) == null) createFunction(address, entry.getValue());
        }
        // An executed instruction is not automatically a function entry.
        // Decode runtime PCs without creating functions or external entrypoints.
        for (long pc : observedPCs) {
            monitor.checkCancelled();
            disassemble(toAddr(pc));
        }
        for (Map.Entry<Long, Long> continuation : inlineContinuations.entrySet()) {
            Instruction call = getInstructionAt(toAddr(continuation.getKey()));
            if (call != null && call.getFlowType().isCall()) {
                call.setFallThrough(toAddr(continuation.getValue()));
                setEOLComment(call.getAddress(), "Verified inline-text helper: returns after NUL/padding at " + Long.toHexString(continuation.getValue()));
            }
            // These are continuations inside the caller, not new functions.
            disassemble(toAddr(continuation.getValue()));
        }
        println("Configured F3 memory map; seeded " + seeds.size() + " candidates. Running Ghidra analysis.");
        analyzeAll(currentProgram);
        if (args.length >= 1) export(Path.of(args[0]));
        println("Finished. Inspect unresolved indirect calls, inline data and register conventions before trusting pseudocode.");
    }
}
