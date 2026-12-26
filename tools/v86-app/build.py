"""Build «Компьютер» (v86) as a YanOS app without a server: python tools/v86-app/build.py [out_dir]

Downloads pinned files (checked by SHA-256), adds the page, licences and yanos.json, and writes v86.zip — upload it in
the admin (Store and prices → Upload an app), like the YanOS Edition apps. The emulator runs in the visitor's browser;
the Pi only serves the files.
"""
import hashlib
import json
import sys
import urllib.request
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
V86_VERSION = "0.5.472"
V86_COMMIT = "cc37f35c43bf14865d74ad76879ecf9410f69eb1"
FILES = {   # path in the app: (url, sha256)
    "libv86.js": (f"https://cdn.jsdelivr.net/npm/v86@{V86_VERSION}/build/libv86.js", "1b41074f7a5604f528dac6842baf7afccd79d7370b97ea3241944c275b67bec1"),
    "v86.wasm": (f"https://cdn.jsdelivr.net/npm/v86@{V86_VERSION}/build/v86.wasm", "2f0c4150f266415b754a84a32e6f8e4c975a1d3abb94c78b047fa30027db1ef1"),
    "LICENSE-v86.txt": (f"https://cdn.jsdelivr.net/npm/v86@{V86_VERSION}/LICENSE", None),
    "bios/seabios.bin": (f"https://raw.githubusercontent.com/copy/v86/{V86_COMMIT}/bios/seabios.bin", "73e3f359102e3a9982c35fce98eb7cd08f18303ac7f1ba6ebfbe6cdc1c244d98"),
    "bios/vgabios.bin": (f"https://raw.githubusercontent.com/copy/v86/{V86_COMMIT}/bios/vgabios.bin", "a4bc0d80cc3ca028c73dafa8fee396b8d054ce87ebd8abfbd31b06b437607880"),
    "bios/COPYING.LESSER": (f"https://raw.githubusercontent.com/copy/v86/{V86_COMMIT}/bios/COPYING.LESSER", None),
    "os/kolibri.img": ("https://i.copy.sh/kolibri.img", "f3ec74d5b70e5b7a8b0d053a1ada738a75159366b50af8a427845f87e0a91be5"),
    "os/freedos722.img": ("https://i.copy.sh/freedos722.img", "8ecc7604d4c17c16e136d219a92e64747196d9ae044690e90be9ca0468b1ff12"),
    "os/linux4.iso": ("https://i.copy.sh/linux4.iso", "a8ea434ab3b177c55f01275dcc1d35f52cfbee9bd44a32e74765c975b58bcc73"),
}
NOTICE = f"""«Компьютер» — YanOS app around the v86 x86 emulator.

v86 {V86_VERSION} — https://github.com/copy/v86 — Copyright (c) 2012, The v86 contributors — BSD 2-Clause (LICENSE-v86.txt)
SeaBIOS and VGABIOS (bios/) — LGPL-3.0 (bios/COPYING.LESSER); sources: https://www.seabios.org,
  build script https://github.com/copy/v86/blob/{V86_COMMIT}/bios/fetch-and-build-seabios.sh
Disk images, unchanged, as published by the v86 project at https://i.copy.sh/ :
  os/kolibri.img    — KolibriOS, GPL-2.0 — sources: https://git.kolibrios.org/KolibriOS/kolibrios
  os/freedos722.img — FreeDOS, GPL-2.0 and other free licences — sources: https://www.freedos.org/download/
  os/linux4.iso     — Linux built with Buildroot (Linux kernel, BusyBox), GPL-2.0 — sources: https://buildroot.org,
                      https://www.kernel.org, https://busybox.net ; build notes: https://github.com/copy/v86/tree/{V86_COMMIT}/tools/docker
The page (index.html) is part of YanOS.
"""
MANIFEST = {
    "id": "v86",
    "title": {"en": "Computer", "pl": "Komputer", "ru": "Компьютер", "uk": "Комп'ютер"},
    "description": {"en": "A real x86 PC in a window: KolibriOS, FreeDOS, Linux", "pl": "Prawdziwy PC x86 w oknie: KolibriOS, FreeDOS, Linux",
                    "ru": "Настоящий ПК x86 в окне: KolibriOS, FreeDOS, Linux", "uk": "Справжній ПК x86 у вікні: KolibriOS, FreeDOS, Linux"},
    "icon": "🖥️", "category": "apps", "needs": "desktop", "version": V86_VERSION,
    "credits": {"edition": "YanOS Edition", "by": "Fabian Hemmer and the v86 contributors", "license": "BSD-2-Clause",
                "license_url": "https://opensource.org/license/bsd-2-clause", "source": f"https://github.com/copy/v86/tree/{V86_COMMIT}"},
}


def fetch(url: str, sha: str | None, cache: Path) -> bytes:
    f = cache / hashlib.sha256(url.encode()).hexdigest()[:16]
    if f.exists():
        data = f.read_bytes()
    else:
        with urllib.request.urlopen(url, timeout=120) as r:
            data = r.read()
        f.write_bytes(data)
    if sha and hashlib.sha256(data).hexdigest() != sha:
        f.unlink(missing_ok=True)
        raise SystemExit(f"checksum mismatch: {url}")
    return data


def main() -> None:
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else HERE / "out"
    cache = out / "cache"
    cache.mkdir(parents=True, exist_ok=True)
    zpath = out / "v86.zip"
    with zipfile.ZipFile(zpath, "w", zipfile.ZIP_DEFLATED) as z:
        z.write(HERE / "index.html", "index.html")
        for rel, (url, sha) in FILES.items():
            z.writestr(rel, fetch(url, sha, cache))
        z.writestr("NOTICE.txt", NOTICE)
        z.writestr("yanos.json", json.dumps(MANIFEST, ensure_ascii=False, indent=1))
    print(zpath, zpath.stat().st_size // 1024, "KB")


if __name__ == "__main__":
    main()
