"""Publish the reviewed gallery and recheck the source works without model APIs."""
import argparse
import hashlib
from concurrent.futures import ThreadPoolExecutor
import json
import os
from pathlib import Path
import re
import shutil
from urllib.error import HTTPError
from urllib.request import Request, urlopen

SURVEY_TITLE = re.compile(r"问卷|問卷")


def is_public(work_id):
    url = f"https://www.pixiv.net/ajax/illust/{work_id}"
    request = Request(url, headers={
        "User-Agent": "JiawanfanGallery/2.0",
        "Referer": "https://www.pixiv.net/",
        "Accept": "application/json",
    })
    try:
        with urlopen(request, timeout=12) as response:
            payload = json.load(response)
    except HTTPError as error:
        if error.code in (404, 410):
            return False
        raise
    if payload.get("error") is not False:
        raise RuntimeError(f"Could not verify the Pixiv record {work_id}")
    work = payload["body"]
    return (
        work.get("xRestrict") == 0
        and work.get("restrict") == 0
        and work.get("sl") == 2
        and work.get("isMasked") is not True
        and work.get("isUnlisted") is not True
        and not SURVEY_TITLE.search(work.get("title", ""))
    )


def bundle_page(directory, data_files):
    """Ship initial JSON with the page scripts to avoid serial network round trips."""
    page = directory / "index.html"
    html = page.read_text(encoding="utf-8")
    scripts = re.findall(r'<script src="([^"?]+)(?:\?[^"]*)?" defer></script>', html)
    data = {key: json.loads((directory / path).read_text(encoding="utf-8"))
            for key, path in data_files.items()}
    source = ["'use strict';", "const initialData = " + json.dumps(data, ensure_ascii=False) + ";"]
    source.extend((directory / path).read_text(encoding="utf-8") for path in scripts)
    bundle = "\n;\n".join(source)
    version = hashlib.sha256(bundle.encode()).hexdigest()[:12]
    (directory / "page.js").write_text(bundle, encoding="utf-8")
    html = re.sub(r'<script src="[^"]+" defer></script>\s*', '', html)
    html = html.replace("</head>", f'<script src="page.js?v={version}" defer></script>\n</head>')
    page.write_text(html, encoding="utf-8")


def build(root, site, revalidate):
    source = root / "gallery"
    entries = json.loads((source / "index.json").read_text(encoding="utf-8"))
    ids, keys, approved = set(), set(), []
    for entry in entries:
        work_id, key = entry["id"], entry["key"]
        if not (
            re.fullmatch(r"[0-9]{1,16}", work_id)
            and re.fullmatch(rf"{work_id}(-[2-5])?", key)
            and key not in keys
            and entry["scope"] in {"pair", "jia", "wan"}
        ):
            raise ValueError(f"Invalid reviewed gallery entry: {key}")
        if SURVEY_TITLE.search(entry["title"]):
            continue
        keys.add(key)
        ids.add(work_id)
        approved.append(entry)

    keep = ids
    if revalidate:
        ordered = sorted(ids)
        with ThreadPoolExecutor(max_workers=5) as executor:
            keep = {work_id for work_id, public in zip(ordered, executor.map(is_public, ordered)) if public}
    approved = [entry for entry in approved if entry["id"] in keep]
    if not approved:
        raise RuntimeError("Gallery validation yielded no publishable entries")

    site.mkdir(parents=True, exist_ok=False)
    for name in ("index.html", "disclaimer.html", "favicon.ico", "CNAME", "videoBvids.json"):
        shutil.copyfile(root / name, site / name)
    for name in ("css", "js", "assets"):
        shutil.copytree(root / name, site / name)
    shutil.copytree(root / "guestbook", site / "guestbook", ignore=shutil.ignore_patterns("README.md"))
    gallery = site / "gallery"
    gallery.mkdir()
    for entry in approved:
        name = f'{entry["key"]}.webp'
        shutil.copyfile(source / name, gallery / name)
    (gallery / "index.json").write_text(json.dumps(approved, ensure_ascii=False) + "\n", encoding="utf-8")
    bundle_page(site, {"gallery": "gallery/index.json", "clips": "assets/covers/index.json",
                       "videos": "videoBvids.json"})
    bundle_page(site / "guestbook", {"archive": "messages.json", "stickers": "stickers.json",
                                     "settings": "settings.json"})
    print(f"Prepared {len(approved)} reviewed thumbnails")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--site", type=Path, required=True)
    parser.add_argument("--revalidate", action="store_true")
    args = parser.parse_args()
    try:
        build(Path(__file__).resolve().parent.parent, args.site, args.revalidate)
    except HTTPError as error:
        if error.code != 429 or not args.revalidate or os.environ.get("GITHUB_EVENT_NAME") != "schedule":
            raise
        print("::warning::Pixiv rate limited gallery verification. This scheduled deployment was skipped.")
