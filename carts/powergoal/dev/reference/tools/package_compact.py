#!/usr/bin/env python3
"""Make a lossless compact transfer from a frozen normal Power Goal ZIP.

The source ZIP is read, never changed. All files remain in one solid XZ stream;
exact duplicates are recorded as TAR hardlinks and restored as independent
files. PNG DEFLATE streams can be stored as exact Huffman/token columns. Source
code, documentation and original assembly also remain directly readable.
"""
from __future__ import annotations

import argparse
import calendar
import hashlib
import io
import json
import lzma
from pathlib import Path, PurePosixPath
import stat
import tarfile
import tempfile
import time
import zipfile

from compact_deflate import pack_file, unpack_file
from restore_compact import parse_manifest, relative_name, require, sha

HERE = Path(__file__).resolve().parent
PROJECT = HERE.parent
READABLE_PREFIXES = ('docs/', 'logic/', 'tools/', 'scripts/', 'preview/', 'mame/',
                     'powergoal/', 'reference/tools/', 'build/pwrgoal/assembly/')


def readable(name):
    return (('/' not in name and (name.endswith('.md') or (name.startswith('requirements') and name.endswith('.txt')) or name in ('Makefile', 'HANDOFF.json', 'FILES.sha256')))
            or name.startswith(READABLE_PREFIXES))


def zip_info(name, mode=0o644):
    item = zipfile.ZipInfo(name, date_time=(2026, 1, 1, 0, 0, 0))
    item.create_system = 3
    item.external_attr = (stat.S_IFREG | mode) << 16
    return item


def first_read(transfer):
    original = transfer['original']
    return f'''# Power Goal — compacte, volledige overdracht

Deze ZIP bewaart **alle {original['files']:,} oorspronkelijke bestanden**
({original['uncompressed_bytes']:,} bytes) van de normale project-ZIP. Er zijn
geen opnamen, ROM-bytes, assets, bronbestanden, assemblylistings of bewijsrapporten
weggelaten. `readable/` bevat alvast de echte context, code en documentatie.

## Eén keer herstellen

Pak deze ZIP uit. Open daar een terminal en voer uit:

```sh
python3 restore.py --output powergoal-pilot --receipt herstel.json
```

Python 3.10 of nieuwer met de standaardmodule `lzma` volstaat. Er is geen netwerk,
oude werkmap, pip-pakket, MAME, Node of los archiefprogramma nodig. Kies een
uitvoermap die nog niet bestaat. Het herstel kan enkele minuten duren en vraagt
ongeveer {original['uncompressed_bytes'] / 1e9:.2f} GB vrije ruimte, naast deze
uitgepakte overdracht. Ieder bestand wordt gecontroleerd met zijn oorspronkelijke
SHA-256; daarna wordt de ongewijzigde `FILES.sha256` opnieuw gecontroleerd.

Open vervolgens `powergoal-pilot/CONTINUE-HERE.md` en `powergoal-pilot/HANDOFF.json`.
De eerdere conversatie is geen vereiste. Werk in de herstelde map; `readable/` is
een leesexemplaar en mist bewust de zware inhoud die in `payload.tar.xz` staat.

## Integriteit en verdere controle

De bron-ZIP had SHA-256 `{original['archive_sha256']}`. `transfer.json` bevat alle
oorspronkelijke paden, lengtes en hashes. `payload.tar.xz` bewaart de volledige
inhoud: exacte kopieën delen opslag en PNG-compressie kan omkeerbaar zijn
uitgeschreven. De oorspronkelijke PNG/gzip/ROM-ZIP en alle captures worden
byte voor byte hersteld. Pak de interne TAR niet handmatig uit.

Het herstel is een transportcontrole, geen nieuwe uitvoering van de originele
instructietests. De bewaarde bewijsrapporten blijven ongewijzigd. Na herstel kun je vanuit de uitgepakte overdracht de gereedschappen installeren
en de projectcontrole werkelijk uitvoeren:

```sh
cd powergoal-pilot
bash scripts/install_requirements.sh --prefix ../powergoal-tools
. ../powergoal-tools/env.sh
python3 scripts/check_handoff.py --smoke --out ../project-herstelcontrole.json
```

De volledige installer gebruikt de vastgelegde downloadbronnen en controlesommen
voor Debian 13 op x86-64, ook Debian 13 onder WSL. Hij zet de gereedschappen buiten
de projectboom. Zie `docs/installation.md` voor profielen, systeemvereisten en
de afzonderlijke bootstrap als Python nog ontbreekt.
Zie `docs/compact-transfer.md` voor formaat en gemeten
grenzen. De compacte ZIP is zelfstandig; de grote normale ZIP is niet nodig om
verder te werken.
'''


