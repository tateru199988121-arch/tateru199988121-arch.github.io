"""星球首頁上線的完成條件。期望值依 2026-12-24 交接檔（含「補充」段）手寫，不取自系統輸出。"""

import json
import re
import subprocess
import sys
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
INDEX = (ROOT / "index.html").read_text(encoding="utf-8")

# 交接「拿掉地端 Agent」後首頁留下的作品，依原站序
WORKS = ["ai-daily-digest", "ai-intake", "appliance-cs", "partpilot",
         "sop-rag-eval", "meeting-actions", "expense-audit"]


class Tags(HTMLParser):
    def __init__(self):
        super().__init__()
        self.tags = []
        self.feed(INDEX)

    def handle_starttag(self, tag, attrs):
        self.tags.append((tag, dict(attrs)))


TAGS = Tags().tags


def classed(name):
    return [a for _, a in TAGS if name in (a.get("class") or "").split()]


def test_no_local_agent_anywhere_public():
    """交接 2：「地端 Agent 全部拿掉…星系裡的星球、星圖索引、作品頁導覽、tour、測試、README」。"""
    needles = ("local-agent", "local_agent", "地端求職", "地端 Agent", "地端助理")
    files = [p for p in ROOT.rglob("*")
             if p.suffix in {".html", ".js", ".json", ".css", ".md", ".mjs"}
             and ".git" not in p.parts and "vendor" not in p.parts and p.parent.name != "tests"]
    hits = [(str(p.relative_to(ROOT)), n) for p in files for n in needles
            if n in p.read_text(encoding="utf-8")]
    assert not hits, hits
    assert not (ROOT / "projects" / "local-agent.html").exists()
    assert not (ROOT / "assets" / "local-agent").exists()


def test_stations_and_rail_are_numbered_without_gaps():
    """補充 3：「右側導覽原本是 00–08，編號和導覽要重新連號，不能跳號」→ 7 個作品＝00–07。"""
    stops = [a for _, a in TAGS if a.get("data-kind") == "work"]
    assert [a["id"] for a in stops] == WORKS
    assert [a["data-station"] for a in stops] == [str(i) for i in range(1, 8)]
    net = next(a for _, a in TAGS if a.get("data-kind") == "net")
    assert net["data-station"] == "8"
    rail = INDEX.split('<nav class="flight-rail"')[1].split("</nav>")[0]
    assert re.findall(r"<span>(\w+)</span>", rail) == [f"{i:02d}" for i in range(8)] + ["NET"]
    assert re.findall(r'class="stop-num">FEATURED (\d+)<', INDEX) == [f"{i:02d}" for i in range(1, 8)]


def test_third_feature_card_is_intake():
    """補充 1：第三張主打卡換成 AI 需求評估助理。"""
    assert [a["href"] for a in classed("feature")] == ["#ai-daily-digest", "#partpilot", "#ai-intake"]


def test_counts_match_remaining_works():
    """補充 2：「八個…作品的那句要依實際留下的作品重寫，數量照實寫」→ 七個。"""
    assert "八個" not in INDEX
    assert "七個聚焦 LLM 工程實作" in INDEX
    assert 'aria-label="其餘四個作品"' in INDEX


def test_interview_links_and_method_present():
    """交接 3：首頁「AI 每日新聞（Live）」「做法」與各作品、履歷連結不能倒退。"""
    hrefs = [a.get("href") for t, a in TAGS if t == "a"]
    assert "https://aidailycast.com/" in hrefs and "AI 每日新聞（Live）" in INDEX
    assert '<a href="#method">做法</a>' in INDEX
    assert "resume.pdf" in hrefs
    for work in WORKS:
        assert f"projects/{work}.html" in hrefs


def test_index_matches_config():
    """補充 3：之後把作品加回來只改設定檔 → index.html 必須等於 home/works.json 的生成結果。"""
    ids = [w["id"] for w in json.loads((ROOT / "home" / "works.json").read_text(encoding="utf-8"))["works"]]
    assert ids == WORKS
    done = subprocess.run([sys.executable, str(ROOT / "scripts" / "build_home.py"), "--check"],
                          capture_output=True, text=True)
    assert done.returncode == 0, done.stdout + done.stderr


def test_scripts_have_no_hardcoded_station_numbers():
    """補充 3：加回作品不必改程式 → 站號一律由 DOM 推導。"""
    scene = (ROOT / "home" / "js" / "scene.js").read_text(encoding="utf-8")
    main = (ROOT / "home" / "js" / "main.js").read_text(encoding="utf-8")
    assert not re.search(r"NET_STATION\s*=\s*\d", scene)
    assert not re.search(r"station:\s*\d", scene)
    assert "8.3" not in main


def test_three_license_shipped():
    """交接 4：「three.js 的授權檔要保留」。"""
    assert (ROOT / "home" / "vendor" / "three" / "LICENSE").is_file()


def test_vault_jump_scrolls_instantly():
    """交接 3：首頁「做法」要能用。實測：平滑捲動時抽屜在捲到節點網前開啟，隨即被關掉。"""
    main = (ROOT / "home" / "js" / "main.js").read_text(encoding="utf-8")
    calls = re.findall(r"#network'\)\.scrollIntoView\(\{ behavior: '(\w+)'", main)
    assert calls == ["instant", "instant"]


def test_scene_transitions_follow_net_station():
    """補充 3：節點網的轉場要跟著站數走。實測：寫死 8.55（原本第 9 站）時，剩 7 個作品星系永遠不出現。"""
    scene = (ROOT / "home" / "js" / "scene.js").read_text(encoding="utf-8")
    # 進度值超過 1.5 的門檻只能寫成相對節點網站號的算式
    fixed = re.findall(r"(?:progress\s*[<>]=?\s*|smooth\()((?:[2-9]|\d\d)(?:\.\d+)?)[\s,;)]", scene)
    assert not fixed, f"寫死的站號：{fixed}"


def test_other_works_orbit_follows_work_count():
    """補充 3：加回兩個作品也不能讓星球互撞（Opus 審查：寫死 10.2 時，9 個作品的軌道 10.3 會重疊）。"""
    config = (ROOT / "home" / "js" / "galaxy-config.js").read_text(encoding="utf-8")
    other = next(line for line in config.splitlines() if "id: 'other'" in line)
    assert "orbit:" not in other
    assert "Math.max(...nodes.map(n => n.orbit || 0)) + 1.3" in config


def test_mode_rechecked_after_loading():
    """交接「上線前要過的關」：慢速網路下載入中改變視窗寬度，載完要重新判斷模式。"""
    main = (ROOT / "home" / "js" / "main.js").read_text(encoding="utf-8")
    assert "if (wantedMode() !== next) configure();" in main


def test_reading_section_survives_late_3d():
    """交接「上線前要過的關」網速慢仍看得到內容。實測：停在「做法」「聯絡」時 3D 才載完，該區段整段消失。"""
    main = (ROOT / "home" / "js" / "main.js").read_text(encoding="utf-8")
    assert "const reading = next === 'full' ?" in main
    assert "jump({ target: '#' + reading.id, node: reading.id })" in main
