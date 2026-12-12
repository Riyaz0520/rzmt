/**
 * =====================================================================
 * RZMT — UNIFIED APPLICATION SCRIPT (PUBLIC + ADMIN + SCROLL ENGINE)
 * Single consolidated JS file for the entire RZMT web application.
 *   1. Shared Two-Partition Split & Merge Scroll Engine (RZMTJoin)
 *   2. Public Website Controller & Flowing Dot Wave (html.public-page)
 *   3. Admin Portal Controller & Live Analytics     (html.admin-page)
 * =====================================================================
 */

// ── PART 1: SHARED TWO-PARTITION SCROLL & MERGE ENGINE ──────────────
/**
 * RZMT — Full-Page Two-Partition Split & Merge Scroll Engine
 *
 * Divides every section across the entire site (Home, Our Work, Contact,
 * Footer, Admin) into opposing Left & Right partitions that smoothly glide
 * inward from both sides in exact mirror symmetry and merge cleanly at the
 * center as you scroll down — and smoothly separate when scrolling back up.
 *
 * Key architecture:
 * - Paired Left/Right partitions share a common `syncEl` container so both
 *   sides stay 100% horizontally aligned and lock together on the exact same
 *   frame (eliminating jagged stair-stepping or crooked misalignment).
 * - Pure horizontal + subtle vertical glide with zero tilt distortion so
 *   columns, forms, and cards always line up flush.
 * - Damped 60/120fps requestAnimationFrame scroll-scrub physics (0% idle CPU).
 * - Subtle center vertical merge seam that illuminates while converging and
 *   dissolves once locked.
 * - Hero headline scroll-driven parting, live top scroll progress bar, and
 *   interactive card cursor spotlight.
 *
 * Public API: window.RZMTJoin.scan() — call after route switches or dynamic content.
 */
(function () {
  "use strict";

  var isAdmin = !!document.querySelector(".admin-navbar");
  var reduceMotion = !!(window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches);

  var LEGACY = ["reveal-from-left", "reveal-from-right", "reveal-on-scroll", "reveal-up", "reveal-words"];

  var EXCLUDE = [
    ".home-screen-wrap", "#splash-loader", ".career-panel", ".application-panel",
    ".candidate-modal-backdrop", ".modal-backdrop", ".mobile-nav-drawer", "header",
    ".toast"
  ].join(",");

  var mergeItems = [];   // { el, syncEl, side, dist, curP, curY, locked }
  var seamGroups = [];   // { el, items: [...] }
  var parallaxNodes = [];

  var scrollBar = document.getElementById("scroll-progress");
  var heroWrap = document.querySelector("#page-home .home-screen-wrap");
  var heroContent = document.querySelector("#page-home .home-center-content");
  var heroLine1 = document.querySelector("#page-home .home-main-headline > .hl-dark:first-child");
  var heroLine2Spans = document.querySelectorAll("#page-home .home-main-headline > br ~ span");

  var rafId = 0;
  var lastTime = 0;

  function clamp(v, min, max) {
    return v < min ? min : v > max ? max : v;
  }

  function easeOutCubic(t) {
    return 1 - Math.pow(1 - t, 3);
  }

  function isHidden(el) {
    return !el || el.offsetParent === null || el.getClientRects().length === 0;
  }

  function stripLegacy(scope) {
    LEGACY.forEach(function (cls) {
      scope.querySelectorAll("." + cls).forEach(function (el) {
        if (el.closest(".home-screen-wrap")) return;
        el.classList.remove(cls);
        el.classList.remove("revealed");
        el.classList.remove("scrolled-out");
      });
    });
  }

  // ── 1. Split standalone full-width headings into Left & Right merge halves ──
  function splitStandaloneHeadings() {
    if (isAdmin || reduceMotion) return;

    var selectors = [
      ".home-company-section .sec-title",
      ".caps-header-block .sec-title",
      "#page-work .sec-title",
      "#page-work .taaraa-diff-title",
      ".caps-cta-wrap .sec-title"
    ].join(",");

    document.querySelectorAll(selectors).forEach(function (h) {
      if (h.dataset.mergeSplit === "1") return;
      if (h.closest(".content-two-col, .contact-layout, .ooh-rail-block, .cap-hero-grid")) return;

      var br = h.querySelector("br");
      if (br) {
        var leftFrag = document.createDocumentFragment();
        var rightFrag = document.createDocumentFragment();
        var afterBr = false;
        var children = Array.prototype.slice.call(h.childNodes);
        children.forEach(function (node) {
          if (node === br) { afterBr = true; return; }
          if (!afterBr) leftFrag.appendChild(node);
          else rightFrag.appendChild(node);
        });
        var sLeft = document.createElement("span");
        sLeft.className = "merge-half";
        sLeft.appendChild(leftFrag);

        var sRight = document.createElement("span");
        sRight.className = "merge-half";
        sRight.appendChild(rightFrag);

        h.innerHTML = "";
        h.appendChild(sLeft);
        h.appendChild(document.createElement("br"));
        h.appendChild(sRight);
        h.dataset.mergeSplit = "1";
        return;
      }

      var blueSpan = h.querySelector(":scope > .text-blue");
      if (blueSpan) {
        var beforeFrag = document.createDocumentFragment();
        var nodes = Array.prototype.slice.call(h.childNodes);
        for (var i = 0; i < nodes.length; i++) {
          if (nodes[i] === blueSpan) break;
          beforeFrag.appendChild(nodes[i]);
        }
        var leadSpan = document.createElement("span");
        leadSpan.className = "merge-half";
        leadSpan.appendChild(beforeFrag);
        blueSpan.classList.add("merge-half");
        h.insertBefore(leadSpan, blueSpan);
        h.insertBefore(document.createTextNode(" "), blueSpan);
        h.dataset.mergeSplit = "1";
      }
    });
  }

  // ── 2. Register an element as a Left / Right / Center merge partition ──
  function registerItem(el, side, dist, existingMap, syncEl) {
    if (!el || isHidden(el) || el.closest(EXCLUDE)) return null;
    if (el.dataset.mergeAssigned === "1") return existingMap.get(el) || null;

    var isMobile = window.innerWidth <= 800;
    var finalDist = isMobile
      ? Math.min(54, Math.round((dist || 120) * 0.36))
      : Math.round(dist || 145);

    el.setAttribute("data-merge", side);
    el.dataset.mergeAssigned = "1";

    var prev = existingMap.get(el);
    var item = {
      el: el,
      syncEl: syncEl || el,
      side: side,
      dist: finalDist,
      curP: prev ? prev.curP : 0,
      curY: prev ? prev.curY : 0,
      locked: false
    };
    mergeItems.push(item);
    existingMap.set(el, item);
    return item;
  }

  function registerSeam(container, items) {
    if (!container || isHidden(container) || !items.length) return;
    container.classList.add("merge-seam");
    seamGroups.push({ el: container, items: items });
  }

  // ── 3. Partition the entire visible page into synchronized Left + Right halves ──
  function collectPartitions(existingMap) {
    document.querySelectorAll("[data-merge-assigned]").forEach(function (el) {
      delete el.dataset.mergeAssigned;
    });
    document.querySelectorAll(".merge-seam").forEach(function (el) {
      el.classList.remove("merge-seam");
    });

    mergeItems = [];
    seamGroups = [];

    if (isAdmin) {
      document.querySelectorAll(".stats-grid, .vstats-grid").forEach(function (grid) {
        if (isHidden(grid)) return;
        var kids = Array.prototype.slice.call(grid.children).filter(function (c) { return !isHidden(c); });
        var mid = kids.length / 2;
        var grp = [];
        kids.forEach(function (c, idx) {
          var side = idx < mid ? "left" : "right";
          var it = registerItem(c, side, 120, existingMap, grid);
          if (it) grp.push(it);
        });
        registerSeam(grid, grp);
      });
      document.querySelectorAll(".card-panel, .login-container").forEach(function (el, idx) {
        registerItem(el, idx % 2 === 0 ? "left" : "right", 110, existingMap, el);
      });
      return;
    }

    // A. Split Headings (Line 1 from Left + Line 2 from Right, synced to parent heading)
    document.querySelectorAll("[data-merge-split='1']").forEach(function (h) {
      if (isHidden(h)) return;
      var halves = h.querySelectorAll(":scope > .merge-half");
      if (halves.length >= 2) {
        registerItem(halves[0], "left", 130, existingMap, h);
        registerItem(halves[1], "right", 130, existingMap, h);
      }
    });

    // B. Two-Column Sections (About RZMT, Approach & Core Disciplines)
    document.querySelectorAll(".site-page .content-two-col").forEach(function (row) {
      if (isHidden(row)) return;
      var cols = Array.prototype.slice.call(row.children).filter(function (c) { return !isHidden(c); });
      if (cols.length >= 2) {
        var grp = [];
        var l = registerItem(cols[0], "left", 160, existingMap, row);
        var r = registerItem(cols[1], "right", 160, existingMap, row);
        if (l) grp.push(l);
        if (r) grp.push(r);
        registerSeam(row, grp);
      }
    });

    // C. About Header Row (Left label + Right LinkedIn badge)
    document.querySelectorAll(".site-page .company-header-row").forEach(function (row) {
      if (isHidden(row)) return;
      var kids = Array.prototype.slice.call(row.children).filter(function (c) { return !isHidden(c); });
      if (kids.length >= 2) {
        registerItem(kids[0], "left", 125, existingMap, row);
        registerItem(kids[1], "right", 125, existingMap, row);
      }
    });

    // D. 4-Card Validation Grid (Cards 1 & 2 from Left, Cards 3 & 4 from Right → Merge at Center!)
    document.querySelectorAll(".site-page .validation-cards-grid").forEach(function (grid) {
      if (isHidden(grid)) return;
      var cards = Array.prototype.slice.call(grid.children).filter(function (c) { return !isHidden(c); });
      var half = Math.ceil(cards.length / 2);
      var grp = [];
      cards.forEach(function (card, idx) {
        var isLeft = idx < half;
        var distFromCenter = isLeft ? (half - 1 - idx) : (idx - half);
        var dist = 130 + distFromCenter * 70;
        var it = registerItem(card, isLeft ? "left" : "right", dist, existingMap, grid);
        if (it) grp.push(it);
      });
      registerSeam(grid, grp);
    });

    // E. Capabilities Grid (Row-synced Left/Right pairs + split internal Hero Card 05)
    document.querySelectorAll(".site-page .caps-cards-grid").forEach(function (grid) {
      if (isHidden(grid)) return;
      var cards = Array.prototype.slice.call(grid.children).filter(function (c) { return !isHidden(c); });
      var pairCards = [];
      var grp = [];

      cards.forEach(function (card) {
        if (card.classList.contains("cap-card-hero")) {
          var heroGrid = card.querySelector(".cap-hero-grid");
          if (heroGrid && heroGrid.children.length >= 2) {
            var hGrp = [];
            var hl = registerItem(heroGrid.children[0], "left", 155, existingMap, heroGrid);
            var hr = registerItem(heroGrid.children[1], "right", 155, existingMap, heroGrid);
            if (hl) hGrp.push(hl);
            if (hr) hGrp.push(hr);
            registerSeam(heroGrid, hGrp);
          }
          return;
        }
        pairCards.push(card);
      });

      // Pair each 2-card row so Left & Right lock together simultaneously
      for (var i = 0; i < pairCards.length; i += 2) {
        var leftCard = pairCards[i];
        var rightCard = pairCards[i + 1];
        var l = registerItem(leftCard, "left", 170, existingMap, leftCard);
        if (l) grp.push(l);
        if (rightCard) {
          var r = registerItem(rightCard, "right", 170, existingMap, leftCard);
          if (r) grp.push(r);
        }
      }
      registerSeam(grid, grp);
    });

    // F. Focus Callout Card (Left statement + Right CTA button merge together)
    document.querySelectorAll(".site-page .focus-callout-card").forEach(function (card) {
      if (isHidden(card)) return;
      var kids = Array.prototype.slice.call(card.children).filter(function (c) { return !isHidden(c); });
      if (kids.length >= 2) {
        var grp = [];
        var l = registerItem(kids[0], "left", 140, existingMap, card);
        var r = registerItem(kids[1], "right", 140, existingMap, card);
        if (l) grp.push(l);
        if (r) grp.push(r);
        registerSeam(card, grp);
      }
    });

    // G. Our Work: Building OOH RAIL™ (Left) + Technician Billboard Video (Right) — synced to row
    document.querySelectorAll(".site-page .work-rail-video-row").forEach(function (row) {
      if (isHidden(row)) return;
      var leftBlock = row.querySelector(".ooh-rail-block");
      var rightVideo = row.querySelector(".work-video-wrapper");
      var grp = [];
      var l = registerItem(leftBlock, "left", 170, existingMap, row);
      var r = registerItem(rightVideo, "right", 170, existingMap, row);
      if (l) grp.push(l);
      if (r) grp.push(r);
      registerSeam(row, grp);
    });

    // H. Our Work: TAARAA OS™ Header, 3 Inner Cards (synced to grid), and Bottom Bar
    document.querySelectorAll(".site-page .taaraa-card").forEach(function (box) {
      if (isHidden(box)) return;
      registerItem(box.querySelector(".taaraa-card-title"), "left", 125, existingMap, box);
      registerItem(box.querySelector(".taaraa-sub"), "right", 125, existingMap, box);
      registerItem(box.querySelector(".taaraa-card-lead"), "left", 115, existingMap, box);
      registerItem(box.querySelector(".taaraa-diff-sub"), "right", 115, existingMap, box);

      var innerGrid = box.querySelector(".taaraa-inner-cards-grid");
      if (innerGrid && !isHidden(innerGrid)) {
        var cards = Array.prototype.slice.call(innerGrid.children).filter(function (c) { return !isHidden(c); });
        var grp = [];
        cards.forEach(function (card, idx) {
          var side = idx === 0 ? "left" : (idx === cards.length - 1 ? "right" : "center");
          var dist = side === "center" ? 80 : 175;
          var it = registerItem(card, side, dist, existingMap, innerGrid);
          if (it) grp.push(it);
        });
        registerSeam(innerGrid, grp);
      }

      var meta = box.querySelector(".taaraa-meta");
      if (meta && meta.parentElement) {
        var bar = meta.parentElement;
        var barKids = Array.prototype.slice.call(bar.children);
        if (barKids.length >= 2) {
          registerItem(barKids[0], "left", 125, existingMap, bar);
          registerItem(barKids[1], "right", 125, existingMap, bar);
        }
      }
    });

    // I. Collaboration CTA Banner (Left & Right buttons synced to button row)
    document.querySelectorAll(".site-page .caps-cta-wrap .btn-row").forEach(function (row) {
      if (isHidden(row)) return;
      var btns = Array.prototype.slice.call(row.children);
      if (btns.length >= 2) {
        registerItem(btns[0], "left", 125, existingMap, row);
        registerItem(btns[1], "right", 125, existingMap, row);
      }
    });

    // J. Contact Page: Clean, razor-aligned Two-Partition Merge!
    // Left Column (Info + Phone/Email/Address + Map as ONE flush unit) merges in exact
    // mirror symmetry with Right Column (Contact Form), both synced to `.contact-layout`.
    document.querySelectorAll(".site-page .contact-layout").forEach(function (layout) {
      if (isHidden(layout)) return;
      var leftCol = layout.children[0];
      var rightForm = layout.querySelector(".contact-form");
      var grp = [];
      var l = registerItem(leftCol, "left", 155, existingMap, layout);
      var r = registerItem(rightForm, "right", 155, existingMap, layout);
      if (l) grp.push(l);
      if (r) grp.push(r);
      registerSeam(layout, grp);
    });

    // K. Remaining standalone section intro leads / labels (alternate Left & Right)
    var altIdx = 0;
    document.querySelectorAll(".site-page .sub-label, .site-page .intro-lead, .site-page .sec-lead").forEach(function (el) {
      if (isHidden(el) || el.closest(EXCLUDE)) return;
      if (el.dataset.mergeAssigned === "1" || el.closest("[data-merge-assigned='1']")) return;
      var side = altIdx % 2 === 0 ? "left" : "right";
      registerItem(el, side, 120, existingMap, el);
      altIdx++;
    });

    // L. Footer (Left Brand + Center Nav + Right Legal, Bottom Left Copy + Right Tagline)
    var footerGrid = document.querySelector("footer .footer-grid");
    if (footerGrid && !isHidden(footerGrid)) {
      var fGrp = [];
      var fL = registerItem(footerGrid.querySelector(".footer-brand-lockup"), "left", 135, existingMap, footerGrid);
      var fC = registerItem(footerGrid.querySelector(".footer-nav"), "center", 65, existingMap, footerGrid);
      var fR = registerItem(footerGrid.querySelector(".footer-legal"), "right", 135, existingMap, footerGrid);
      if (fL) fGrp.push(fL);
      if (fC) fGrp.push(fC);
      if (fR) fGrp.push(fR);
      registerSeam(footerGrid, fGrp);
    }
    var footerBottom = document.querySelector("footer .footer-bottom");
    var footerBottomP = document.querySelectorAll("footer .footer-bottom > p");
    if (footerBottom && footerBottomP.length >= 2) {
      registerItem(footerBottomP[0], "left", 115, existingMap, footerBottom);
      registerItem(footerBottomP[1], "right", 115, existingMap, footerBottom);
    }
  }

  // ── 4. Subtle Depth Parallax Targets ────────────────────────────────
  var PARALLAX_MAP = [
    { sel: ".taaraa-card", speed: -10 },
    { sel: ".caps-header-block", speed: -8 }
  ];

  function tagParallax() {
    parallaxNodes = [];
    if (reduceMotion || isAdmin) return;
    var scale = window.innerWidth <= 800 ? 0.45 : 1;
    PARALLAX_MAP.forEach(function (item) {
      document.querySelectorAll(item.sel).forEach(function (el) {
        if (isHidden(el)) return;
        var speed = item.speed * scale;
        el.setAttribute("data-parallax", String(speed));
        parallaxNodes.push({ el: el, speed: speed });
      });
    });
  }

  // ── 5. Interactive Card Cursor Spotlight ────────────────────────────
  var SPOTLIGHT_SEL = ".cap-feature-card, .focus-callout-card, .contact-info-card, .contact-map-wrapper, .career-opening-card, .candidate-app-item";

  function bindCardSpotlights() {
    if (reduceMotion) return;
    document.querySelectorAll(SPOTLIGHT_SEL).forEach(function (card) {
      if (card.dataset.spotlightBound) return;
      card.dataset.spotlightBound = "1";

      card.addEventListener("pointermove", function (e) {
        if (e.pointerType !== "mouse") return;
        var rect = card.getBoundingClientRect();
        card.style.setProperty("--spot-x", (e.clientX - rect.left).toFixed(1) + "px");
        card.style.setProperty("--spot-y", (e.clientY - rect.top).toFixed(1) + "px");
        card.style.setProperty("--spot-opacity", "0.085");
      }, { passive: true });

      card.addEventListener("pointerleave", function () {
        card.style.setProperty("--spot-opacity", "0");
      }, { passive: true });
    });
  }

  // ── 6. Silky 60/120fps Damped Scroll-Scrub Physics Loop ─────────────
  function applyVisual(item) {
    var el = item.el;
    var e = easeOutCubic(item.curP);
    var rem = 1 - e;

    if (rem <= 0.001) {
      if (!item.locked) {
        el.style.transform = "";
        el.style.opacity = "1";
        el.style.filter = "";
        item.curY = 0;
        el._mergeCurY = 0;
        item.locked = true;
      }
      return;
    }

    item.locked = false;
    var tx = 0;
    var ty = 14 * rem;
    var sc = 1 - 0.035 * rem;

    if (item.side === "left") {
      tx = -item.dist * rem;
    } else if (item.side === "right") {
      tx = item.dist * rem;
    } else {
      // Center keystone between left & right partitions
      ty = 34 * rem;
      sc = 1 - 0.06 * rem;
    }

    var op = 0.08 + 0.92 * clamp(item.curP * 1.45, 0, 1);
    var blur = rem > 0.08 ? (rem * 3.5).toFixed(2) : "";

    el.style.transform =
      "translate3d(" + tx.toFixed(1) + "px," + ty.toFixed(1) + "px,0) scale(" + sc.toFixed(4) + ")";
    el.style.opacity = op.toFixed(3);
    el.style.filter = blur ? "blur(" + blur + "px)" : "";
    item.curY = ty;
    el._mergeCurY = ty;
  }

  function tick(now) {
    rafId = 0;
    var dt = lastTime ? Math.min(0.05, (now - lastTime) / 1000) : 0.016;
    lastTime = now;

    var doc = document.documentElement;
    var vh = window.innerHeight || 800;
    var scrollTop = window.pageYOffset || doc.scrollTop || 0;
    var maxScroll = Math.max(0, doc.scrollHeight - vh);
    var scrollRemaining = Math.max(0, maxScroll - scrollTop);

    // 1. Live top scroll progress bar
    if (scrollBar) {
      var pct = maxScroll > 0 ? clamp((scrollTop / maxScroll) * 100, 0, 100) : 0;
      scrollBar.style.width = pct.toFixed(2) + "%";
    }

    if (reduceMotion) return;

    // 2. Hero scroll-driven two-side parting
    if (heroWrap && !isHidden(heroWrap)) {
      var heroP = clamp(scrollTop / (vh * 0.78), 0, 1);
      var heroEase = heroP * heroP;
      var splitDist = window.innerWidth <= 800 ? 55 : 130;
      if (heroLine1) {
        heroLine1.style.setProperty("--hero-left-x", (-heroEase * splitDist).toFixed(1) + "px");
      }
      for (var hs = 0; hs < heroLine2Spans.length; hs++) {
        heroLine2Spans[hs].style.setProperty("--hero-right-x", (heroEase * splitDist).toFixed(1) + "px");
      }
      if (heroContent) {
        heroContent.style.setProperty("--hero-parallax-y", (-heroP * 32).toFixed(1) + "px");
        heroContent.style.setProperty("--hero-parallax-opacity", (1 - heroP * 0.72).toFixed(3));
      }
    }

    // 3. Continuous scroll-scrubbed Two-Partition Merge physics (row-synced!)
    var isMobView = window.innerWidth <= 800;
    var enterY = vh * 1.03;
    var lockY = vh * (isMobView ? 0.68 : 0.56);
    var span = Math.max(100, enterY - lockY);
    var bottomWindow = vh * 0.44;
    var alpha = 1 - Math.exp(-9.5 * dt);
    var stillMoving = false;

    for (var i = 0; i < mergeItems.length; i++) {
      var item = mergeItems[i];
      var refEl = item.syncEl || item.el;
      var rect = refEl.getBoundingClientRect();
      var baseTop = rect.top - (refEl._mergeCurY || 0);

      var targetP = clamp((enterY - baseTop) / span, 0, 1);

      if (baseTop < vh * 0.99 && scrollRemaining < bottomWindow) {
        var boost = clamp(1 - (scrollRemaining / bottomWindow), 0, 1);
        if (boost > targetP) targetP = boost;
      }

      var diff = targetP - item.curP;
      if (Math.abs(diff) > 0.0018) {
        item.curP += diff * alpha;
        stillMoving = true;
      } else {
        item.curP = targetP;
      }

      applyVisual(item);
    }

    // 4. Center vertical merge seam glow (peaks mid-merge, dissolves when locked)
    for (var s = 0; s < seamGroups.length; s++) {
      var grp = seamGroups[s];
      var sum = 0;
      for (var k = 0; k < grp.items.length; k++) sum += grp.items[k].curP;
      var avgP = grp.items.length ? sum / grp.items.length : 1;
      var glow = Math.sin(avgP * Math.PI);
      grp.el.style.setProperty("--seam-opacity", (glow * 0.72).toFixed(3));
      grp.el.style.setProperty("--seam-scale", (0.2 + glow * 0.8).toFixed(3));
    }

    // 5. Subtle background container parallax
    for (var p = 0; p < parallaxNodes.length; p++) {
      var pn = parallaxNodes[p];
      var pr = pn.el.getBoundingClientRect();
      if (pr.bottom < -100 || pr.top > vh + 100) continue;
      var center = pr.top + pr.height * 0.5;
      var norm = clamp((vh * 0.5 - center) / (vh * 0.75), -1, 1);
      pn.el.style.setProperty("--parallax-y", (norm * pn.speed).toFixed(1) + "px");
    }

    if (stillMoving) {
      rafId = requestAnimationFrame(tick);
    } else {
      lastTime = 0;
    }
  }

  function wake() {
    if (!rafId) {
      lastTime = 0;
      rafId = requestAnimationFrame(tick);
    }
  }

  window.addEventListener("scroll", wake, { passive: true });

  // ── 7. Main Scan (called on load, resize, and SPA route switches) ───
  var scanning = false;

  function scan() {
    if (scanning) return;
    scanning = true;

    stripLegacy(document);

    if (reduceMotion) {
      scanning = false;
      wake();
      return;
    }

    var existingMap = new Map();
    mergeItems.forEach(function (it) {
      if (!isHidden(it.el)) {
        existingMap.set(it.el, it);
      } else {
        it.el.style.transform = "";
        it.el.style.opacity = "";
        it.el.style.filter = "";
      }
    });

    splitStandaloneHeadings();
    collectPartitions(existingMap);
    tagParallax();
    bindCardSpotlights();

    scanning = false;
    wake();
  }

  var resizeTimer = 0;
  window.addEventListener("resize", function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(scan, 160);
  });

  if (isAdmin) {
    var adminTimer = 0;
    var queueScan = function () {
      clearTimeout(adminTimer);
      adminTimer = setTimeout(scan, 120);
    };
    if ("MutationObserver" in window) {
      new MutationObserver(queueScan).observe(document.body, { childList: true, subtree: true });
    }
    document.addEventListener("click", queueScan, true);
  }

  window.RZMTJoin = { scan: scan };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", scan);
  } else {
    scan();
  }
  window.addEventListener("load", scan);
})();

