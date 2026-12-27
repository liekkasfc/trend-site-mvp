"""Overlay the planning-kit offer onto the verified live Pages snapshot.

Usage: python3 scripts/prepare-planning-kit-release.py BASE.tar.gz SUPPORT_URL OUTPUT_DIR
Never deploy the repository's older public/ tree as the current live site.
"""

import hashlib
import html
import json
import sys
import tarfile
from pathlib import Path
from urllib.parse import urlparse

BASE_SHA256 = "fdff59de67a1173715ff39fc86db686e6b41241c4be1bb11d1ab79566ac6d512"
PRODUCT_URL = "https://automiora.com/planning-kit/"
PROJECT_ROOT = Path(__file__).resolve().parent.parent
PAGE_TEMPLATE = PROJECT_ROOT / "docs/automiora-storefront/publish.html"


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def files(root: Path) -> dict[str, str]:
    return {str(p.relative_to(root)): sha256(p) for p in root.rglob("*") if p.is_file()}


def support_link(value: str) -> str:
    parsed = urlparse(value)
    if parsed.scheme == "mailto" and parsed.path and "@" in parsed.path and not parsed.query:
        label = parsed.path
    elif parsed.scheme == "https" and parsed.hostname and not parsed.username and not parsed.password:
        label = "the store support page"
    else:
        raise SystemExit("Support contact must be a verified https URL or mailto address")
    return f'<a href="{html.escape(value, quote=True)}">{html.escape(label)}</a>'


def replace_once(source: str, old: str, new: str, label: str) -> str:
    if source.count(old) != 1:
        raise SystemExit(f"Expected one {label}; found {source.count(old)}")
    return source.replace(old, new)


def main(baseline_name: str, support: str, output_name: str) -> None:
    baseline = Path(baseline_name)
    output = Path(output_name)
    if sha256(baseline) != BASE_SHA256:
        raise SystemExit("Baseline archive differs from verified live snapshot; refresh and review before building")
    if output.exists():
        raise SystemExit("Output already exists; choose a new path")
    output.mkdir(parents=True)
    site = output / "site"
    with tarfile.open(baseline, "r:gz") as archive:
        members = [m for m in archive.getmembers() if not m.name.startswith("._") and "/._" not in m.name]
        roots = {m.name.split("/")[0] for m in members}
        if len(roots) != 1 or any(m.issym() or m.islnk() or ".." in Path(m.name).parts for m in members):
            raise SystemExit("Unsafe baseline archive")
        archive.extractall(output, members=members, filter="data")
    extracted = output / next(iter(roots))
    extracted.rename(site)
    before = files(site)
    page = PAGE_TEMPLATE.read_text()
    page = replace_once(page, "<!-- SUPPORT_CONTACT -->", support_link(support), "support placeholder")
    if "Launch candidate" in page or "Checkout available at launch" in page:
        raise SystemExit("Review-only content remains in published page")
    if '<meta name="robots" content="index,follow">' not in page or f'href="{PRODUCT_URL}"' not in page:
        raise SystemExit("Published page lacks indexability or canonical URL")
    product_path = site / "planning-kit/index.html"
    product_path.parent.mkdir()
    product_path.write_text(page)

    template_path = site / "templates/index.html"
    template_page = template_path.read_text()
    new_section = ('<section aria-label="Editable paid planning kit" style="border:1px solid #416455;'
                   'padding:1.5rem;margin:1.5rem 0;background:#19372e">'
                   '<h2>Ready for the full editable planning kit?</h2>'
                   '<p>Get the workbook, storyboard, prompts, review checklist, budget and filled example for $9.90 USD once.</p>'
                   '<p><a href="/planning-kit/">View the planning kit and purchase terms</a></p></section>')
    template_page = replace_once(template_page, "<main>", "<main>\n" + new_section, "templates main")
    template_path.write_text(template_page)
    if 'href="/planning-kit/"' not in template_page or not (site / "templates/index.html").is_file():
        raise SystemExit("Public entry link missing")

    sitemap_path = site / "sitemap.xml"
    sitemap = sitemap_path.read_text()
    if PRODUCT_URL in sitemap:
        raise SystemExit("Product URL already exists in baseline sitemap")
    sitemap = replace_once(sitemap, "</urlset>", f"  <url><loc>{PRODUCT_URL}</loc></url>\n</urlset>", "sitemap ending")
    sitemap_path.write_text(sitemap)
    if not (site / "planning-kit/index.html").is_file() or sitemap.count(PRODUCT_URL) != 1:
        raise SystemExit("Product route is incomplete")

    after = files(site)
    changed = {name: after[name] for name in after if before.get(name) != after[name]}
    if set(changed) != {"planning-kit/index.html", "templates/index.html", "sitemap.xml"}:
        raise SystemExit(f"Unexpected changed files: {sorted(changed)}")
    if any(after.get(name) != digest for name, digest in before.items() if name not in changed):
        raise SystemExit("Baseline file changed unexpectedly")
    if (site / "ops").exists() or (site / "generated/pipeline-report.json").exists():
        raise SystemExit("Internal files appeared in deployment artifact")
    with tarfile.open(output / "site.tar.gz", "w:gz") as archive:
        archive.add(site, arcname="site")
    manifest = {
        "base_archive_sha256": BASE_SHA256,
        "site_archive_sha256": sha256(output / "site.tar.gz"),
        "site_files": len(after),
        "preserved_files": len(before) - 2,
        "changed_files": changed,
        "product_url": PRODUCT_URL,
        "support_contact": support,
        "production_deployment_performed": False,
    }
    (output / "MANIFEST.json").write_text(json.dumps(manifest, indent=2) + "\n")
    print(json.dumps(manifest, indent=2))


if __name__ == "__main__":
    if len(sys.argv) != 4:
        raise SystemExit("Usage: prepare-planning-kit-release.py BASE.tar.gz SUPPORT_URL OUTPUT_DIR")
    main(sys.argv[1], sys.argv[2], sys.argv[3])
