"""Build a same-origin Pixiv thumbnail gallery for the Pages artifact."""
import argparse
import csv
from concurrent.futures import ThreadPoolExecutor, as_completed
from io import BytesIO
from hashlib import sha256
import json
from pathlib import Path
import re
import shutil
from urllib.parse import quote, urlsplit

import numpy as np
import onnxruntime as ort
from PIL import Image, ImageOps
import requests

PAIR_TAGS = {"嘉晚饭", "嘉晚飯", "嘉晚", "ジャーワンファン"}
JIA_TAGS = {"嘉然", "嘉然今天吃什么", "Diana"}
WAN_TAGS = {"向晚", "向晚大魔王", "Ava"}
SEARCHES = {
    "pair": ("嘉晚饭", "嘉晚飯", "嘉然 向晚", "嘉然今天吃什么 向晚大魔王", "嘉晚"),
    "jia": ("嘉然", "嘉然今天吃什么"),
    "wan": ("向晚", "向晚大魔王"),
}
TARGET = 100
PIXIV = "https://www.pixiv.net"
MODEL = "https://huggingface.co/SmilingWolf/wd-vit-tagger-v3/resolve/7f6b584d0bd3f55c4531f14ba3d4761b2bccdc0f"
SECOND_MODEL = "https://huggingface.co/onnx-community/nsfw_image_detection-ONNX/resolve/1ceb3c7fe1e9f3f2507e6df577437f23a9149fd5/onnx/model_quantized.onnx"
BLOCKED = re.compile(r"r[\s_-]*18|nsfw|成人向|性表現|露出|裸|下着|色情|泳装|水着", re.I)
OTHER_RATINGS = ("sensitive", "questionable", "explicit")
Image.MAX_IMAGE_PIXELS = 16_000_000


def transfer(session, url, target, limit):
    with session.get(url, timeout=(10, 45), stream=True) as result:
        result.raise_for_status()
        size = 0
        for chunk in result.iter_content(128 * 1024):
            size += len(chunk)
            if size > limit:
                raise ValueError("Download exceeded size limit")
            target.write(chunk)


def pixiv_json(session, path, **params):
    response = session.get(PIXIV + path, params=params, timeout=(8, 15))
    response.raise_for_status()
    data = response.json()
    if data["error"] is not False:
        raise ValueError("Pixiv returned an error")
    return data["body"]


def public_general(item):
    return (
        item.get("xRestrict") == 0
        and item.get("restrict") == 0
        and item.get("sl") == 2
        and item.get("illustType") == 0
        and type(item.get("pageCount")) is int
        and 1 <= item["pageCount"] <= 16
    )


class Classifier:
    def __init__(self, assets):
        assets.mkdir(parents=True, exist_ok=True)
        with requests.Session() as session:
            for name, url, limit in (
                ("model.onnx", f"{MODEL}/model.onnx", 600_000_000),
                ("selected_tags.csv", f"{MODEL}/selected_tags.csv", 2_000_000),
                ("falconsai.onnx", SECOND_MODEL, 120_000_000),
            ):
                target = assets / name
                if not target.is_file():
                    partial = target.with_suffix(".part")
                    with partial.open("wb") as output:
                        transfer(session, url, output, limit)
                    partial.replace(target)
        with (assets / "selected_tags.csv").open(encoding="utf-8", newline="") as labels:
            self.ratings = {
                row["name"]: index
                for index, row in enumerate(csv.DictReader(labels))
                if row["category"] == "9"
            }
        settings = ort.SessionOptions()
        settings.intra_op_num_threads = 2
        self.model = ort.InferenceSession(str(assets / "model.onnx"), settings, providers=["CPUExecutionProvider"])
        self.input = self.model.get_inputs()[0]
        self.size = self.input.shape[1]
        self.second = ort.InferenceSession(str(assets / "falconsai.onnx"), settings, providers=["CPUExecutionProvider"])
        self.second_input = self.second.get_inputs()[0].name

    def accepts(self, image):
        side = max(image.size)
        square = ImageOps.pad(image, (side, side), color="white")
        square = square.resize((self.size, self.size), Image.Resampling.BICUBIC)
        bgr = np.ascontiguousarray(np.asarray(square, dtype=np.float32)[None, :, :, ::-1])
        scores = self.model.run(None, {self.input.name: bgr})[0][0]
        general = scores[self.ratings["general"]]
        other = [scores[self.ratings[name]] for name in OTHER_RATINGS]
        sensitive, questionable, explicit = other
        if not (
            np.isfinite([general, *other]).all()
            and general >= .80 and sensitive <= .22
            and max(questionable, explicit) <= .012
        ):
            return False

        # Falconsai expects RGB in CHW order, with channels normalized to [-1, 1].
        resized = image.resize((224, 224), Image.Resampling.BILINEAR)
        rgb = np.ascontiguousarray((np.asarray(resized, dtype=np.float32) / 127.5 - 1).transpose(2, 0, 1)[None])
        normal, nsfw = self.second.run(None, {self.second_input: rgb})[0][0]
        return np.isfinite([normal, nsfw]).all() and normal - nsfw >= 3.9


