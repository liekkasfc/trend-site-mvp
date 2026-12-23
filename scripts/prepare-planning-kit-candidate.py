"""Repackage the verified sample ZIP with approved candidate terms.

Usage: python3 scripts/prepare-planning-kit-candidate.py SOURCE.zip OUTPUT.zip
The workbook, CSV, and Markdown template bytes are copied unchanged.
"""

import sys
from copy import copy
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

EXPECTED_SOURCE_SHA256 = "1f715cae27648d0107be5d0ec69c4a9101f685a5f10a7761220f58a3a29ed468"
LICENSE = """# Automiora SaaS Demo Planning Kit License

This license applies to one purchased copy of the Automiora SaaS Demo Planning Kit.

You may copy, edit, and use the templates in your own projects and in projects for your clients. You may give clients finished work made with the kit.

You may not resell, sublicense, publish, share, or distribute the original templates or editable derivatives as standalone templates or a competing template pack.

You may request a full refund within seven days of purchase through the merchant's checkout receipt or by emailing support@xentiora.com. When a full refund succeeds, your download access is revoked.

The kit is provided as editable planning material. Third-party tools, credits, and video production services are not included.
"""


def main(source_name: str, output_name: str) -> None:
    import hashlib

    source = Path(source_name)
    output = Path(output_name)
    if source.resolve() == output.resolve():
        raise SystemExit("Source and output must differ")
    if hashlib.sha256(source.read_bytes()).hexdigest() != EXPECTED_SOURCE_SHA256:
        raise SystemExit("Source ZIP hash differs from the accepted ZIP")
    output.parent.mkdir(parents=True, exist_ok=True)
    with ZipFile(source) as original, ZipFile(output, "w", ZIP_DEFLATED) as candidate:
        names = original.namelist()
        start_names = [name for name in names if name.endswith("/START-HERE.md")]
        if len(start_names) != 1:
            raise SystemExit("Expected exactly one START-HERE.md")
        start_name = start_names[0]
        root = start_name.removesuffix("START-HERE.md")
        candidate_root = root.replace("-Sample/", "/")
        if candidate_root == root:
            raise SystemExit("Expected sample archive root missing")
        for item in original.infolist():
            content = original.read(item.filename)
            if item.filename == start_name:
                text = content.decode("utf-8")
                old = "> **Draft Notice**: This is a private sample draft created for Automiora (`automiora.com`). Pricing, storefront licensing, and public release details are intentionally omitted pending merchant terms confirmation."
                if text.count(old) != 1:
                    raise SystemExit("Expected draft notice missing or duplicated")
                text = text.replace(old, "**Purchase terms:** USD $9.90 one-time. See `LICENSE.md` for client use, redistribution, and seven-day refund terms.")
                text = text.replace("(Sample Draft v1.0)", "(v1.0 launch candidate)")
                content = text.encode("utf-8")
            candidate_item = copy(item)
            candidate_item.filename = item.filename.replace(root, candidate_root, 1)
            candidate.writestr(candidate_item, content)
        license_info = ZipInfo(candidate_root + "LICENSE.md", date_time=(2026, 12, 6, 0, 0, 0))
        license_info.compress_type = ZIP_DEFLATED
        candidate.writestr(license_info, LICENSE.encode("utf-8"))
    with ZipFile(source) as original, ZipFile(output) as candidate:
        for name in original.namelist():
            if name == start_name:
                continue
            target_name = name.replace(root, candidate_root, 1)
            if original.read(name) != candidate.read(target_name):
                raise SystemExit(f"Accepted content changed: {name}")
        if "Draft Notice" in candidate.read(candidate_root + "START-HERE.md").decode("utf-8"):
            raise SystemExit("Draft notice remains in candidate ZIP")
    print(f"candidate={output} sha256={hashlib.sha256(output.read_bytes()).hexdigest()}")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit("Usage: prepare-planning-kit-candidate.py SOURCE.zip OUTPUT.zip")
    main(sys.argv[1], sys.argv[2])
