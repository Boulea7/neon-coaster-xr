#!/usr/bin/env python3
"""Verify a Neon Coaster XR APK against the PICO OS 6 / Vibe Lab package gates.

Checks (same assertions as the CI workflow, factored out for local use):
  * APK is a valid zip and contains the offline WebXR bundle
    (assets/web/index.html plus at least one .js chunk);
  * every native library is arm64-v8a, ZIP_STORED (uncompressed) and its
    ELF64 PT_LOAD segments are 16 KB page aligned (p_align >= 0x4000);
  * the PXRC-Package-R1001 icon set is present: exactly 3 icon_3d_layer_*.png
    and 3 icon_3d_sdf_*.png, each a 1024x1024 PNG.

zipalign -c -P 16 is run separately by the caller (it needs the Android
build-tools binary). Stdlib only; Python 3.

Usage:
  python3 android/tools/verify_apk.py --apk <apk> --res-dir <res dir>
"""

from __future__ import annotations

import argparse
import pathlib
import struct
import sys
import zipfile


def fail(messages: list[str], message: str) -> None:
    messages.append(message)


def verify_apk(apk_path: pathlib.Path, res_dir: pathlib.Path) -> list[str]:
    errors: list[str] = []
    if not apk_path.is_file():
        return [f"APK not found: {apk_path}"]
    if not res_dir.is_dir():
        return [f"res directory not found: {res_dir}"]

    with zipfile.ZipFile(apk_path, "r") as zf:
        names = zf.namelist()
        html_assets = [n for n in names if n.startswith("assets/web/") and n.endswith("index.html")]
        js_assets = [n for n in names if n.startswith("assets/web/") and n.endswith(".js")]
        if not html_assets:
            fail(errors, "Missing offline bundled assets/web/index.html inside APK")
        if not js_assets:
            fail(errors, "Missing offline bundled JS chunks inside APK")

        sos = [n for n in names if n.endswith(".so")]
        abis = sorted({n.split("/")[1] for n in sos if n.startswith("lib/")})
        if abis and abis != ["arm64-v8a"]:
            fail(errors, f"Unexpected ABIs: {abis} (expected only arm64-v8a)")

        for name in sos:
            info = zf.getinfo(name)
            if info.compress_type != zipfile.ZIP_STORED:
                fail(errors, f"{name} must be uncompressed (ZIP_STORED), got compress_type={info.compress_type}")
                continue
            data = zf.read(name)
            if data[:4] != b"\x7fELF":
                continue
            if data[4] != 2:
                fail(errors, f"{name}: not ELF64 (EI_CLASS={data[4]})")
                continue
            e_phoff = struct.unpack_from("<Q", data, 32)[0]
            e_phentsize = struct.unpack_from("<H", data, 54)[0]
            e_phnum = struct.unpack_from("<H", data, 56)[0]
            for i in range(e_phnum):
                off = e_phoff + i * e_phentsize
                p_type = struct.unpack_from("<I", data, off)[0]
                if p_type == 1:  # PT_LOAD
                    p_align = struct.unpack_from("<Q", data, off + 48)[0]
                    if p_align < 16384 or p_align % 16384 != 0:
                        fail(errors, f"{name}: PT_LOAD p_align={p_align} (requires 16 KB multiple)")

    layers = sorted(res_dir.rglob("icon_3d_layer_*.png"))
    sdfs = sorted(res_dir.rglob("icon_3d_sdf_*.png"))
    if len(layers) != 3:
        fail(errors, f"Expected 3 icon_3d_layer_*.png, got {len(layers)}")
    if len(sdfs) != 3:
        fail(errors, f"Expected 3 icon_3d_sdf_*.png, got {len(sdfs)}")
    for p in layers + sdfs:
        data = p.read_bytes()
        if data[:8] != b"\x89PNG\r\n\x1a\n":
            fail(errors, f"{p}: is not a PNG")
            continue
        width, height = struct.unpack_from(">II", data, 16)
        if (width, height) != (1024, 1024):
            fail(errors, f"{p}: expected 1024x1024, got {width}x{height}")

    if not errors:
        print(
            f"Verified {apk_path}: offline WebXR bundle ({len(html_assets)} html, "
            f"{len(js_assets)} js), 16KB ELF alignment ({len(sos)} native libs, ABIs={abis}), "
            f"and PXRC-Package-R1001 icons ({len(layers)} layers, {len(sdfs)} SDFs)."
        )
    return errors


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apk", required=True, type=pathlib.Path)
    parser.add_argument("--res-dir", required=True, type=pathlib.Path)
    args = parser.parse_args()
    errors = verify_apk(args.apk, args.res_dir)
    if errors:
        for e in errors:
            print(f"FAIL: {e}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
