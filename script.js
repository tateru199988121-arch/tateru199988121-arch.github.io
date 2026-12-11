(function () {
  "use strict";

  var root = document.documentElement;
  var prefersReduced =
    window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // 1. Copy email buttons
  document.querySelectorAll(".copy-email").forEach(function (btn) {
    var defaultLabel = btn.textContent;
    var timer = null;
    btn.addEventListener("click", function () {
      var email = btn.getAttribute("data-email") || "";
      if (!email) return;

      function feedback(ok) {
        if (timer) clearTimeout(timer);
        btn.textContent = ok ? "已複製 ✓" : email;
        timer = setTimeout(function () {
          btn.textContent = defaultLabel;
        }, 1800);
      }

      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(email).then(
          function () {
            feedback(true);
          },
          function () {
            feedback(false);
          }
        );
      } else {
        try {
          var tmp = document.createElement("textarea");
          tmp.value = email;
          tmp.setAttribute("readonly", "");
          tmp.style.position = "fixed";
          tmp.style.opacity = "0";
          document.body.appendChild(tmp);
          tmp.select();
          var copied = document.execCommand("copy");
          document.body.removeChild(tmp);
          feedback(copied);
        } catch (err) {
          feedback(false);
        }
      }
    });
  });

  // 2. Theme toggle (follows the system until the user chooses)
  var storageKey = "tateru-theme";

  function getStoredTheme() {
    try {
      return localStorage.getItem(storageKey);
    } catch (e) {
      return null;
    }
  }

  function currentTheme() {
    var explicit = root.getAttribute("data-theme");
    if (explicit === "dark" || explicit === "light") return explicit;
    return "dark";
  }

  function updateThemeButtons() {
    var dark = currentTheme() === "dark";
    document.querySelectorAll(".theme-toggle").forEach(function (btn) {
      btn.setAttribute("aria-pressed", String(dark));
      btn.textContent = dark ? "☀️ 淺色" : "🌌 深色";
    });
  }

  var saved = getStoredTheme();
  var manualTheme = saved === "light" || saved === "dark";
  var systemTheme = window.matchMedia
    ? window.matchMedia("(prefers-color-scheme: light)")
    : null;

  function applySystemTheme() {
    if (manualTheme) return;
    root.setAttribute("data-theme", systemTheme && systemTheme.matches ? "light" : "dark");
    updateThemeButtons();
  }

  if (manualTheme) {
    root.setAttribute("data-theme", saved);
    updateThemeButtons();
  } else {
    applySystemTheme();
  }
  if (systemTheme) {
    if (systemTheme.addEventListener) {
      systemTheme.addEventListener("change", applySystemTheme);
    } else if (systemTheme.addListener) {
      systemTheme.addListener(applySystemTheme);
    }
  }

  document.querySelectorAll(".theme-toggle").forEach(function (btn) {
    btn.addEventListener("click", function () {
      manualTheme = true;
      var next = currentTheme() === "dark" ? "light" : "dark";
      root.setAttribute("data-theme", next);
      try {
        localStorage.setItem(storageKey, next);
      } catch (e) {}
      updateThemeButtons();
    });
  });

  // 3. Graceful image fallback when demo assets are not yet placed in assets/
  function markFallback(img) {
    var box = img.closest(".featured-media, .shot-frame");
    if (box) box.classList.add("is-fallback");
  }

  document.querySelectorAll("img[data-asset-preview]").forEach(function (img) {
    img.addEventListener("error", function () {
      markFallback(img);
    });
    if (img.complete && img.naturalWidth === 0) {
      markFallback(img);
    }
  });

  // 4. Scroll progress bar
  var progressBar = document.getElementById("scroll-progress-bar");
  if (progressBar) {
    function updateScrollProgress() {
      var doc = document.documentElement;
      var scrollTop = window.scrollY || doc.scrollTop || 0;
      var maxScroll = Math.max(1, doc.scrollHeight - window.innerHeight);
      var pct = Math.min(100, Math.max(0, (scrollTop / maxScroll) * 100));
      progressBar.style.width = pct.toFixed(2) + "%";
    }
    window.addEventListener("scroll", updateScrollProgress, { passive: true });
    updateScrollProgress();
  }

  // 5. Scroll reveal animation
  if (!prefersReduced && "IntersectionObserver" in window) {
    var revealTargets = document.querySelectorAll(
      ".featured-card, .podcast-card, .other-card, .skill-box, .flow li, .timeline li, .honest-box, .arch-box, .cover-tile"
    );
    var io = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            io.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.08, rootMargin: "0px 0px -30px 0px" }
    );
    revealTargets.forEach(function (el) {
      el.classList.add("reveal-ready");
      io.observe(el);
    });
  }

  // 6. Live AI Daily Digest Telemetry (hydrates FEATURED 01 card with live status)
  var liveSyncEl = document.querySelector("[data-digest-live-sync]");
  var liveHeadlineEl = document.querySelector("[data-digest-live-headline]");
  if ((liveSyncEl || liveHeadlineEl) && window.fetch) {
    fetch("https://tateru199988121-arch.github.io/ai-daily-digest/feed.json?t=" + Date.now(), {
      cache: "no-store",
    })
      .then(function (resp) {
        if (!resp.ok) throw new Error("HTTP " + resp.status);
        return resp.json();
      })
      .then(function (data) {
        if (!data || !data._ai_daily) return;
        var upd = data._ai_daily.updated_at;
        if (liveSyncEl && upd) {
          var d = new Date(upd);
          if (!isNaN(d.getTime())) {
            var utcMs = d.getTime() + d.getTimezoneOffset() * 60000;
            var tp = new Date(utcMs + 8 * 3600000);
            var pad = function (n) { return n < 10 ? "0" + n : String(n); };
            liveSyncEl.textContent =
              "最新同步 " +
              pad(tp.getMonth() + 1) +
              "/" +
              pad(tp.getDate()) +
              " " +
              pad(tp.getHours()) +
              ":" +
              pad(tp.getMinutes());
          }
        }
        if (liveHeadlineEl && Array.isArray(data.items) && data.items.length > 0) {
          liveHeadlineEl.textContent = "⚡ 最新快訊：" + (data.items[0].title || "");
        }
      })
      .catch(function () {});
  }

  // 7. Interactive 60fps Canvas Neural Field + Card Glow + Subtle 3D Tilt
  var fxStorageKey = "tateru-fx";
  var fxEnabled = !prefersReduced;
  try {
    if (localStorage.getItem(fxStorageKey) === "off") fxEnabled = false;
  } catch (e) {}

  function applyFxState() {
    document.body.classList.toggle("fx-off", !fxEnabled);
    document.querySelectorAll(".fx-toggle").forEach(function (btn) {
      btn.setAttribute("aria-pressed", String(fxEnabled));
      btn.textContent = fxEnabled ? "✨ 光場開" : "✨ 光場關";
    });
  }
  applyFxState();

  document.querySelectorAll(".fx-toggle").forEach(function (btn) {
    btn.addEventListener("click", function () {
      fxEnabled = !fxEnabled;
      try {
        localStorage.setItem(fxStorageKey, fxEnabled ? "on" : "off");
      } catch (e) {}
      applyFxState();
    });
  });

  // Card spotlight & gentle 3D tilt
  document.querySelectorAll("[data-glow-card]").forEach(function (card) {
    var isTilt = card.hasAttribute("data-tilt-card") && !prefersReduced;
    card.addEventListener("pointermove", function (ev) {
      if (!fxEnabled) return;
      var rect = card.getBoundingClientRect();
      var x = ev.clientX - rect.left;
      var y = ev.clientY - rect.top;
      card.style.setProperty("--gx", x.toFixed(1) + "px");
      card.style.setProperty("--gy", y.toFixed(1) + "px");
      card.style.setProperty("--glow-op", "1");
      if (isTilt && rect.width > 0 && rect.height > 0) {
        var rx = ((y / rect.height) - 0.5) * -4.2;
        var ry = ((x / rect.width) - 0.5) * 4.2;
        card.style.transform =
          "perspective(1000px) rotateX(" +
          rx.toFixed(2) +
          "deg) rotateY(" +
          ry.toFixed(2) +
          "deg) translateY(-3px)";
      }
    });
    card.addEventListener("pointerleave", function () {
      card.style.setProperty("--glow-op", "0");
      if (isTilt) card.style.transform = "";
    });
  });

  var canvas = document.getElementById("fx-canvas");
  if (!canvas || !canvas.getContext || prefersReduced) return;

  var ctx = canvas.getContext("2d");
  var width = 0;
  var height = 0;
  var dpr = Math.min(window.devicePixelRatio || 1, 2);
  var pointer = { x: window.innerWidth * 0.5, y: window.innerHeight * 0.3, active: false };
  var nodes = [];
  var sparks = [];
  var ripples = [];

  function resize() {
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!nodes.length) {
      var count = Math.max(28, Math.min(64, Math.floor((width * height) / 26000)));
      for (var i = 0; i < count; i++) {
        nodes.push({
          x: Math.random() * width,
          y: Math.random() * height,
          vx: (Math.random() - 0.5) * 0.38,
          vy: (Math.random() - 0.5) * 0.38,
          r: 1.1 + Math.random() * 1.7,
          hue: Math.random() < 0.6 ? 196 : Math.random() < 0.8 ? 272 : 162,
        });
      }
    }
  }
  resize();
  window.addEventListener("resize", resize);

  window.addEventListener(
    "pointermove",
    function (ev) {
      pointer.x = ev.clientX;
      pointer.y = ev.clientY;
      pointer.active = true;
      root.style.setProperty("--mx", ev.clientX.toFixed(1) + "px");
      root.style.setProperty("--my", ev.clientY.toFixed(1) + "px");
      if (!fxEnabled) return;
      if (Math.random() < 0.55) {
        var ang = Math.random() * Math.PI * 2;
        var spd = 0.4 + Math.random() * 1.2;
        sparks.push({
          x: ev.clientX,
          y: ev.clientY,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          r: 1 + Math.random() * 1.8,
          life: 1,
          hue: 188 + Math.random() * 95,
        });
        if (sparks.length > 80) sparks.shift();
      }
    },
    { passive: true }
  );

  window.addEventListener("pointerdown", function (ev) {
    if (!fxEnabled) return;
    ripples.push({ x: ev.clientX, y: ev.clientY, r: 8, maxR: 135, alpha: 0.65 });
  });

  function frame() {
    ctx.clearRect(0, 0, width, height);
    if (fxEnabled) {
      var isLight = currentTheme() === "light";
      var lineBoost = isLight ? 0.45 : 1;

      for (var i = 0; i < nodes.length; i++) {
        var n = nodes[i];
        n.x += n.vx;
        n.y += n.vy;
        if (n.x < 0 || n.x > width) n.vx *= -1;
        if (n.y < 0 || n.y > height) n.vy *= -1;

        if (pointer.active) {
          var dx = pointer.x - n.x;
          var dy = pointer.y - n.y;
          var dist = Math.hypot(dx, dy);
          if (dist < 175 && dist > 1) {
            ctx.beginPath();
            ctx.moveTo(n.x, n.y);
            ctx.lineTo(pointer.x, pointer.y);
            ctx.strokeStyle =
              "hsla(" +
              n.hue +
              ", 90%, 66%, " +
              (((1 - dist / 175) * 0.34) * lineBoost).toFixed(3) +
              ")";
            ctx.lineWidth = 0.9;
            ctx.stroke();
          }
        }

        for (var j = i + 1; j < nodes.length; j++) {
          var m = nodes[j];
          var d2 = Math.hypot(n.x - m.x, n.y - m.y);
          if (d2 < 125) {
            ctx.beginPath();
            ctx.moveTo(n.x, n.y);
            ctx.lineTo(m.x, m.y);
            ctx.strokeStyle =
              "rgba(56, 189, 248, " +
              (((1 - d2 / 125) * 0.14) * lineBoost).toFixed(3) +
              ")";
            ctx.lineWidth = 0.7;
            ctx.stroke();
          }
        }

        ctx.beginPath();
        ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2);
        ctx.fillStyle = "hsla(" + n.hue + ", 92%, 68%, " + (0.6 * lineBoost) + ")";
        ctx.fill();
      }

      for (var s = sparks.length - 1; s >= 0; s--) {
        var sp = sparks[s];
        sp.x += sp.vx;
        sp.y += sp.vy;
        sp.life -= 0.028;
        if (sp.life <= 0) {
          sparks.splice(s, 1);
          continue;
        }
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, sp.r * sp.life, 0, Math.PI * 2);
        ctx.fillStyle = "hsla(" + sp.hue + ", 95%, 72%, " + (sp.life * 0.75 * lineBoost).toFixed(3) + ")";
        ctx.fill();
      }

      for (var r = ripples.length - 1; r >= 0; r--) {
        var rp = ripples[r];
        rp.r += 4.2;
        rp.alpha *= 0.93;
        if (rp.r >= rp.maxR || rp.alpha < 0.02) {
          ripples.splice(r, 1);
          continue;
        }
        ctx.beginPath();
        ctx.arc(rp.x, rp.y, rp.r, 0, Math.PI * 2);
        ctx.strokeStyle = "rgba(56, 189, 248, " + (rp.alpha * 0.45 * lineBoost).toFixed(3) + ")";
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
    }
    window.requestAnimationFrame(frame);
  }
  window.requestAnimationFrame(frame);
})();