def gallery_images(session, item, scope):
    detail = pixiv_json(session, f'/ajax/illust/{item["id"]}')
    if not public_general(detail) or detail.get("isMasked") is True:
        return None
    tags = [entry["tag"] for entry in detail["tags"]["tags"]]
    title, artist = detail["title"], detail["userName"]
    tag_set = set(tags)
    has_jia = bool(tag_set & JIA_TAGS)
    has_wan = bool(tag_set & WAN_TAGS)
    paired = bool(tag_set & PAIR_TAGS) or (has_jia and has_wan)
    matches = paired if scope == "pair" else (has_jia and not paired if scope == "jia" else has_wan and not paired)
    if not matches or not title.strip() or not artist.strip():
        return []
    if BLOCKED.search(" ".join([title, artist, *tags])):
        return []

    urls = [detail["urls"]["regular"]]
    if detail["pageCount"] > 1:
        pages = pixiv_json(session, f'/ajax/illust/{item["id"]}/pages')
        if not isinstance(pages, list) or len(pages) != detail["pageCount"]:
            return []
        urls = [page["urls"]["regular"] for page in pages[:5]]

    images = []
    for page, url in enumerate(urls):
        parsed = urlsplit(url)
        if parsed.scheme != "https" or parsed.netloc != "i.pximg.net":
            continue
        try:
            with BytesIO() as data:
                transfer(session, url, data, limit=6_000_000)
                data.seek(0)
                with Image.open(data) as source:
                    image = ImageOps.exif_transpose(source).convert("RGBA")
                    canvas = Image.new("RGBA", image.size, "white")
                    canvas.alpha_composite(image)
            images.append((page, canvas.convert("RGB"), title, artist))
        except (requests.RequestException, OSError, Image.DecompressionBombError, ValueError):
            continue
    return images


def pixiv_session():
    session = requests.Session()
    session.headers.update({"Referer": PIXIV + "/", "User-Agent": "JiawanfanGallery/1.0"})
    return session


def search_tag(tag, max_pages, order):
    results = []
    successful = False
    with pixiv_session() as session:
        for page in range(1, max_pages + 1):
            try:
                response = pixiv_json(session, f"/ajax/search/artworks/{quote(tag)}", mode="safe", s_mode="s_tag_full", order=order, p=page)
                items = response["illustManga"]["data"]
                successful = True
            except (requests.RequestException, KeyError, TypeError, ValueError) as error:
                print(f"Search unavailable for {tag}: {type(error).__name__}")
                break
            if not items:
                break
            results.extend(
                item for item in items
                if isinstance(item.get("id"), str)
                and re.fullmatch(r"[0-9]{1,16}", item["id"])
                and public_general(item)
                and item.get("isUnlisted") is not True
                and item.get("isMasked") is not True
            )
    return successful, results


def get_candidates(scope):
    unique = {}
    available = False
    pages = 12 if scope == "pair" else 14
    with ThreadPoolExecutor(max_workers=5) as executor:
        orders = ("date_d",) if scope == "pair" else ("date_d", "date")
        probes = [executor.submit(search_tag, tag, pages, order)
                  for order in orders for tag in SEARCHES[scope]]
        for probe in probes:
            successful, items = probe.result()
            available |= successful
            for item in items:
                unique.setdefault(item["id"], item)
    if not available:
        raise RuntimeError(f"All Pixiv searches failed for {scope}")
    print(f"{scope}: {len(unique)} unique candidates", flush=True)
    return list(unique.values())


