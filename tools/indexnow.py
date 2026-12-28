"""바뀐 공개 페이지 주소를 IndexNow 로 알린다(Bing·네이버 등 참여 검색엔진이 함께 받는다).

사용: python tools/indexnow.py <이전 커밋> <새 커밋> [--dry-run]
      python tools/indexnow.py --all [--dry-run]

- 보낼 수 있는 주소는 sitemap.xml 에 있는 주소뿐이다(사내 화면은 절대 보내지 않는다).
- 열쇠 = 저장소 맨 위 <32자>.txt (이름과 내용이 같은 공개 값, 비밀이 아님).
- 배포가 끝나 실제 사이트 내용이 저장소와 같아진 주소만 보낸다.
"""
import json
import re
import subprocess
import sys
import time
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parent.parent
ENDPOINT = "https://api.indexnow.org/indexnow"
WAIT_SECONDS = 600
UA = {"User-Agent": "indexnow-notify/1.0", "Cache-Control": "no-cache"}


def find_key():
    for p in ROOT.glob("*.txt"):
        if re.fullmatch(r"[0-9a-f]{32}", p.stem) and p.read_text("utf-8").strip() == p.stem:
            return p.stem
    raise SystemExit("IndexNow 열쇠 파일이 없습니다.")


def sitemap_urls():
    ns = {"s": "http://www.sitemaps.org/schemas/sitemap/0.9"}
    tree = ET.parse(ROOT / "sitemap.xml")
    return [e.text.strip() for e in tree.findall(".//s:loc", ns)]


def file_of(url):
    path = urlparse(url).path.lstrip("/")
    return path + "index.html" if path == "" or path.endswith("/") else path


def changed_files(old, new):
    out = subprocess.run(["git", "diff", "--name-only", old, new], cwd=ROOT,
                         check=True, capture_output=True, text=True).stdout
    return set(out.splitlines())


def fetch(url):
    req = urllib.request.Request(url + "?indexnow=%d" % time.time(), headers=UA)
    with urllib.request.urlopen(req, timeout=20) as r:
        return r.read()


def same(url, name):
    try:
        live = fetch(url)
    except (urllib.error.URLError, TimeoutError):
        return False
    return live.replace(b"\r\n", b"\n") == (ROOT / name).read_bytes().replace(b"\r\n", b"\n")


def wait_live(targets):
    """targets = {주소: 파일}. 제한 시간 안에 실제 사이트와 같아진 주소만 돌려준다."""
    left, end = dict(targets), time.time() + WAIT_SECONDS
    while left:
        left = {u: f for u, f in left.items() if not same(u, f)}
        if not left or time.time() > end:
            break
        time.sleep(15)
    for u in left:
        print("아직 배포되지 않아 뺌:", u)
    return [u for u in targets if u not in left]


def submit(host, key, urls):
    body = json.dumps({"host": host, "key": key,
                       "keyLocation": "https://%s/%s.txt" % (host, key),
                       "urlList": urls}).encode("utf-8")
    req = urllib.request.Request(ENDPOINT, data=body, method="POST", headers={
        "Content-Type": "application/json; charset=utf-8", "User-Agent": UA["User-Agent"]})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status, r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode("utf-8", "replace")


def main(argv):
    dry = "--dry-run" in argv
    args = [a for a in argv if a != "--dry-run"]
    key, pages = find_key(), {u: file_of(u) for u in sitemap_urls()}
    if args == ["--all"]:
        targets = pages
    elif len(args) == 2:
        changed = changed_files(*args)
        # 열쇠를 처음 넣거나 바꾼 때는 모든 공개 페이지를 한 번 알린다.
        targets = pages if key + ".txt" in changed else {
            u: f for u, f in pages.items() if f in changed}
    else:
        raise SystemExit(__doc__)
    if not targets:
        print("바뀐 공개 페이지가 없어 보내지 않습니다.")
        return 0
    print("\n".join(targets))
    if dry:
        return 0
    host = urlparse(next(iter(targets))).netloc
    if not wait_live({"https://%s/%s.txt" % (host, key): key + ".txt"}):
        return 1
    urls = wait_live(targets)
    if not urls:
        return 1
    status, text = submit(host, key, urls)
    print("IndexNow 응답 %d, 주소 %d개 %s" % (status, len(urls), text[:300]))
    return 0 if status in (200, 202) and len(urls) == len(targets) else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