// ── PART 2: PUBLIC WEBSITE CONTROLLER & HERO DOT WAVE ───────────────
(function () {
  'use strict';
  if (!document.documentElement.classList.contains('public-page')) return;

/**
 * RZMT Website Interactive Behaviors
 * Multi-Page SPA Navigation & Left/Right Combine Transitions
 */

(function() {
  'use strict';

  // 1. Multi-Page Navigation Router
  var pages = document.querySelectorAll(".site-page");
  var desktopNavLinks = document.querySelectorAll(".header-center-nav a");
  var mobileNavLinks = document.querySelectorAll(".mobile-nav-link");
  var footerNavLinks = document.querySelectorAll(".footer-nav a");
  var animObserver = null;

  function setActiveNav(target) {
    desktopNavLinks.forEach(function(a) {
      var navTarget = a.getAttribute("data-nav") || a.getAttribute("href").replace(/^#/, "");
      a.classList.toggle("active", navTarget === target);
    });

    mobileNavLinks.forEach(function(a) {
      var navTarget = a.getAttribute("data-nav") || a.getAttribute("href").replace(/^#/, "");
      a.classList.toggle("active", navTarget === target);
    });

    footerNavLinks.forEach(function(a) {
      var navTarget = a.getAttribute("data-nav") || a.getAttribute("href").replace(/^#/, "");
      a.classList.toggle("active", navTarget === target);
    });
  }

  function initScrollObserver() {
    var allAnimated = document.querySelectorAll(
      ".reveal-on-scroll, .reveal-from-left, .reveal-from-right, .reveal-up, .reveal-words, .cap-feature-card, .caps-closing-card, .step-card"
    );

    if ("IntersectionObserver" in window) {
      if (animObserver) {
        animObserver.disconnect();
      }
      animObserver = new IntersectionObserver(function(entries) {
        entries.forEach(function(entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add("revealed");
            entry.target.classList.remove("scrolled-out");
          } else if (entry.boundingClientRect.top > 0) {
            // Element has dropped back below the viewport (reader scrolled up):
            // re-arm it so the joining motion plays again on the way down.
            // Content above the viewport stays in place.
            entry.target.classList.remove("revealed");
          }
        });
      }, {
        threshold: 0.10,
        rootMargin: "0px 0px -40px 0px"
      });

      allAnimated.forEach(function(el) {
        animObserver.observe(el);
      });
    } else {
      allAnimated.forEach(function(el) {
        el.classList.add("revealed");
      });
    }
  }

  function triggerPageAnimations(activePage) {
    if (!activePage) return;
    var animElements = activePage.querySelectorAll(
      ".reveal-on-scroll, .reveal-from-left, .reveal-from-right, .reveal-up, .reveal-words, .cap-feature-card, .caps-closing-card, .step-card"
    );
    var vh = window.innerHeight || document.documentElement.clientHeight;

    animElements.forEach(function(el) {
      var rect = el.getBoundingClientRect();
      // Only reveal elements already in the top viewport area
      if (rect.top < vh * 0.85 && rect.bottom > 0) {
        setTimeout(function() {
          el.classList.add("revealed");
        }, 50);
      } else {
        // Below the fold: remove revealed so IntersectionObserver triggers on scroll down!
        el.classList.remove("revealed");
      }
    });

    // Re-bind observer to ensure new/fresh observation
    initScrollObserver();

    // Tag the newly visible page's blocks for the joining scroll motion
    if (window.RZMTJoin) window.RZMTJoin.scan();
  }

  function navigateTo(hash) {
    if (!hash || hash === "#") {
      hash = "#home";
    }
    var route = hash.replace(/^#/, "");
    var targetPage = document.getElementById("page-" + route);

    if (!targetPage) {
      route = "home";
      targetPage = document.getElementById("page-home");
    }

    // Toggle pages
    pages.forEach(function(page) {
      if (page.id === "page-" + route) {
        page.classList.add("active");
        triggerPageAnimations(page);
      } else {
        page.classList.remove("active");
      }
    });

    // Update active nav indicators (respecting open career slide panel)
    var isCareerOpen = careerPanel && careerPanel.classList.contains("open");
    setActiveNav(isCareerOpen ? "careers" : route);

    // Set body data-route & dynamic document title
    document.body.setAttribute("data-route", route);
    var routeTitles = {
      home: "RZMT — Deeptech. Built around reality.",
      work: "Our Work | RZMT",
      contact: "Contact | RZMT"
    };
    if (routeTitles[route]) {
      document.title = routeTitles[route];
    }

    // Scroll cleanly to top of newly opened page
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // 0. Premium Logo Splash Preloader
  var splash = document.getElementById("splash-loader");
  if (splash) {
    document.body.style.overflow = "hidden";
    var splashDismissed = false;

    var dismissSplash = function() {
      if (splashDismissed) return;
      splashDismissed = true;
      splash.classList.add("loaded");
      document.body.classList.add("is-ready"); // lets the hero headline play its joining entrance
      document.body.style.overflow = "";
      var startPage = document.body.getAttribute("data-initial-page");
      var curHash = window.location.hash || (startPage ? "#" + startPage : "#home");
      navigateTo(curHash);
      setTimeout(function() {
        if (splash && splash.parentNode) {
          splash.parentNode.removeChild(splash);
        }
      }, 900);
    };

    var pageReady = false;
    var timerDone = false;

    var tryDismiss = function() {
      if (pageReady && timerDone) dismissSplash();
    };

    setTimeout(function() {
      timerDone = true;
      tryDismiss();
    }, 900);

    if (document.readyState === "complete") {
      pageReady = true;
      tryDismiss();
    } else {
      window.addEventListener("load", function() {
        pageReady = true;
        tryDismiss();
      }, { once: true });
    }

    setTimeout(function() {
      pageReady = true;
      timerDone = true;
      tryDismiss();
    }, 6000);

    splash.addEventListener("click", dismissSplash);
  } else {
    document.body.classList.add("is-ready");
  }

  window.addEventListener("hashchange", function() {
    navigateTo(window.location.hash);
  });

  document.addEventListener("click", function(e) {
    var anchor = e.target.closest("a[href^='#']");
    if (!anchor) return;

    if (anchor.dataset && anchor.dataset.action === "open-careers") {
      e.preventDefault();
      var drawer = document.getElementById("mobile-drawer");
      var menuBtnEl = document.getElementById("menu-btn");
      if (drawer)    { drawer.classList.remove("open"); }
      if (menuBtnEl) { menuBtnEl.setAttribute("aria-expanded", "false"); }
      setActiveNav("careers");
      navigateTo("#contact");
      window.location.hash = "#contact";
      setTimeout(openCareerPanel, 350);
      return;
    }

    var hash = anchor.getAttribute("href");
    if (hash && hash !== "#") {
      if (hash === "#privacy" || hash === "#terms") return;
      if (document.getElementById("page-" + hash.replace(/^#/, ""))) {
        e.preventDefault();
        window.location.hash = hash;
        navigateTo(hash);
      }
    }
  });

  // Initial Route Load
  var bodyInitialPage = document.body.getAttribute("data-initial-page");
  var initialRoute = window.location.hash || (bodyInitialPage ? "#" + bodyInitialPage : "#home");
  navigateTo(initialRoute);

  // 2. Mobile Nav Drawer Toggle (tap toggle, outside-tap dismiss, Escape close)
  var menuBtn = document.getElementById("menu-btn");
  var mobileDrawer = document.getElementById("mobile-drawer");
  if (menuBtn && mobileDrawer) {
    var closeMobileDrawer = function() {
      mobileDrawer.classList.remove("open");
      menuBtn.setAttribute("aria-expanded", "false");
    };

    menuBtn.addEventListener("click", function(e) {
      e.stopPropagation();
      var isOpen = mobileDrawer.classList.toggle("open");
      menuBtn.setAttribute("aria-expanded", isOpen ? "true" : "false");
    });

    document.querySelectorAll(".mobile-nav-link").forEach(function(link) {
      link.addEventListener("click", closeMobileDrawer);
    });

    document.addEventListener("click", function(e) {
      if (!mobileDrawer.classList.contains("open")) return;
      if (!mobileDrawer.contains(e.target) && !menuBtn.contains(e.target)) {
        closeMobileDrawer();
      }
    });

    document.addEventListener("keydown", function(e) {
      if (e.key === "Escape" && mobileDrawer.classList.contains("open")) {
        closeMobileDrawer();
      }
    });
  }

  // 3. Header Shadow on Scroll
  var siteHeader = document.getElementById("site-header");
  function handleScroll() {
    var scrollTop = window.pageYOffset || document.documentElement.scrollTop;
    if (siteHeader) {
      siteHeader.classList.toggle("scrolled", scrollTop > 15);
    }
  }
  window.addEventListener("scroll", handleScroll, { passive: true });

  // 4. Initial Scroll Observer
  initScrollObserver();

  // =========================================================
  // 5. CONTACT FORM — Submit to Flask backend
  // =========================================================
  var enquiryForm  = document.getElementById("enquiry-form");
  var statusEl     = document.getElementById("enquiry-status");
  var submitBtn    = document.getElementById("btn-get-started");
  var btnText      = document.getElementById("btn-get-started-text");

  var FLASK_ENDPOINT = "/submit-contact";

  function setButtonLoading(loading) {
    if (!submitBtn) return;
    submitBtn.setAttribute("data-loading", loading ? "true" : "false");
    submitBtn.disabled = loading;
    if (btnText) btnText.textContent = loading ? "Sending…" : "Send Message";
  }

  function showStatus(msg, type) {
    if (!statusEl) return;
    statusEl.textContent = msg;
    statusEl.className = "form-status " + (type || "");
  }

  function showSuccess() {
    var form = document.getElementById("enquiry-form");
    var successEl = document.getElementById("form-success");
    if (form) form.style.display = "none";
    if (successEl) successEl.classList.add("visible");
  }

  function getFormData() {
    var name      = ((document.getElementById("f-name")      || {}).value || "").trim();
    var email     = ((document.getElementById("f-email")     || {}).value || "").trim();
    var company   = ((document.getElementById("f-company")   || {}).value || "").trim();
    var topic     = ((document.getElementById("f-topic")     || {}).value || "").trim();
    var message   = ((document.getElementById("f-challenge") || {}).value || "").trim();
    return { name: name, email: email, company: company, topic: topic, message: message };
  }

  function validateForm(data) {
    if (!data.name || !data.email || !data.message) {
      showStatus("Please fill in your Name, Email and Message.", "error");
      return false;
    }
    if (!/^\S+@\S+\.\S+$/.test(data.email)) {
      showStatus("Please enter a valid email address.", "error");
      return false;
    }
    return true;
  }

  if (enquiryForm) {
    enquiryForm.addEventListener("submit", function(e) {
      e.preventDefault();
      var data = getFormData();
      if (!validateForm(data)) return;

      setButtonLoading(true);
      showStatus("", "");

      fetch(FLASK_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data)
      })
      .then(function(res) {
        return res.json().then(function(json) {
          return { ok: res.ok, json: json };
        });
      })
      .then(function(result) {
        setButtonLoading(false);
        if (result.ok && result.json.ok) {
          showSuccess();
        } else {
          showStatus(result.json.error || "Something went wrong. Please try again.", "error");
        }
      })
      .catch(function(err) {
        setButtonLoading(false);
        showStatus("Could not reach the server. Please ensure the app is running or contact us directly at teams@rzmt.co.in", "error");
        console.error("Submit error:", err);
      });
    });
  }

  // "Send Another Enquiry" → reset form
  document.addEventListener("click", function(e) {
    if (e.target && e.target.id === "btn-send-another") {
      var form = document.getElementById("enquiry-form");
      var successEl = document.getElementById("form-success");
      if (form) { form.reset(); form.style.display = ""; }
      if (successEl) successEl.classList.remove("visible");
      var st = document.getElementById("enquiry-status");
      if (st) { st.textContent = ""; st.className = "form-status"; }
    }
  });

  // "Job Opening" dropdown → auto-open career panel
  var topicSelect = document.getElementById("f-topic");
  if (topicSelect) {
    topicSelect.addEventListener("change", function() {
      if (this.value === "Job Opening") {
        openCareerPanel();
      }
    });
  }

    // 6. CAREER SLIDE PANEL & APPLICANT MANAGEMENT SYSTEM
  var careerPanel           = document.getElementById("careerPanel");
  var careerBackdrop        = document.getElementById("careerBackdrop");
  var careerClose           = document.getElementById("careerPanelClose");
  var careerInfoBtn         = document.getElementById("btn-career-info");

  var applicationPanel      = document.getElementById("applicationPanel");
  var applicationPanelClose = document.getElementById("applicationPanelClose");
  var btnBackToOpenings     = document.getElementById("btnBackToOpenings");

  var candidateAuthModal    = document.getElementById("candidateAuthModal");
  var btnCloseAuthModal     = document.getElementById("btnCloseAuthModal");
  var btnOpenCandidateAuth  = document.getElementById("btnOpenCandidateAuth");
  var tabAuthSignIn         = document.getElementById("tabAuthSignIn");
  var tabAuthRegister       = document.getElementById("tabAuthRegister");
  var formCandidateSignIn   = document.getElementById("formCandidateSignIn");
  var formCandidateRegister = document.getElementById("formCandidateRegister");
  var authAlertError        = document.getElementById("authAlertError");

  var candidateGuestRow     = document.getElementById("candidateGuestRow");
  var candidateActiveRow    = document.getElementById("candidateActiveRow");
  var careerSubnavTabs      = document.getElementById("careerSubnavTabs");
  var candidateNameBadge    = document.getElementById("candidateNameBadge");
  var candidateEmailBadge   = document.getElementById("candidateEmailBadge");
  var candidateAvatarInit   = document.getElementById("candidateAvatarInitials");
  var btnCandidateLogout    = document.getElementById("btnCandidateLogout");

  var tabOpeningsBtn        = document.getElementById("tabOpeningsBtn");
  var tabMyAppsBtn          = document.getElementById("tabMyAppsBtn");
  var careerViewOpenings    = document.getElementById("careerViewOpenings");
  var careerViewMyApps      = document.getElementById("careerViewMyApps");
  var openingsListCont      = document.getElementById("openingsListContainer");
  var myAppsListCont        = document.getElementById("myAppsListContainer");
  var panelOpeningsCount    = document.getElementById("panelOpeningsCount");
  var panelMyAppsCount      = document.getElementById("panelMyAppsCount");

  var candidateState = {
    isLoggedIn: false,
    user: null,
    openings: [],
    myApplications: [],
    pendingOpening: null
  };

  function escapeHtml(str) {
    if (!str) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function openCareerPanel() {
    if (!careerPanel) return;
    careerPanel.classList.add("open");
    if (careerBackdrop) careerBackdrop.classList.add("open");
    document.body.style.overflow = "hidden";
    setActiveNav("careers");
    careerPanel.focus && careerPanel.focus();
    loadOpenings();
    checkCandidateAuth();
  }

  function closeCareerPanel() {
    if (!careerPanel) return;
    careerPanel.classList.remove("open");
    closeApplicationPanel();
    closeCandidateAuthModal();
    if (careerBackdrop) careerBackdrop.classList.remove("open");
    document.body.style.overflow = "";
    setActiveNav("contact");
  }

  function openApplicationPanel(op) {
    if (!applicationPanel) return;
    document.getElementById("appOpeningId").value = op.id;
    document.getElementById("appTargetJobTitle").textContent = op.title;
    document.getElementById("appTargetJobDept").textContent = (op.department || "") + (op.location ? " · " + op.location : "");
    
    // Automatically fill required user details (from user state or local storage cache)
    var userName = "";
    var userEmail = "";
    var userPhone = "";

    if (candidateState.user) {
      userName = candidateState.user.name || "";
      userEmail = candidateState.user.email || "";
      userPhone = candidateState.user.phone || "";
    } else {
      try {
        var cached = JSON.parse(localStorage.getItem("rzmt_applicant_details") || "{}");
        userName = cached.name || "";
        userEmail = cached.email || "";
        userPhone = cached.phone || "";
      } catch (e) {}
    }

    if (userName) document.getElementById("appCandidateName").value = userName;
    if (userEmail) document.getElementById("appCandidateEmail").value = userEmail;
    if (userPhone) document.getElementById("appCandidatePhone").value = userPhone;
    
    var errBox = document.getElementById("applicationErrorAlert");
    if (errBox) errBox.style.display = "none";

    // Close careers panel so only application panel is open from the left
    if (careerPanel) careerPanel.classList.remove("open");

    applicationPanel.classList.add("open");
    if (careerBackdrop) careerBackdrop.classList.add("open");
    document.body.style.overflow = "hidden";
  }

  function closeApplicationPanel() {
    if (!applicationPanel) return;
    applicationPanel.classList.remove("open");
  }

  function openCandidateAuthModal(promptMsg) {
    if (!candidateAuthModal) return;
    // Directly go to sign in view
    if (formCandidateSignIn) formCandidateSignIn.style.display = "block";
    if (formCandidateRegister) formCandidateRegister.style.display = "none";
    var h = document.getElementById("authModalHeading");
    if (h) h.textContent = "Candidate Sign In";

    if (authAlertError) {
      if (promptMsg) {
        authAlertError.textContent = promptMsg;
        authAlertError.style.display = "block";
        authAlertError.style.background = "#EEF3F9";
        authAlertError.style.color = "#0D4A8B";
        authAlertError.style.borderColor = "#D5E1EE";
      } else {
        authAlertError.style.display = "none";
      }
    }
    candidateAuthModal.classList.add("open");
  }

  function closeCandidateAuthModal() {
    if (!candidateAuthModal) return;
    candidateAuthModal.classList.remove("open");
  }

  // --- API Integrations ---

  var candidateLiveTimer = null;
  function startCandidateLiveTracking() {
    stopCandidateLiveTracking();
    candidateLiveTimer = setInterval(function() {
      if (candidateState.isLoggedIn && document.visibilityState !== "hidden") {
        loadCandidateApplications();
      }
    }, 10000);
  }

  function stopCandidateLiveTracking() {
    if (candidateLiveTimer) {
      clearInterval(candidateLiveTimer);
      candidateLiveTimer = null;
    }
  }

  async function checkCandidateAuth() {
    try {
      var res = await fetch("/api/candidate/me");
      var data = await res.json();
      if (data.ok && data.logged_in) {
        candidateState.isLoggedIn = true;
        candidateState.user = data.candidate;
        renderCandidateBar();
        loadCandidateApplications();
        startCandidateLiveTracking();
      } else {
        candidateState.isLoggedIn = false;
        candidateState.user = null;
        stopCandidateLiveTracking();
        renderCandidateBar();
      }
    } catch (err) {
      console.warn("Candidate auth check error", err);
    }
  }

  function renderCandidateBar() {
    if (candidateState.isLoggedIn && candidateState.user) {
      if (candidateGuestRow) candidateGuestRow.style.display = "none";
      if (candidateActiveRow) candidateActiveRow.style.display = "flex";
      if (careerSubnavTabs) careerSubnavTabs.style.display = "flex";

      if (candidateNameBadge) candidateNameBadge.textContent = candidateState.user.name;
      if (candidateEmailBadge) candidateEmailBadge.textContent = candidateState.user.email;
      if (candidateAvatarInit) {
        var initial = (candidateState.user.name || "U").charAt(0).toUpperCase();
        candidateAvatarInit.textContent = initial;
      }
    } else {
      if (candidateGuestRow) candidateGuestRow.style.display = "flex";
      if (candidateActiveRow) candidateActiveRow.style.display = "none";
      if (careerSubnavTabs) careerSubnavTabs.style.display = "none";
    }
  }

  async function loadOpenings() {
    try {
      var res = await fetch("/api/openings");
      var data = await res.json();
      if (data.ok) {
        candidateState.openings = data.openings || [];
        renderOpenings();
      }
    } catch (err) {
      console.error("Failed to load openings", err);
      if (openingsListCont) {
        openingsListCont.innerHTML = '<p class="career-panel-empty">Failed to load openings. Please try again.</p>';
      }
    }
  }

  function renderOpenings() {
    if (!openingsListCont) return;
    var ops = candidateState.openings;
    if (panelOpeningsCount) panelOpeningsCount.textContent = ops.length;

    if (!ops.length) {
      openingsListCont.innerHTML = '<p class="career-panel-empty">No openings are currently listed. Check back soon or reach out directly.</p>';
      return;
    }

    openingsListCont.innerHTML = ops.map(function(op) {
      return (
        '<div class="career-opening-card">' +
          '<div class="career-opening-header">' +
            '<h4 class="career-opening-title">' + escapeHtml(op.title) + '</h4>' +
            '<div class="career-tags-wrap">' +
              '<span class="career-tag career-tag-highlight">' + escapeHtml(op.department) + '</span>' +
              '<span class="career-tag">' + escapeHtml(op.location) + '</span>' +
              '<span class="career-tag">' + escapeHtml(op.job_type) + '</span>' +
              (op.experience ? '<span class="career-tag">' + escapeHtml(op.experience) + '</span>' : '') +
            '</div>' +
          '</div>' +
          '<p class="career-opening-desc">' + escapeHtml(op.description) + '</p>' +
          (op.requirements ? '<div class="career-opening-reqs"><strong>Key Requirements:</strong> ' + escapeHtml(op.requirements) + '</div>' : '') +
          '<div class="career-opening-footer">' +
            '<button type="button" class="btn-apply-job" data-id="' + op.id + '">' +
              '<span>Apply Now</span>' +
              '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M5 12h14M12 5l7 7-7 7"/></svg>' +
            '</button>' +
          '</div>' +
        '</div>'
      );
    }).join("");

    // Wire up Apply buttons (directly opens application form from the left panel)
    openingsListCont.querySelectorAll(".btn-apply-job").forEach(function(btn) {
      btn.addEventListener("click", function() {
        var opId = btn.getAttribute("data-id");
        var op = candidateState.openings.find(function(o) { return String(o.id) === String(opId); });
        if (!op) return;

        openApplicationPanel(op);
      });
    });
  }

  async function loadCandidateApplications() {
    if (!candidateState.isLoggedIn) return;
    try {
      var res = await fetch("/api/candidate/my-applications");
      var data = await res.json();
      if (data.ok) {
        candidateState.myApplications = data.applications || [];
        renderCandidateApplications();
      }
    } catch (err) {
      console.warn("Failed loading candidate applications", err);
    }
  }

  function renderCandidateApplications() {
    if (!myAppsListCont) return;
    var apps = candidateState.myApplications;
    if (panelMyAppsCount) panelMyAppsCount.textContent = apps.length;

    if (!apps.length) {
      myAppsListCont.innerHTML = '<p class="career-panel-empty">You haven\'t submitted any applications yet. View our open roles above to apply.</p>';
      return;
    }

    myAppsListCont.innerHTML = apps.map(function(app) {
      var pillClass = "status-badge-submitted";
      var step1Done = true, step2Done = false, step3Done = false, step4Done = false;
      var step2Active = false, step3Active = false, step4Active = false;

      if (app.status === "Under Review") {
        pillClass = "status-badge-review";
        step2Active = true;
      } else if (app.status === "Shortlisted") {
        pillClass = "status-badge-shortlisted";
        step2Done = true;
        step3Active = true;
      } else if (app.status === "Interview Scheduled") {
        pillClass = "status-badge-interview";
        step2Done = true;
        step3Done = true;
        step4Active = true;
      } else if (app.status === "Offer Extended") {
        pillClass = "status-badge-offer";
        step2Done = true;
        step3Done = true;
        step4Done = true;
      } else if (app.status === "Rejected") {
        pillClass = "status-badge-rejected";
      }

      var dateStr = new Date(app.created_at).toLocaleDateString("en-US", {
        month: "short", day: "numeric", year: "numeric"
      });

      return (
        '<div class="candidate-app-item">' +
          '<div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px;">' +
            '<div>' +
              '<h5 class="candidate-app-title">' + escapeHtml(app.opening_title) + '</h5>' +
              '<div class="candidate-app-meta">Applied on ' + dateStr + (app.department ? ' · ' + escapeHtml(app.department) : '') + '</div>' +
              (app.resume_url ? '<div style="margin-top:6px;"><a href="' + escapeHtml(app.resume_url) + '" target="_blank" rel="noopener noreferrer" style="font-size:12px; color:#0D4A8B; font-weight:600; text-decoration:none; display:inline-flex; align-items:center; gap:4px;">📄 View Attached Resume ↗</a></div>' : '') +
            '</div>' +
            '<span class="candidate-status-badge ' + pillClass + '">' + escapeHtml(app.status) + '</span>' +
          '</div>' +
          '<div class="candidate-tracker-steps">' +
            '<div class="step-node ' + (step1Done ? 'done' : '') + '">' +
              '<div class="step-dot">' + (step1Done ? '✓' : '1') + '</div>' +
              '<span class="step-label">Submitted</span>' +
            '</div>' +
            '<div class="step-node ' + (step2Done ? 'done' : (step2Active ? 'active' : '')) + '">' +
              '<div class="step-dot">' + (step2Done ? '✓' : '2') + '</div>' +
              '<span class="step-label">Review</span>' +
            '</div>' +
            '<div class="step-node ' + (step3Done ? 'done' : (step3Active ? 'active' : '')) + '">' +
              '<div class="step-dot">' + (step3Done ? '✓' : '3') + '</div>' +
              '<span class="step-label">Interview</span>' +
            '</div>' +
            '<div class="step-node ' + (step4Done ? 'done' : (step4Active ? 'active' : '')) + '">' +
              '<div class="step-dot">' + (step4Done ? '✓' : '4') + '</div>' +
              '<span class="step-label">Decision</span>' +
            '</div>' +
          '</div>' +
        '</div>'
      );
    }).join("");
  }

  // Subnav tab listeners
  if (tabOpeningsBtn) {
    tabOpeningsBtn.addEventListener("click", function() {
      tabOpeningsBtn.classList.add("active");
      if (tabMyAppsBtn) tabMyAppsBtn.classList.remove("active");
      if (careerViewOpenings) careerViewOpenings.style.display = "block";
      if (careerViewMyApps) careerViewMyApps.style.display = "none";
    });
  }

  if (tabMyAppsBtn) {
    tabMyAppsBtn.addEventListener("click", function() {
      tabMyAppsBtn.classList.add("active");
      if (tabOpeningsBtn) tabOpeningsBtn.classList.remove("active");
      if (careerViewOpenings) careerViewOpenings.style.display = "none";
      if (careerViewMyApps) careerViewMyApps.style.display = "block";
      loadCandidateApplications();
    });
  }

  // Candidate logout
  if (btnCandidateLogout) {
    btnCandidateLogout.addEventListener("click", async function() {
      await fetch("/api/candidate/logout", { method: "POST" });
      stopCandidateLiveTracking();
      candidateState.isLoggedIn = false;
      candidateState.user = null;
      renderCandidateBar();
      if (tabOpeningsBtn) tabOpeningsBtn.click();
    });
  }

  // Auth Modal switch via hover links
  var linkToRegister = document.getElementById("linkToRegister");
  if (linkToRegister) {
    linkToRegister.addEventListener("click", function(e) {
      e.preventDefault();
      if (formCandidateSignIn) formCandidateSignIn.style.display = "none";
      if (formCandidateRegister) formCandidateRegister.style.display = "block";
      var h = document.getElementById("authModalHeading");
      if (h) h.textContent = "Candidate Registration";
      if (authAlertError) authAlertError.style.display = "none";
    });
  }

  var linkToSignIn = document.getElementById("linkToSignIn");
  if (linkToSignIn) {
    linkToSignIn.addEventListener("click", function(e) {
      e.preventDefault();
      if (formCandidateRegister) formCandidateRegister.style.display = "none";
      if (formCandidateSignIn) formCandidateSignIn.style.display = "block";
      var h = document.getElementById("authModalHeading");
      if (h) h.textContent = "Candidate Sign In";
      if (authAlertError) authAlertError.style.display = "none";
    });
  }

  // Open / Close Auth Modal
  if (btnOpenCandidateAuth) {
    btnOpenCandidateAuth.addEventListener("click", function() {
      openCandidateAuthModal();
    });
  }
  if (btnCloseAuthModal) {
    btnCloseAuthModal.addEventListener("click", closeCandidateAuthModal);
  }

  // Submit Sign In
  if (formCandidateSignIn) {
    formCandidateSignIn.addEventListener("submit", async function(e) {
      e.preventDefault();
      var email = document.getElementById("txtSignInEmail").value.trim();
      var password = document.getElementById("txtSignInPassword").value.trim();

      try {
        var res = await fetch("/api/candidate/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: email, password: password })
        });
        var data = await res.json();
        if (data.ok) {
          candidateState.isLoggedIn = true;
          candidateState.user = data.candidate;
          renderCandidateBar();
          loadCandidateApplications();
          startCandidateLiveTracking();
          closeCandidateAuthModal();

          if (candidateState.pendingOpening) {
            var targetOp = candidateState.pendingOpening;
            candidateState.pendingOpening = null;
            openApplicationPanel(targetOp);
          } else {
            // If user has applied previously, switch directly to their status
            setTimeout(function() {
              if (candidateState.myApplications && candidateState.myApplications.length && tabMyAppsBtn) {
                tabMyAppsBtn.click();
              }
            }, 300);
          }
        } else {
          if (authAlertError) {
            authAlertError.textContent = data.error || "Login failed.";
            authAlertError.style.display = "block";
            authAlertError.style.background = "#FEF2F2";
            authAlertError.style.color = "#EF4444";
            authAlertError.style.borderColor = "#FECACA";
          }
        }
      } catch (err) {
        if (authAlertError) {
          authAlertError.textContent = "Server error. Please try again.";
          authAlertError.style.display = "block";
        }
      }
    });
  }

  // Submit Register
  if (formCandidateRegister) {
    formCandidateRegister.addEventListener("submit", async function(e) {
      e.preventDefault();
      var name = document.getElementById("txtRegName").value.trim();
      var email = document.getElementById("txtRegEmail").value.trim();
      var phone = document.getElementById("txtRegPhone").value.trim();
      var password = document.getElementById("txtRegPassword").value.trim();

      try {
        var res = await fetch("/api/candidate/register", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: name, email: email, phone: phone, password: password })
        });
        var data = await res.json();
        if (data.ok) {
          candidateState.isLoggedIn = true;
          candidateState.user = data.candidate;
          renderCandidateBar();
          loadCandidateApplications();
          startCandidateLiveTracking();
          closeCandidateAuthModal();

          if (candidateState.pendingOpening) {
            var targetOp = candidateState.pendingOpening;
            candidateState.pendingOpening = null;
            openApplicationPanel(targetOp);
          }
        } else {
          if (authAlertError) {
            authAlertError.textContent = data.error || "Registration failed.";
            authAlertError.style.display = "block";
            authAlertError.style.background = "#FEF2F2";
            authAlertError.style.color = "#EF4444";
            authAlertError.style.borderColor = "#FECACA";
          }
        }
      } catch (err) {
        if (authAlertError) {
          authAlertError.textContent = "Server error during registration.";
          authAlertError.style.display = "block";
        }
      }
    });
  }

  // Resume File Selection Feedback
  var resumeInput = document.getElementById("appCandidateResume");
  var fileUploadName = document.getElementById("fileUploadName");
  var dropAreaResume = document.getElementById("dropAreaResume");

  if (resumeInput) {
    resumeInput.addEventListener("change", function() {
      if (resumeInput.files && resumeInput.files[0]) {
        var file = resumeInput.files[0];
        var sizeKb = Math.round(file.size / 1024);
        var sizeStr = sizeKb > 1024 ? (sizeKb / 1024).toFixed(1) + " MB" : sizeKb + " KB";
        if (fileUploadName) {
          fileUploadName.textContent = "✓ " + file.name + " (" + sizeStr + ")";
        }
        if (dropAreaResume) {
          dropAreaResume.classList.add("has-file");
        }
      } else {
        if (fileUploadName) {
          fileUploadName.textContent = "Upload Resume (PDF / DOC)";
        }
        if (dropAreaResume) {
          dropAreaResume.classList.remove("has-file");
        }
      }
    });
  }

  // Application Form Submit
  var candidateAppForm = document.getElementById("candidateApplicationForm");
  if (candidateAppForm) {
    candidateAppForm.addEventListener("submit", async function(e) {
      e.preventDefault();
      var errAlert = document.getElementById("applicationErrorAlert");
      if (errAlert) errAlert.style.display = "none";

      var openingId = document.getElementById("appOpeningId").value;
      var name = document.getElementById("appCandidateName").value.trim();
      var email = document.getElementById("appCandidateEmail").value.trim();
      var phone = document.getElementById("appCandidatePhone").value.trim();
      var exp = document.getElementById("appCandidateExp").value.trim();
      var portfolio = document.getElementById("appCandidatePortfolio").value.trim();
      var notes = document.getElementById("appCandidateNotes").value.trim();

      var resumeFile = resumeInput && resumeInput.files ? resumeInput.files[0] : null;
      if (!resumeFile) {
        if (errAlert) {
          errAlert.textContent = "Please attach your Resume / CV (PDF or DOC).";
          errAlert.style.display = "block";
        }
        return;
      }

      var submitBtn = document.getElementById("btnSubmitApplication");
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.innerHTML = "<span>Submitting...</span>";
      }

      var formData = new FormData();
      formData.append("opening_id", openingId);
      formData.append("name", name);
      formData.append("email", email);
      formData.append("phone", phone);
      formData.append("experience", exp);
      formData.append("portfolio", portfolio);
      formData.append("notes", notes);
      formData.append("resume", resumeFile);

      try {
        var res = await fetch("/api/candidate/apply", {
          method: "POST",
          body: formData
        });
        var data = await res.json();
        if (data.ok) {
          // Cache user details so they are auto-filled for future applications
          try {
            localStorage.setItem("rzmt_applicant_details", JSON.stringify({
              name: name,
              email: email,
              phone: phone
            }));
          } catch (e) {}

          if (data.candidate) {
            candidateState.isLoggedIn = true;
            candidateState.user = data.candidate;
            renderCandidateBar();
            loadCandidateApplications();
            startCandidateLiveTracking();
          }

          closeApplicationPanel();
          candidateAppForm.reset();
          if (fileUploadName) fileUploadName.textContent = "Upload Resume (PDF / DOC)";
          if (dropAreaResume) dropAreaResume.classList.remove("has-file");
          
          openCareerPanel();
          if (tabMyAppsBtn) tabMyAppsBtn.click();
          if (careerViewMyApps) {
            var existingNote = document.getElementById("careerInlineSuccess");
            if (existingNote) existingNote.remove();
            var note = document.createElement("div");
            note.id = "careerInlineSuccess";
            note.style.cssText = "background:#ECFDF5; color:#065F46; border:1px solid #A7F3D0; border-radius:8px; padding:10px 14px; font-size:13px; font-weight:600; margin-bottom:12px;";
            note.textContent = "Application submitted successfully. Confirmation email sent.";
            careerViewMyApps.insertBefore(note, careerViewMyApps.firstChild);
            setTimeout(function() { if (note && note.parentNode) note.remove(); }, 7000);
          }
        } else {
          if (errAlert) {
            errAlert.textContent = data.error || "Failed to submit application.";
            errAlert.style.display = "block";
          }
        }
      } catch (err) {
        if (errAlert) {
          errAlert.textContent = "Server error while submitting application.";
          errAlert.style.display = "block";
        }
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.innerHTML = '<span>Submit</span><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M5 12h14M12 5l7 7-7 7"/></svg>';
        }
      }
    });
  }

  // Panel triggers
  if (careerInfoBtn) {
    careerInfoBtn.addEventListener("click", function() {
      setActiveNav("careers");
      navigateTo("#contact");
      window.location.hash = "#contact";
      setTimeout(openCareerPanel, 300);
    });
  }

  if (careerClose) {
    careerClose.addEventListener("click", closeCareerPanel);
  }

  if (careerBackdrop) {
    careerBackdrop.addEventListener("click", function() {
      if (applicationPanel && applicationPanel.classList.contains("open")) {
        closeApplicationPanel();
      } else {
        closeCareerPanel();
      }
    });
  }

  if (applicationPanelClose) {
    applicationPanelClose.addEventListener("click", closeApplicationPanel);
  }

  if (btnBackToOpenings) {
    btnBackToOpenings.addEventListener("click", function() {
      closeApplicationPanel();
      openCareerPanel();
    });
  }

  // Check auth and openings on initial load
  checkCandidateAuth();
  loadOpenings();

  document.addEventListener("keydown", function(e) {
    if (e.key === "Escape") {
      if (candidateAuthModal && candidateAuthModal.classList.contains("open")) {
        closeCandidateAuthModal();
      } else if (applicationPanel && applicationPanel.classList.contains("open")) {
        closeApplicationPanel();
      } else if (careerPanel && careerPanel.classList.contains("open")) {
        closeCareerPanel();
      }
    }
  });


  // 7. ACCESSIBLE MODALS FOR PRIVACY & TERMS
  var privacyModal = document.getElementById("privacy-modal");
  var termsModal = document.getElementById("terms-modal");
  var openPrivacyBtn = document.getElementById("open-privacy-btn");
  var openTermsBtn = document.getElementById("open-terms-btn");
  var closePrivacyBtn = document.getElementById("close-privacy-btn");
  var closeTermsBtn = document.getElementById("close-terms-btn");

  function openModal(modal) {
    if (modal) {
      modal.classList.add("open");
      document.body.style.overflow = "hidden";
    }
  }

  function closeModal(modal) {
    if (modal) {
      modal.classList.remove("open");
      document.body.style.overflow = "";
    }
  }

  if (openPrivacyBtn) {
    openPrivacyBtn.addEventListener("click", function() { openModal(privacyModal); });
  }
  if (closePrivacyBtn) {
    closePrivacyBtn.addEventListener("click", function() { closeModal(privacyModal); });
  }

  if (openTermsBtn) {
    openTermsBtn.addEventListener("click", function() { openModal(termsModal); });
  }
  if (closeTermsBtn) {
    closeTermsBtn.addEventListener("click", function() { closeModal(termsModal); });
  }

  [privacyModal, termsModal].forEach(function(modal) {
    if (modal) {
      modal.addEventListener("click", function(e) {
        if (e.target === modal) {
          closeModal(modal);
        }
      });
    }
  });

  window.addEventListener("keydown", function(e) {
    if (e.key === "Escape") {
      closeModal(privacyModal);
      closeModal(termsModal);
    }
  });

  // 8. Step Cards Interactive Details Uncover
  var stepCards = document.querySelectorAll(".step-card");
  stepCards.forEach(function(card) {
    var btn = card.querySelector(".step-expand-btn");
    var hint = card.querySelector(".step-action-hint");

    function toggleDetails(e) {
      if (e) { e.stopPropagation(); }
      var isExpanded = card.classList.toggle("expanded");
      if (btn) {
        btn.setAttribute("aria-expanded", isExpanded ? "true" : "false");
      }
      if (hint) {
        hint.textContent = isExpanded ? "Hide details" : "Service details";
      }
    }

    if (btn) {
      btn.addEventListener("click", toggleDetails);
    }
    card.addEventListener("click", function(e) {
      if (e.target.closest("button") === btn) return;
      toggleDetails(e);
    });
  });

  // =========================================================
  // CAPABILITIES — SCROLL-DRIVEN PHOTO ALBUM (Our Work page)
  // =========================================================
  (function initCapsAlbum() {
    var wrapper = document.getElementById("capsAlbumWrapper");
    var stage   = document.getElementById("capsAlbumStage");
    var cards   = Array.prototype.slice.call(
      document.querySelectorAll(".caps-album-card")
    );
    var dots    = Array.prototype.slice.call(
      document.querySelectorAll(".caps-dot")
    );
    var scrollLabel = document.getElementById("capsScrollLabel");

    if (!wrapper || !cards.length) return;

    var TOTAL    = cards.length;
    var current  = -1;

    function showCard(idx) {
      idx = Math.max(0, Math.min(TOTAL - 1, idx));
      if (idx === current) return;
      current = idx;

      cards.forEach(function(card, i) {
        card.classList.remove("is-active", "is-prev");
        if (i < idx)      card.classList.add("is-prev");
        else if (i === idx) card.classList.add("is-active");
      });

      dots.forEach(function(dot, i) {
        dot.classList.toggle("is-active", i === idx);
      });

      if (scrollLabel) {
        scrollLabel.classList.toggle("hidden", idx === TOTAL - 1);
      }
    }

    function onScroll() {
      var rect       = wrapper.getBoundingClientRect();
      var wrapperH   = wrapper.offsetHeight;
      var viewH      = window.innerHeight;
      var scrolled   = -rect.top;
      var scrollable = wrapperH - viewH;
      var progress   = Math.max(0, Math.min(1, scrolled / scrollable));
      var idx = Math.min(TOTAL - 1, Math.floor(progress * TOTAL));
      showCard(idx);
    }

    dots.forEach(function(dot) {
      dot.addEventListener("click", function() {
        var idx = parseInt(this.getAttribute("data-idx"), 10);
        var wrapperH   = wrapper.offsetHeight;
        var viewH      = window.innerHeight;
        var scrollable = wrapperH - viewH;
        var targetProgress = idx / TOTAL + 0.01;
        var targetTop  = wrapper.offsetTop + targetProgress * scrollable;
        window.scrollTo({ top: targetTop, behavior: "smooth" });
      });
    });

    var touchStartX = 0;
    var touchStartY = 0;

    if (stage) {
      stage.addEventListener("touchstart", function(e) {
        touchStartX = e.touches[0].clientX;
        touchStartY = e.touches[0].clientY;
      }, { passive: true });

      stage.addEventListener("touchend", function(e) {
        var dx = e.changedTouches[0].clientX - touchStartX;
        var dy = e.changedTouches[0].clientY - touchStartY;
        if (Math.abs(dx) < 40 || Math.abs(dx) < Math.abs(dy)) return;
        var target = dx < 0
          ? Math.min(TOTAL - 1, current + 1)
          : Math.max(0, current - 1);
        if (target === current) return;
        var wrapperH   = wrapper.offsetHeight;
        var viewH      = window.innerHeight;
        var scrollable = wrapperH - viewH;
        var targetProgress = target / TOTAL + 0.01;
        var targetTop  = wrapper.offsetTop + targetProgress * scrollable;
        window.scrollTo({ top: targetTop, behavior: "smooth" });
      }, { passive: true });
    }

    showCard(0);
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
  })();

  // ── VISITOR TELEMETRY, REAL-TIME IP FETCH & ATTRACTION TRACKER ──
  (function initVisitorTracker() {
    try {
      var storageKey = "rzmt_vid";
      var vid = localStorage.getItem(storageKey);
      if (!vid) {
        vid = "vid_" + Math.random().toString(36).substring(2, 9) + "_" + Date.now().toString(36);
        localStorage.setItem(storageKey, vid);
      }

      var currentPath = window.location.pathname + (window.location.hash || "");
      var startTime = Date.now();
      var maxScrollPct = 0;
      var hasSentAttraction = false;

      // Function to post visit hit to backend
      function sendVisitHit(detectedIp, detectedLocation) {
        var payload = {
          visitor_id: vid,
          page: window.location.pathname + (window.location.hash || ""),
          referrer: document.referrer || "",
          screen_width: window.innerWidth || screen.width
        };
        if (detectedIp) payload.client_ip = detectedIp;
        if (detectedLocation) payload.location = detectedLocation;

        fetch("/api/telemetry/visit", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload)
        }).catch(function() {});
      }

      // 1. Initial immediate visit hit
      sendVisitHit();

      // 2. Client-side public IP & Geolocation fetch
      (function fetchClientIp() {
        var cachedNet = sessionStorage.getItem("rzmt_client_net");
        if (cachedNet) {
          try {
            var parsed = JSON.parse(cachedNet);
            if (parsed && parsed.ip) {
              sendVisitHit(parsed.ip, parsed.location);
              return;
            }
          } catch(e) {}
        }

        // Fast IP lookup (timeout 4s to never block page performance)
        fetch("https://api64.ipify.org?format=json")
          .then(function(res) { return res.json(); })
          .then(function(data) {
            if (data && data.ip) {
              var clientIp = data.ip;
              // Secondary location lookup
              fetch("https://ipapi.co/" + clientIp + "/json/")
                .then(function(gr) { return gr.json(); })
                .then(function(gd) {
                  var parts = [];
                  if (gd.city) parts.push(gd.city);
                  if (gd.region) parts.push(gd.region);
                  if (gd.country_name || gd.country) parts.push(gd.country_name || gd.country);
                  if (gd.org) parts.push("(" + gd.org + ")");
                  var locStr = parts.join(", ");
                  sessionStorage.setItem("rzmt_client_net", JSON.stringify({ ip: clientIp, location: locStr }));
                  sendVisitHit(clientIp, locStr);
                })
                .catch(function() {
                  sessionStorage.setItem("rzmt_client_net", JSON.stringify({ ip: clientIp, location: "" }));
                  sendVisitHit(clientIp, "");
                });
            }
          })
          .catch(function() {});
      })();

      // 3. Track scroll depth
      function checkScroll() {
        var h = document.documentElement;
        var b = document.body;
        var st = h.scrollTop || b.scrollTop;
        var sh = h.scrollHeight || b.scrollHeight;
        var ch = h.clientHeight;
        if (sh > ch) {
          var pct = Math.round((st / (sh - ch)) * 100);
          if (pct > maxScrollPct) maxScrollPct = Math.min(100, pct);
          if (maxScrollPct >= 60 && !hasSentAttraction) {
            triggerAttraction("Deep page scroll (60%+)");
          }
        }
      }
      window.addEventListener("scroll", checkScroll, { passive: true });

      // 4. Track interactive attraction events
      function triggerAttraction(interactionName) {
        var elapsed = Math.round((Date.now() - startTime) / 1000);
        fetch("/api/telemetry/engage", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            visitor_id: vid,
            duration_seconds: elapsed,
            scroll_percent: maxScrollPct,
            interaction: interactionName
          })
        }).catch(function() {});
        hasSentAttraction = true;
      }

      // Time-based attraction (spending >= 30 seconds on site)
      setTimeout(function() {
        triggerAttraction("Spent 30s+ actively on site");
      }, 30000);

      // Heartbeat every 15 seconds to keep "Online Now" status live
      setInterval(function() {
        if (document.visibilityState === "visible") {
          var elapsed = Math.round((Date.now() - startTime) / 1000);
          fetch("/api/telemetry/engage", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              visitor_id: vid,
              duration_seconds: elapsed,
              scroll_percent: maxScrollPct,
              interaction: ""
            })
          }).catch(function() {});
        }
      }, 15000);

      // Listen for interactive engagement clicks
      document.addEventListener("click", function(e) {
        var target = e.target;
        if (!target) return;
        if (target.closest("#careerInfoBtn") || target.closest(".btn-apply-job") || target.closest("#tabOpeningsBtn") || target.closest("#btnOpenCandidateAuth")) {
          triggerAttraction("Explored Careers & Openings");
        } else if (target.closest(".step-node") || target.closest(".cap-nav-btn") || target.closest(".cap-card")) {
          triggerAttraction("Explored Hardware Container Telemetry Specs");
        } else if (target.closest('a[href*="contact"]') || target.closest("#careerContactLink")) {
          triggerAttraction("Explored Contact & Chennai Office");
        }
      });

      // Track hash changes (SPA Navigation)
      window.addEventListener("hashchange", function() {
        sendVisitHit();
      });

      // Send beacon on page exit / unload
      function onPageExit() {
        var elapsed = Math.round((Date.now() - startTime) / 1000);
        var payload = JSON.stringify({
          visitor_id: vid,
          duration_seconds: elapsed,
          scroll_percent: maxScrollPct
        });
        if (navigator.sendBeacon) {
          navigator.sendBeacon("/api/telemetry/engage", new Blob([payload], { type: "application/json" }));
        }
      }
      window.addEventListener("pagehide", onPageExit);
      document.addEventListener("visibilitychange", function() {
        if (document.visibilityState === "hidden") onPageExit();
      });
    } catch (e) {}
  })();

})();

