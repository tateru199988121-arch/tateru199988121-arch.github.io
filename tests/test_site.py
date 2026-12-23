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


SITE_ORIGIN = "https://tateru199988121-arch.github.io"
PUBLIC_PAGES = sorted(
    path
    for path in ROOT.rglob("*.html")
    if not {".git", ".venv"}.intersection(path.relative_to(ROOT).parts)
)


@pytest.mark.parametrize("page_path", PUBLIC_PAGES, ids=lambda p: str(p.relative_to(ROOT)))
def test_page_seo_and_open_graph(page_path):
    """W05：每頁須有 canonical、og:title、og:description、og:url 與站內絕對路徑 og:image。"""
    page = Page(page_path)
    rel = page_path.relative_to(ROOT).as_posix()
    expected_url = f"{SITE_ORIGIN}/" if rel == "index.html" else f"{SITE_ORIGIN}/{rel}"

    canonicals = [
        (el.attrs.get("href") or "").strip()
        for el in page.root.descendants("link")
        if "canonical" in (el.attrs.get("rel") or "").lower().split()
    ]
    assert canonicals == [expected_url], f"{rel} canonical 不正確: {canonicals}"

    og = {}
    for meta in page.root.descendants("meta"):
        prop = (meta.attrs.get("property") or "").strip().lower()
        if prop.startswith("og:"):
            og[prop] = (meta.attrs.get("content") or "").strip()

    for field_name in ("og:title", "og:description", "og:url", "og:image"):
        assert og.get(field_name), f"{rel} 缺少或為空: {field_name}"

    assert og["og:url"] == expected_url, f"{rel} og:url 與 canonical 不一致: {og['og:url']}"
    assert og["og:image"].startswith(f"{SITE_ORIGIN}/"), (
        f"{rel} og:image 須為本站絕對網址: {og['og:image']}"
    )
    image_rel = og["og:image"][len(SITE_ORIGIN) + 1 :]
    assert (ROOT / image_rel).is_file(), f"{rel} og:image 指向不存在的檔案: {image_rel}"


def test_project_mobile_architecture_flow(project):
    """W03：每個主打作品頁架構區須提供窄螢幕逐步流程版（<ol class="arch-flow-mobile">）。"""
    sections = [
        el for el in project.root.descendants() if el.attrs.get("id") == "architecture"
    ]
    assert sections, '缺少 id="architecture" 區塊'
    flows = [
        ol
        for section in sections
        for ol in section.descendants("ol")
        if "arch-flow-mobile" in (ol.attrs.get("class") or "").split()
    ]
    assert flows, "架構區塊缺少窄螢幕逐步流程版 <ol class=\"arch-flow-mobile\">"
    steps = [li for li in flows[0].descendants("li")]
    assert len(steps) >= 3, f"逐步流程步驟數過少: {len(steps)}"


@pytest.mark.parametrize("page_path", PUBLIC_PAGES, ids=lambda p: str(p.relative_to(ROOT)))
def test_toggle_buttons_have_fixed_accessible_names(page_path):
    """W04：主題與光場切換按鈕須有固定可存取名稱（aria-label）與有效 aria-pressed。"""
    page = Page(page_path)
    for btn in page.root.descendants("button"):
        classes = set((btn.attrs.get("class") or "").split())
        if "theme-toggle" in classes:
            assert btn.attrs.get("aria-label") == "深色模式"
            assert btn.attrs.get("aria-pressed") in {"true", "false"}
        if "fx-toggle" in classes:
            assert btn.attrs.get("aria-label") == "背景光場特效"
            assert btn.attrs.get("aria-pressed") in {"true", "false"}


@pytest.mark.parametrize("page_path", PUBLIC_PAGES, ids=lambda p: str(p.relative_to(ROOT)))
def test_images_have_lazy_and_dimensions(page_path):
    """W06：圖片須具備 loading="lazy" 以及正整數 width／height 以避免版面跳動。"""
    page = Page(page_path)
    for img in page.root.descendants("img"):
        src = img.attrs.get("src")
        assert img.attrs.get("loading") == "lazy", f"圖片缺少 loading='lazy': {src}"
        w = img.attrs.get("width") or ""
        h = img.attrs.get("height") or ""
        assert w.isdigit() and int(w) > 0, f"圖片缺少有效 width: {src}"
        assert h.isdigit() and int(h) > 0, f"圖片缺少有效 height: {src}"


