/**
 * Subtle Starlight & Sakura Ambient Canvas for Home Hero Banner
 * - Runs only when `.home-banner-container` is visible on screen
 * - Respects prefers-reduced-motion and cleans up safely across Swup navigations
 */
(function () {
  "use strict";

  const CLEANUP_KEY = "__starlightAmbientCleanup";
  if (typeof window[CLEANUP_KEY] === "function") {
    window[CLEANUP_KEY]();
    window[CLEANUP_KEY] = null;
  }

  const reducedMotion =
    window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reducedMotion) return;

  const banner = document.querySelector(".home-banner-container");
  if (!banner) return;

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

  function isDarkMode() {
    return (
      document.documentElement.classList.contains("dark") ||
      document.body.classList.contains("dark-mode")
    );
  }

  function createParticle(randomY) {
    const isPetal = Math.random() < 0.34;
    return {
      x: Math.random() * width,
      y: randomY ? Math.random() * height : -12,
      r: isPetal ? 2.4 + Math.random() * 2.2 : 0.9 + Math.random() * 1.7,
      vx: (Math.random() - 0.42) * 0.26,
      vy: isPetal ? 0.24 + Math.random() * 0.34 : 0.1 + Math.random() * 0.2,
      phase: Math.random() * Math.PI * 2,
      speed: 0.008 + Math.random() * 0.014,
      baseAlpha: isPetal ? 0.24 + Math.random() * 0.24 : 0.28 + Math.random() * 0.4,
      isPetal: isPetal,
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

    const targetCount = width < 640 ? 18 : 30;
    if (particles.length === 0) {
      for (let i = 0; i < targetCount; i++) {
        particles.push(createParticle(true));
      }
    } else if (particles.length > targetCount) {
      particles.length = targetCount;
    } else {
      while (particles.length < targetCount) {
        particles.push(createParticle(true));
      }
    }
  }

  function draw() {
    ctx.clearRect(0, 0, width, height);
    const dark = isDarkMode();

    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      p.phase += p.speed;
      p.x += p.vx + Math.sin(p.phase) * 0.18;
      p.y += p.vy;
      p.angle += p.spin;

      if (p.y > height + 16 || p.x < -20 || p.x > width + 20) {
        particles[i] = createParticle(false);
        continue;
      }

      const twinkle = 0.65 + 0.35 * Math.sin(p.phase * 1.4);
      const alpha = p.baseAlpha * twinkle;

      ctx.save();
      ctx.translate(p.x, p.y);

      if (p.isPetal) {
        ctx.rotate(p.angle);
        ctx.fillStyle = dark
          ? `rgba(249, 168, 212, ${alpha.toFixed(3)})`
          : `rgba(255, 224, 239, ${(alpha * 1.15).toFixed(3)})`;
        ctx.beginPath();
        ctx.ellipse(0, 0, p.r * 1.45, p.r * 0.72, 0, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, p.r * 2.6);
        if (dark) {
          grad.addColorStop(0, `rgba(245, 243, 255, ${alpha.toFixed(3)})`);
          grad.addColorStop(0.45, `rgba(244, 114, 182, ${(alpha * 0.4).toFixed(3)})`);
          grad.addColorStop(1, "rgba(244, 114, 182, 0)");
        } else {
          grad.addColorStop(0, `rgba(255, 255, 255, ${(alpha * 0.95).toFixed(3)})`);
          grad.addColorStop(0.5, `rgba(244, 114, 182, ${(alpha * 0.25).toFixed(3)})`);
          grad.addColorStop(1, "rgba(255, 255, 255, 0)");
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

  function onVisibilityChange() {
    if (document.hidden) {
      stop();
    } else {
      start();
    }
  }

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

  window.addEventListener("resize", resize, { passive: true });
  document.addEventListener("visibilitychange", onVisibilityChange);

  resize();
  start();

  window[CLEANUP_KEY] = function cleanup() {
    stop();
    window.removeEventListener("resize", resize);
    document.removeEventListener("visibilitychange", onVisibilityChange);
    if (observer) observer.disconnect();
    canvas.remove();
  };
})();