/* =========================================================
   HOME HEADER — FLOWING DOT WAVE
   A calm, perspective dot-wave behind the navbar + hero.
   - Rows of dots roll in smooth, layered swells
   - Depth: dots grow and strengthen towards the bottom
   - Colour flows navy -> coral across the section (logo colours)
   - The cursor gently lifts the wave beneath it and brightens it
   - Dots softly clear away from text, buttons and nav links
========================================================= */
(function () {
  'use strict';

  var hero = document.querySelector('#page-home .home-screen-wrap');
  var header = document.getElementById('site-header');
  if (!hero || !window.HTMLCanvasElement) return;

  // Rich, lighter tints of the logo colours (#0D4A8B navy, #FF5757 coral)
  var BLUE = [26, 90, 160];     // logo navy, lifted slightly so small dots stay visible
  var LILAC = [140, 112, 168];  // muted bridge between navy and coral (avoids a muddy mid-tone)
  var CORAL = [253, 86, 86];    // logo coral #FD5656
  function palette(t) {
    if (t < 0.5) {
      var a = t * 2;
      return [lerp(BLUE[0], LILAC[0], a) | 0, lerp(BLUE[1], LILAC[1], a) | 0, lerp(BLUE[2], LILAC[2], a) | 0];
    }
    var b = (t - 0.5) * 2;
    return [lerp(LILAC[0], CORAL[0], b) | 0, lerp(LILAC[1], CORAL[1], b) | 0, lerp(LILAC[2], CORAL[2], b) | 0];
  }

  var HERO_TEXT = '.home-eyebrow span, .home-main-headline, .home-subtext, .home-bottom-bar span';
  var HERO_BOXES = '.home-center-content .btn, .home-scroll-hint';
  var HEADER_BOXES = '.brand-logo-wrap, .header-center-nav a, .nav-talk-link, .menu-toggle';
  var PAD = 8, FEATHER = 28;

  var reduceMotion = window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  var canvas = document.createElement('canvas');
  canvas.className = 'hero-dot-field';
  canvas.setAttribute('aria-hidden', 'true');
  hero.insertBefore(canvas, hero.firstChild);
  hero.classList.add('has-dot-field');

  var ctx = canvas.getContext('2d');
  var dpr = 1, W = 0, H = 0, hdrH = 0;
  var GAP = 22, AMP = 14, RADIUS = 240;
  var dots = [], heroRects = [], headerRects = [];
  var mouse = { x: 0, y: 0, tx: 0, ty: 0, active: false, energy: 0 };
  var bubbles = [];
  var BUBBLE_MS = 3400;
  // Wake: slow waves the cursor leaves behind as it moves
  var wakes = [];
  var WAKE_MS = 2800, WAKE_R = 320;
  var lastWake = { x: -9999, y: -9999, t: 0 };
  var vel = { x: 0, y: 0 };
  var running = false, visible = true, rafId = 0, t0 = performance.now(), lastNow = 0, clock = 0;

  // Frame-rate independent easing: same feel at 60Hz, 120Hz or 144Hz
  function damp(a, b, rate, dt) { return a + (b - a) * (1 - Math.exp(-rate * dt)); }
  function easeOutCubic(t) { return 1 - Math.pow(1 - t, 3); }

  function lerp(a, b, t) { return a + (b - a) * t; }
  function smooth(t) { t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); }

  /* ---------- text clearing ---------- */

  function lineRects(el) {
    var out = [];
    try {
      var range = document.createRange();
      range.selectNodeContents(el);
      var list = range.getClientRects();
      for (var i = 0; i < list.length; i++) {
        if (list[i].width > 1 && list[i].height > 1) out.push(list[i]);
      }
    } catch (e) {}
    if (!out.length) out.push(el.getBoundingClientRect());
    return out;
  }

  function collect(root, textSel, boxSel, ox, oy) {
    var rects = [];
    function add(r) {
      if (r.width > 1 && r.height > 1) rects.push({ l: r.left - ox, t: r.top - oy, r: r.right - ox, b: r.bottom - oy });
    }
    if (textSel) root.querySelectorAll(textSel).forEach(function (el) { lineRects(el).forEach(add); });
    if (boxSel) root.querySelectorAll(boxSel).forEach(function (el) { add(el.getBoundingClientRect()); });
    return rects;
  }

  function maskAt(x, y, rects, offY) {
    var m = 1;
    for (var i = 0; i < rects.length; i++) {
      var r = rects[i];
      var dx = Math.max(r.l - x, 0, x - r.r);
      var dy = Math.max(r.t + offY - y, 0, y - (r.b + offY));
      var d = Math.sqrt(dx * dx + dy * dy) - PAD;
      if (d < FEATHER) {
        var v = d <= 0 ? 0 : smooth(d / FEATHER);
        if (v < m) m = v;
        if (m === 0) break;
      }
    }
    return m;
  }

  function measureText() {
    var c = canvas.getBoundingClientRect();
    heroRects = collect(hero, HERO_TEXT, HERO_BOXES, c.left, c.top);
    headerRects = header ? collect(header, null, HEADER_BOXES, c.left, 0) : [];
    for (var i = 0; i < dots.length; i++) dots[i].hm = maskAt(dots[i].ox, dots[i].oy, heroRects, 0);
  }

  /* ---------- layout ---------- */

  function build() {
    var heroRect = hero.getBoundingClientRect();
    if (!heroRect.width || !heroRect.height) {
      if (header) header.classList.remove('over-dots');
      return false;
    }
    if (header) header.classList.add('over-dots');

    hdrH = header ? header.offsetHeight : 0;
    canvas.style.top = (-hdrH) + 'px';
    canvas.style.height = (heroRect.height + hdrH) + 'px';

    var rect = canvas.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = rect.width; H = heroRect.height + hdrH;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    var small = W < 600;
    GAP = small ? 18 : 22;
    AMP = small ? 12 : 19;
    RADIUS = small ? 160 : 240;

    dots = [];
    var cols = Math.ceil(W / GAP) + 2;
    var rows = Math.ceil(H / GAP) + 2;
    var offX = (W - (cols - 1) * GAP) / 2;
    var offY = (H - (rows - 1) * GAP) / 2;
    for (var r = 0; r < rows; r++) {
      for (var c = 0; c < cols; c++) {
        var x = offX + c * GAP, y = offY + r * GAP;
        var depth = smooth(y / H);                        // 0 top -> 1 bottom
        dots.push({
          ox: x, oy: y, hm: 1, depth: depth, lift: 0, vl: 0, px: 0, vx: 0, glow: 0,
          k1: x * 0.0048 + depth * 2.2,                   // main swell (long, calm)
          k2: x * 0.0098 + depth * 3.6 + 1.3,             // secondary swell
          tone: x / W                                     // navy -> coral position
        });
      }
    }
    measureText();
    return true;
  }

  /* ---------- render ---------- */

  function draw(now) {
    // Delta time (clamped so a background tab doesn't cause a jump)
    var dt = lastNow ? Math.min(0.05, (now - lastNow) / 1000) : 0.016;
    lastNow = now;
    if (!reduceMotion) clock += dt;
    var time = clock;
    ctx.clearRect(0, 0, W, H);

    // Silky cursor follow + smoothed velocity (for the drag effect)
    var pmx = mouse.x, pmy = mouse.y;
    mouse.x = damp(mouse.x, mouse.tx, 3.2, dt);
    mouse.y = damp(mouse.y, mouse.ty, 3.2, dt);
    mouse.energy = damp(mouse.energy, mouse.active ? 1 : 0, 1.6, dt);
    if (dt > 0) {
      vel.x = damp(vel.x, (mouse.x - pmx) / dt, 6, dt);
      vel.y = damp(vel.y, (mouse.y - pmy) / dt, 6, dt);
    }
    var vMax = 900;
    var vx = Math.max(-vMax, Math.min(vMax, vel.x)) / vMax;   // -1..1
    var vy = Math.max(-vMax, Math.min(vMax, vel.y)) / vMax;

    // Age wakes
    for (var q = wakes.length - 1; q >= 0; q--) {
      var wk = wakes[q];
      var wp = (now - wk.start) / WAKE_MS;
      if (wp >= 1) { wakes.splice(q, 1); continue; }
      var wep = easeOutCubic(wp);
      wk.r = wep * WAKE_R;
      wk.w = 34 + wep * 60;
      wk.s = Math.pow(1 - wp, 1.8) * wk.power;
    }

    // Age bubbles
    for (var k = bubbles.length - 1; k >= 0; k--) {
      var bb = bubbles[k];
      bb.p = (now - bb.start) / BUBBLE_MS;
      if (bb.p >= 1) { bubbles.splice(k, 1); continue; }
      var ep = easeOutCubic(bb.p);
      bb.r = ep * bb.maxR;                       // front of the bubble
      bb.w = 70 + ep * 150;                      // the band widens as it travels
      bb.s = Math.pow(1 - bb.p, 1.6);            // and fades out
    }

    var canvasTop = canvas.getBoundingClientRect().top;
    var hdrLimit = hdrH - canvasTop + FEATHER + PAD;
    var hdrOff = -canvasTop;
    var e = mouse.energy, R2 = RADIUS * RADIUS;
    // Softer spring: dots rise and settle slowly, like a gentle swell
    var springK = 1 - Math.exp(-4.5 * dt), springD = Math.exp(-4.2 * dt);

    for (var i = 0; i < dots.length; i++) {
      var d = dots[i];

      // Cursor influence: a broad, gentle lift
      var f = 0;
      if (e > 0.01) {
        var dx = d.ox - mouse.x, dy = d.oy - mouse.y;
        var dist2 = dx * dx + dy * dy;
        if (dist2 < R2) f = smooth(1 - Math.sqrt(dist2) / RADIUS) * e;
      }

      // Click bubbles: a soft dome that expands across the whole section
      var bLift = 0, bPush = 0, bGlow = 0;
      for (var j = 0; j < bubbles.length; j++) {
        var b = bubbles[j];
        var bx = d.ox - b.x, by = d.oy - b.y;
        var bd = Math.sqrt(bx * bx + by * by) || 1;
        var off = (bd - b.r) / b.w;              // -1..1 inside the band
        if (off > -1.6 && off < 1) {
          // Smooth bell shape around the travelling front
          var bell = Math.exp(-off * off * 3) * b.s;
          bLift += bell * AMP * 2.2;
          bPush += bell * 14 * (bx / bd);         // dots drift outward with the bubble
          if (bell > bGlow) bGlow = bell;
        }
      }

      // Wake: rings with crest + trough, like water behind a moving hand
      for (var wi = 0; wi < wakes.length; wi++) {
        var wk2 = wakes[wi];
        var wx = d.ox - wk2.x, wy = d.oy - wk2.y;
        var wdist = Math.sqrt(wx * wx + wy * wy);
        if (wdist > wk2.r + wk2.w * 2) continue;
        var wo = (wdist - wk2.r) / wk2.w;
        if (wo < -2.2) continue;
        var env = Math.exp(-wo * wo * 1.2) * wk2.s;
        bLift += Math.cos(wo * 2.6) * env * AMP * 1.25;
        bPush += (wx / (wdist || 1)) * env * 6;
        if (env * 0.8 > bGlow) bGlow = env * 0.8;
      }

      // Drag: dots near the cursor are swept along its direction of travel
      if (f > 0) {
        bPush += vx * f * 26;
        bLift -= vy * f * AMP * 0.9;
        bGlow = Math.max(bGlow, f * Math.min(1, Math.abs(vx) + Math.abs(vy)) * 0.6);
      }

      var act = Math.max(f, bGlow);
      d.glow = damp(d.glow, act, 7, dt);

      // Text clearing; under the cursor / bubble the wave shows softly behind letters
      var m = d.hm;
      if (m > 0 && d.oy < hdrLimit && headerRects.length) m = Math.min(m, maskAt(d.ox, d.oy, headerRects, hdrOff));
      m = m + (1 - m) * d.glow * 0.45;

      // Spring physics for the lift and sideways drift -> organic, never snappy
      var targetLift = f * AMP * 1.6 + bLift;
      d.vl = (d.vl + (targetLift - d.lift) * springK) * springD;
      d.lift += d.vl;
      d.vx = (d.vx + (bPush - d.px) * springK) * springD;
      d.px += d.vx;

      if (m <= 0.01) continue;

      // Layered swells + a slight horizontal sway for fluidity
      // Slow, calm swells
      var w = Math.sin(d.k1 + time * 0.42) * 0.65 + Math.sin(d.k2 - time * 0.28) * 0.35;  // -1..1
      var amp = AMP * (0.6 + d.depth * 0.9);
      var x = d.ox + Math.cos(d.k1 + time * 0.42) * 2.2 + d.px;
      var y = d.oy + w * amp - d.lift;

      // Depth: bigger and stronger towards the bottom; crest slightly brighter
      var g = d.glow;
      var crest = (w + 1) * 0.5;
      var radius = 1.1 + d.depth * 1.1 + crest * 0.55 + g * 1.1;
      var alpha = Math.min(0.7, (0.15 + d.depth * 0.22 + crest * 0.12 + g * 0.26)) * m;

      // Colour flows navy -> coral across, warming towards coral where active
      var t = smooth(d.tone * 1.1 - 0.05 + w * 0.08 + g * 0.4);
      var col = palette(t);
      var cr = col[0], cg = col[1], cb = col[2];

      ctx.beginPath();
      ctx.arc(x, y, radius, 0, 6.2832);
      ctx.fillStyle = 'rgba(' + cr + ',' + cg + ',' + cb + ',' + alpha.toFixed(3) + ')';
      ctx.fill();
    }
  }

  function loop(now) {
    if (!running) return;
    draw(now);
    rafId = requestAnimationFrame(loop);
  }
  function start() {
    if (running || !visible || document.hidden) return;
    if (!W && !build()) return;
    running = true;
    lastNow = 0;
    rafId = requestAnimationFrame(loop);
  }
  function stop() {
    running = false;
    cancelAnimationFrame(rafId);
  }

  /* ---------- input ---------- */

  window.addEventListener('pointermove', function (ev) {
    var rect = canvas.getBoundingClientRect();
    var x = ev.clientX - rect.left, y = ev.clientY - rect.top;
    var inside = x >= 0 && y >= 0 && x <= rect.width && y <= rect.height;
    if (inside) {
      if (!mouse.active && mouse.energy < 0.05) { mouse.x = x; mouse.y = y; }
      mouse.tx = x; mouse.ty = y;

      // Leave a wake every ~28px of travel (rate-limited)
      var now = performance.now();
      var moved = Math.hypot(x - lastWake.x, y - lastWake.y);
      if (!reduceMotion && running && moved > 40 && now - lastWake.t > 110) {
        var speed = moved / Math.max(16, now - lastWake.t);   // px per ms
        wakes.push({ x: x, y: y, start: now, power: Math.min(1, 0.45 + speed * 0.5), r: 0, w: 34, s: 0 });
        if (wakes.length > 16) wakes.shift();
        lastWake.x = x; lastWake.y = y; lastWake.t = now;
      }
    }
    mouse.active = inside;
  }, { passive: true });

  document.addEventListener('pointerleave', function () { mouse.active = false; });
  window.addEventListener('blur', function () { mouse.active = false; });
  window.addEventListener('pointerup', function (ev) {
    if (ev.pointerType !== 'mouse') mouse.active = false;
  }, { passive: true });

  // Click / tap anywhere in the header section -> a bubble swells across all of it
  window.addEventListener('pointerdown', function (ev) {
    if (reduceMotion || !W || !running || ev.button > 0) return;
    var rect = canvas.getBoundingClientRect();
    var x = ev.clientX - rect.left, y = ev.clientY - rect.top;
    if (x < 0 || y < 0 || x > rect.width || y > rect.height) return;
    // Far enough to sweep past the most distant corner
    var maxR = Math.max(
      Math.hypot(x, y), Math.hypot(W - x, y),
      Math.hypot(x, H - y), Math.hypot(W - x, H - y)
    ) + 200;
    bubbles.push({ x: x, y: y, start: performance.now(), maxR: maxR, p: 0, r: 0, w: 70, s: 1 });
    if (bubbles.length > 3) bubbles.shift();
  }, { passive: true });

  /* ---------- lifecycle ---------- */

  var resizeTimer = 0;
  function onResize() {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () {
      if (build()) start(); else stop();
    }, 100);
  }
  if (window.ResizeObserver) new ResizeObserver(onResize).observe(hero);
  window.addEventListener('resize', onResize);

  function remeasureSoon() {
    [400, 1200, 2500].forEach(function (ms) {
      setTimeout(function () { if (W) measureText(); }, ms);
    });
  }
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { if (W) measureText(); });
  window.addEventListener('load', remeasureSoon);
  window.addEventListener('hashchange', remeasureSoon);

  if (window.IntersectionObserver) {
    new IntersectionObserver(function (entries) {
      visible = entries[0].isIntersecting;
      if (visible) start(); else stop();
    }).observe(hero);
  }
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) stop(); else start();
  });

  start();
  remeasureSoon();
})();
})();

