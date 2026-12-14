"""Build a same-origin Pixiv thumbnail gallery for the Pages artifact."""
import argparse
import csv
from io import BytesIO
import json
from pathlib import Path
import re
import shutil
from urllib.parse import quote, urlsplit

import numpy as np
import onnxruntime as ort
from PIL import Image, ImageOps
import requests

TAG = "嘉晚饭"
PIXIV = "https://www.pixiv.net"
MODEL = "https://huggingface.co/SmilingWolf/wd-vit-tagger-v3/resolve/7f6b584d0bd3f55c4531f14ba3d4761b2bccdc0f"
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
        and item.get("pageCount") == 1
    )


class Classifier:
    def __init__(self, assets):
        assets.mkdir(parents=True, exist_ok=True)
        with requests.Session() as session:
            for name, limit in (("model.onnx", 600_000_000), ("selected_tags.csv", 2_000_000)):
                target = assets / name
                if not target.is_file():
                    partial = target.with_suffix(".part")
                    with partial.open("wb") as output:
                        transfer(session, f"{MODEL}/{name}", output, limit)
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

    def accepts(self, image):
        side = max(image.size)
        square = ImageOps.pad(image, (side, side), color="white")
        square = square.resize((self.size, self.size), Image.Resampling.BICUBIC)
        bgr = np.ascontiguousarray(np.asarray(square, dtype=np.float32)[None, :, :, ::-1])
        scores = self.model.run(None, {self.input.name: bgr})[0][0]
        general = scores[self.ratings["general"]]
        other = [scores[self.ratings[name]] for name in OTHER_RATINGS]
        return np.isfinite([general, *other]).all() and general >= .95 and max(other) <= .05


def gallery_image(session, item):
    detail = pixiv_json(session, f'/ajax/illust/{item["id"]}')
    if not public_general(detail) or detail.get("isMasked") is True:
        return None
    tags = [entry["tag"] for entry in detail["tags"]["tags"]]
    title, artist = detail["title"], detail["userName"]
    if TAG not in tags or not title.strip() or not artist.strip():
        return None
    if BLOCKED.search(" ".join([title, artist, *tags])):
        return None

    url = detail["urls"]["regular"]
    parsed = urlsplit(url)
    if parsed.scheme != "https" or parsed.netloc != "i.pximg.net":
        return None
    with BytesIO() as data:
        transfer(session, url, data, limit=6_000_000)
        data.seek(0)
        with Image.open(data) as source:
            image = ImageOps.exif_transpose(source).convert("RGBA")
            canvas = Image.new("RGBA", image.size, "white")
            canvas.alpha_composite(image)
    return canvas.convert("RGB"), title, artist


def build(destination, assets):
    destination.mkdir(parents=True, exist_ok=True)
    classifier = Classifier(assets)
    works, seen = [], set()
    with requests.Session() as session:
        session.headers.update({"Referer": PIXIV + "/", "User-Agent": "JiawanfanGallery/1.0"})
        for page in range(1, 4):
            response = pixiv_json(session, f"/ajax/search/artworks/{quote(TAG)}", mode="safe", s_mode="s_tag_full", p=page)
            items = response["illustManga"]["data"]
            for item in items:
                id_ = item.get("id", "")
                if not isinstance(id_, str) or not re.fullmatch(r"[0-9]{1,16}", id_) or id_ in seen or not public_general(item):
                    continue
                seen.add(id_)
                try:
                    candidate = gallery_image(session, item)
                except (requests.RequestException, OSError, KeyError, TypeError, ValueError, Image.DecompressionBombError) as error:
                    print(f"Skipped {id_}: {type(error).__name__}")
                    continue
                if candidate is None:
                    continue
                image, title, artist = candidate
                if not classifier.accepts(image):
                    continue
                image.thumbnail((640, 640), Image.Resampling.LANCZOS)
                image.save(destination / f"{id_}.webp", "WEBP", quality=83)
                works.append({"id": id_, "title": title, "artist": artist})
                if len(works) == 18:
                    break
            if len(works) == 18 or not items:
                break

    (destination / "index.json").write_text(json.dumps(works, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Published {len(works)} accepted previews from {len(seen)} candidates")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--site", type=Path, required=True)
    parser.add_argument("--model-cache", type=Path, required=True)
    options = parser.parse_args()
    root = Path(__file__).resolve().parent.parent
    options.site.mkdir(parents=True, exist_ok=True)
    for name in ("index.html", "disclaimer.html", "favicon.ico", "CNAME", "videoBvids.json"):
        shutil.copyfile(root / name, options.site / name)
    for name in ("css", "js"):
        shutil.copytree(root / name, options.site / name, dirs_exist_ok=True)
    # Build into a new artifact so stale or rejected images never get republished.
    destination = options.site / "gallery"
    if destination.exists():
        raise FileExistsError("Use a new site output directory for each run")
    build(destination, options.model_cache)


if __name__ == "__main__":
    main()