def test_project_navigation_consistency():
    """W08：所有主打作品頁的跨作品導覽列連結集合與順序須完全一致。"""
    expected_set = {path.name for path in PROJECTS}
    reference_order = None
    for path in PROJECTS:
        page = Page(path)
        navs = [
            nav
            for nav in page.root.descendants("nav")
            if nav.attrs.get("aria-label") == "其他主打作品"
        ]
        assert len(navs) == 1, f"{path.name} 缺少唯一「其他主打作品」導覽列"
        anchors = list(navs[0].descendants("a"))
        hrefs = [a.attrs.get("href") for a in anchors]
        assert set(hrefs) == expected_set, f"{path.name} 導覽連結集合不一致: {hrefs}"
        if reference_order is None:
            reference_order = hrefs
        else:
            assert hrefs == reference_order, f"{path.name} 導覽順序與基準頁不同: {hrefs}"
        current = [
            a.attrs.get("href")
            for a in anchors
            if a.attrs.get("aria-current") == "page"
        ]
        assert current == [path.name], f"{path.name} aria-current='page' 標記不正確: {current}"


def test_tour_synced_with_projects():
    """W08：tour.html 作品清單、標題計數與 meta description 須與實際主打作品數同步。"""
    page = Page(ROOT / "tour.html")
    tour_lists = [
        ol for ol in page.root.descendants("ol") if ol.attrs.get("id") == "tour-list"
    ]
    assert len(tour_lists) == 1, "tour.html 缺少 #tour-list"
    rows = [
        li
        for li in tour_lists[0].children
        if li.tag == "li" and "tour-row" in (li.attrs.get("class") or "").split()
    ]
    assert len(rows) == len(PROJECTS), f"tour.html 作品數 ({len(rows)}) 與作品頁數 ({len(PROJECTS)}) 不符"

    linked_projects = set()
    for row in rows:
        for a in row.descendants("a"):
            href = (a.attrs.get("href") or "").split("#", 1)[0]
            if href.startswith("projects/") and href.endswith(".html"):
                linked_projects.add(PurePosixPath(href).name)
    assert linked_projects == {p.name for p in PROJECTS}

    desc = next(
        (
            (m.attrs.get("content") or "")
            for m in page.root.descendants("meta")
            if (m.attrs.get("name") or "").lower() == "description"
        ),
        "",
    )
    assert str(len(PROJECTS)) in desc, f"tour.html meta description 未反映作品數 {len(PROJECTS)}: {desc}"
    assert "AI 每日日報" in desc and "費用報銷稽核工具" in desc, (
        f"tour.html meta description 遺漏新增作品: {desc}"
    )
    assert f"01–{len(PROJECTS):02d}" in "".join(page.text)


def test_html_structure_lint():
    """W07：全站所有公開 HTML 必須通過標準庫結構與引用 lint。"""
    import runpy

    ns = runpy.run_path(str(ROOT / "scripts" / "lint_html.py"))
    assert ns["lint_site"](ROOT) == 0


def test_external_link_status_classification(monkeypatch):
    """W07：外部連結檢查須區分 403／999（警告）與 404（壞連結）。"""
    import runpy

    ns = runpy.run_path(str(ROOT / "scripts" / "check_site.py"))
    responses = {
        "https://example.com/ok": (200, None),
        "https://example.com/bot-403": (403, "HTTP 403"),
        "https://www.linkedin.com/in/demo": (999, "HTTP 999"),
        "https://example.com/missing": (404, "HTTP 404"),
    }
    monkeypatch.setitem(
        ns["external_error"].__globals__,
        "request_status",
        lambda url, method: responses[url],
    )

    assert ns["external_error"]("https://example.com/ok") == (None, None)
    assert ns["external_error"]("https://example.com/bot-403")[0] == "警告"
    assert ns["external_error"]("https://www.linkedin.com/in/demo")[0] == "警告"
    assert ns["external_error"]("https://example.com/missing")[0] == "壞連結"


ALL_PROJECT_PAGES = sorted((ROOT / "projects").glob("*.html"))


@pytest.mark.parametrize("path", ALL_PROJECT_PAGES, ids=lambda path: path.name)
def test_og_image_belongs_to_own_project(path):
    """2026-12 Opus 複審：og:image 不得借用其他作品截圖。
    規則：檔案必須位於 assets/<該頁檔名去掉 .html>/，或是中性站方圖 assets/og-default.png，且檔案存在。"""
    page = Page(path)
    values = [
        element.attrs.get("content", "")
        for element in page.root.descendants("meta")
        if element.attrs.get("property") == "og:image"
    ]
    assert len(values) == 1, "每頁需恰有一個 og:image"
    url = urlsplit(values[0])
    rel = PurePosixPath(unquote(url.path).lstrip("/"))
    own = PurePosixPath("assets") / path.stem
    assert rel == PurePosixPath("assets/og-default.png") or rel.parent == own, (
        f"og:image {rel} 不屬於 {own}/ 也不是 assets/og-default.png"
    )
    assert (ROOT / rel).is_file(), f"og:image 檔案不存在：{rel}"