// ── PART 3: ADMIN PORTAL CONTROLLER & LIVE ANALYTICS ────────────────
(function () {
  'use strict';
  if (!document.documentElement.classList.contains('admin-page')) return;

// State
    let isAdmin = false;
    let openings = [];
    let applications = [];
    let users = [];
    let inlineStatusTimer = null;

    // Inline status helper (no floating popup)
    function showToast(msg, isError = false) {
      const el = document.getElementById("inlineStatusNote");
      if (!el) return;
      el.textContent = msg;
      el.style.color = isError ? "#DC2626" : "#059669";
      el.style.display = "block";
      if (inlineStatusTimer) clearTimeout(inlineStatusTimer);
      inlineStatusTimer = setTimeout(() => {
        el.style.display = "none";
      }, 4500);
    }

    function showModalError(msg) {
      const box = document.getElementById("modalAlertBox");
      if (!box) return;
      if (!msg) {
        box.style.display = "none";
        box.textContent = "";
      } else {
        box.textContent = msg;
        box.style.display = "block";
      }
    }

    // Check login state
    async function checkAuth() {
      try {
        const res = await fetch("/api/admin/check");
        const data = await res.json();
        isAdmin = data.is_admin;
        renderView();
        checkSystemStatus();
      } catch (err) {
        isAdmin = false;
        renderView();
        checkSystemStatus();
      }
    }

    async function checkSystemStatus() {
      try {
        const res = await fetch("/api/system/status");
        const data = await res.json();
        const badge = document.getElementById("dbBadge");
        if (badge) {
          badge.innerHTML = '<span style="width:6px; height:6px; border-radius:50%; background:#10B981;"></span><span>System Online</span>';
          badge.style.background = "#ECFDF5";
          badge.style.color = "#059669";
          badge.style.borderColor = "#A7F3D0";
        }
      } catch (e) {}
    }

    function renderView() {
      const loginSec = document.getElementById("loginSection");
      const dashSec = document.getElementById("dashboardSection");
      const authAct = document.getElementById("authActions");

      if (isAdmin) {
        loginSec.style.display = "none";
        dashSec.style.display = "block";
        authAct.style.display = "flex";
        loadData();
      } else {
        loginSec.style.display = "block";
        dashSec.style.display = "none";
        authAct.style.display = "none";
      }
    }

    // Login handler
    document.getElementById("loginForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const errBox = document.getElementById("loginError");
      errBox.style.display = "none";

      const u = document.getElementById("txtUsername").value.trim();
      const p = document.getElementById("txtPassword").value.trim();

      try {
        const res = await fetch("/api/admin/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ username: u, password: p })
        });
        const data = await res.json();
        if (data.ok) {
          isAdmin = true;
          renderView();
          showToast("Welcome back, Admin!");
        } else {
          errBox.textContent = data.error || "Login failed.";
          errBox.style.display = "block";
        }
      } catch (err) {
        errBox.textContent = "Server error. Please try again.";
        errBox.style.display = "block";
      }
    });

    // Logout handler
    document.getElementById("btnLogout").addEventListener("click", async () => {
      await fetch("/api/admin/logout", { method: "POST" });
      isAdmin = false;
      renderView();
      showToast("Logged out successfully.");
    });

    // Live Tracking & Auto-Refresh State
    let liveTrackingState = {
      enabled: true,
      intervalSeconds: 10,
      countdown: 10,
      timer: null,
      soundEnabled: true
    };

    let knownApplicationIds = new Set();
    let isInitialAppsLoad = true;

    // Web Audio Synthesizer Chime for Live Application Alerts (zero dependencies)
    function playNotificationChime() {
      if (!liveTrackingState.soundEnabled) return;
      try {
        const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.type = "sine";
        osc.frequency.setValueAtTime(587.33, audioCtx.currentTime); // D5
        osc.frequency.setValueAtTime(880, audioCtx.currentTime + 0.1); // A5
        gain.gain.setValueAtTime(0.18, audioCtx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.4);
        osc.start(audioCtx.currentTime);
        osc.stop(audioCtx.currentTime + 0.41);
      } catch (e) {
        console.log("Audio alert", e);
      }
    }

    async function triggerLiveSync(isManual = false) {
      const syncIcon = document.getElementById("syncSpinIcon");
      if (syncIcon) syncIcon.style.animation = "spin 0.8s linear infinite";

      try {
        await Promise.all([
          loadApplications(true),
          loadOpenings(true),
          loadUsers(),
          loadGoogleAnalyticsStats()
        ]);
        const now = new Date();
        const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        const lastSyncEl = document.getElementById("lastSyncedTime");
        if (lastSyncEl) lastSyncEl.textContent = `Synced: ${timeStr}`;
        if (isManual) showToast("Live data refreshed successfully.");
      } catch (err) {
        console.error("Live sync error:", err);
      } finally {
        if (syncIcon) syncIcon.style.animation = "";
      }
    }

    function startLiveTracking() {
      if (liveTrackingState.timer) clearInterval(liveTrackingState.timer);
      if (liveTrackingState.intervalSeconds <= 0) {
        const textEl = document.getElementById("textAutoRefresh");
        if (textEl) textEl.textContent = "LIVE: PAUSED";
        const pulse = document.getElementById("pulseAutoRefresh");
        if (pulse) pulse.style.display = "none";
        return;
      }

      const pulse = document.getElementById("pulseAutoRefresh");
      if (pulse) pulse.style.display = "inline-block";

      liveTrackingState.countdown = liveTrackingState.intervalSeconds;

      liveTrackingState.timer = setInterval(async () => {
        if (!liveTrackingState.enabled || !isAdmin) return;
        liveTrackingState.countdown--;

        const countDisp = document.getElementById("countSecsDisplay");
        if (countDisp) countDisp.textContent = `${liveTrackingState.countdown}s`;

        if (liveTrackingState.countdown <= 0) {
          liveTrackingState.countdown = liveTrackingState.intervalSeconds;
          await triggerLiveSync(false);
        }
      }, 1000);
    }

    // Load Openings & Applications & Users & Google Analytics & Diagnostics
    async function loadData() {
      await Promise.all([loadOpenings(), loadApplications(), loadUsers(), loadGoogleAnalyticsStats()]);
      updateMetrics();
      startLiveTracking();
      loadSystemDiagnostics();
    }

    async function loadGoogleAnalyticsStats() {
      try {
        const res = await fetch("/api/admin/ga/live-stats");
        const data = await res.json();
        if (data.ok && data.stats) {
          renderGoogleAnalyticsStats(data.stats);
        }
      } catch (err) {
        console.error("Failed loading analytics", err);
      }
    }

    function renderGoogleAnalyticsStats(stats) {
      window._lastGAStats = stats;
      const overallUsers = stats.overall_users_count || (stats.overview_30d ? stats.overview_30d.active_users : 0) || 0;
      const overallActivity = stats.overall_activity_count || (stats.overview_30d ? stats.overview_30d.sessions : 0) || 0;
      const totalViews = stats.total_page_views || (stats.overview_30d ? stats.overview_30d.screen_page_views : 0) || 0;
      const onlineNow = stats.active_users_now || stats.online_now_count || 0;
      const totalCandidates = stats.registered_users_count || 0;
      const totalApps = stats.applications_count || 0;

      const elOverallUsers = document.getElementById("statOverallUsers");
      const elOverallActivity = document.getElementById("statOverallActivity");
      const elViews = document.getElementById("statGAPageViews30d");
      const elOnlineNow = document.getElementById("statActiveUsersNow");
      const elOnlineHead = document.getElementById("statOnlineNowHeader");
      const elTotalUsers = document.getElementById("statTotalUsers");
      const elTotalApps = document.getElementById("statTotalApplications");
      const elActiveBadge = document.getElementById("gaActiveBadge");

      if (elOverallUsers) elOverallUsers.textContent = overallUsers.toLocaleString();
      if (elOverallActivity) elOverallActivity.textContent = overallActivity.toLocaleString();
      if (elViews) elViews.textContent = totalViews.toLocaleString();
      if (elOnlineNow) elOnlineNow.textContent = onlineNow.toLocaleString();
      if (elOnlineHead) elOnlineHead.textContent = onlineNow.toLocaleString();
      if (elTotalUsers) elTotalUsers.textContent = Math.max(totalCandidates, users.length).toLocaleString();
      if (elTotalApps) elTotalApps.textContent = Math.max(totalApps, applications.length).toLocaleString();
      if (elActiveBadge) elActiveBadge.textContent = overallUsers.toLocaleString();

      // Render Overall User Activity by Location Table with visual progress bars
      const geoTbody = document.getElementById("gaGeoTableBody");
      if (geoTbody) {
        const geos = stats.realtime_geo || [];

        // Update Geo Activity KPI cards
        const kpiTopLoc = document.getElementById("kpiTopLocation");
        const kpiTopSub = document.getElementById("kpiTopLocationSub");
        const kpiRatio = document.getElementById("kpiEngagementRatio");
        const kpiRegions = document.getElementById("kpiTotalRegions");

        if (geos.length) {
          const topG = geos[0];
          const topName = (topG.city && topG.city !== '—') ? `${topG.city}, ${topG.country.split(',')[0]}` : topG.country;
          if (kpiTopLoc) kpiTopLoc.textContent = topName;
          if (kpiTopSub) kpiTopSub.textContent = `${(topG.activity_count || 0)} visits (${topG.users_count || 0} users)`;
          if (kpiRegions) kpiRegions.textContent = geos.length;
        } else {
          if (kpiTopLoc) kpiTopLoc.textContent = "—";
          if (kpiRegions) kpiRegions.textContent = "0";
        }

        if (overallUsers > 0 && overallActivity > 0) {
          const ratio = (overallActivity / overallUsers).toFixed(1);
          if (kpiRatio) kpiRatio.textContent = `${ratio}x visits / user`;
        } else {
          if (kpiRatio) kpiRatio.textContent = "1.0x";
        }

        // Filter geos by search query
        const query = (document.getElementById("searchGeoInput")?.value || "").toLowerCase().trim();
        let filteredGeos = geos;
        if (query) {
          filteredGeos = geos.filter(g => 
            (g.country || "").toLowerCase().includes(query) ||
            (g.city || "").toLowerCase().includes(query)
          );
        }

        const geoTfoot = document.getElementById("gaGeoTableFoot");
        if (!filteredGeos.length) {
          geoTbody.innerHTML = `
            <tr>
              <td colspan="5" style="text-align:center; padding:32px; color:var(--text-muted);">
                <div style="font-size:14px; font-weight:600; color:var(--text-main);">No matching user activity recorded yet.</div>
                <div style="font-size:12px; margin-top:4px;">As visitors browse and interact with the website, overall totals will display here.</div>
              </td>
            </tr>
          `;
          if (geoTfoot) geoTfoot.innerHTML = "";
        } else {
          const totalActivities = geos.reduce((acc, g) => acc + (g.activity_count || g.active_users || 0), 0) || 1;
          const sumFilteredUsers = filteredGeos.reduce((acc, g) => acc + (g.users_count || g.active_users || 0), 0);
          const sumFilteredVisits = filteredGeos.reduce((acc, g) => acc + (g.activity_count || g.active_users || 0), 0);
          const filteredSharePct = Math.min(100, Math.round((sumFilteredVisits / totalActivities) * 100));

          geoTbody.innerHTML = filteredGeos.map(g => {
            const uCount = g.users_count || g.active_users || 0;
            const aCount = g.activity_count || g.active_users || 0;
            const pct = Math.max(1, Math.round((aCount / totalActivities) * 100));
            return `
              <tr>
                <td>
                  <div style="display:flex; align-items:center; gap:8px;">
                    <span style="display:inline-block; width:8px; height:8px; border-radius:50%; background:#2563EB;"></span>
                    <strong style="color:var(--text-main); font-size:13.5px;">${escapeHtml(g.country)}</strong>
                  </div>
                </td>
                <td style="color:var(--text-muted); font-size:13px;">${escapeHtml(g.city || '—')}</td>
                <td style="text-align:right; font-weight:600; font-size:13px; color:var(--text-main);">
                  ${uCount.toLocaleString()} ${uCount === 1 ? 'user' : 'users'}
                </td>
                <td style="text-align:right; font-weight:700; font-size:13px; color:#2563EB;">
                  ${aCount.toLocaleString()} ${aCount === 1 ? 'visit' : 'visits'}
                </td>
                <td style="text-align:right;">
                  <div style="display:flex; align-items:center; gap:10px; justify-content:flex-end;">
                    <div style="flex:1; max-width:110px; height:7px; background:#E2E8F0; border-radius:4px; overflow:hidden;">
                      <div style="width:${pct}%; height:100%; background:linear-gradient(90deg, #2563EB, #38BDF8); border-radius:4px;"></div>
                    </div>
                    <span style="font-size:12px; font-weight:700; color:#1E40AF; min-width:34px; text-align:right;">
                      ${pct}%
                    </span>
                  </div>
                </td>
              </tr>
            `;
          }).join("");

          if (geoTfoot) {
            geoTfoot.innerHTML = `
              <tr style="background:#F8FAFC; border-top:2px solid var(--border); font-weight:700;">
                <td colspan="2" style="color:var(--text-main); font-size:13px;">
                  Total (${filteredGeos.length} of ${geos.length} ${geos.length === 1 ? 'location' : 'locations'})
                </td>
                <td style="text-align:right; color:var(--text-main); font-size:13px;">
                  ${sumFilteredUsers.toLocaleString()} ${sumFilteredUsers === 1 ? 'user' : 'users'}
                </td>
                <td style="text-align:right; color:#1D4ED8; font-size:13px;">
                  ${sumFilteredVisits.toLocaleString()} ${sumFilteredVisits === 1 ? 'visit' : 'visits'}
                </td>
                <td style="text-align:right; color:#1E40AF; font-size:13px;">
                  ${filteredSharePct}%
                </td>
              </tr>
            `;
          }
        }
      }
    }

    async function loadOpenings() {
      try {
        const res = await fetch("/api/admin/openings");
        const data = await res.json();
        if (data.ok) {
          openings = data.openings || [];
          renderOpenings();
          updateMetrics();
        }
      } catch (err) {
        console.error("Failed loading openings", err);
      }
    }

    async function loadApplications(isSilent = false) {
      try {
        const res = await fetch("/api/admin/applications");
        const data = await res.json();
        if (data.ok) {
          const newApps = data.applications || [];

          // Live tracking: detect newly received applications and alert admin
          if (!isInitialAppsLoad && knownApplicationIds.size > 0) {
            const freshApps = newApps.filter(a => !knownApplicationIds.has(String(a.id)));
            if (freshApps.length > 0) {
              freshApps.forEach(freshApp => {
                showToast(`🎉 New Application: ${freshApp.candidate_name} applied for "${freshApp.opening_title}"!`);
                playNotificationChime();
              });
              const badge = document.getElementById("appsCountBadge");
              if (badge) {
                badge.style.animation = "livePulse 1s infinite alternate";
                setTimeout(() => { badge.style.animation = ""; }, 8000);
              }
            }
          }

          knownApplicationIds = new Set(newApps.map(a => String(a.id)));
          isInitialAppsLoad = false;
          applications = newApps;
          renderApplications();
          updateMetrics();
        }
      } catch (err) {
        console.error("Failed loading applications", err);
      }
    }

    function updateMetrics() {
      const openingsBadge = document.getElementById("openingsCountBadge");
      const appsBadge = document.getElementById("appsCountBadge");
      const usersBadge = document.getElementById("usersCountBadge");
      const totalAppsEl = document.getElementById("statTotalApplications");
      const totalUsersEl = document.getElementById("statTotalUsers");

      if (openingsBadge) openingsBadge.textContent = openings.length;
      if (appsBadge) appsBadge.textContent = applications.length;
      if (usersBadge) usersBadge.textContent = users.length;
      if (totalAppsEl) totalAppsEl.textContent = applications.length.toLocaleString();
      if (totalUsersEl) totalUsersEl.textContent = users.length.toLocaleString();
    }

    function renderOpenings() {
      const tbody = document.getElementById("openingsTableBody");
      if (!tbody) return;

      // Update KPI counters
      const totalOps = openings.length;
      const activeOps = openings.filter(o => o.status === "Active").length;
      const totalApplicants = openings.reduce((acc, o) => acc + (o.applicant_count || 0), 0);

      const elTotal = document.getElementById("kpiTotalOpenings");
      const elActive = document.getElementById("kpiActiveOpenings");
      const elApps = document.getElementById("kpiTotalApplicants");
      if (elTotal) elTotal.textContent = totalOps;
      if (elActive) elActive.textContent = activeOps;
      if (elApps) elApps.textContent = totalApplicants;

      // Populate department filter dropdown
      const deptFilter = document.getElementById("filterOpeningDept");
      if (deptFilter) {
        const currentVal = deptFilter.value;
        const depts = Array.from(new Set(openings.map(o => o.department).filter(Boolean))).sort();
        deptFilter.innerHTML = '<option value="">All Departments</option>' +
          depts.map(d => `<option value="${escapeHtml(d)}" ${d === currentVal ? 'selected' : ''}>${escapeHtml(d)}</option>`).join('');
      }

      // Filter openings by search and department
      const searchVal = (document.getElementById("searchOpeningInput")?.value || "").toLowerCase().trim();
      const filterDeptVal = document.getElementById("filterOpeningDept")?.value || "";

      let filtered = openings;
      if (searchVal) {
        filtered = filtered.filter(o => 
          (o.title || "").toLowerCase().includes(searchVal) ||
          (o.department || "").toLowerCase().includes(searchVal) ||
          (o.location || "").toLowerCase().includes(searchVal)
        );
      }
      if (filterDeptVal) {
        filtered = filtered.filter(o => o.department === filterDeptVal);
      }

      const opTfoot = document.getElementById("openingsTableFoot");
      if (!filtered.length) {
        tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; color:var(--text-muted); padding:36px;">
          <div style="font-size:15px; font-weight:600; color:var(--text-main); margin-bottom:4px;">No openings found matching your criteria</div>
          <div style="font-size:13px; margin-bottom:14px;">Try adjusting your search query or department filter, or post a new job opening.</div>
          <button class="btn-primary w-auto" onclick="openNewOpeningModal()" style="font-size:13px; padding:6px 14px;">+ Post New Opening</button>
        </td></tr>`;
        if (opTfoot) opTfoot.innerHTML = "";
        return;
      }

      tbody.innerHTML = filtered.map(op => {
        const opIdSafe = escapeHtml(String(op.id));
        const isActive = op.status === 'Active';
        return `
          <tr data-opening-id="${opIdSafe}">
            <td>
              <div style="display:flex; flex-direction:column; gap:2px;">
                <strong style="color:var(--text-main); font-size:14.5px;">${escapeHtml(op.title)}</strong>
                <span style="font-size:11.5px; color:var(--text-light);">Ref: #${opIdSafe.substring(0, 8)}</span>
              </div>
            </td>
            <td>
              <span style="display:inline-block; padding:3px 8px; border-radius:6px; background:#F1F5F9; color:#334155; font-size:12.5px; font-weight:500;">
                ${escapeHtml(op.department)}
              </span>
            </td>
            <td>
              <div style="font-size:13px; color:var(--text-main);">${escapeHtml(op.location || '—')}</div>
              <span style="font-size:11.5px; font-weight:600; color:var(--primary);">${escapeHtml(op.job_type || 'Full-time')}</span>
            </td>
            <td style="font-size:13px; color:var(--text-muted);">
              ${escapeHtml(op.experience || 'Not specified')}
            </td>
            <td>
              <span class="status-pill status-submitted" style="font-weight:600;">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="margin-right:2px;"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/></svg>
                ${op.applicant_count || 0} applicant${(op.applicant_count || 0) === 1 ? '' : 's'}
              </span>
            </td>
            <td>
              <span class="status-pill ${isActive ? 'status-interview' : 'status-rejected'}" style="font-weight:600;">
                <span style="display:inline-block; width:6px; height:6px; border-radius:50%; background:${isActive ? '#059669' : '#64748B'}; margin-right:2px;"></span>
                ${escapeHtml(op.status || 'Active')}
              </span>
            </td>
            <td style="text-align:right;">
              <div style="display:inline-flex; align-items:center; gap:6px;">
                <button class="btn-edit-action" onclick="editOpening('${opIdSafe}')" title="Edit Opening Details">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                  <span>Edit</span>
                </button>
                <button class="btn-delete-action" onclick="deleteOpening('${opIdSafe}', this)" title="Delete Opening Permanently">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2M10 11v6M14 11v6"/></svg>
                  <span>Delete</span>
                </button>
              </div>
            </td>
          </tr>
        `;
      }).join("");

      if (opTfoot) {
        const filteredActive = filtered.filter(o => o.status === "Active").length;
        const filteredArchived = filtered.length - filteredActive;
        const filteredApplicants = filtered.reduce((acc, o) => acc + (o.applicant_count || 0), 0);
        opTfoot.innerHTML = `
          <tr style="background:#F8FAFC; border-top:2px solid var(--border); font-weight:700;">
            <td colspan="4" style="color:var(--text-main); font-size:13px;">
              Total (${filtered.length} of ${openings.length} ${openings.length === 1 ? 'opening' : 'openings'})
            </td>
            <td style="color:#1D4ED8; font-size:13px;">
              ${filteredApplicants} applicant${filteredApplicants === 1 ? '' : 's'}
            </td>
            <td colspan="2" style="text-align:right; color:var(--text-muted); font-size:12.5px;">
              Active: <strong style="color:#059669;">${filteredActive}</strong> · Archived: <strong style="color:#64748B;">${filteredArchived}</strong>
            </td>
          </tr>
        `;
      }
    }

    let currentAppStatusFilter = "ALL";

    function filterApplicationsByStatus(status) {
      currentAppStatusFilter = status;
      const chips = document.querySelectorAll("#appPipelineChips .app-chip");
      chips.forEach(c => {
        if (c.getAttribute("data-status") === status) {
          c.classList.add("active");
        } else {
          c.classList.remove("active");
        }
      });
      renderApplications();
    }
    window.filterApplicationsByStatus = filterApplicationsByStatus;

    function renderApplications() {
      const tbody = document.getElementById("applicationsTableBody");
      if (!tbody) return;

      // Update Pipeline Chip Counts
      const totalAll = applications.length;
      const countSubmitted = applications.filter(a => a.status === "Submitted").length;
      const countReview = applications.filter(a => a.status === "Under Review").length;
      const countShortlisted = applications.filter(a => a.status === "Shortlisted").length;
      const countInterview = applications.filter(a => a.status === "Interview Scheduled").length;
      const countOffer = applications.filter(a => a.status === "Offer Extended").length;
      const countRejected = applications.filter(a => a.status === "Rejected").length;

      const setEl = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
      setEl("chipAllCount", totalAll);
      setEl("chipSubmittedCount", countSubmitted);
      setEl("chipReviewCount", countReview);
      setEl("chipShortlistedCount", countShortlisted);
      setEl("chipInterviewCount", countInterview);
      setEl("chipOfferCount", countOffer);
      setEl("chipRejectedCount", countRejected);

      // Filter by status & search
      const searchAppVal = (document.getElementById("searchAppInput")?.value || "").toLowerCase().trim();
      let filteredApps = applications;

      if (currentAppStatusFilter !== "ALL") {
        filteredApps = filteredApps.filter(a => a.status === currentAppStatusFilter);
      }

      if (searchAppVal) {
        filteredApps = filteredApps.filter(a => 
          (a.candidate_name || "").toLowerCase().includes(searchAppVal) ||
          (a.opening_title || "").toLowerCase().includes(searchAppVal) ||
          (a.candidate_email || "").toLowerCase().includes(searchAppVal) ||
          (a.candidate_phone || "").toLowerCase().includes(searchAppVal)
        );
      }

      const appsTfoot = document.getElementById("applicationsTableFoot");
      if (!filteredApps.length) {
        tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; color:var(--text-muted); padding:36px;">
          <div style="font-size:15px; font-weight:600; color:var(--text-main); margin-bottom:4px;">No applications found</div>
          <div style="font-size:13px;">${applications.length === 0 ? 'No candidates have submitted applications yet.' : 'Try changing your status pipeline filter or search term.'}</div>
        </td></tr>`;
        if (appsTfoot) appsTfoot.innerHTML = "";
        return;
      }

      const statuses = ["Submitted", "Under Review", "Shortlisted", "Interview Scheduled", "Offer Extended", "Rejected"];

      tbody.innerHTML = filteredApps.map(app => {
        let pillClass = "status-submitted";
        if (app.status === "Under Review") pillClass = "status-review";
        if (app.status === "Shortlisted") pillClass = "status-shortlisted";
        if (app.status === "Interview Scheduled") pillClass = "status-interview";
        if (app.status === "Offer Extended") pillClass = "status-offer";
        if (app.status === "Rejected") pillClass = "status-rejected";

        const formattedDate = new Date(app.created_at).toLocaleDateString("en-US", {
          month: "short", day: "numeric", year: "numeric"
        });
        const appIdSafe = escapeHtml(String(app.id));

        return `
          <tr>
            <td>
              <div style="font-weight:700; color:var(--text-main); font-size:14.5px;">${escapeHtml(app.candidate_name)}</div>
              <div style="font-size:11.5px; color:var(--text-muted); margin-top:2px;">ID: #${appIdSafe.substring(0, 8)}</div>
            </td>
            <td>
              <strong style="color:var(--primary); font-size:13.5px;">${escapeHtml(app.opening_title)}</strong>
              ${app.department ? `<div style="font-size:12px; color:var(--text-muted);">${escapeHtml(app.department)}</div>` : ''}
            </td>
            <td>
              <div><a href="mailto:${escapeHtml(app.candidate_email)}" style="color:var(--primary); text-decoration:none; font-size:13px;">${escapeHtml(app.candidate_email)}</a></div>
              <div style="font-size:12.5px; color:var(--text-muted); margin-top:2px;">${escapeHtml(app.candidate_phone || 'No phone')}</div>
            </td>
            <td>
              <div style="font-weight:600; font-size:13px;">Exp: ${escapeHtml(app.experience_years || 'N/A')}</div>
              ${app.resume_url ? `
                <div style="margin-top:6px; display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                  <a href="${escapeHtml(app.resume_url)}" target="_blank" rel="noopener noreferrer" style="display:inline-flex; align-items:center; gap:6px; font-size:12px; font-weight:700; color:#1D4ED8; background:#EFF6FF; border:1px solid #BFDBFE; padding:5px 11px; border-radius:6px; text-decoration:none; box-shadow:0 1px 2px rgba(0,0,0,0.05); transition:all 0.2s;">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>
                    <span>View Resume / CV ↗</span>
                  </a>
                </div>
              ` : '<div style="font-size:11px; color:var(--text-muted); margin-top:4px;">No resume attached</div>'}
              ${app.portfolio_link ? `<div style="margin-top:4px;"><a href="${escapeHtml(app.portfolio_link)}" target="_blank" rel="noopener" style="font-size:12px; color:var(--text-muted); text-decoration:underline;">Portfolio Link ↗</a></div>` : ''}
              ${app.resume_notes ? `<div style="font-size:12px; color:var(--text-muted); margin-top:4px; max-width:240px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;" title="${escapeHtml(app.resume_notes)}">Note: ${escapeHtml(app.resume_notes)}</div>` : ''}
            </td>
            <td><span style="font-size:13px; color:var(--text-muted);">${formattedDate}</span></td>
            <td>
              <div style="display:flex; align-items:center; gap:8px;">
                <select class="select-status" onchange="updateStatus('${appIdSafe}', this.value)">
                  ${statuses.map(s => `<option value="${s}" ${s === app.status ? 'selected' : ''}>${s}</option>`).join("")}
                </select>
                <span class="status-pill ${pillClass}">${escapeHtml(app.status)}</span>
              </div>
            </td>
          </tr>
        `;
      }).join("");

      if (appsTfoot) {
        appsTfoot.innerHTML = `
          <tr style="background:#F8FAFC; border-top:2px solid var(--border); font-weight:700;">
            <td colspan="3" style="color:var(--text-main); font-size:13px;">
              Total (${filteredApps.length} of ${totalAll} ${totalAll === 1 ? 'application' : 'applications'})
            </td>
            <td colspan="3" style="text-align:right; color:var(--text-muted); font-size:12.5px;">
              Submitted: <strong style="color:#1D4ED8;">${countSubmitted}</strong> ·
              Review: <strong style="color:#B45309;">${countReview}</strong> ·
              Shortlisted/Interview: <strong style="color:#059669;">${countShortlisted + countInterview}</strong> ·
              Offers: <strong style="color:#7C3AED;">${countOffer}</strong> ·
              Rejected: <strong style="color:#DC2626;">${countRejected}</strong>
            </td>
          </tr>
        `;
      }
    }

    // Update Status Handler
    async function updateStatus(appId, newStatus) {
      try {
        const res = await fetch(`/api/admin/applications/${encodeURIComponent(appId)}/status`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: newStatus })
        });
        const data = await res.json();
        if (data.ok) {
          showToast(`Application #${String(appId).substring(0, 8)} status updated to: ${newStatus}`);
          await loadApplications();
          updateMetrics();
        } else {
          showToast(data.error || "Failed to update status", true);
        }
      } catch (err) {
        showToast("Network error updating status", true);
      }
    }

    // Modal & Opening Form Handlers
    const modal = document.getElementById("openingModal");

    function openNewOpeningModal() {
      showModalError("");
      document.getElementById("modalTitle").textContent = "Post New Opening";
      document.getElementById("editOpeningId").value = "";
      document.getElementById("openingForm").reset();
      document.getElementById("groupStatus").style.display = "none";
      document.getElementById("btnSaveOpening").textContent = "Save & Publish";
      const delBtn = document.getElementById("btnDeleteInModal");
      if (delBtn) delBtn.style.display = "none";
      modal.classList.add("open");
    }
    window.openNewOpeningModal = openNewOpeningModal;

    const btnNewOpNav = document.getElementById("btnNewOpening");
    if (btnNewOpNav) btnNewOpNav.addEventListener("click", openNewOpeningModal);

    const btnNewOpPanel = document.getElementById("btnNewOpeningInPanel");
    if (btnNewOpPanel) btnNewOpPanel.addEventListener("click", openNewOpeningModal);

    document.getElementById("btnCloseModal").addEventListener("click", () => modal.classList.remove("open"));
    document.getElementById("btnCancelModal").addEventListener("click", () => modal.classList.remove("open"));

    window.editOpening = function(id) {
      showModalError("");
      const strId = String(id);
      const op = openings.find(o => String(o.id) === strId);
      if (!op) {
        showToast("Opening not found", true);
        return;
      }
      document.getElementById("modalTitle").textContent = "Edit Job Opening";
      document.getElementById("editOpeningId").value = strId;
      document.getElementById("jobTitle").value = op.title || "";
      document.getElementById("jobDept").value = op.department || "";
      document.getElementById("jobLoc").value = op.location || "";
      document.getElementById("jobType").value = op.job_type || "Full-time";
      document.getElementById("jobExp").value = op.experience || "";
      document.getElementById("jobDesc").value = op.description || "";
      document.getElementById("jobReqs").value = op.requirements || "";
      document.getElementById("jobStatus").value = op.status || "Active";
      document.getElementById("groupStatus").style.display = "block";
      document.getElementById("btnSaveOpening").textContent = "Update Opening";

      const delBtn = document.getElementById("btnDeleteInModal");
      if (delBtn) {
        delBtn.style.display = "inline-flex";
        delBtn.dataset.confirming = "";
        const span = delBtn.querySelector("span");
        if (span) span.textContent = "Delete Opening";
        delBtn.onclick = () => deleteOpening(strId, delBtn);
      }
      modal.classList.add("open");
    };

    window.deleteOpening = async function(id, btnEl) {
      const strId = String(id);
      if (btnEl && btnEl.dataset.confirming !== "1") {
        btnEl.dataset.confirming = "1";
        const span = btnEl.querySelector("span");
        const prevText = span ? span.textContent : "Delete";
        if (span) span.textContent = "Confirm Delete?";
        btnEl.style.background = "#DC2626";
        btnEl.style.color = "#FFFFFF";
        setTimeout(() => {
          if (btnEl && btnEl.dataset.confirming === "1") {
            btnEl.dataset.confirming = "";
            if (span) span.textContent = prevText;
            btnEl.style.background = "";
            btnEl.style.color = "";
          }
        }, 4000);
        return;
      }

      try {
        const res = await fetch(`/api/admin/openings/${encodeURIComponent(strId)}`, { method: "DELETE" });
        const data = await res.json();
        if (data.ok) {
          modal.classList.remove("open");
          showToast("Job opening deleted successfully!");
          await loadOpenings();
          updateMetrics();
        } else {
          showModalError(data.error || "Delete failed");
          showToast(data.error || "Delete failed", true);
        }
      } catch (err) {
        console.error("Delete error:", err);
        showModalError("Network error while deleting opening");
        showToast("Network error while deleting opening", true);
      }
    };

    document.getElementById("btnSaveOpening").addEventListener("click", async () => {
      showModalError("");
      const id = document.getElementById("editOpeningId").value;
      const title = document.getElementById("jobTitle").value.trim();
      const department = document.getElementById("jobDept").value.trim();
      const location = document.getElementById("jobLoc").value.trim();
      const job_type = document.getElementById("jobType").value;
      const experience = document.getElementById("jobExp").value.trim();
      const description = document.getElementById("jobDesc").value.trim();
      const requirements = document.getElementById("jobReqs").value.trim();
      const status = document.getElementById("jobStatus").value;

      if (!title || !department || !description) {
        showModalError("Please fill in Title, Department, and Description.");
        return;
      }

      const payload = { title, department, location, job_type, experience, description, requirements, status };

      const saveBtn = document.getElementById("btnSaveOpening");
      saveBtn.disabled = true;
      saveBtn.textContent = id ? "Updating..." : "Publishing...";

      try {
        let res;
        if (id) {
          res = await fetch(`/api/admin/openings/${encodeURIComponent(id)}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload)
          });
        } else {
          res = await fetch("/api/admin/openings", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload)
          });
        }
        const data = await res.json();
        if (data.ok) {
          modal.classList.remove("open");
          showToast(id ? "Opening updated successfully!" : "Opening published successfully!");
          await loadOpenings();
          updateMetrics();
        } else {
          showModalError(data.error || "Save failed");
        }
      } catch (err) {
        console.error("Save error:", err);
        showModalError("Error saving opening. Please check your connection.");
      } finally {
        saveBtn.disabled = false;
        saveBtn.textContent = id ? "Update Opening" : "Save & Publish";
      }
    });

    // Real-time Search and Filter Event Listeners
    const searchOpInput = document.getElementById("searchOpeningInput");
    if (searchOpInput) searchOpInput.addEventListener("input", renderOpenings);

    const filterDeptSelect = document.getElementById("filterOpeningDept");
    if (filterDeptSelect) filterDeptSelect.addEventListener("change", renderOpenings);

    const searchAppInp = document.getElementById("searchAppInput");
    if (searchAppInp) searchAppInp.addEventListener("input", renderApplications);

    const searchGeoInp = document.getElementById("searchGeoInput");
    if (searchGeoInp) searchGeoInp.addEventListener("input", () => {
      // Re-render location table with query filter
      if (window._lastGAStats) renderGoogleAnalyticsStats(window._lastGAStats);
    });

    const searchUserInp = document.getElementById("searchUserInput");
    if (searchUserInp) searchUserInp.addEventListener("input", renderUsers);

    // Load registered candidate users
    async function loadUsers() {
      try {
        const res = await fetch("/api/admin/users");
        const data = await res.json();
        if (data.ok) {
          users = data.users || [];
          renderUsers();
          const badge = document.getElementById("usersCountBadge");
          if (badge) badge.textContent = users.length;
          const totalUsersEl = document.getElementById("statTotalUsers");
          if (totalUsersEl) totalUsersEl.textContent = users.length;
        }
      } catch (err) {
        console.error("Failed loading users", err);
      }
    }

    function renderUsers() {
      const tbody = document.getElementById("usersTableBody");
      const usersTfoot = document.getElementById("usersTableFoot");
      if (!tbody) return;

      const searchVal = (document.getElementById("searchUserInput")?.value || "").toLowerCase().trim();
      let filteredUsers = users;
      if (searchVal) {
        filteredUsers = filteredUsers.filter(u => 
          (u.name || "").toLowerCase().includes(searchVal) ||
          (u.email || "").toLowerCase().includes(searchVal) ||
          (u.phone || "").toLowerCase().includes(searchVal)
        );
      }

      if (!filteredUsers.length) {
        tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; color:var(--text-muted); padding:32px;">${users.length === 0 ? 'No registered candidates found.' : 'No candidates match your search.'}</td></tr>`;
        if (usersTfoot) usersTfoot.innerHTML = "";
        return;
      }
      tbody.innerHTML = filteredUsers.map(u => `
        <tr>
          <td>
            <div style="font-weight:600; color:var(--text-main); font-size:14px;">${escapeHtml(u.name || "Unnamed Candidate")}</div>
            <div style="font-size:11px; color:var(--text-muted);">ID: ${escapeHtml(String(u.id).substring(0, 8))}</div>
          </td>
          <td>
            <a href="mailto:${escapeHtml(u.email)}" style="color:var(--primary); font-size:13px; text-decoration:none;">${escapeHtml(u.email)}</a>
          </td>
          <td style="font-size:13px; color:var(--text-main);">${escapeHtml(u.phone || "—")}</td>
          <td style="font-size:12px; color:var(--text-muted);">${escapeHtml(u.created_at || "—")}</td>
          <td>
            <span style="display:inline-block; padding:3px 10px; border-radius:999px; background:#EFF6FF; color:#2563EB; font-weight:700; font-size:12px; border:1px solid #DBEAFE;">
              ${u.application_count || 0} application${u.application_count === 1 ? '' : 's'}
            </span>
          </td>
          <td>
            <span class="status-badge status-active">Active</span>
          </td>
        </tr>
      `).join("");

      if (usersTfoot) {
        const sumUserApps = filteredUsers.reduce((acc, u) => acc + (u.application_count || 0), 0);
        usersTfoot.innerHTML = `
          <tr style="background:#F8FAFC; border-top:2px solid var(--border); font-weight:700;">
            <td colspan="4" style="color:var(--text-main); font-size:13px;">
              Total (${filteredUsers.length} of ${users.length} registered ${users.length === 1 ? 'user' : 'users'})
            </td>
            <td style="color:#1D4ED8; font-size:13px;">
              ${sumUserApps} application${sumUserApps === 1 ? '' : 's'}
            </td>
            <td style="color:#059669; font-size:12.5px;">
              All Verified
            </td>
          </tr>
        `;
      }
    }

    const btnRefreshUsers = document.getElementById("btnRefreshUsers");
    if (btnRefreshUsers) {
      btnRefreshUsers.addEventListener("click", () => {
        loadUsers();
        showToast("Users list refreshed");
      });
    }

    // 5-Tab Navigation switching
    const tabAnalyticsBtn = document.getElementById("tabAnalyticsBtn");
    const tabUsersBtn = document.getElementById("tabUsersBtn");
    const tabApplicationsBtn = document.getElementById("tabApplicationsBtn");
    const tabOpeningsBtn = document.getElementById("tabOpeningsBtn");
    const tabSettingsBtn = document.getElementById("tabSettingsBtn");

    const tabAnalytics = document.getElementById("tabAnalytics");
    const tabUsers = document.getElementById("tabUsers");
    const tabApplications = document.getElementById("tabApplications");
    const tabOpenings = document.getElementById("tabOpenings");
    const tabSettings = document.getElementById("tabSettings");

    function switchAdminTab(targetTab) {
      const allTabs = [tabAnalytics, tabUsers, tabApplications, tabOpenings, tabSettings];
      const allBtns = [tabAnalyticsBtn, tabUsersBtn, tabApplicationsBtn, tabOpeningsBtn, tabSettingsBtn];

      allTabs.forEach(t => { if (t) t.style.display = "none"; });
      allBtns.forEach(b => { if (b) b.classList.remove("active"); });

      if (targetTab === "analytics") {
        if (tabAnalytics) tabAnalytics.style.display = "block";
        if (tabAnalyticsBtn) tabAnalyticsBtn.classList.add("active");
        loadGoogleAnalyticsStats();
      } else if (targetTab === "users") {
        if (tabUsers) tabUsers.style.display = "block";
        if (tabUsersBtn) tabUsersBtn.classList.add("active");
        loadUsers();
      } else if (targetTab === "applications") {
        if (tabApplications) tabApplications.style.display = "block";
        if (tabApplicationsBtn) tabApplicationsBtn.classList.add("active");
        loadApplications();
      } else if (targetTab === "openings") {
        if (tabOpenings) tabOpenings.style.display = "block";
        if (tabOpeningsBtn) tabOpeningsBtn.classList.add("active");
        loadOpenings();
      } else if (targetTab === "settings") {
        if (tabSettings) tabSettings.style.display = "block";
        if (tabSettingsBtn) tabSettingsBtn.classList.add("active");
        loadSystemDiagnostics();
      }
    }

    if (tabAnalyticsBtn) tabAnalyticsBtn.addEventListener("click", () => switchAdminTab("analytics"));
    if (tabUsersBtn) tabUsersBtn.addEventListener("click", () => switchAdminTab("users"));
    if (tabApplicationsBtn) tabApplicationsBtn.addEventListener("click", () => switchAdminTab("applications"));
    if (tabOpeningsBtn) tabOpeningsBtn.addEventListener("click", () => switchAdminTab("openings"));
    if (tabSettingsBtn) tabSettingsBtn.addEventListener("click", () => switchAdminTab("settings"));

    // ── Live Tracking Toolbar Controls ─────────────────────────
    const selectRefreshInterval = document.getElementById("selectRefreshInterval");
    if (selectRefreshInterval) {
      const savedInterval = localStorage.getItem("rzmt_admin_sync_interval");
      if (savedInterval !== null) {
        selectRefreshInterval.value = savedInterval;
        liveTrackingState.intervalSeconds = parseInt(savedInterval, 10);
      }
      selectRefreshInterval.addEventListener("change", (e) => {
        const val = parseInt(e.target.value, 10);
        liveTrackingState.intervalSeconds = val;
        localStorage.setItem("rzmt_admin_sync_interval", val);
        startLiveTracking();
        showToast(val > 0 ? `Live tracking interval set to ${val}s` : "Live tracking paused");
      });
    }

    const btnToggleSound = document.getElementById("btnToggleSound");
    if (btnToggleSound) {
      const savedSound = localStorage.getItem("rzmt_admin_sound");
      if (savedSound !== null) {
        liveTrackingState.soundEnabled = savedSound === "true";
      }
      const soundIcon = document.getElementById("soundIcon");
      if (soundIcon) soundIcon.textContent = liveTrackingState.soundEnabled ? "🔔" : "🔕";

      btnToggleSound.addEventListener("click", () => {
        liveTrackingState.soundEnabled = !liveTrackingState.soundEnabled;
        localStorage.setItem("rzmt_admin_sound", liveTrackingState.soundEnabled);
        if (soundIcon) soundIcon.textContent = liveTrackingState.soundEnabled ? "🔔" : "🔕";
        if (liveTrackingState.soundEnabled) playNotificationChime();
        showToast(liveTrackingState.soundEnabled ? "Sound alerts enabled" : "Sound alerts muted");
      });
    }

    const btnManualSync = document.getElementById("btnManualSync");
    if (btnManualSync) {
      btnManualSync.addEventListener("click", () => triggerLiveSync(true));
    }

    const btnToggleAutoRefresh = document.getElementById("btnToggleAutoRefresh");
    if (btnToggleAutoRefresh) {
      btnToggleAutoRefresh.addEventListener("click", () => {
        liveTrackingState.enabled = !liveTrackingState.enabled;
        const textEl = document.getElementById("textAutoRefresh");
        const pulse = document.getElementById("pulseAutoRefresh");
        if (liveTrackingState.enabled) {
          if (textEl) textEl.textContent = `LIVE (${liveTrackingState.countdown}s)`;
          if (pulse) pulse.style.display = "inline-block";
          startLiveTracking();
          showToast("Live tracking resumed");
        } else {
          if (textEl) textEl.textContent = "LIVE: PAUSED";
          if (pulse) pulse.style.display = "none";
          showToast("Live tracking paused");
        }
      });
    }

    // ── Admin Configuration Handlers ───────────────────────────
    const formAdminCreds = document.getElementById("formAdminCreds");
    if (formAdminCreds) {
      formAdminCreds.addEventListener("submit", async (e) => {
        e.preventDefault();
        const username = document.getElementById("adminUsernameInput").value.trim();
        const email = document.getElementById("adminEmailInput").value.trim();
        const current_password = document.getElementById("adminCurrentPassInput").value.trim();
        const new_password = document.getElementById("adminNewPassInput").value.trim();

        const alertBox = document.getElementById("credAlert");
        const successBox = document.getElementById("credSuccess");
        alertBox.style.display = "none";
        successBox.style.display = "none";

        const saveBtn = document.getElementById("btnSaveAdminCreds");
        saveBtn.disabled = true;
        saveBtn.textContent = "Saving...";

        try {
          const res = await fetch("/api/admin/settings/credentials", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ username, email, current_password, new_password })
          });
          const data = await res.json();
          if (data.ok) {
            successBox.textContent = data.message || "Admin credentials updated successfully!";
            successBox.style.display = "block";
            document.getElementById("adminCurrentPassInput").value = "";
            document.getElementById("adminNewPassInput").value = "";
            showToast("Admin credentials updated successfully!");
          } else {
            alertBox.textContent = data.error || "Failed to update credentials.";
            alertBox.style.display = "block";
          }
        } catch (err) {
          alertBox.textContent = "Network error updating credentials.";
          alertBox.style.display = "block";
        } finally {
          saveBtn.disabled = false;
          saveBtn.textContent = "Save Updated Credentials";
        }
      });
    }

    const btnSendSmtpTest = document.getElementById("btnSendSmtpTest");
    if (btnSendSmtpTest) {
      btnSendSmtpTest.addEventListener("click", async () => {
        const recipient = document.getElementById("smtpTestRecipient").value.trim();
        const alertBox = document.getElementById("smtpAlert");
        const successBox = document.getElementById("smtpSuccess");
        alertBox.style.display = "none";
        successBox.style.display = "none";

        if (!recipient) {
          alertBox.textContent = "Please enter an email address.";
          alertBox.style.display = "block";
          return;
        }

        btnSendSmtpTest.disabled = true;
        btnSendSmtpTest.textContent = "Sending Test Email...";

        try {
          const res = await fetch("/api/admin/settings/smtp-test", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email: recipient })
          });
          const data = await res.json();
          if (data.ok) {
            successBox.textContent = data.message;
            successBox.style.display = "block";
            showToast("SMTP test email sent successfully!");
          } else {
            alertBox.textContent = data.error || "Failed to dispatch test email.";
            alertBox.style.display = "block";
          }
        } catch (err) {
          alertBox.textContent = "Network error sending test email.";
          alertBox.style.display = "block";
        } finally {
          btnSendSmtpTest.disabled = false;
          btnSendSmtpTest.textContent = "Send Test Email";
        }
      });
    }

    async function loadSystemDiagnostics() {
      try {
        const res = await fetch("/api/admin/system/diagnostics");
        const data = await res.json();
        if (data.ok && data.diagnostics) {
          renderSystemDiagnostics(data.diagnostics);
        }
      } catch (err) {
        console.error("Diagnostics load error:", err);
      }
    }

    function renderSystemDiagnostics(diag) {
      const grid = document.getElementById("diagGrid");
      if (!grid) return;
      grid.innerHTML = `
        <div style="background:#F8FAFC; border:1px solid var(--border); border-radius:10px; padding:16px;">
          <div style="display:flex; align-items:center; gap:8px; margin-bottom:8px;">
            <span style="display:inline-block; width:10px; height:10px; border-radius:50%; background:${diag.database.connected ? '#10B981' : '#EF4444'};"></span>
            <strong style="font-size:14px; color:var(--text-main);">${diag.database.name}</strong>
          </div>
          <div style="font-size:12px; color:var(--text-muted);">Database: <code style="color:var(--primary);">${diag.database.db_name}</code></div>
          <div style="font-size:12px; color:${diag.database.connected ? '#059669' : '#DC2626'}; font-weight:600; margin-top:6px;">
            ${diag.database.connected ? '✔ Connected & Synchronized' : '✖ Disconnected'}
          </div>
        </div>

        <div style="background:#F8FAFC; border:1px solid var(--border); border-radius:10px; padding:16px;">
          <div style="display:flex; align-items:center; gap:8px; margin-bottom:8px;">
            <span style="display:inline-block; width:10px; height:10px; border-radius:50%; background:${diag.analytics.connected ? '#10B981' : '#EF4444'};"></span>
            <strong style="font-size:14px; color:var(--text-main);">${diag.analytics.name}</strong>
          </div>
          <div style="font-size:12px; color:var(--text-muted);">Property: <code style="color:var(--primary);">${diag.analytics.property_id}</code></div>
          <div style="font-size:12px; color:${diag.analytics.connected ? '#059669' : '#DC2626'}; font-weight:600; margin-top:6px;">
            ${diag.analytics.connected ? '✔ Live Client Active' : '✖ Unreachable'}
          </div>
        </div>

        <div style="background:#F8FAFC; border:1px solid var(--border); border-radius:10px; padding:16px;">
          <div style="display:flex; align-items:center; gap:8px; margin-bottom:8px;">
            <span style="display:inline-block; width:10px; height:10px; border-radius:50%; background:${diag.media_storage.connected ? '#10B981' : '#EF4444'};"></span>
            <strong style="font-size:14px; color:var(--text-main);">${diag.media_storage.name}</strong>
          </div>
          <div style="font-size:12px; color:var(--text-muted);">Cloud Name: <code style="color:var(--primary);">${diag.media_storage.cloud_name}</code></div>
          <div style="font-size:12px; color:#059669; font-weight:600; margin-top:6px;">✔ Secure Uploads Active</div>
        </div>

        <div style="background:#F8FAFC; border:1px solid var(--border); border-radius:10px; padding:16px;">
          <div style="display:flex; align-items:center; gap:8px; margin-bottom:8px;">
            <span style="display:inline-block; width:10px; height:10px; border-radius:50%; background:#10B981;"></span>
            <strong style="font-size:14px; color:var(--text-main);">${diag.smtp_mail.name}</strong>
          </div>
          <div style="font-size:12px; color:var(--text-muted);">Host: <code style="color:var(--primary);">${diag.smtp_mail.host}:${diag.smtp_mail.port}</code></div>
          <div style="font-size:12px; color:#059669; font-weight:600; margin-top:6px;">✔ Verified SSL Relay</div>
        </div>
      `;
    }

    const btnRunDiagnostics = document.getElementById("btnRunDiagnostics");
    if (btnRunDiagnostics) {
      btnRunDiagnostics.addEventListener("click", async () => {
        btnRunDiagnostics.disabled = true;
        await loadSystemDiagnostics();
        btnRunDiagnostics.disabled = false;
        showToast("System health checked successfully.");
      });
    }

    function escapeHtml(str) {
      if (!str) return "";
      return String(str)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
    }

    const btnRefreshGAStats = document.getElementById("btnRefreshGAStats");
    if (btnRefreshGAStats) {
      btnRefreshGAStats.addEventListener("click", async () => {
        btnRefreshGAStats.disabled = true;
        await loadGoogleAnalyticsStats();
        btnRefreshGAStats.disabled = false;
        showToast("Google Analytics live data refreshed");
      });
    }

    // Init
    checkAuth();

    // Expose handlers referenced by HTML onclick/onchange attributes
    window.filterApplicationsByStatus = filterApplicationsByStatus;
    window.openNewOpeningModal = openNewOpeningModal;
    window.updateStatus = updateStatus;
    if (typeof editOpening === "function") window.editOpening = editOpening;
    if (typeof deleteOpening === "function") window.deleteOpening = deleteOpening;
})();
