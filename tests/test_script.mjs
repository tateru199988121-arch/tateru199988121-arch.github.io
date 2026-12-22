import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT_PATH = path.resolve(__dirname, "..", "script.js");
const require = createRequire(import.meta.url);
const { formatTaipeiSyncTime, initSite } = require(SCRIPT_PATH);

function createMockEnv({
  prefersReduced = false,
  prefersLight = false,
  storedTheme = null,
  storedFx = null,
} = {}) {
  const storage = new Map();
  if (storedTheme !== null) storage.set("tateru-theme", storedTheme);
  if (storedFx !== null) storage.set("tateru-fx", storedFx);

  function createElement(initialAttrs = {}, text = "") {
    const attrs = new Map(Object.entries(initialAttrs));
    const listeners = new Map();
    const classes = new Set();
    const styles = new Map();
    return {
      textContent: text,
      style: {
        setProperty(k, v) {
          styles.set(k, v);
        },
      },
      classList: {
        add(c) {
          classes.add(c);
        },
        toggle(c, force) {
          if (force === undefined) {
            if (classes.has(c)) classes.delete(c);
            else classes.add(c);
          } else if (force) {
            classes.add(c);
          } else {
            classes.delete(c);
          }
        },
        contains(c) {
          return classes.has(c);
        },
      },
      getAttribute(name) {
        return attrs.has(name) ? attrs.get(name) : null;
      },
      setAttribute(name, value) {
        attrs.set(name, String(value));
      },
      hasAttribute(name) {
        return attrs.has(name);
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      dispatch(type, event = {}) {
        for (const fn of listeners.get(type) || []) fn(event);
      },
    };
  }

  const root = createElement();
  const body = createElement();
  const themeBtn = createElement(
    { class: "theme-toggle", "aria-label": "深色模式", "aria-pressed": "true" },
    "深色模式"
  );
  const fxBtn = createElement(
    { class: "fx-toggle", "aria-label": "背景光場特效", "aria-pressed": "true" },
    "✨ 光場"
  );

  let clearCount = 0;
  const ctx = {
    setTransform() {},
    clearRect() {
      clearCount += 1;
    },
    beginPath() {},
    moveTo() {},
    lineTo() {},
    arc() {},
    stroke() {},
    fill() {},
  };
  const canvas = {
    width: 0,
    height: 0,
    getContext() {
      return ctx;
    },
  };

  let nextRafId = 1;
  const pendingRafs = new Map();
  let rafScheduledTotal = 0;
  let rafCancelledTotal = 0;

  const docListeners = new Map();
  const winListeners = new Map();
  const mqListeners = new Map();

  const document = {
    documentElement: root,
    body,
    hidden: false,
    getElementById(id) {
      if (id === "fx-canvas") return canvas;
      return null;
    },
    querySelector(sel) {
      if (sel === ".theme-toggle") return themeBtn;
      if (sel === ".fx-toggle") return fxBtn;
      return null;
    },
    querySelectorAll(sel) {
      if (sel === ".theme-toggle") return [themeBtn];
      if (sel === ".fx-toggle") return [fxBtn];
      return [];
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    dispatch(type, event = {}) {
      for (const fn of docListeners.get(type) || []) fn(event);
    },
  };

  const window = {
    innerWidth: 1200,
    innerHeight: 800,
    devicePixelRatio: 1,
    localStorage: {
      getItem(k) {
        return storage.has(k) ? storage.get(k) : null;
      },
      setItem(k, v) {
        storage.set(k, String(v));
      },
    },
    matchMedia(query) {
      const mql = {
        media: query,
        matches: query.includes("reduced-motion")
          ? prefersReduced
          : query.includes("light")
            ? prefersLight
            : false,
        addEventListener(type, fn) {
          if (type === "change") {
            if (!mqListeners.has(query)) mqListeners.set(query, []);
            mqListeners.get(query).push(fn);
          }
        },
      };
      return mql;
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    requestAnimationFrame(fn) {
      const id = nextRafId++;
      rafScheduledTotal += 1;
      pendingRafs.set(id, fn);
      return id;
    },
    cancelAnimationFrame(id) {
      if (pendingRafs.delete(id)) {
        rafCancelledTotal += 1;
      }
    },
  };

  function runOneFrame() {
    const first = pendingRafs.entries().next();
    if (first.done) return false;
    const [id, fn] = first.value;
    pendingRafs.delete(id);
    fn();
    return true;
  }

  function triggerMediaChange(querySubstring, matches) {
    for (const [q, fns] of mqListeners.entries()) {
      if (q.includes(querySubstring)) {
        for (const fn of fns) fn({ matches });
      }
    }
  }

  return {
    window,
    document,
    root,
    body,
    themeBtn,
    fxBtn,
    pendingRafs,
    runOneFrame,
    triggerMediaChange,
    getStats() {
      return {
        pending: pendingRafs.size,
        scheduled: rafScheduledTotal,
        cancelled: rafCancelledTotal,
        clearCount,
      };
    },
  };
}

test("formatTaipeiSyncTime: 基本 24 小時制與跨日轉換", () => {
  assert.equal(
    formatTaipeiSyncTime("2026-03-08T16:30:00Z"),
    "最新同步 03/09 00:30"
  );
  assert.equal(
    formatTaipeiSyncTime("2026-05-01T16:00:00Z"),
    "最新同步 05/02 00:00"
  );
  assert.equal(
    formatTaipeiSyncTime("2026-12-31T16:05:00Z"),
    "最新同步 01/01 00:05"
  );
  assert.equal(
    formatTaipeiSyncTime("2026-07-15T07:45:00Z"),
    "最新同步 07/15 15:45"
  );
  assert.equal(
    formatTaipeiSyncTime("2026-08-10T23:30:00-04:00"),
    "最新同步 08/11 11:30"
  );
});

test("formatTaipeiSyncTime: America/New_York 夏令時間切換前後仍維持精準台北時間", () => {
  const evalCode = `
    const { formatTaipeiSyncTime } = require(${JSON.stringify(SCRIPT_PATH)});
    const cases = [
      ["2026-03-08T00:30:00Z", "最新同步 03/08 08:30"],
      ["2026-03-08T06:30:00Z", "最新同步 03/08 14:30"],
      ["2026-03-08T07:30:00Z", "最新同步 03/08 15:30"],
      ["2026-03-08T16:30:00Z", "最新同步 03/09 00:30"],
      ["2026-11-01T05:30:00Z", "最新同步 11/01 13:30"],
      ["2026-11-01T06:30:00Z", "最新同步 11/01 14:30"],
    ];
    for (const [input, expected] of cases) {
      const actual = formatTaipeiSyncTime(input);
      if (actual !== expected) {
        console.error({ input, expected, actual });
        process.exit(1);
      }
    }
    console.log("OK");
  `;
  const out = execFileSync(process.execPath, ["-e", evalCode], {
    env: { ...process.env, TZ: "America/New_York" },
    encoding: "utf-8",
  });
  assert.equal(out.trim(), "OK");
});

test("formatTaipeiSyncTime: 無效日期回傳 null 不拋錯", () => {
  for (const invalid of [
    null,
    undefined,
    "",
    "   ",
    "not-a-date",
    "2026-13-99T99:99:00Z",
    NaN,
    Infinity,
    true,
    false,
    {},
    [],
    new Date("invalid"),
  ]) {
    assert.equal(formatTaipeiSyncTime(invalid), null);
  }
});

test("W04: 主題與光場按鈕維持固定可存取名稱，僅切換 aria-pressed", () => {
  const env = createMockEnv({ prefersReduced: false, prefersLight: false });
  initSite(env.window, env.document);

  assert.equal(env.themeBtn.getAttribute("aria-label"), "深色模式");
  assert.equal(env.themeBtn.textContent, "深色模式");
  assert.equal(env.themeBtn.getAttribute("aria-pressed"), "true");

  env.themeBtn.dispatch("click");
  assert.equal(env.root.getAttribute("data-theme"), "light");
  assert.equal(env.themeBtn.getAttribute("aria-label"), "深色模式");
  assert.equal(env.themeBtn.textContent, "深色模式");
  assert.equal(env.themeBtn.getAttribute("aria-pressed"), "false");

  assert.equal(env.fxBtn.getAttribute("aria-label"), "背景光場特效");
  assert.equal(env.fxBtn.textContent, "✨ 光場");
  assert.equal(env.fxBtn.getAttribute("aria-pressed"), "true");

  env.fxBtn.dispatch("click");
  assert.equal(env.fxBtn.getAttribute("aria-label"), "背景光場特效");
  assert.equal(env.fxBtn.textContent, "✨ 光場");
  assert.equal(env.fxBtn.getAttribute("aria-pressed"), "false");
});

test("W06: 光場關閉與分頁隱藏停止動畫排程，重啟只維持單一迴圈", () => {
  const env = createMockEnv({ prefersReduced: false });
  initSite(env.window, env.document);

  assert.equal(env.getStats().pending, 1);
  assert.equal(env.runOneFrame(), true);
  assert.equal(env.getStats().pending, 1);

  // 切換關閉光場：取消排程、不再續排、清空畫布
  const clearsBefore = env.getStats().clearCount;
  env.fxBtn.dispatch("click");
  assert.equal(env.getStats().pending, 0);
  assert.ok(env.getStats().clearCount > clearsBefore);

  // 重新開啟光場：僅排 1 個迴圈
  env.fxBtn.dispatch("click");
  assert.equal(env.getStats().pending, 1);

  // 分頁隱藏：立即取消排程
  env.document.hidden = true;
  env.document.dispatch("visibilitychange");
  assert.equal(env.getStats().pending, 0);

  // 分頁恢復顯示：只恢復單一迴圈（重複觸發也不疊加）
  env.document.hidden = false;
  env.document.dispatch("visibilitychange");
  env.document.dispatch("visibilitychange");
  assert.equal(env.getStats().pending, 1);
});

test("W06: 尊重 prefers-reduced-motion 不啟動動畫排程", () => {
  const env = createMockEnv({ prefersReduced: true });
  initSite(env.window, env.document);

  assert.equal(env.fxBtn.getAttribute("aria-pressed"), "false");
  assert.equal(env.body.classList.contains("fx-off"), true);
  assert.equal(env.getStats().pending, 0);
  assert.equal(env.getStats().scheduled, 0);

  // 即使點擊光場按鈕也不啟動動畫
  env.fxBtn.dispatch("click");
  assert.equal(env.getStats().pending, 0);
  assert.equal(env.fxBtn.getAttribute("aria-pressed"), "false");
});

test("W06: 系統動態切換為 prefers-reduced-motion 時立即停掉排程", () => {
  const env = createMockEnv({ prefersReduced: false });
  initSite(env.window, env.document);
  assert.equal(env.getStats().pending, 1);

  env.triggerMediaChange("reduced-motion", true);
  assert.equal(env.getStats().pending, 0);
  assert.equal(env.fxBtn.getAttribute("aria-pressed"), "false");
});
