#!/usr/bin/env python3
"""依 home/works.json 生成 index.html 裡的作品相關段落（主打卡、作品站、導覽、數量）。

新增、移除或調整作品只改 home/works.json，再執行本程式；--check 只檢查是否已同步。
生成結果是靜態 HTML，沒有 JavaScript 或 3D 時一樣看得到。
"""

import html
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DIGITS = "零一二三四五六七八九"


def chinese(n):
    if n < 10:
        return DIGITS[n]
    tens, ones = divmod(n, 10)
    return (DIGITS[tens] if tens > 1 else "") + "十" + (DIGITS[ones] if ones else "")


def attr(value):
    return html.escape(value, quote=True)


def plain(title):
    return title.replace("<wbr>", "")


def numbered(cfg):
    return [(i, w) for i, w in enumerate(cfg["works"], 1)]


def meta(cfg):
    names = "、".join(w["meta_name"] for w in cfg["works"])
    return f'<meta name="description" content="{cfg["meta_prefix"]}{names}。">'


def features(cfg):
    by_id = {w["id"]: (i, w) for i, w in numbered(cfg)}
    cards = []
    for work_id in cfg["featured"]:
        num, work = by_id[work_id]
        card = work["feature"]
        cards.append(
            f'          <a class="feature" href="#{work_id}">\n'
            f'            {card["thumb"]}\n'
            f'            <span class="feature-copy">\n'
            f'              <span class="feature-num">FEATURED {num:02d}</span>\n'
            f'              <strong>{card["title"]}</strong>\n'
            f'              <span class="feature-desc">{card["desc"]}</span>\n'
            f'            </span>\n'
            f'          </a>')
    return (f'        <nav class="hero-features" id="featured" aria-label="{chinese(len(cards))}個主打作品">\n'
            + "\n".join(cards) + "\n        </nav>")


def quick(cfg):
    rest = [(i, w) for i, w in numbered(cfg) if w["id"] not in cfg["featured"]]
    links = "\n".join(f'            <a href="#{w["id"]}">{i:02d} {w["quick"]}</a>' for i, w in rest)
    return (f'          <nav class="hero-quick" aria-label="其餘{chinese(len(rest))}個作品">\n'
            + links + "\n          </nav>")


def hero_sub(cfg):
    return f'          <p class="hero-sub">{cfg["hero_sub"].format(count=chinese(len(cfg["works"])))}</p>'


def link_item(link):
    if "pill" in link:
        return f'              <li><span class="muted-pill">{link["pill"]}</span></li>'
    cls = "btn-link accent" if link.get("accent") else "btn-link"
    external = ' target="_blank" rel="noopener noreferrer"' if link["href"].startswith("http") else ""
    return f'              <li><a class="{cls}" href="{link["href"]}"{external}>{link["text"]}</a></li>'


def station(cfg, num, work):
    work_id, title = work["id"], work["title"]
    extra = f' data-short="{attr(work["short"])}"'
    if work_id == cfg["big"]:
        extra += " data-big"
    if work_id in cfg["featured"]:
        extra += " data-featured"
    if work.get("shape"):
        extra += f' data-shape="{work["shape"]}"'
    lines = [f'      <!-- Station {num}: FEATURED {num:02d} -->']
    if num == 1:
        lines.append('      <div class="runway" aria-hidden="true"></div>\n')
    elif work.get("shape"):
        lines.append('      <div class="runway runway-shape" aria-hidden="true"></div>\n')
    lines += [
        f'      <article class="station stop" id="{work_id}" data-station="{num}" data-kind="work"{extra} aria-labelledby="title-{work_id}">',
        '        <div class="stop-inner">',
        '          <div class="stop-copy">',
        f'            <p class="stop-status"><span class="stop-num">FEATURED {num:02d}</span><span class="stop-state">{work["state"]}</span></p>',
        f'            <h2 id="title-{work_id}">{title}</h2>',
        f'            <p class="work-description">{work["desc"]}</p>',
        '            <ul class="tags">',
        *[f'              <li>{tag}</li>' for tag in work["tags"]],
        '            </ul>',
        '            <ul class="link-list">',
        *[link_item(link) for link in work["links"]],
        '            </ul>',
        '            <details class="work-details">',
        f'              <summary>展開技術重點（{len(work["points"])} 項）</summary>',
        f'              <div class="detail-body" id="details-{work_id}">',
        '                <ul class="points">',
        *[f'                  <li>{point}</li>' for point in work["points"]],
        '                </ul>',
        '              </div>',
        '            </details>',
        '          </div>',
        '          <figure class="screen">',
        '            <div class="screen-preview">',
        work["preview"],
        '            </div>',
        f'            <button class="screen-open" type="button" aria-label="展開{plain(title)}的技術重點" aria-expanded="false" aria-controls="details-{work_id}"><span>展開技術重點</span></button>',
        '          </figure>',
        '        </div>',
        '      </article>',
    ]
    return "\n".join(lines)


def stations(cfg):
    return "\n\n".join(station(cfg, i, w) for i, w in numbered(cfg))


def net_open(cfg):
    return (f'      <section class="station net-stage" id="network" data-station="{len(cfg["works"]) + 1}" '
            'data-kind="net" aria-labelledby="network-title">')


def galaxy_projects(cfg):
    order = cfg["featured"]
    ranked = sorted(cfg["works"], key=lambda w: order.index(w["id"]) if w["id"] in order else len(order))
    items = "".join(f'<li><a href="#{w["id"]}">{w["short"]}</a></li>' for w in ranked)
    return f'    <ul>{items}<li><a href="#podcast">Podcast</a></li><li><a href="#other">其他作品</a></li></ul>'


def galaxy_hint(cfg):
    return f'<small>{chinese(len(cfg["works"]))}個作品，大星球是主打作品</small>'


def other_lead(cfg):
    return f'            <p class="panel-lead">{cfg["other_lead"].format(count=chinese(len(cfg["works"])))}</p>'


def rail(cfg):
    links = ['        <a href="#hero" aria-label="首頁"><span>00</span></a>']
    links += [f'        <a href="#{w["id"]}" aria-label="FEATURED {i:02d} {w["rail"]}"><span>{i:02d}</span></a>'
              for i, w in numbered(cfg)]
    links.append('        <a href="#network" aria-label="分類星系"><span>NET</span></a>')
    return "\n".join(links)


BLOCKS = {
    "meta": meta, "features": features, "quick": quick, "hero-sub": hero_sub,
    "stations": stations, "net": net_open, "galaxy-projects": galaxy_projects,
    "galaxy-hint": galaxy_hint, "other-lead": other_lead, "rail": rail,
}


def render(source, cfg):
    for name, build in BLOCKS.items():
        pattern = re.compile(rf"(<!-- build:{name} -->)(.*?)(<!-- /build:{name} -->)", re.S)
        if len(pattern.findall(source)) != 1:
            raise SystemExit(f"index.html 需要恰好一組 build:{name} 標記")
        content = build(cfg)
        # 整行區塊前後換行；行內區塊（galaxy-hint）直接接上
        wrapped = content if name == "galaxy-hint" else f"\n{content}\n"
        source = pattern.sub(lambda m: m.group(1) + wrapped + m.group(3), source)
    return source


def main():
    cfg = json.loads((ROOT / "home" / "works.json").read_text(encoding="utf-8"))
    path = ROOT / "index.html"
    current = path.read_text(encoding="utf-8")
    expected = render(current, cfg)
    if "--check" in sys.argv:
        if current != expected:
            print("index.html 與 home/works.json 不同步，請執行 python3 scripts/build_home.py")
            return 1
        return 0
    path.write_text(expected, encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
