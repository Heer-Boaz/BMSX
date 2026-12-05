#!/usr/bin/env python3
"""Install the pinned Power Goal tools outside the research project.

The default full profile targets Debian 13 x86_64, including Debian 13 in WSL.
Downloads are SHA-256/length pinned in reference/tools/requirements-*.json.
This does not download a game ROM or rerun the game's original proof suites.
"""
from __future__ import annotations

import argparse
import ctypes
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import platform
import re
import shlex
import shutil
import stat
import subprocess
import sys
import tarfile
import tempfile
import time
import urllib.error
import urllib.request
import venv
import zipfile

PROJECT = Path(__file__).resolve().parents[1]
MANIFESTS = ('reference/tools/requirements-tools.json', 'reference/tools/requirements-mame.json')
COMPONENTS = {'native': set(), 'analysis': {'python', 'node', 'canvas', 'mame'},
              'full': {'python', 'node', 'canvas', 'mame', 'java', 'ghidra'}}


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def sha(path):
    h = hashlib.sha256()
    with Path(path).open('rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            h.update(block)
    return h.hexdigest()


def write_json(path, value):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(path.name + '.tmp')
    temporary.write_text(json.dumps(value, indent=2, ensure_ascii=False) + '\n')
    temporary.replace(path)


def command(args, *, env=None, cwd=None, timeout=180, accepted=(0,)):
    p = subprocess.run([str(x) for x in args], env=env, cwd=cwd, text=True,
                       stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=timeout)
    require(p.returncode in accepted,
            'Command failed: ' + shlex.join([str(x) for x in args]) + '\n' + p.stdout[-12000:])
    return p.stdout.strip()


def external_path(path, label):
    path = Path(path).expanduser().resolve()
    require(not path.is_relative_to(PROJECT), label + ' must be outside the project tree')
    return path


def relative_path(value):
    require(isinstance(value, str) and value and '\\' not in value and '\x00' not in value,
            'Invalid archive/manifest path')
    p = PurePosixPath(value)
    require(not p.is_absolute() and '..' not in p.parts, 'Unsafe archive path: ' + value)
    return p


def system_info():
    release = {}
    p = Path('/etc/os-release')
    if p.exists():
        for line in p.read_text().splitlines():
            if '=' in line:
                k, v = line.split('=', 1)
                release[k] = v.strip('"')
    return {'system': platform.system(), 'machine': platform.machine(),
            'distribution': release.get('ID'), 'distribution_version': release.get('VERSION_ID'),
            'glibc': platform.libc_ver(), 'python': platform.python_version()}


def manifests():
    result = [json.loads((PROJECT / path).read_text()) for path in MANIFESTS]
    rows = [row for doc in result for row in doc['artifacts']]
    require(len({r['id'] for r in rows}) == len(rows), 'Duplicate artifact id')
    require(len({r['filename'] for r in rows}) == len(rows), 'Duplicate cache filename')
    for row in rows:
        require(row['url'].startswith('https://'), 'Only HTTPS download URLs are accepted')
        require(re.fullmatch('[0-9a-f]{64}', row['sha256']) is not None, 'Invalid artifact SHA-256')
        require(row['size_bytes'] > 0, 'Invalid artifact length')
        require(relative_path(row['filename']).name == row['filename'], 'Cache filename must be a basename')
        require(row['component'] in COMPONENTS['full'], 'Unknown artifact component')
        if 'install_subdir' in row:
            relative_path(row['install_subdir'])
        if 'extract_root' in row:
            relative_path(row['extract_root'])
    return result, rows


def platform_check(profile, info):
    require(info['system'] == 'Linux', 'Use Linux or Debian 13 under WSL; Windows-native/macOS is not a tested build route')
    require(sys.version_info >= (3, 10), 'Python 3.10+ is required; start the shell bootstrap to install Python')
    if profile != 'native':
        require(info['machine'] in ('x86_64', 'amd64'), 'Pinned analysis/full archives require Linux x86_64')
        require(info['distribution'] == 'debian' and info['distribution_version'] == '13',
                'The pinned MAME/full analysis environment requires Debian 13 x86_64, including Debian 13 under WSL. '
                'Use --profile native for the portable C preview on another Linux distribution.')


def apt_installed(name, manifest):
    # Minimal container images can contain working runtime libraries without
    # a dpkg status database. Probe the actual dependency before querying APT.
    if name in manifest.get('system_library_probes', {}):
        try:
            for soname in manifest['system_library_probes'][name]:
                ctypes.CDLL(soname)
            return True
        except OSError:
            return False
    if name in manifest.get('system_file_probes', {}):
        return any(Path(p).is_file() for p in manifest['system_file_probes'][name])
    if not shutil.which('dpkg-query'):
        return False
    p = subprocess.run(['dpkg-query', '-W', '-f=${Status}', name], text=True,
                       stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    return p.returncode == 0 and p.stdout == 'install ok installed'


def base_requirements(profile, documents, *, mutate, offline, allow_system):
    missing_tools = [name for name in ('cc', 'make') if not shutil.which(name)]
    missing = []
    if missing_tools:
        missing.extend(['build-essential', 'make'])
    if profile != 'native':
        if not shutil.which('dpkg-deb'):
            missing.append('dpkg')
        pip_probe = subprocess.run([sys.executable, '-m', 'ensurepip', '--version'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        if pip_probe.returncode:
            missing.append('python3-venv')
        needed = documents[1]['system_dependencies']
        if profile == 'full':
            needed = [*needed, 'libxext6', 'libxrender1', 'libxtst6']
        missing.extend(name for name in needed if not apt_installed(name, documents[1]))
    missing = sorted(set(missing))
    if missing and mutate:
        require(not offline, 'Offline installation lacks OS prerequisites: ' + ', '.join(missing))
        require(allow_system, 'Missing OS prerequisites: ' + ', '.join(missing) +
                '. Run the installer without --no-system-packages or install these with your OS administrator.')
        require(shutil.which('apt-get'), 'Install a C11 compiler, make and the documented runtime libraries with your distribution package manager')
        prefix = [] if os.geteuid() == 0 else ['sudo']
        require(not prefix or shutil.which('sudo'), 'Missing OS packages require root/sudo: ' + ', '.join(missing))
        print('Installing missing OS packages from the configured signed APT repositories: ' + ', '.join(missing), flush=True)
        subprocess.run(prefix + ['apt-get', 'update'], check=True)
        subprocess.run(prefix + ['apt-get', 'install', '-y', '--no-install-recommends', *missing], check=True)
    return {'required_tools': ['python3', 'cc', 'make'], 'missing_before': missing,
            'installed_by_this_run': missing if mutate and missing else [],
            'policy': 'Only missing base/runtime packages are installed by signed OS package repositories; tool archives remain exact hash-pinned.'}


def download(row, cache, offline):
    path = cache / row['filename']
    expected = row['sha256']
    if path.exists():
        require(path.is_file() and not path.is_symlink(), 'Unsafe cache entry: ' + str(path))
        require(path.stat().st_size == row['size_bytes'] and sha(path) == expected,
                'Cached archive failed pinned length/SHA-256: ' + str(path) + '. Remove only that bad cache file and retry.')
        print('Verified cached ' + row['id'], flush=True)
        return path, {'id': row['id'], 'source': 'verified_cache', 'url': row['url'],
                      'sha256': expected, 'bytes': row['size_bytes']}
    require(not offline, 'Offline cache is missing: ' + str(path))
    temporary = path.with_name(path.name + '.part')
    require(not temporary.is_symlink(), 'Unsafe partial-download path')
    offset = temporary.stat().st_size if temporary.is_file() else 0
    if offset >= row['size_bytes']:
        temporary.unlink(); offset = 0
    headers = {'User-Agent': 'PowerGoal-reproducible-tools/1', 'Accept-Encoding': 'identity'}
    if offset:
        headers['Range'] = f'bytes={offset}-'
    print('Downloading ' + row['id'] + ' from ' + row['url'], flush=True)
    request = urllib.request.Request(row['url'], headers=headers)
    with urllib.request.urlopen(request, timeout=90) as response:
        status = getattr(response, 'status', 200)
        if status == 206:
            content_range = response.headers.get('Content-Range', '')
            require(content_range.startswith(f'bytes {offset}-'), 'Unexpected resumed download range')
            mode = 'ab'
        else:
            require(status == 200, f'Unexpected HTTP status {status}')
            offset = 0; mode = 'wb'
        transferred = offset
        next_notice = transferred + 32 * 1024 * 1024
        with temporary.open(mode) as stream:
            while True:
                block = response.read(1024 * 1024)
                if not block:
                    break
                transferred += len(block)
                require(transferred <= row['size_bytes'], 'Download exceeded pinned byte length: ' + row['id'])
                stream.write(block)
                if transferred >= next_notice:
                    print(f'  {row["id"]}: {transferred:,}/{row["size_bytes"]:,} bytes', flush=True)
                    next_notice += 32 * 1024 * 1024
    require(temporary.stat().st_size == row['size_bytes'], 'Incomplete download; rerun to resume: ' + row['id'])
    if sha(temporary) != expected:
        temporary.unlink()
        raise RuntimeError('Downloaded SHA-256 mismatch: ' + row['id'] + '. No installation attempted.')
    temporary.replace(path)
    return path, {'id': row['id'], 'source': 'https_download', 'url': row['url'],
                  'sha256': expected, 'bytes': row['size_bytes'], 'resumed_bytes': offset}


def unpack_tar(archive, destination):
    links = []
    with tarfile.open(archive, 'r:*') as source:
        names = set()
        for item in source:
            name = relative_path(item.name)
            require(str(name) not in names, 'Duplicate TAR member: ' + str(name))
            names.add(str(name))
            target = destination.joinpath(*name.parts)
            require(not target.is_symlink(), 'TAR member overwrites a link')
            if item.isdir():
                target.mkdir(parents=True, exist_ok=True)
            elif item.isfile():
                target.parent.mkdir(parents=True, exist_ok=True)
                stream = source.extractfile(item)
                require(stream is not None, 'Missing TAR file content')
                with stream, target.open('xb') as out:
                    shutil.copyfileobj(stream, out, length=1024 * 1024)
                target.chmod(item.mode & 0o777)
            elif item.issym() or item.islnk():
                links.append((target, item))
            else:
                raise RuntimeError('Unsupported TAR special member: ' + item.name)
        for target, item in links:
            require(not Path(item.linkname).is_absolute(), 'Absolute TAR link')
            linked = ((target.parent if item.issym() else destination) / item.linkname).resolve()
            require(linked.is_relative_to(destination.resolve()), 'TAR link escapes tool directory')
            target.parent.mkdir(parents=True, exist_ok=True)
            if item.issym():
                target.symlink_to(item.linkname)
            else:
                require(linked.is_file(), 'TAR hardlink has no regular target')
                os.link(linked, target)


def unpack_zip(archive, destination):
    with zipfile.ZipFile(archive) as source:
        names = set()
        for item in source.infolist():
            name = relative_path(item.filename)
            require(str(name) not in names, 'Duplicate ZIP member')
            names.add(str(name))
            mode = item.external_attr >> 16
            require(not stat.S_ISLNK(mode), 'ZIP links are not supported')
            target = destination.joinpath(*name.parts)
            if item.is_dir():
                target.mkdir(parents=True, exist_ok=True)
            else:
                target.parent.mkdir(parents=True, exist_ok=True)
                with source.open(item) as stream, target.open('xb') as out:
                    shutil.copyfileobj(stream, out, length=1024 * 1024)
                target.chmod(mode & 0o777 if mode & 0o777 else 0o644)


def install_archive(row, archive, prefix):
    destination = prefix / row.get('install_subdir', row['component'])
    marker = prefix / 'receipts' / (row['id'] + '.json')
    if marker.exists():
        recorded = json.loads(marker.read_text())
        require(recorded['archive_sha256'] == row['sha256'], 'Installed tool belongs to a different pinned archive: ' + row['id'])
        require(destination.is_dir(), 'Installed-tool marker exists but its directory is missing: ' + row['id'])
        return {'id': row['id'], 'action': 'retained_existing_installation', 'directory': str(destination)}
    if row['kind'] == 'deb':
        destination.mkdir(parents=True, exist_ok=True)
        metadata = command(['dpkg-deb', '-f', archive, 'Package', 'Version', 'Architecture'])
        require(row['version'] in metadata, 'Debian archive version disagrees with manifest')
        command(['dpkg-deb', '-x', archive, destination])
    else:
        require(not destination.exists(), 'Refusing to overwrite an unmanaged tool directory: ' + str(destination))
        with tempfile.TemporaryDirectory(prefix='extract-', dir=prefix) as work:
            work = Path(work)
            if row['kind'] == 'zip':
                unpack_zip(archive, work)
            elif row['kind'] in ('tar.xz', 'tar.gz', 'tgz', 'npm-tgz'):
                unpack_tar(archive, work)
            else:
                raise RuntimeError('Unknown archive kind: ' + row['kind'])
            root = work / row['extract_root']
            require(root.is_dir(), 'Expected archive root missing: ' + row['extract_root'])
            destination.parent.mkdir(parents=True, exist_ok=True)
            root.rename(destination)
    write_json(marker, {'id': row['id'], 'version': row['version'], 'archive_sha256': row['sha256'],
                        'directory': str(destination)})
    return {'id': row['id'], 'action': 'installed', 'directory': str(destination)}


def install_python(prefix, wheels, lock, *, offline, allow_system):
    target = prefix / 'python'
    interpreter = target / 'bin/python'
    if not interpreter.exists():
        require(not target.exists(), 'Refusing an incomplete/unmanaged Python environment: ' + str(target))
        try:
            venv.EnvBuilder(with_pip=True).create(target)
        except (subprocess.CalledProcessError, RuntimeError) as error:
            # A failed venv is created by this invocation and can be removed safely.
            if target.exists():
                shutil.rmtree(target)
            raise RuntimeError('Python venv/ensurepip is unavailable. Install the matching python3-venv OS package and rerun. ' + str(error)) from error
    arguments = [interpreter, '-I', '-m', 'pip', '--isolated', 'install', '--disable-pip-version-check', '--no-index',
                 '--no-deps', '--require-hashes', '--only-binary=:all:', '-r', lock]
    for folder in sorted({str(path.parent) for row, path in wheels}):
        arguments.extend(['--find-links', folder])
    pip_env = {k: v for k, v in os.environ.items() if not k.startswith('PIP_') and k not in ('PYTHONPATH', 'PYTHONHOME')}
    pip_env['PIP_CONFIG_FILE'] = os.devnull
    return {'python': str(interpreter), 'pip_output': command(arguments, env=pip_env, timeout=300)}


def executable(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text)
    path.chmod(0o755)


def write_launchers(prefix, profile, documents):
    binpath = prefix / 'bin'
    binpath.mkdir(exist_ok=True)
    q = shlex.quote
    if profile != 'native':
        for name in ('python', 'python3'):
            executable(binpath / name, '#!/bin/sh\nexec ' + q(str(prefix / 'python/bin/python')) + ' "$@"\n')
        executable(binpath / 'node', '#!/bin/sh\nexec ' + q(str(prefix / 'node/bin/node')) + ' "$@"\n')
        launcher = documents[1]['launcher']
        options = []
        for key, value in launcher['resource_options'].items():
            options += [key, str(prefix / launcher['data_path'] / value)]
        mame_text = '#!/bin/sh\nexport LD_LIBRARY_PATH=' + q(str(prefix / launcher['library_path'])) + '${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}\n'
        mame_text += 'export QT_QPA_PLATFORM="${QT_QPA_PLATFORM:-offscreen}"\n'
        mame_text += 'exec ' + q(str(prefix / launcher['executable'])) + ' ' + shlex.join(options) + ' "$@"\n'
        executable(binpath / 'mame', mame_text)
    if profile == 'full':
        for name in ('java', 'javac'):
            executable(binpath / name, '#!/bin/sh\nexec ' + q(str(prefix / 'java/bin' / name)) + ' "$@"\n')
        for name, script in [('ghidra', 'ghidraRun'), ('ghidra-headless', 'support/analyzeHeadless')]:
            executable(binpath / name, '#!/bin/sh\nexport JAVA_HOME=' + q(str(prefix / 'java')) + '\nexport PATH=' + q(str(prefix / 'java/bin')) + ':"$PATH"\nexec ' + q(str(prefix / 'ghidra' / script)) + ' "$@"\n')
    lines = ['# Source this file after each new shell. Project evidence is never modified.',
             'unset PYTHONPATH PYTHONHOME',
             'export POWERGOAL_TOOLS=' + q(str(prefix)),
             'export PATH=' + q(str(binpath)) + ':"$PATH"']
    if profile != 'native':
        lines.extend(['export NODE_PATH=' + q(str(prefix / 'node_modules')),
                      'export MAME=' + q(str(binpath / 'mame'))])
    if profile == 'full':
        lines.extend(['export JAVA_HOME=' + q(str(prefix / 'java')),
                      'export GHIDRA_INSTALL_DIR=' + q(str(prefix / 'ghidra'))])
    (prefix / 'env.sh').write_text('\n'.join(lines) + '\n')


def tool_environment(prefix, profile):
    env = dict(os.environ)
    env.pop('PYTHONPATH', None)
    env.pop('PYTHONHOME', None)
    env['PATH'] = str(prefix / 'bin') + os.pathsep + env.get('PATH', '')
    if profile != 'native':
        env['NODE_PATH'] = str(prefix / 'node_modules')
    if profile == 'full':
        env['JAVA_HOME'] = str(prefix / 'java')
    return env


def smoke(prefix, profile, rows):
    env = tool_environment(prefix, profile)
    versions = {'python_bootstrap': platform.python_version(), 'cc': command(['cc', '--version']).splitlines()[0],
                'make': command(['make', '--version']).splitlines()[0]}
    checks = []
    # Compile and actually call one current core function without writing build outputs into the project.
    with tempfile.TemporaryDirectory(prefix='powergoal-tool-smoke-') as directory:
        directory = Path(directory)
        c = directory / 'check.c'
        c.write_text('#include <stdint.h>\n_Static_assert(sizeof(uint32_t)==4,"width");\nint main(void){uint16_t n=65535;return (uint16_t)(n+1)!=0;}\n')
        command(['cc', '-std=c11', '-Wall', '-Wextra', '-Werror', c, '-o', directory / 'check'])
        command([directory / 'check'])
        checks.append({'name': 'actual_C11_compile_and_execution', 'passed': True})
        # Compile all current core sources privately, then call the same public native ABI.
        sources = [PROJECT / 'preview/native_demo.c', *sorted((PROJECT / 'logic').glob('recovered_*.c'))]
        library = directory / 'libpowergoal_preview.so'
        command(['cc', '-std=c11', '-O2', '-shared', '-fPIC', '-I', PROJECT / 'logic', *sources, '-o', library], timeout=240)
        program = """import ctypes as C,json,sys
from pathlib import Path
lib=C.CDLL(sys.argv[1]);root=Path(sys.argv[3])
names=['build/pwrgoal/regions/maincpu.bin','captures/scenario-player-right-early-001/frame-002580-workram.bin','captures/keeper-native-setup-001/before-workram.bin','captures/keeper-kick-001/before-workram.bin']
buffers=[]
for name in names:
 data=(root/name).read_bytes();buffers.append((C.c_uint8*len(data)).from_buffer_copy(data))
lib.powergoal_demo_init.argtypes=[C.POINTER(C.c_uint8)]*4;lib.powergoal_demo_init.restype=None
lib.powergoal_demo_reset.argtypes=[C.c_uint];lib.powergoal_demo_reset.restype=None
lib.powergoal_demo_advance.argtypes=[C.c_uint8,C.c_uint];lib.powergoal_demo_advance.restype=None
lib.powergoal_demo_snapshot.argtypes=[C.POINTER(C.c_int32)];lib.powergoal_demo_snapshot.restype=None
lib.powergoal_demo_init(*buffers);lib.powergoal_demo_reset(4);lib.powergoal_demo_advance(0,40)
v=(C.c_int32*49)();lib.powergoal_demo_snapshot(v)
assert v[0]==40 and v[22]==4 and v[26]==0 and v[27]==0,(v[0],v[22],v[26],v[27])
print(json.dumps({'library_loaded':True,'core_sources':int(sys.argv[2]),'native_completed_updates':v[0],'mode':v[22],'score':[v[26],v[27]],'outcome_id':v[23]}))
"""
        python = prefix / 'python/bin/python' if profile != 'native' else Path(sys.executable)
        loaded = json.loads(command([python, '-c', program, library, len(sources) - 1, PROJECT], env=env))
        require(loaded['library_loaded'], 'Native library cannot load')
        checks.append({'name': 'current_native_core_compiles_and_executes_40_kickoff_updates', 'passed': True, **loaded,
                       'scope': 'Actual shared-library compilation and first40 team updates through public API; no full game/original proof suite rerun.'})
    if profile != 'native':
        python = prefix / 'python/bin/python'
        probe = """import json,capstone,unicorn
from unicorn import m68k_const as k
assert capstone.__version__=='5.0.6';assert unicorn.__version__=='2.1.4'
u=unicorn.Uc(unicorn.UC_ARCH_M68K,unicorn.UC_MODE_BIG_ENDIAN)
u.ctl_set_cpu_model(k.UC_CPU_M68K_M68020)
u.mem_map(0,0x2000);u.mem_write(0x1000,bytes.fromhex('70054e71'));u.emu_start(0x1000,0x1002,count=1)
assert u.reg_read(k.UC_M68K_REG_D0)==5
c=capstone.Cs(capstone.CS_ARCH_M68K,capstone.CS_MODE_BIG_ENDIAN|capstone.CS_MODE_M68K_020)
i=list(c.disasm(bytes.fromhex('7005'),0x1000));assert len(i)==1 and i[0].size==2
print(json.dumps({'capstone':capstone.__version__,'unicorn':unicorn.__version__,'m68020_executed':True,'decoded':i[0].mnemonic+' '+i[0].op_str}))
"""
        cpu = json.loads(command([python, '-I', '-c', probe], env=env))
        checks.append({'name': 'pinned_Python_imports_and_actual_MC68020_instruction', 'passed': True, **cpu})
        versions.update({k: cpu[k] for k in ('capstone', 'unicorn')})
        node = prefix / 'node/bin/node'
        versions['node'] = command([node, '--version'], env=env)
        require(versions['node'] == 'v24.22.3', 'Unexpected Node version')
        canvas_probe = "const c=require('@napi-rs/canvas');const assert=require('node:assert/strict');const p=require('@napi-rs/canvas/package.json');assert.equal(p.version,'0.1.100');let x=c.createCanvas(2,2),ctx=x.getContext('2d');ctx.fillStyle='#123456';ctx.fillRect(0,0,2,2);let b=x.toBuffer('image/png');assert.deepEqual([...b.slice(0,8)],[137,80,78,71,13,10,26,10]);assert.deepEqual([...ctx.getImageData(0,0,1,1).data],[18,52,86,255]);console.log(JSON.stringify({version:p.version,png_bytes:b.length,pixel:[18,52,86,255]}));"
        canvas = json.loads(command([node, '-e', canvas_probe], env=env))
        versions['canvas'] = canvas['version']
        checks.append({'name': 'actual_native_canvas_render_and_PNG', 'passed': True, **canvas})
        mame = prefix / 'bin/mame'
        versions['mame'] = command([mame, '-help'], env=env).splitlines()[0]
        require('0.276' in versions['mame'], 'Unexpected MAME version')
        listing = command([mame, '-listfull', 'pwrgoal'], env=env)
        require('pwrgoal' in listing, 'MAME has no Power Goal driver')
        checks.append({'name': 'pinned_MAME_executes_and_has_Power_Goal_driver', 'passed': True,
                       'version': versions['mame'], 'driver': listing})
    if profile == 'full':
        versions['java'] = command([prefix / 'java/bin/java', '-version'], env=env)
        require('25.0.5.1' in versions['java'], 'Unexpected Java version')
        properties = (prefix / 'ghidra/Ghidra/application.properties').read_text()
        require('application.version=12.2' in properties and 'application.java.min=25' in properties,
                'Unexpected Ghidra distribution')
        headless = command([prefix / 'bin/ghidra-headless'], env=env, timeout=180, accepted=(0, 1))
        require('analyzeHeadless' in headless or 'Headless Analyzer' in headless or 'Usage:' in headless,
                'Ghidra headless did not start')
        versions['ghidra'] = '12.2 PUBLIC'
        checks.append({'name': 'pinned_Java_and_Ghidra_headless_start', 'passed': True,
                       'java': versions['java'], 'ghidra': versions['ghidra'], 'headless_output': headless[-5000:]})
    return {'versions': versions, 'checks': checks, 'passed': all(item['passed'] for item in checks)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--prefix', type=Path, default=PROJECT.parent / 'powergoal-tools')
    parser.add_argument('--cache', type=Path, help='External verified-download cache; defaults to PREFIX/downloads')
    parser.add_argument('--profile', choices=tuple(COMPONENTS), default='full')
    parser.add_argument('--offline', action='store_true', help='Use only hash-verified cache files; never contact the network')
    parser.add_argument('--no-system-packages', action='store_true', help='Require base OS libraries to be present; never invoke apt/sudo')
    parser.add_argument('--plan', action='store_true', help='Print exact sources and missing prerequisites; no writes/downloads')
    parser.add_argument('--check', action='store_true', help='Check installed tool versions and execute smoke; no installation/downloads')
    parser.add_argument('--receipt', type=Path, help='Write machine-readable receipt outside project; defaults to PREFIX/installation-receipt.json')
    args = parser.parse_args()
    require(not (args.plan and args.check), '--plan and --check are mutually exclusive')
    started = time.monotonic()
    prefix = external_path(args.prefix, 'Installation prefix')
    cache = external_path(args.cache or prefix / 'downloads', 'Download cache')
    receipt = external_path(args.receipt or prefix / 'installation-receipt.json', 'Receipt')
    documents, all_rows = manifests()
    rows = [row for row in all_rows if row['component'] in COMPONENTS[args.profile]]
    info = system_info()
    platform_check(args.profile, info)
    sources = {name: sha(PROJECT / name) for name in [*MANIFESTS, 'scripts/install_requirements.py',
               'scripts/install_requirements.sh', 'requirements-analysis.txt', 'requirements-analysis.lock.txt']}
    if not args.plan:
        require((PROJECT / 'build/pwrgoal/regions/maincpu.bin').is_file() and (PROJECT / 'preview/native_demo.c').is_file(),
                'Restore the complete project first. The compact readable/ directory is only a reading copy; use the shell --bootstrap-only mode if Python is missing.')
    if not (args.plan or args.check):
        require(not prefix.exists() or (prefix / 'powergoal-tools.json').exists() or not any(prefix.iterdir()),
                'Refusing to modify a nonempty unmanaged prefix: ' + str(prefix))
    base = base_requirements(args.profile, documents, mutate=not (args.plan or args.check),
                             offline=args.offline, allow_system=not args.no_system_packages)
    if args.plan:
        print(json.dumps({'profile': args.profile, 'platform': info, 'prefix': str(prefix),
                          'cache': str(cache), 'system_prerequisites': base,
                          'download_bytes_without_cache': sum(row['size_bytes'] for row in rows),
                          'artifacts': rows, 'source_sha256': sources}, indent=2))
        return 0
    smoke_inputs = [PROJECT / 'preview/native_demo.c', *sorted((PROJECT / 'preview').glob('*.inc')), *sorted((PROJECT / 'logic').glob('recovered_*.c')), *sorted((PROJECT / 'logic').glob('recovered_*.h'))]
    smoke_inputs += [PROJECT / name for name in ('build/pwrgoal/regions/maincpu.bin','captures/scenario-player-right-early-001/frame-002580-workram.bin','captures/keeper-native-setup-001/before-workram.bin','captures/keeper-kick-001/before-workram.bin')]
    input_hashes = {p.relative_to(PROJECT).as_posix(): sha(p) for p in smoke_inputs}
    report = {'passed': False, 'profile': args.profile, 'platform': info, 'prefix': str(prefix),
              'cache': str(cache), 'source_sha256': sources, 'system_prerequisites': base,
              'downloads': [], 'installations': [], 'original_game_suites_rerun': False,
              'check_only': args.check, 'smoke_input_sha256': input_hashes}
    try:
        if not args.check:
            marker = prefix / 'powergoal-tools.json'
            require(not prefix.exists() or marker.exists() or not any(prefix.iterdir()),
                    'Refusing to modify a nonempty unmanaged prefix: ' + str(prefix))
            prefix.mkdir(parents=True, exist_ok=True)
            write_json(marker, {'purpose': 'Power Goal separately installed tools', 'project': str(PROJECT)})
            cache.mkdir(parents=True, exist_ok=True)
            downloaded = []
            for row in rows:
                archive, event = download(row, cache, args.offline)
                downloaded.append((row, archive)); report['downloads'].append(event)
            for row, archive in downloaded:
                if row['kind'] != 'wheel':
                    report['installations'].append(install_archive(row, archive, prefix))
            if args.profile != 'native':
                wheels = [(r, p) for r, p in downloaded if r['kind'] == 'wheel']
                report['python_install'] = install_python(prefix, wheels, PROJECT / 'requirements-analysis.lock.txt',
                                                          offline=args.offline, allow_system=not args.no_system_packages)
            write_launchers(prefix, args.profile, documents)
        else:
            require((prefix / 'powergoal-tools.json').is_file(), 'No managed installation at ' + str(prefix))
            require(not base['missing_before'], 'Missing prerequisites: ' + ', '.join(base['missing_before']))
        report['smoke'] = smoke(prefix, args.profile, rows)
        require(report['smoke']['passed'], 'Tool smoke failed')
        report['passed'] = True
        report['activation'] = str(prefix / 'env.sh')
        report['elapsed_seconds'] = round(time.monotonic() - started, 3)
        require(all(sha(PROJECT / name) == digest for name, digest in sources.items()), 'Installer sources changed during run')
        require(all(sha(PROJECT / name) == digest for name, digest in input_hashes.items()), 'Smoke inputs changed during run')
        write_json(receipt, report)
        print(json.dumps({'passed': True, 'profile': args.profile, 'prefix': str(prefix),
                          'receipt': str(receipt), 'versions': report['smoke']['versions']}, indent=2))
        print('Activate in your shell: . ' + shlex.quote(str(prefix / 'env.sh')))
        return 0
    except Exception as error:
        report['error'] = str(error)
        report['elapsed_seconds'] = round(time.monotonic() - started, 3)
        write_json(receipt, report)
        raise


if __name__ == '__main__':
    try:
        raise SystemExit(main())
    except (RuntimeError, OSError, subprocess.SubprocessError, urllib.error.URLError) as error:
        print('Installation stopped: ' + str(error), file=sys.stderr)
        raise SystemExit(1)
