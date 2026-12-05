"""Run with: python -m powergoal --help."""
import argparse
import json
from pathlib import Path
import sys

from .roms import RomError, audit_roms, load_manifest, reconstruct, write_regions


def write_json(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")


def main(argv=None):
    parser = argparse.ArgumentParser(description="Power Goal: original assets, recovered animation/audio data and verified logic")
    commands = parser.add_subparsers(dest="command", required=True)
    for name in ("audit", "extract"):
        p = commands.add_parser(name, help="verify ROM hashes" if name == "audit" else "verify, reconstruct, decode graphics and inspect program")
        p.add_argument("rom", type=Path, help="merged ZIP or directory")
        p.add_argument("--parent", action="append", type=Path, default=[], help="additional archive/directory for a split set")
        p.add_argument("--set", default="pwrgoal", choices=("pwrgoal", "hthero95", "hthero95u", "hthero95a"))
        p.add_argument("--out", type=Path, default=Path("build/pwrgoal"))
        if name == "extract":
            p.add_argument("--regions-only", action="store_true", help="reconstruct bytes without asset/static analysis")
            p.add_argument("--disassemble", action="store_true", help="also traverse code with Capstone (requirements-analysis.txt)")
            p.add_argument("--trace", type=Path, help="MAME trace or executed-PC list; enables trace-seeded disassembly")
            p.add_argument("--max-tiles", type=int, help="limit each graphics family for a fast preview")
            p.add_argument("--palette", type=Path, help="32768-byte big-endian palette RAM dump")
            p.add_argument("--palette-bank", type=int, default=0)
    p = commands.add_parser("analyze", help="inspect a reconstructed maincpu.bin")
    p.add_argument("program", type=Path)
    p.add_argument("--out", type=Path, default=Path("build/logic"))
    p = commands.add_parser("disassemble", help="follow static control flow with Capstone, leaving unresolved jumps explicit")
    p.add_argument("program", type=Path)
    p.add_argument("--out", type=Path, default=Path("build/logic"))
    p.add_argument("--trace", type=Path, help="MAME trace or one hexadecimal executed PC per line")
    p = commands.add_parser("frame-assets", help="reconstruct colored sprite blocks from captured descriptors and palette")
    p.add_argument("--indices", type=Path, required=True, help="decoded sprites/tiles.indices.bin")
    p.add_argument("--palette", type=Path, required=True)
    p.add_argument("--sprites", type=Path, required=True, help="65536-byte captured sprite RAM")
    p.add_argument("--out", type=Path, default=Path("build/frame-assets"))
    p.add_argument("--initial-bank", type=int, choices=(0, 1), default=0)
    p.add_argument("--label", default="User capture")
    p = commands.add_parser("audio", help="export original PCM and observed pitch/loops from captured audio-register traces")
    p.add_argument("--samples", type=Path, required=True, help="reconstructed taito_en_ensoniq.bin")
    p.add_argument("--capture", type=Path, action="append", required=True, help="audio trace directory; repeat for multiple captures")
    p.add_argument("--program", type=Path, help="maincpu.bin for the original sound-command table")
    p.add_argument("--out", type=Path, required=True, help="new or empty output directory")
    args = parser.parse_args(argv)
    try:
        if args.command == "audio":
            from .audio import export_audio
            result = export_audio(args.samples, args.capture, args.out, main_program_path=args.program)
            print(f"Exported {result['waveform_count']} original PCM source windows with metadata and auditions: {args.out}")
            return 0
        if args.command == "frame-assets":
            from .frame_assets import export_frame_assets
            result = export_frame_assets(args.indices.read_bytes(), args.palette.read_bytes(), args.sprites.read_bytes(), args.out, initial_bank=args.initial_bank, capture_label=args.label)
            count = sum(bool(block.get("assembled")) for block in result["blocks"])
            print(f"Reconstructed {count} colored sprite blocks; metadata and gallery: {args.out}")
            return 0
        if args.command in ("analyze", "disassemble"):
            from .analysis import analyze_program
            result = analyze_program(args.program.read_bytes(), args.out)
            if args.command == "disassemble":
                from .disasm import disassemble_program, read_mame_trace
                result["disassembly"] = disassemble_program(args.program.read_bytes(), args.out, observed_pcs=read_mame_trace(args.trace) if args.trace else None)
            print(json.dumps(result, indent=2))
            return 0
        if args.command == "extract" and args.max_tiles is not None and args.max_tiles < 1:
            raise RomError("--max-tiles must be positive")
        chips, audit = audit_roms([args.rom, *args.parent], args.set)
        write_json(args.out / "rom-audit.json", audit)
        print(f"{args.set}: {audit['verified']}/{audit['required']} ROM files verified by size, CRC32 and SHA-1", flush=True)
        if not audit["valid"]:
            for row in audit["files"]:
                if row["status"] != "verified":
                    print(f"  {row['status']}: {row['file']}", file=sys.stderr)
            return 2
        if args.command == "audit":
            return 0
        spec, _ = load_manifest(args.set)
        regions, extents = reconstruct(chips, spec)
        index = write_regions(regions, extents, args.out / "regions")
        print(f"Wrote {len(index)} reconstructed regions to {args.out / 'regions'}", flush=True)
        if args.regions_only:
            return 0
        from .analysis import analyze_program
        from .assets import export_assets
        logic = analyze_program(regions["maincpu"][:extents["maincpu"]], args.out / "logic")
        if args.disassemble or args.trace:
            from .disasm import disassemble_program, read_mame_trace
            logic["disassembly"] = disassemble_program(regions["maincpu"][:extents["maincpu"]], args.out / "logic", observed_pcs=read_mame_trace(args.trace) if args.trace else None)
        print("Program inspection complete", flush=True)
        assets = export_assets(regions, args.out / "assets", palette_dump=args.palette.read_bytes() if args.palette else None, palette_bank=args.palette_bank, max_tiles=args.max_tiles)
        write_json(args.out / "extraction.json", {"set": args.set, "roms_verified": True, "regions": index, "logic": logic, "assets": assets})
        print(f"Extraction complete: {args.out}", flush=True)
        return 0
    except (RomError, OSError, ValueError, RuntimeError) as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
