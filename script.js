(function () {
  "use strict";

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

  // 2. Theme toggle (respects system preference by default, persists user override)
  var root = document.documentElement;
  var storageKey = "tateru-theme";
  var mediaQuery = window.matchMedia
    ? window.matchMedia("(prefers-color-scheme: dark)")
    : null;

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
    return mediaQuery && mediaQuery.matches ? "dark" : "light";
  }

  function updateThemeButtons() {
    var dark = currentTheme() === "dark";
    document.querySelectorAll(".theme-toggle").forEach(function (btn) {
      btn.setAttribute("aria-pressed", String(dark));
      btn.textContent = dark ? "淺色模式" : "深色模式";
    });
  }

  var saved = getStoredTheme();
  if (saved === "dark" || saved === "light") {
    root.setAttribute("data-theme", saved);
  }
  updateThemeButtons();

  document.querySelectorAll(".theme-toggle").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var next = currentTheme() === "dark" ? "light" : "dark";
      root.setAttribute("data-theme", next);
      try {
        localStorage.setItem(storageKey, next);
      } catch (e) {
        // Ignore storage errors in restricted environments
      }
      updateThemeButtons();
    });
  });

  if (mediaQuery && mediaQuery.addEventListener) {
    mediaQuery.addEventListener("change", function () {
      if (!root.getAttribute("data-theme")) {
        updateThemeButtons();
      }
    });
  }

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
})();