def download_candidate(item, scope):
    try:
        with pixiv_session() as session:
            return gallery_images(session, item, scope) or []
    except (requests.RequestException, OSError, KeyError, TypeError, ValueError, Image.DecompressionBombError) as error:
        print(f'Skipped {item["id"]}: {type(error).__name__}')
        return []


def image_fingerprint(image):
    small = ImageOps.contain(image, (96, 96), Image.Resampling.LANCZOS)
    return sha256(f"{small.width}x{small.height}:".encode() + small.tobytes()).digest()


def sift(scope, destination, classifier, fingerprints, goal):
    accepted = []
    if goal < 1:
        return accepted
    candidates = get_candidates(scope)
    def check(item):
        return [(page, image, title, artist)
                for page, image, title, artist in download_candidate(item, scope)
                if classifier.accepts(image)]

    with ThreadPoolExecutor(max_workers=6) as executor:
        for start in range(0, len(candidates), 18):
            batch = candidates[start:start + 18]
            pending = {executor.submit(check, item): item for item in batch}
            for completed in as_completed(pending):
                item = pending[completed]
                for page, image, title, artist in completed.result():
                    fingerprint = image_fingerprint(image)
                    if fingerprint in fingerprints:
                        continue
                    fingerprints.add(fingerprint)
                    id_ = item["id"]
                    key = f"{id_}-{page + 1}" if page else id_
                    image.thumbnail((800, 800), Image.Resampling.LANCZOS)
                    image.save(destination / f"{key}.webp", "WEBP", quality=83)
                    accepted.append({"id": id_, "key": key, "scope": scope, "title": title, "artist": artist})
                    if len(accepted) == goal:
                        break
                if len(accepted) == goal:
                    for job in pending:
                        job.cancel()
                    break
            if len(accepted) == goal:
                break
    print(f"{scope}: {len(accepted)} accepted", flush=True)
    return accepted


def publish_index(destination, works):
    pending = destination / "index.tmp"
    pending.write_text(json.dumps(works, ensure_ascii=False) + "\n", encoding="utf-8")
    pending.replace(destination / "index.json")


def build(destination, assets, goal=TARGET):
    destination.mkdir(parents=True, exist_ok=True)
    classifier = Classifier(assets)
    fingerprints = set()
    pairs = sift("pair", destination, classifier, fingerprints, goal)
    publish_index(destination, pairs)
    remaining = goal - len(pairs)
    if remaining:
        jia = sift("jia", destination, classifier, fingerprints, (remaining + 1) // 2)
        wan = sift("wan", destination, classifier, fingerprints, remaining // 2)
        balanced = list(zip(jia, wan))
        solo = [work for two in balanced for work in two]
        if len(jia) > len(balanced):
            solo.append(jia[len(balanced)])
        elif len(wan) > len(balanced):
            solo.append(wan[len(balanced)])
        works = pairs + solo
        allowed = {entry["key"] for entry in works}
        for image in destination.glob("*.webp"):
            if image.stem not in allowed:
                image.unlink()
        publish_index(destination, works)
    else:
        works = pairs
    print(f"Built {len(works)} accepted images ({len(pairs)} paired)", flush=True)
    return len(works)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--site", type=Path, required=True)
    parser.add_argument("--model-cache", type=Path, required=True)
    parser.add_argument("--target", type=int, choices=range(1, TARGET + 1), default=TARGET)
    parser.add_argument("--minimum", type=int, default=0)
    options = parser.parse_args()
    if not 0 <= options.minimum <= options.target:
        parser.error("--minimum must be between 0 and --target")
    root = Path(__file__).resolve().parent.parent
    options.site.mkdir(parents=True, exist_ok=True)
    for name in ("index.html", "disclaimer.html", "favicon.ico", "CNAME", "videoBvids.json"):
        shutil.copyfile(root / name, options.site / name)
    for name in ("css", "js", "assets"):
        shutil.copytree(root / name, options.site / name, dirs_exist_ok=True)
    # Build into a new artifact so stale or rejected images never get republished.
    destination = options.site / "gallery"
    if destination.exists():
        raise FileExistsError("Use a new site output directory for each run")
    count = build(destination, options.model_cache, options.target)
    if count < options.minimum:
        raise RuntimeError(f"Only {count} cleared previews; deployment requires {options.minimum}")


if __name__ == "__main__":
    main()
