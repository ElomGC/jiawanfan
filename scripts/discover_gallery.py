"""Record public Pixiv candidates for review; never publish them to the site."""
import json
from pathlib import Path
import re
from urllib.parse import quote, urlencode
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parent.parent
QUERIES = ("嘉晚饭", "嘉然 向晚", "嘉然", "向晚")
EXCLUDED = re.compile(r"问卷|問卷|R[- ]?18", re.I)


def search(term):
    query = urlencode({"mode":"safe", "s_mode":"s_tag_full", "order":"date_d", "p":1})
    url = f"https://www.pixiv.net/ajax/search/artworks/{quote(term)}?{query}"
    request = Request(url, headers={
        "User-Agent": "JiawanfanGallery/2.1",
        "Referer": "https://www.pixiv.net/",
        "Accept": "application/json",
    })
    with urlopen(request, timeout=12) as response:
        payload = json.load(response)
    if payload.get("error") is not False:
        raise RuntimeError("Pixiv search did not return public results")
    return payload["body"]["illustManga"]["data"]


def main():
    reviewed = json.loads((ROOT / "gallery" / "index.json").read_text(encoding="utf-8"))
    known = {row["id"] for row in reviewed}
    candidates = []
    for term in QUERIES:
        for item in search(term):
            id_ = item.get("id", "")
            title = item.get("title", "")
            tags = item.get("tags", [])
            if not (
                isinstance(id_, str) and re.fullmatch(r"[0-9]{1,16}", id_) and id_ not in known
                and item.get("xRestrict") == 0 and item.get("restrict") == 0 and item.get("sl") == 2
                and item.get("illustType") == 0 and item.get("pageCount") == 1
                and item.get("isMasked") is not True and item.get("isUnlisted") is not True
                and not EXCLUDED.search(" ".join([title, *tags]))
            ):
                continue
            known.add(id_)
            candidates.append({"id": id_, "source": f"https://www.pixiv.net/artworks/{id_}"})
    Path("gallery-candidates.json").write_text(json.dumps(candidates[:80], ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"{min(len(candidates), 80)} candidates for frame-level review")


if __name__ == "__main__":
    main()
