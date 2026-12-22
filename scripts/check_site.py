#!/usr/bin/env python3
"""檢查網站 HTML 的內部連結，並可選擇檢查外部 HTTP 連結。"""

import argparse
import os
from html.parser import HTMLParser
from http.client import HTTPException
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import unquote, urlsplit
from urllib.request import Request, urlopen


ROOT = Path(__file__).resolve().parents[1]


class PageLinks(HTMLParser):
    def __init__(self, path):
        super().__init__()
        self.ids = set()
        self.links = []
        self.feed(path.read_text(encoding="utf-8"))
        self.close()

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if attrs.get("id"):
            self.ids.add(attrs["id"])
        if tag == "link" and "preconnect" in (attrs.get("rel") or "").lower().split():
            return
        for name in ("href", "src", "poster"):
            if attrs.get(name):
                self.links.append((self.getpos()[0], attrs[name].strip()))


def html_paths(root):
    for directory, subdirs, files in os.walk(root):
        subdirs[:] = sorted(set(subdirs) - {".git", ".venv"})
        for name in sorted(files):
            if name.endswith(".html"):
                yield Path(directory) / name


def internal_error(root, source, url, pages):
    path = unquote(url.path)
    if not path:
        target = source
    elif path.startswith("/"):
        target = root / path.lstrip("/")
    else:
        target = source.parent / path
    target = target.resolve()
    if not target.is_relative_to(root):
        return "檔案超出網站目錄"
    if target.is_dir():
        target /= "index.html"
    if not target.is_file():
        return "檔案不存在"
    if url.fragment and target.suffix == ".html":
        if target not in pages:
            pages[target] = PageLinks(target)
        if unquote(url.fragment) not in pages[target].ids:
            return "錨點不存在"
    return None


def request_status(url, method):
    try:
        request = Request(url, method=method, headers={"User-Agent": "SiteLinkCheck/1.0"})
        with urlopen(request, timeout=10) as response:
            return response.status, None
    except HTTPError as error:
        if error.fp is not None:
            error.close()
        return error.code, f"HTTP {error.code}"
    except (OSError, HTTPException, ValueError) as error:
        return None, str(error)


def external_error(url):
    status, _ = request_status(url, "HEAD")
    if status is not None and 200 <= status < 300:
        return None, None

    status, error = request_status(url, "GET")
    if status is not None and 200 <= status < 300:
        return None, None

    host = urlsplit(url).hostname or ""
    linkedin_blocked = status == 999 and (host == "linkedin.com" or host.endswith(".linkedin.com"))
    if linkedin_blocked or (host == "pca.st" and status == 403):
        return "警告", f"HTTP {status}（擋機器人）"
    return "壞連結", error or f"HTTP {status}"


def check_site(root, online):
    pages = {path: PageLinks(path) for path in html_paths(root)}
    external_results = {}
    broken = 0
    for source, page in list(pages.items()):
        for line, link in page.links:
            label = "壞連結"
            try:
                url = urlsplit(link)
            except ValueError:
                error = "網址格式錯誤"
            else:
                if url.scheme in {"http", "https"} or (not url.scheme and url.netloc):
                    if not online:
                        continue
                    key = url._replace(scheme=url.scheme or "https", fragment="").geturl()
                    if key not in external_results:
                        external_results[key] = external_error(key)
                    label, error = external_results[key]
                elif url.scheme:
                    continue  # mailto、tel、data 等無網站檔案可驗證。
                else:
                    try:
                        error = internal_error(root, source, url, pages)
                    except (OSError, ValueError) as exc:
                        error = f"無法解析站內路徑：{exc}"
            if error:
                print(f"{label}: {source.relative_to(root)}:{line} {link}（{error}）")
                broken += label == "壞連結"
    print(f"壞連結數: {broken}")
    return int(broken > 0)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--online", action="store_true", help="同時檢查外部 HTTP 連結")
    return check_site(ROOT, parser.parse_args().online)


if __name__ == "__main__":
    raise SystemExit(main())