def package(source, output, *, receipt=None, work_dir=None, png_columns=True):
    started = time.monotonic()
    source, output = Path(source).resolve(), Path(output).resolve()
    require(source.is_file(), 'Source archive is missing')
    require(source != output, 'Output cannot replace its source archive')
    require(not output.is_relative_to(PROJECT), 'Compact ZIP must be outside the project')
    if receipt:
        require(not Path(receipt).resolve().is_relative_to(PROJECT), 'Receipt must be outside the project')
        require(Path(receipt).resolve() not in (source, output), 'Receipt cannot replace an archive')
    if work_dir:
        work_dir = Path(work_dir).resolve()
        require(not work_dir.is_relative_to(PROJECT), 'Work/cache directory must be outside the project')
        work_dir.mkdir(parents=True, exist_ok=True)
    output.parent.mkdir(parents=True, exist_ok=True)
    temporary_zip = output.with_name(output.name + '.partial')
    codec_hash = sha(HERE / 'compact_deflate.py')
    cache = work_dir / ('png-columns-' + codec_hash) if work_dir and png_columns else None
    if cache:
        cache.mkdir(exist_ok=True)
    bootstrap = {'restore.py': (HERE / 'restore_compact.py').read_bytes(),
                 'compact_deflate.py': (HERE / 'compact_deflate.py').read_bytes()}
    inventory, seen, directly_readable = {}, {}, []
    total_bytes = duplicate_files = transformed_files = transformed_original_bytes = 0
    with tempfile.TemporaryDirectory(prefix='powergoal-compact-', dir=work_dir or output.parent) as temporary:
        payload = Path(temporary) / 'payload.tar.xz'
        with zipfile.ZipFile(source) as archive:
            entries = [item for item in archive.infolist() if not item.is_dir()]
            require(entries, 'Source ZIP is empty')
            roots = {PurePosixPath(item.filename).parts[0] for item in entries}
            require(len(roots) == 1, 'Expected one project directory in the normal ZIP')
            root = next(iter(roots))
            require(root == 'powergoal-pilot', 'Unexpected project root: ' + root)
            names = set()
            for item in entries:
                relative_name(item.filename)
                require(item.filename not in names, 'Duplicate normal ZIP entry: ' + item.filename)
                require(not stat.S_ISLNK(item.external_attr >> 16), 'Symlinks are not part of this transfer')
                names.add(item.filename)
            original_manifest = parse_manifest(archive.read(root + '/FILES.sha256'))
            filters = [{'id': lzma.FILTER_LZMA2, 'dict_size': 64 << 20, 'mode': lzma.MODE_NORMAL,
                        'mf': lzma.MF_BT4, 'nice_len': 128, 'lc': 3, 'lp': 0, 'pb': 2}]
            with lzma.LZMAFile(payload, 'w', check=lzma.CHECK_CRC64, filters=filters) as compressed:
                with tarfile.open(fileobj=compressed, mode='w|', format=tarfile.PAX_FORMAT) as tar:
                    for index, item in enumerate(entries, 1):
                        name = relative_name(item.filename[len(root) + 1:])
                        data = archive.read(item)  # ZipFile verifies the source CRC here.
                        digest = hashlib.sha256(data).hexdigest()
                        if name != 'FILES.sha256':
                            require(original_manifest.get(name) == digest, 'Original manifest differs: ' + name)
                        mode = (item.external_attr >> 16) & 0o777
                        stamp = calendar.timegm(item.date_time + (0, 0, 0))
                        row = {'size': len(data), 'sha256': digest, 'mode': mode, 'mtime': stamp}
                        member = tarfile.TarInfo(name)
                        member.mode, member.mtime = mode, stamp
                        if digest in seen:
                            row.update(storage='copy', copy_from=seen[digest])
                            member.type, member.linkname = tarfile.LNKTYPE, seen[digest]
                            tar.addfile(member)
                            duplicate_files += 1
                        else:
                            seen[digest] = name
                            encoded = data
                            row['storage'] = 'file'
                            # Measurements found a gain for related PNGs, but a
                            # loss for gzip logs. Gzip/ZIP remain unchanged.
                            if png_columns and name.endswith('.png') and len(data) >= 2048:
                                cache_file = cache / (digest + '.pgf') if cache else None
                                encoded = cache_file.read_bytes() if cache_file and cache_file.is_file() else pack_file(data, name)
                                require(encoded is not None and unpack_file(encoded) == data,
                                        'PNG transform is not byte-exact: ' + name)
                                if cache_file and not cache_file.exists():
                                    cache_file.write_bytes(encoded)
                                row['storage'] = 'deflate-columns'
                                member.pax_headers['powergoal.storage'] = 'deflate-columns'
                                transformed_files += 1
                                transformed_original_bytes += len(data)
                            row['stored_size'] = len(encoded)
                            member.size = len(encoded)
                            tar.addfile(member, io.BytesIO(encoded))
                        inventory[name] = row
                        total_bytes += len(data)
                        if readable(name):
                            directly_readable.append(name)
                        if index % 2000 == 0:
                            print(json.dumps({'files': index, 'source_bytes': total_bytes,
                                              'payload_bytes_so_far': payload.stat().st_size,
                                              'elapsed_seconds': round(time.monotonic() - started, 1)}), flush=True)
            require(original_manifest == {n: r['sha256'] for n, r in inventory.items() if n != 'FILES.sha256'},
                    'Original manifest includes missing files')
            transfer = {
                'format': 'powergoal-solid-transfer',
                'original': {'archive_file': source.name, 'archive_sha256': sha(source),
                             'archive_bytes': source.stat().st_size, 'project_root': root,
                             'files': len(inventory), 'uncompressed_bytes': total_bytes,
                             'manifest_sha256': inventory['FILES.sha256']['sha256']},
                'payload': {'file': 'payload.tar.xz', 'bytes': payload.stat().st_size,
                            'sha256': sha(payload), 'lzma_dictionary_bytes': 64 << 20,
                            'duplicate_files': duplicate_files, 'exact_png_deflate_transforms': transformed_files,
                            'transformed_original_bytes': transformed_original_bytes},
                'bootstrap_sha256': {n: hashlib.sha256(b).hexdigest() for n, b in bootstrap.items()},
                'readable_files': directly_readable,
                'files': inventory,
                'preservation': 'All original paths and file bytes, unchanged original manifest and evidence; independent files after restore. Original outer ZIP compression bytes are not reproduced.',
                'does_not_rerun_original_instruction_suites': True,
            }
            transfer_bytes = (json.dumps(transfer, indent=2, ensure_ascii=False) + '\n').encode()
            try:
                with zipfile.ZipFile(temporary_zip, 'w', allowZip64=True) as compact:
                    compact.writestr(zip_info('LEES-EERST.md'), first_read(transfer),
                                     compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
                    for name, data in bootstrap.items():
                        compact.writestr(zip_info(name, 0o755 if name == 'restore.py' else 0o644), data,
                                         compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
                    compact.writestr(zip_info('transfer.json'), transfer_bytes,
                                     compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
                    for name in directly_readable:
                        compact.writestr(zip_info('readable/' + name, inventory[name]['mode']), archive.read(root + '/' + name),
                                         compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
                    compact.write(payload, 'payload.tar.xz', compress_type=zipfile.ZIP_STORED)
                with zipfile.ZipFile(temporary_zip) as compact:
                    require(compact.testzip() is None, 'Compact ZIP CRC failed')
                temporary_zip.replace(output)
            finally:
                temporary_zip.unlink(missing_ok=True)
    report = {
        'passed': True, 'archive': str(output), 'archive_bytes': output.stat().st_size,
        'archive_sha256': sha(output), 'source_archive': str(source),
        'source_archive_sha256': transfer['original']['archive_sha256'],
        'source_archive_bytes': source.stat().st_size, 'original_files': len(inventory),
        'original_bytes': total_bytes, 'payload': transfer['payload'],
        'directly_readable_files': len(directly_readable),
        'transfer_sha256': hashlib.sha256(transfer_bytes).hexdigest(),
        'reduction_percent': round(100 * (1 - output.stat().st_size / source.stat().st_size), 3),
        'elapsed_seconds': round(time.monotonic() - started, 3),
        'builder_sources_sha256': {p.name: sha(p) for p in (Path(__file__), HERE / 'restore_compact.py', HERE / 'compact_deflate.py')},
        'fresh_restore_checked': False,
        'does_not_rerun_original_instruction_suites': True,
    }
    if receipt:
        Path(receipt).parent.mkdir(parents=True, exist_ok=True)
        Path(receipt).write_text(json.dumps(report, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--archive', type=Path, required=True, help='Frozen complete normal project ZIP')
    parser.add_argument('--out', type=Path, required=True, help='Compact ZIP outside the project')
    parser.add_argument('--receipt', type=Path, help='Measured packaging receipt outside the project')
    parser.add_argument('--work-dir', type=Path, help='Outside-project temporary directory and reusable exact PNG cache')
    parser.add_argument('--plain', action='store_true', help='Measure solid deduplication without the PNG transform')
    args = parser.parse_args()
    report = package(args.archive, args.out, receipt=args.receipt,
                     work_dir=args.work_dir, png_columns=not args.plain)
    print(json.dumps(report, indent=2, ensure_ascii=False))


if __name__ == '__main__':
    main()
