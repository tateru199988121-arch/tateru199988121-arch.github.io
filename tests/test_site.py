"""依交接檔與 task-01 的網站完成條件，離線驗收公開 HTML 頁面。"""

from dataclasses import dataclass, field
from html.parser import HTMLParser
from pathlib import Path, PurePosixPath
from urllib.parse import unquote, urljoin, urlsplit

import pytest


ROOT = Path(__file__).resolve().parents[1]
PROJECTS = sorted(
    path for path in (ROOT / "projects").glob("*.html") if path.name != "kusomimi.html"
)
VOID_TAGS = {
    "area", "base", "br", "col", "embed", "hr", "img", "input", "link",
    "meta", "param", "source", "track", "wbr",
}


@dataclass
class Element:
    tag: str
    attrs: dict
    children: list = field(default_factory=list)

    def descendants(self, tag=None):
        for child in self.children:
            if tag is None or child.tag == tag:
                yield child
            yield from child.descendants(tag)


class Page(HTMLParser):
    def __init__(self, path):
        super().__init__()
        self.root = Element("document", {})
        self.stack = [self.root]
        self.text = []
        self.feed(path.read_text(encoding="utf-8"))
        self.close()

    def handle_starttag(self, tag, attrs):
        element = Element(tag, dict(attrs))
        self.stack[-1].children.append(element)
        if tag not in VOID_TAGS:
            self.stack.append(element)

    def handle_startendtag(self, tag, attrs):
        self.stack[-1].children.append(Element(tag, dict(attrs)))

    def handle_endtag(self, tag):
        for index in range(len(self.stack) - 1, 0, -1):
            if self.stack[index].tag == tag:
                del self.stack[index:]
                break

    def handle_data(self, data):
        if self.stack[-1].tag not in {"script", "style"}:
            self.text.append(data)

    def hrefs(self):
        for anchor in self.root.descendants("a"):
            if anchor.attrs.get("href"):
                yield anchor.attrs["href"].strip()


@pytest.fixture(scope="module", params=PROJECTS, ids=lambda path: path.name)
def project(request):
    return Page(request.param)


def test_project_viewport_and_language(project):
    """依「手機與電腦都能看」及 task-01 規定，檢查 viewport 與繁體中文頁面語言。"""
    assert any(
        (element.attrs.get("name") or "").lower() == "viewport"
        for element in project.root.descendants("meta")
    ), '缺少 <meta name="viewport">'
    assert any(
        element.attrs.get("lang") == "zh-Hant" for element in project.root.descendants("html")
    ), '缺少 <html lang="zh-Hant">'


def test_project_architecture(project):
    """依「每個展示作品都有…架構圖」，檢查架構區塊內有具備替代文字的圖。"""
    sections = [
        element for element in project.root.descendants() if element.attrs.get("id") == "architecture"
    ]
    assert sections, '缺少 id="architecture" 區塊'

    for section in sections:
        for svg in section.descendants("svg"):
            if svg.attrs.get("role") == "img" and any(child.tag == "title" for child in svg.children):
                return
        if any((image.attrs.get("alt") or "").strip() for image in section.descendants("img")):
            return
    pytest.fail('架構區塊須含 role="img" 且有 <title> 的 <svg>，或 alt 非空的 <img>')


def test_project_demo(project):
    """依「可開的 demo 或截圖」及 task-01 規定，作品頁至少有一部影片或兩張圖片。
    spec 補充（2026-12-22 主管）：expense-audit 是純 CLI，demo 即真實終端機輸出；依據：該頁「真實指令與輸出」。"""
    has_video = any(project.root.descendants("video"))
    image_count = sum(1 for _ in project.root.descendants("img"))
    # 純 CLI 作品（無圖形介面）的 demo 是真實終端機輸出，頁面標示「真實指令與輸出」且至少 3 個 <pre>
    terminal_demo = "真實指令與輸出" in "".join(project.text) and sum(1 for _ in project.root.descendants("pre")) >= 3
    assert has_video or image_count >= 2 or terminal_demo, "至少需要一個 <video>、兩個 <img>，或純 CLI 作品的真實終端機輸出"


def test_project_repository(project):
    """依「正確的 repo 連結」及 task-01 規定，檢查作品的 GitHub 連結或原始碼狀態。"""
    urls = [urlsplit(href) for href in project.hrefs()]
    if "原始碼整理中" in "".join(project.text):
        assert not any(
            (url.hostname or "") == "github.com" or (url.hostname or "").endswith(".github.com") for url in urls
        ), '標示「原始碼整理中」時不得包含 GitHub 連結'
    else:
        prefix = "/tateru199988121-arch/"
        assert any(
            url.scheme == "https"
            and url.netloc == "github.com"
            and url.path.startswith(prefix)
            and url.path[len(prefix):].strip("/")
            for url in urls
        ), "缺少指向 https://github.com/tateru199988121-arch/ 下的 repo 連結"


def test_project_image_alt(project):
    """依 task-01 的圖片替代文字要求，作品頁的每張圖片都須有非空 alt。"""
    missing_alt = [
        image.attrs.get("src")
        for image in project.root.descendants("img")
        if not (image.attrs.get("alt") or "").strip()
    ]
    assert not missing_alt, f"圖片缺少非空 alt: {missing_alt}"


def test_site_has_no_credential_literals():
    """依 task-01 的全站檢查要求，所有公開 HTML 都不得含指定的憑證字面值。"""
    forbidden = ("sk-", "AIza", "ghp_", "api_key=")
    violations = []
    for path in sorted(ROOT.rglob("*.html")):
        relative = path.relative_to(ROOT)
        if {".git", ".venv"}.intersection(relative.parts):
            continue
        source = path.read_text(encoding="utf-8")
        violations.extend((str(relative), literal) for literal in forbidden if literal in source)
    assert not violations, f"頁面含禁止的憑證字面值: {violations}"


def test_homepage_project_links():
    """依「每個展示作品都有清楚說明」及 task-01 的首頁作品卡雙向連結要求。"""
    targets = set()
    for href in Page(ROOT / "index.html").hrefs():
        url = urlsplit(href)
        if url.scheme or url.netloc:
            continue
        path = PurePosixPath(urljoin("/index.html", unquote(url.path)).lstrip("/"))
        if path.parent == PurePosixPath("projects") and path.suffix == ".html":
            targets.add(path)

    broken = sorted(str(path) for path in targets if not (ROOT / path).is_file())
    assert not broken, f"首頁連到不存在的作品頁: {broken}"
    missing = sorted(
        str(path.relative_to(ROOT)) for path in PROJECTS if path.relative_to(ROOT) not in targets
    )
    assert not missing, f"首頁缺少作品頁連結: {missing}"
