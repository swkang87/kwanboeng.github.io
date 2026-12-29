# home-dashboard v1.0.0 | 제품 코드 규칙과 배포 파일 인코딩을 읽기 전용으로 검사한다.
import hashlib
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
checks = []
failures = []


def check(ok, name, detail=None):
    checks.append({"name": name, "passed": bool(ok), "detail": detail})
    if not ok:
        failures.append(name)


def run():
    names = ["index.html", "dashboard.jsx", "dashboard.css", "home-data.mock.js", "README.md", "CHANGELOG.md"]
    texts = {}
    hashes = {}
    for name in names:
        file = ROOT / name
        check(file.is_file(), "file exists: " + name)
        if not file.is_file():
            continue
        raw = file.read_bytes()
        hashes[name] = hashlib.sha256(raw).hexdigest()
        check(not raw.startswith(b"\xef\xbb\xbf"), "UTF-8 without BOM: " + name)
        try:
            texts[name] = raw.decode("utf-8", errors="strict")
            check(True, "valid UTF-8: " + name)
        except UnicodeDecodeError:
            check(False, "valid UTF-8: " + name)
            continue
        check(re.search(rb"(?<!\r)\n|\r(?!\n)", raw) is None, "CRLF only: " + name)
        check(re.search(r"[A-Za-z]:[\\/]Users[\\/]", texts[name], re.I) is None, "no personal PC path: " + name)
    if not all(name in texts for name in names):
        return finish(hashes)
    jsx = texts["dashboard.jsx"]
    code = jsx + "\n" + texts["home-data.mock.js"]
    rules = {
        "optional chaining": r"\?\.",
        "unbound catch": r"\}\s*catch\s*\{",
        "JSX async or await": r"\b(?:async|await)\b",
        "HTML string injection": r"\b(?:innerHTML|dangerouslySetInnerHTML)\b",
        "direct data storage or fetch": r"\b(?:fetch|localStorage|sessionStorage|XMLHttpRequest|indexedDB)\b",
        "ES module or npm loader": r"(?:^|[;{}]\s*)\s*(?:import|export)\s|\brequire\s*\(",
        "UTC date splitting": r"toISOString\s*\([^)]*\)\s*\.\s*split\s*\(\s*['\"]T['\"]",
        "JSX immediate arrow invocation": r"\(\s*\(\s*\)\s*=>[\s\S]{0,1200}?\}\s*\)\s*\(\s*\)",
    }
    counts = {}
    for name, pattern in rules.items():
        target = jsx if name in ("JSX async or await", "JSX immediate arrow invocation") else code
        count = len(re.findall(pattern, target, re.M))
        counts[name] = count
        check(count == 0, "forbidden syntax: " + name, count)
    check(re.search(r"관보|Kwanbonas|부산|연산동", code + texts["dashboard.css"], re.I) is None, "product contains no real company or location")
    check(re.search(r"window\.HomeDashboard\s*=", jsx) is not None, "single documented dashboard entry point")
    check(re.search(r"<script\b[^>]*type=[\"']text/babel[\"'][^>]*src=[\"']dashboard\.jsx[\"']", texts["index.html"], re.I) is not None, "JSX loaded with text/babel script")
    css = re.sub(r"/\*[\s\S]*?\*/|url\([^)]*\)|['\"][^'\"]*['\"]", "", texts["dashboard.css"])
    classes = sorted(set(re.findall(r"\.([a-zA-Z_][a-zA-Z0-9_-]*)", css)))
    bad_classes = [name for name in classes if not name.startswith("hd-")]
    check(bool(classes) and not bad_classes, "all CSS classes use hd- prefix", bad_classes)
    color_declarations = []
    for declaration in re.findall(r"([^{};]+:[^{};]+)[;}]", css):
        property_name, value = declaration.split(":", 1)
        if not property_name.strip().startswith("--") and re.search(r"#[0-9a-f]{3,8}\b|\b(?:rgb|hsl)a?\(", value, re.I):
            color_declarations.append(declaration.strip())
    check(not color_declarations, "literal palette colors remain in CSS variables", color_declarations)
    scripts = re.findall(r"<script\b[^>]*src=[\"'](https?://[^\"']+)[\"']", texts["index.html"], re.I)
    expected = {
        "https://unpkg.com/react@18.3.1/umd/react.production.min.js",
        "https://unpkg.com/react-dom@18.3.1/umd/react-dom.production.min.js",
        "https://unpkg.com/@babel/standalone@7.26.10/babel.min.js",
    }
    check(set(scripts) == expected and len(scripts) == 3, "only three pinned permitted external libraries", scripts)
    finish(hashes, counts)


def finish(hashes, counts=None):
    result = {"passed": not failures, "checks": len(checks), "failures": failures, "details": checks, "forbiddenCounts": counts or {}, "sourceHashes": hashes}
    output = ROOT / "tests" / "static-results.json"
    output.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8", newline="\n")
    print(json.dumps({"passed": result["passed"], "checks": result["checks"], "failures": failures}, ensure_ascii=False))
    if failures:
        raise SystemExit(1)


if __name__ == "__main__":
    run()
