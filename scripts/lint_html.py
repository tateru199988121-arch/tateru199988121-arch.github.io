#!/usr/bin/env python3
"""以 Python 標準庫檢查全站公開 HTML 的基本結構與可存取性引用。"""

import os
import re
from html.parser import HTMLParser
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
VOID_TAGS = {
    "area", "base", "br", "col", "embed", "hr", "img", "input", "link",
    "meta", "param", "source", "track", "wbr",
}
URL_REF_RE = re.compile(r"url\(#([^)\s]+)\)")


class HtmlStructureLinter(HTMLParser):
    def __init__(self, rel_path: str):
        super().__init__(convert_charrefs=True)
        self.rel_path = rel_path
        self.errors: list[str] = []
        self.has_doctype = False
        self.stack: list[tuple[str, int]] = []
        self.ids: dict[str, int] = {}
        self.aria_refs: list[tuple[int, str, str]] = []
        self.url_refs: list[tuple[int, str]] = []
        self.has_html_lang = False
        self.has_head = False
        self.has_body = False
        self.has_main = False
        self.title_text: list[str] = []
        self.in_title = False
        self.h1_count = 0

    def _err(self, line: int, msg: str) -> None:
        self.errors.append(f"{self.rel_path}:{line} {msg}")

    def handle_decl(self, decl: str) -> None:
        if decl.strip().lower() == "doctype html":
            self.has_doctype = True

    def _check_attrs(self, tag: str, attrs: list[tuple[str, str | None]], line: int) -> dict[str, str]:
        seen: set[str] = set()
        attr_map: dict[str, str] = {}
        for name, val in attrs:
            key = name.lower()
            if key in seen:
                self._err(line, f"<{tag}> 重複屬性: {key}")
            seen.add(key)
            attr_map[key] = "" if val is None else val

        if "id" in attr_map:
            el_id = attr_map["id"].strip()
            if not el_id:
                self._err(line, f"<{tag}> 含空白 id 屬性")
            elif el_id in self.ids:
                self._err(line, f"重複的 id='{el_id}'（前次於第 {self.ids[el_id]} 行）")
            else:
                self.ids[el_id] = line

        for aria_attr in ("aria-labelledby", "aria-describedby"):
            if aria_attr in attr_map:
                for token in attr_map[aria_attr].split():
                    self.aria_refs.append((line, aria_attr, token))

        for val in attr_map.values():
            for ref_id in URL_REF_RE.findall(val):
                self.url_refs.append((line, ref_id))

        if tag == "html" and attr_map.get("lang", "").strip():
            self.has_html_lang = True
        elif tag == "head":
            self.has_head = True
        elif tag == "body":
            self.has_body = True
        elif tag == "main":
            self.has_main = True
        elif tag == "h1":
            self.h1_count += 1
        elif tag == "img" and not attr_map.get("src", "").strip():
            self._err(line, "<img> 缺少非空 src")

        return attr_map

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        line = self.getpos()[0]
        tag_l = tag.lower()
        self._check_attrs(tag_l, attrs, line)
        if tag_l == "title" and any(t == "head" for t, _ in self.stack):
            self.in_title = True
        if tag_l not in VOID_TAGS:
            self.stack.append((tag_l, line))

    def handle_startendtag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        line = self.getpos()[0]
        self._check_attrs(tag.lower(), attrs, line)

    def handle_endtag(self, tag: str) -> None:
        line = self.getpos()[0]
        tag_l = tag.lower()
        if tag_l == "title":
            self.in_title = False
        if tag_l in VOID_TAGS:
            self._err(line, f"空元素 </{tag_l}> 不應有閉合標籤")
            return
        if not self.stack:
            self._err(line, f"多餘的閉合標籤 </{tag_l}>")
            return
        top_tag, top_line = self.stack[-1]
        if top_tag == tag_l:
            self.stack.pop()
            return
        # 嘗試找上層配對並回報未關閉的內層標籤
        for idx in range(len(self.stack) - 2, -1, -1):
            if self.stack[idx][0] == tag_l:
                unclosed = self.stack[idx + 1 :]
                for utag, uline in unclosed:
                    self._err(uline, f"標籤 <{utag}> 未正確閉合（在第 {line} 行遇到 </{tag_l}>）")
                del self.stack[idx:]
                return
        self._err(line, f"找不到對應開啟標籤的 </{tag_l}>（目前堆疊頂端為第 {top_line} 行的 <{top_tag}>）")

    def handle_data(self, data: str) -> None:
        if self.in_title:
            self.title_text.append(data)

    def finalize(self) -> list[str]:
        if not self.has_doctype:
            self._err(1, "缺少 <!doctype html>")
        if not self.has_html_lang:
            self._err(1, "缺少 <html lang='...'>")
        if not self.has_head:
            self._err(1, "缺少 <head>")
        if not "".join(self.title_text).strip():
            self._err(1, "缺少非空 <title>")
        if not self.has_body:
            self._err(1, "缺少 <body>")
        if not self.has_main:
            self._err(1, "缺少 <main>")
        if self.h1_count != 1:
            self._err(1, f"每頁應恰好有 1 個 <h1>，目前找到 {self.h1_count} 個")
        for utag, uline in self.stack:
            self._err(uline, f"檔案結尾仍有未閉合標籤 <{utag}>")
        for line, attr, ref_id in self.aria_refs:
            if ref_id not in self.ids:
                self._err(line, f"{attr} 指向不存在的 id='{ref_id}'")
        for line, ref_id in self.url_refs:
            if ref_id not in self.ids:
                self._err(line, f"SVG url(#{ref_id}) 指向不存在的 id")
        return self.errors


def html_paths(root: Path):
    for directory, subdirs, files in os.walk(root):
        subdirs[:] = sorted(set(subdirs) - {".git", ".venv"})
        for name in sorted(files):
            if name.endswith(".html"):
                yield Path(directory) / name


def lint_site(root: Path) -> int:
    total_files = 0
    all_errors: list[str] = []
    for path in html_paths(root):
        total_files += 1
        rel = path.relative_to(root).as_posix()
        linter = HtmlStructureLinter(rel)
        linter.feed(path.read_text(encoding="utf-8"))
        linter.close()
        all_errors.extend(linter.finalize())
    for err in all_errors:
        print(f"HTML 結構錯誤: {err}")
    print(f"已檢查 HTML 頁數: {total_files}，錯誤數: {len(all_errors)}")
    return int(len(all_errors) > 0)


if __name__ == "__main__":
    raise SystemExit(lint_site(ROOT))
