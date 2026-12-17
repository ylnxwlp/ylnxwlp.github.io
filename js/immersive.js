/**
 * Starlight Sakura Study — Immersive Interactive Layer for Hexo Redefine v2.9.0
 *
 * Hooks cleanly into Redefine's Swup lifecycle (`window.swup.hooks` / `redefine:swup:ready`)
 * with AbortController cleanup so transitions stay leak-free across SPA navigations.
 *
 * Features:
 * 1. Circular View-Transition ripple on Light / Dark theme toggle
 * 2. Interactive Hero Starlight & Sakura canvas + damped 2.5D pointer parallax
 * 3. Cursor-tracking frosted spotlight glow on cards
 * 4. Smooth scroll-triggered staggered card reveal
 * 5. Zen Focus Reading Mode on articles (toolbar button + F / Esc)
 * 6. Heading permalink copy anchor & code-copy glass toast
 * 7. Keyboard shortcuts: Ctrl/Cmd+K or `/` (Search), `D` (Theme), `F` (Zen), `Esc` (Exit Zen)
 */
(function () {
  "use strict";

  const reducedMotion = () =>
    window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const isDarkMode = () =>
    document.documentElement.classList.contains("dark") ||
    document.body.classList.contains("dark-mode");

  /* --------------------------------------------------------------------------
   * Glass Toast Helper
   * ------------------------------------------------------------------------ */
  let toastTimer = null;
  function showToast(text) {
    let el = document.querySelector(".immersive-toast");
    if (!el) {
      el = document.createElement("div");
      el.className = "immersive-toast";
      el.setAttribute("role", "status");
      el.setAttribute("aria-live", "polite");
      document.body.appendChild(el);
    }
    el.textContent = text;
    el.classList.add("show");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.classList.remove("show");
    }, 1700);
  }

  /* --------------------------------------------------------------------------
   * Zen Focus Mode Helpers
   * ------------------------------------------------------------------------ */
  function ensureZenExitPill() {
    let pill = document.querySelector(".zen-exit-pill");
    if (!pill) {
      pill = document.createElement("button");
      pill.type = "button";
      pill.className = "zen-exit-pill";
      pill.innerHTML = '<i class="fa-regular fa-compress"></i><span>退出专注</span>';
      pill.addEventListener("click", () => setZenMode(false));
      document.body.appendChild(pill);
    }
    return pill;
  }

  function setZenMode(enabled, silent) {
    const hasArticle = Boolean(document.querySelector(".post-page-container"));
    const next = Boolean(enabled && hasArticle);
    const prev = document.documentElement.classList.contains("zen-mode");
    if (next === prev) return;

    if (next) {
      ensureZenExitPill();
      document.documentElement.classList.add("zen-mode");
      if (!silent) showToast("已进入专注阅读（按 Esc 退出）");
    } else {
      document.documentElement.classList.remove("zen-mode");
      if (!silent) showToast("已退出专注阅读");
    }
  }

  /* --------------------------------------------------------------------------
   * Circular Ripple View-Transition Theme Toggle
   * ------------------------------------------------------------------------ */
  let bypassThemeCapture = false;

  function triggerThemeToggleWithRipple(toggleBtn, clientX, clientY) {
    if (!toggleBtn) return;

    const runNativeToggle = () => {
      bypassThemeCapture = true;
      try {
        toggleBtn.click();
      } finally {
        bypassThemeCapture = false;
      }
    };

    if (
      typeof document.startViewTransition !== "function" ||
      reducedMotion()
    ) {
      runNativeToggle();
      return;
    }

    const x =
      typeof clientX === "number" && clientX > 0
        ? clientX
        : window.innerWidth - 40;
    const y =
      typeof clientY === "number" && clientY > 0
        ? clientY
        : window.innerHeight - 40;

    const endRadius = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y),
    );

    const transition = document.startViewTransition(() => {
      runNativeToggle();
    });

    transition.ready
      .then(() => {
        document.documentElement.animate(
          {
            clipPath: [
              `circle(0px at ${x}px ${y}px)`,
              `circle(${endRadius}px at ${x}px ${y}px)`,
            ],
          },
          {
            duration: 540,
            easing: "cubic-bezier(0.22, 1, 0.36, 1)",
            pseudoElement: "::view-transition-new(root)",
          },
        );
      })
      .catch(() => {});
  }

  /* --------------------------------------------------------------------------
   * One-Time Global Listeners (Document-Level + Swup Lifecycle)
   * ------------------------------------------------------------------------ */
  function initGlobalsOnce() {
    if (window.__immersiveGlobalsInit) return;
    window.__immersiveGlobalsInit = true;

    // 1. Intercept theme toggle clicks in capture phase for View Transition ripple
    document.addEventListener(
      "click",
      (event) => {
        if (bypassThemeCapture) return;
        const toggleBtn = event.target?.closest?.(".tool-dark-light-toggle");
        if (!toggleBtn) return;

        if (
          typeof document.startViewTransition === "function" &&
          !reducedMotion()
        ) {
          event.preventDefault();
          event.stopImmediatePropagation();
          triggerThemeToggleWithRipple(toggleBtn, event.clientX, event.clientY);
        }
      },
      { capture: true },
    );

    // 2. Toast confirmation when copying code blocks
    document.addEventListener("click", (event) => {
      const copyBtn = event.target?.closest?.(".copy-button");
      if (copyBtn) {
        showToast("已复制代码");
      }
    });

    // 3. Keyboard shortcuts
    document.addEventListener("keydown", (event) => {
      const target = event.target;
      const isEditing =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable);

      // Ctrl/Cmd + K opens local search even from most contexts
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        const searchBtn = document.querySelector(".search-popup-trigger");
        if (searchBtn) {
          event.preventDefault();
          searchBtn.click();
        }
        return;
      }

      if (event.key === "Escape" && document.documentElement.classList.contains("zen-mode")) {
        setZenMode(false);
        return;
      }

      if (isEditing || event.ctrlKey || event.metaKey || event.altKey) return;

      const key = event.key.toLowerCase();
      if (key === "/") {
        const searchBtn = document.querySelector(".search-popup-trigger");
        if (searchBtn) {
          event.preventDefault();
          searchBtn.click();
        }
      } else if (key === "f" && document.querySelector(".post-page-container")) {
        event.preventDefault();
        setZenMode(!document.documentElement.classList.contains("zen-mode"));
      } else if (key === "d") {
        const toggleBtn = document.querySelector(".tool-dark-light-toggle");
        if (toggleBtn) {
          const rect = toggleBtn.getBoundingClientRect();
          const cx = rect.width ? rect.left + rect.width / 2 : window.innerWidth - 40;
          const cy = rect.height ? rect.top + rect.height / 2 : window.innerHeight - 40;
          triggerThemeToggleWithRipple(toggleBtn, cx, cy);
        }
      }
    });

    // 4. Bind to Redefine's Swup hooks for clean teardown & re-init
    const bindSwupHooks = (swupInstance) => {
      if (!swupInstance?.hooks || window.__immersiveSwupBound) return;
      window.__immersiveSwupBound = true;

      swupInstance.hooks.before("content:replace", () => {
        setZenMode(false, true);
        teardownPage();
      });

      swupInstance.hooks.on("page:view", () => {
        initPage();
      });
    };

    if (window.swup) {
      bindSwupHooks(window.swup);
    } else {
      window.addEventListener(
        "redefine:swup:ready",
        (e) => bindSwupHooks(window.swup || e?.detail?.swup),
        { once: true },
      );
    }
  }

  /* --------------------------------------------------------------------------
   * Per-Page Interactive Modules (Cleaned up via AbortController)
   * ------------------------------------------------------------------------ */
  let pageController = null;
  let pageCleanups = [];

  function teardownPage() {
    if (pageController) {
      pageController.abort();
      pageController = null;
    }
    while (pageCleanups.length) {
      const fn = pageCleanups.pop();
      try {
        fn();
      } catch (_) {}
    }
  }

  function initHeroAmbientAndParallax(signal) {
    const banner = document.querySelector(".home-banner-container");
    if (!banner || reducedMotion()) return;

    // Remove any stale canvas before creating a fresh one
    banner.querySelectorAll(".ambient-canvas").forEach((n) => n.remove());

    const canvas = document.createElement("canvas");
    canvas.className = "ambient-canvas";
    canvas.setAttribute("aria-hidden", "true");
    banner.insertBefore(canvas, banner.firstChild);

    const ctx = canvas.getContext("2d");
    if (!ctx) {
      canvas.remove();
      return;
    }

    let width = 0;
    let height = 0;
    let dpr = 1;
    let rafId = null;
    let isVisible = true;
    let particles = [];

    // Smooth pointer state for interactive particle drift & 2.5D micro-parallax
    const pointer = { x: -9999, y: -9999, nx: 0, ny: 0, active: false };
    let curPx = 0;
    let curPy = 0;
    const bgEl = document.querySelector(".home-banner-background");
    const contentEl = banner.querySelector(".content");

    function createParticle(randomY) {
      const isPetal = Math.random() < 0.36;
      return {
        x: Math.random() * width,
        y: randomY ? Math.random() * height : -14,
        r: isPetal ? 2.4 + Math.random() * 2.2 : 0.9 + Math.random() * 1.6,
        vx: (Math.random() - 0.42) * 0.24,
        vy: isPetal ? 0.24 + Math.random() * 0.32 : 0.1 + Math.random() * 0.18,
        phase: Math.random() * Math.PI * 2,
        speed: 0.008 + Math.random() * 0.014,
        baseAlpha: isPetal ? 0.24 + Math.random() * 0.24 : 0.26 + Math.random() * 0.38,
        isPetal,
        angle: Math.random() * Math.PI * 2,
        spin: (Math.random() - 0.5) * 0.012,
      };
    }

    function resize() {
      const rect = banner.getBoundingClientRect();
      width = Math.max(1, Math.floor(rect.width));
      height = Math.max(1, Math.floor(rect.height));
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const targetCount = width < 640 ? 18 : 32;
      if (particles.length === 0) {
        for (let i = 0; i < targetCount; i++) particles.push(createParticle(true));
      } else if (particles.length > targetCount) {
        particles.length = targetCount;
      } else {
        while (particles.length < targetCount) particles.push(createParticle(true));
      }
    }

    function draw() {
      ctx.clearRect(0, 0, width, height);
      const dark = isDarkMode();

      // Damped 2.5D parallax lerp (desktop only)
      if (width >= 768 && bgEl) {
        const targetX = pointer.active ? pointer.nx * -8 : 0;
        const targetY = pointer.active ? pointer.ny * -6 : 0;
        curPx += (targetX - curPx) * 0.06;
        curPy += (targetY - curPy) * 0.06;
        bgEl.style.setProperty("--hero-px", `${curPx.toFixed(2)}px`);
        bgEl.style.setProperty("--hero-py", `${curPy.toFixed(2)}px`);
        if (contentEl) {
          contentEl.style.setProperty("--hero-tx", `${(-curPx * 0.45).toFixed(2)}px`);
          contentEl.style.setProperty("--hero-ty", `${(-curPy * 0.45).toFixed(2)}px`);
        }
      }

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        p.phase += p.speed;

        // Gentle pointer breeze interaction
        let boostAlpha = 0;
        if (pointer.active) {
          const dx = p.x - pointer.x;
          const dy = p.y - pointer.y;
          const distSq = dx * dx + dy * dy;
          if (distSq < 19600 && distSq > 1) {
            const dist = Math.sqrt(distSq);
            const force = (1 - dist / 140) * 0.42;
            p.x += (dx / dist) * force;
            p.y += (dy / dist) * force;
            boostAlpha = (1 - dist / 140) * 0.25;
          }
        }

        p.x += p.vx + Math.sin(p.phase) * 0.18;
        p.y += p.vy;
        p.angle += p.spin;

        if (p.y > height + 16 || p.x < -20 || p.x > width + 20) {
          particles[i] = createParticle(false);
          continue;
        }

        const twinkle = 0.65 + 0.35 * Math.sin(p.phase * 1.4);
        const alpha = Math.min(0.88, p.baseAlpha * twinkle + boostAlpha);

        ctx.save();
        ctx.translate(p.x, p.y);

        if (p.isPetal) {
          ctx.rotate(p.angle);
          ctx.fillStyle = dark
            ? `rgba(249, 168, 212, ${alpha.toFixed(3)})`
            : `rgba(255, 226, 240, ${(alpha * 1.15).toFixed(3)})`;
          ctx.beginPath();
          ctx.ellipse(0, 0, p.r * 1.45, p.r * 0.72, 0, 0, Math.PI * 2);
          ctx.fill();
        } else {
          const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, p.r * 2.6);
          if (dark) {
            grad.addColorStop(0, `rgba(245, 243, 255, ${alpha.toFixed(3)})`);
            grad.addColorStop(0.45, `rgba(244, 114, 182, ${(alpha * 0.42).toFixed(3)})`);
            grad.addColorStop(1, "rgba(244, 114, 182, 0)");
          } else {
            grad.addColorStop(0, `rgba(255, 255, 255, ${(alpha * 0.95).toFixed(3)})`);
            grad.addColorStop(0.5, `rgba(244, 114, 182, ${(alpha * 0.24).toFixed(3)})`);
            grad.addColorStop(1, "rgba(244, 114, 182, 0)");
          }
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(0, 0, p.r * 2.6, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.restore();
      }

      if (isVisible && !document.hidden) {
        rafId = window.requestAnimationFrame(draw);
      } else {
        rafId = null;
      }
    }

    function start() {
      if (!rafId && isVisible && !document.hidden) {
        rafId = window.requestAnimationFrame(draw);
      }
    }

    function stop() {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
    }

    banner.addEventListener(
      "pointermove",
      (e) => {
        const rect = banner.getBoundingClientRect();
        pointer.x = e.clientX - rect.left;
        pointer.y = e.clientY - rect.top;
        pointer.nx = (pointer.x / Math.max(1, rect.width) - 0.5) * 2;
        pointer.ny = (pointer.y / Math.max(1, rect.height) - 0.5) * 2;
        pointer.active = true;
      },
      { passive: true, signal },
    );

    banner.addEventListener(
      "pointerleave",
      () => {
        pointer.active = false;
      },
      { passive: true, signal },
    );

    window.addEventListener("resize", resize, { passive: true, signal });
    document.addEventListener(
      "visibilitychange",
      () => {
        if (document.hidden) stop();
        else start();
      },
      { signal },
    );

    let observer = null;
    if ("IntersectionObserver" in window) {
      observer = new IntersectionObserver(
        (entries) => {
          isVisible = entries.some((entry) => entry.isIntersecting);
          if (isVisible) start();
          else stop();
        },
        { threshold: 0.02 },
      );
      observer.observe(banner);
    }

    resize();
    start();

    pageCleanups.push(() => {
      stop();
      if (observer) observer.disconnect();
      if (bgEl) {
        bgEl.style.removeProperty("--hero-px");
        bgEl.style.removeProperty("--hero-py");
      }
      if (contentEl) {
        contentEl.style.removeProperty("--hero-tx");
        contentEl.style.removeProperty("--hero-ty");
      }
      canvas.remove();
    });
  }

  function initCardSpotlights(signal) {
    if (window.matchMedia && window.matchMedia("(hover: none)").matches) return;

    const cards = document.querySelectorAll(
      ".home-article-item, .sidebar-content, .sidebar-links, a.group > div.redefine-box-shadow-flat",
    );

    cards.forEach((card) => {
      card.classList.add("spotlight-card");
      card.addEventListener(
        "pointermove",
        (event) => {
          const rect = card.getBoundingClientRect();
          card.style.setProperty("--mx", `${event.clientX - rect.left}px`);
          card.style.setProperty("--my", `${event.clientY - rect.top}px`);
        },
        { passive: true, signal },
      );
    });
  }

  function initScrollReveal() {
    if (reducedMotion() || !("IntersectionObserver" in window)) return;

    const targets = document.querySelectorAll(
      ".home-article-item, .archive-list-container .article-item, a.group > div.redefine-box-shadow-flat",
    );
    if (!targets.length) return;

    const vh = window.innerHeight || 900;
    const pending = [];

    targets.forEach((el, idx) => {
      const rect = el.getBoundingClientRect();
      // Only animate elements below the initial viewport so above-the-fold paints immediately
      if (rect.top > vh * 0.96) {
        el.classList.add("reveal-pending");
        el.style.setProperty("--reveal-delay", `${(idx % 4) * 45}ms`);
        pending.push(el);
      }
    });

    if (!pending.length) return;

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            const el = entry.target;
            el.classList.remove("reveal-pending");
            el.classList.add("reveal-visible");
            observer.unobserve(el);
          }
        });
      },
      { threshold: 0.06, rootMargin: "0px 0px -30px 0px" },
    );

    pending.forEach((el) => observer.observe(el));
    pageCleanups.push(() => observer.disconnect());
  }

  function initArticleEnhancements(signal) {
    const postContainer = document.querySelector(".post-page-container");
    if (!postContainer) return;

    // 1. Add Zen Focus Mode toggle to Redefine's native article-tools-list
    const toolsList = document.querySelector(".post-tools-container .article-tools-list");
    if (toolsList && !toolsList.querySelector(".zen-mode-toggle")) {
      const li = document.createElement("li");
      li.className = "zen-mode-toggle";
      li.title = "专注阅读 (F)";
      li.setAttribute("aria-label", "切换专注阅读模式");
      li.innerHTML = '<i class="fa-regular fa-expand"></i>';
      li.addEventListener(
        "click",
        () => {
          setZenMode(!document.documentElement.classList.contains("zen-mode"));
        },
        { signal },
      );
      toolsList.appendChild(li);
    }

    // 2. Add subtle copy-link anchor buttons to h2 & h3 headings
    const headings = document.querySelectorAll(
      ".article-content.markdown-body h2[id], .article-content.markdown-body h3[id]",
    );
    headings.forEach((heading) => {
      if (heading.querySelector(".heading-anchor-btn")) return;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "heading-anchor-btn";
      btn.title = "复制章节链接";
      btn.setAttribute("aria-label", "复制章节链接");
      btn.textContent = "#";
      btn.addEventListener(
        "click",
        (e) => {
          e.preventDefault();
          const url = `${window.location.origin}${window.location.pathname}#${encodeURIComponent(heading.id)}`;
          if (navigator.clipboard?.writeText) {
            navigator.clipboard.writeText(url).then(
              () => showToast("已复制章节链接"),
              () => showToast("复制失败"),
            );
          }
          window.history.replaceState(null, "", `#${encodeURIComponent(heading.id)}`);
        },
        { signal },
      );
      heading.appendChild(btn);
    });
  }

  function initPage() {
    teardownPage();
    pageController = new AbortController();
    const { signal } = pageController;

    initHeroAmbientAndParallax(signal);
    initCardSpotlights(signal);
    initScrollReveal();
    initArticleEnhancements(signal);
  }

  // Boot cleanly on initial load & Swup reloads
  initGlobalsOnce();
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initPage, { once: true });
  } else {
    initPage();
  }
})();
