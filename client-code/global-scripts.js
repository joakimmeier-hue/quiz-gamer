// ★ PAGE TRANSITIONS ONE NUMBER for every fade on the site, SOUND AND PICTURE: page out (black screen + music down),
//   page in (reveal + music up), tab return. Change it here and everything stays in sync. ★
const FADE_MS = 500;

function getVisibleCreateProfileModal() {
  return Array.from(document.querySelectorAll('#create-profile, .create-profile')).find((modal) => {
    const style = window.getComputedStyle(modal);
    return style.display !== 'none' && style.visibility !== 'hidden' && modal.getClientRects().length > 0;
  }) || null;
}

window.addEventListener('keydown', (e) => {
  const modal = getVisibleCreateProfileModal();
  if (!modal || modal.contains(e.target)) return;
  e.preventDefault();
  e.stopImmediatePropagation();
}, true);

// Turn off Lottie SUB-frame render, 30FPS stays 30, easier on CPUs
// Applies to EVERY Lottie, whatever its fps. Don't stretch a file's duration in Webflow
// (tick "Use built-in duration"), or it plays choppy: re-time the file, or add it to the list.
// Exception list: these get sub-frame (smooth) rendering only on screens wider than 991px
(function () {
  var SMOOTH_SELECTORS = ['.snowfall, .focus, .snake-back'];   // add more classes here
  var wide = window.matchMedia('(min-width: 992px)');

  function wantsSmooth(a) {
    if (!wide.matches || !a.wrapper || !a.wrapper.closest) return false;
    return SMOOTH_SELECTORS.some(function (sel) { return a.wrapper.closest(sel); });
  }

  function apply() {
    var w = window.Webflow && Webflow.require && Webflow.require('lottie');
    if (!w || !w.lottie) return false;
    w.lottie.setSubframeRendering(false);
    w.lottie.getRegisteredAnimations().forEach(function (a) { a.setSubframe(wantsSmooth(a)); });
    return true;
  }

  // Webflow lottie loads lazily: when the animation renders into the element, apply again
  function watchExceptions() {
    SMOOTH_SELECTORS.forEach(function (sel) {
      document.querySelectorAll(sel).forEach(function (el) {
        if (el._sfObserved) return;
        el._sfObserved = true;
        new MutationObserver(apply).observe(el, { childList: true });
      });
    });
  }

  function run() { apply(); watchExceptions(); }

  window.Webflow = window.Webflow || [];
  Webflow.push(run);
  window.addEventListener('load', function () { setTimeout(run, 500); });
  wide.addEventListener('change', apply);   // resizing across 991px switches it live
})();

// ─────────────────── GLOBAL INPUT PROTECTION & BUTTON SHIELD ──────────────────────
['pointerdown', 'mousedown', 'mouseup', 'click', 'auxclick', 'contextmenu'].forEach(eventType => {
  document.addEventListener(eventType, (e) => {

    // 1. GLOBAL PROTECTION: Stop middle-mouse clicks (e.button === 1) anywhere on the app
    /* if (e.button === 1 && (eventType === 'auxclick' || eventType === 'pointerdown' || eventType === 'mousedown')) {
      e.preventDefault();
    } */

    // 2. COMPONENT SHIELD: Check if click happened inside protected UI elements
    const shieldedElement = e.target.closest(
      '.dropdown-gamelevel, .game-start-btn-wrapper, [data-left-click-only], .js-left-click-only'
    );

    if (!shieldedElement) return;

    // Block all non-left clicks (e.button !== 0), right-clicks, and context menus
    if (e.button !== 0 || eventType === 'contextmenu' || eventType === 'auxclick') {
      e.preventDefault();
      e.stopImmediatePropagation();

      // Immediately strip focus so Webflow's script doesn't open on right/middle click
      if (e.target && typeof e.target.blur === 'function') {
        e.target.blur();
      }
      if (document.activeElement && typeof document.activeElement.blur === 'function') {
        document.activeElement.blur();
      }
    }
  }, true); // Capture phase
});

// ─────────────────── Make number separator like 1,000 / 1 000 ───────────
/* function fmtNum(n) {
  if (isNaN(n) || n === null || n === undefined) return n; // Safely returns "..." without turning into NaN!
  return new Intl.NumberFormat('en-US').format(Number(n));
} */

// ROBUST SMOOTH SCROLL TO ELEMENT ID (cancelable)
// Finds the nearest scrollable ancestor, or null if the page itself scrolls
function getScrollParent(el) {
  let node = el.parentElement;
  while (node && node !== document.body) {
    const style = window.getComputedStyle(node);
    const overflowY = style.overflowY;
    if ((overflowY === 'auto' || overflowY === 'scroll') && node.scrollHeight > node.clientHeight) {
      return node;
    }
    node = node.parentElement;
  }
  return null; // no scrollable ancestor found -> use window
}

function smoothScrollToId(targetId, opts = {}) {
  const duration = opts.duration ?? 1000;
  const topOffsetPercent = opts.topOffsetPercent ?? (window.innerWidth < 600 ? 0.12 : 0.2);
  const target = document.getElementById(targetId);
  if (!target) return Promise.resolve(false);

  // explicit container wins; otherwise auto-detect; otherwise fall back to window
  const container = opts.container instanceof Element
    ? opts.container
    : (opts.containerSelector ? document.querySelector(opts.containerSelector) : null)
      || getScrollParent(target);

  const isWindow = !container;
  const scroller = {
    get pos() {
      return isWindow ? window.scrollY : container.scrollTop;
    },
    set pos(v) {
      if (isWindow) window.scrollTo(0, v);
      else container.scrollTop = v;
    },
    get viewportHeight() {
      return isWindow
        ? (window.visualViewport ? window.visualViewport.height : window.innerHeight)
        : container.clientHeight;
    },
    addEvt(type, fn, opts2) {
      (isWindow ? window : container).addEventListener(type, fn, opts2);
    },
    removeEvt(type, fn) {
      (isWindow ? window : container).removeEventListener(type, fn);
    }
  };
  const targetRect = target.getBoundingClientRect();
  const baseRect = isWindow ? { top: 0 } : container.getBoundingClientRect();
  const elementTop = targetRect.top - baseRect.top + scroller.pos;
  const targetPos = Math.max(0, Math.round(elementTop - scroller.viewportHeight * topOffsetPercent));

  let start = scroller.pos;
  const distance = targetPos - start;
  let startTime = null;
  let rafId = null;
  let canceled = false;

  const cancelOnUser = () => { canceled = true; cleanup(); };
  scroller.addEvt('wheel', cancelOnUser, { passive: true, once: true });
  scroller.addEvt('touchstart', cancelOnUser, { passive: true, once: true });
  window.addEventListener('keydown', cancelOnUser, { once: true });

  function easeInOut(t) {
    return t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t;
  }
  function step(ts) {
    if (canceled) return;
    if (!startTime) startTime = ts;
    const progress = Math.min((ts - startTime) / duration, 1);
    scroller.pos = Math.round(start + distance * easeInOut(progress));
    if (progress < 1) {
      rafId = requestAnimationFrame(step);
    } else {
      cleanup();
    }
  }
  function cleanup() {
    if (rafId) cancelAnimationFrame(rafId);
    try {
      scroller.removeEvt('wheel', cancelOnUser);
      scroller.removeEvt('touchstart', cancelOnUser);
      window.removeEventListener('keydown', cancelOnUser);
    } catch (e) {}
  }
  return new Promise((resolve) => {
    rafId = requestAnimationFrame(step);
    const finishCheck = setInterval(() => {
      if (canceled || scroller.pos === targetPos) {
        clearInterval(finishCheck);
        cleanup();
        resolve(!canceled);
      }
    }, 50);
  });
}

// Attach handlers — unchanged, just stop passing a hardcoded containerSelector
(function attachDataScrollHandlers() {
  const triggers = document.querySelectorAll('[data-scroll-to]');
  triggers.forEach(trigger => {
    trigger.addEventListener('click', function (e) {
      e.preventDefault();
      const cs = window.getComputedStyle(this);
      if (cs.pointerEvents === 'none' || parseFloat(cs.opacity) === 0) return;
      const id = this.getAttribute('data-scroll-to');
      if (!id) return;
      smoothScrollToId(id, {
        duration: 900,
        topOffsetPercent: window.innerWidth < 600
          ? (this.classList.contains('arrow-anchor-wrapper') ? 0.66 : 0.12)
          : 0.20
        // no containerSelector needed: auto-detects the scroll parent, else window
      });
    });
  });
})();

// ─────────────  DEDICATED UI REVEAL LISTENER FOR FOUC ELEMENTS ─────────────
function revealFoucElements() {
  const elements = document.querySelectorAll('.fouc-reveal');

  // Check if on Lobby
  const isLobbyPage = window.location.pathname === '/' || window.location.pathname === '';
  elements.forEach(el => {
    // Lobby bg video: reveal without fade so it doesn't fight the Webflow intro interaction
    if (isLobbyPage && el.classList.contains('bg-video-glitch')) {
      el.classList.add('is-revealed', 'no-fade');
      return;
    }
    el.classList.add('is-revealed');
  });
}
   // 1. Primary Trigger: Reveal when corePageReady fires
  document.addEventListener('corePageReady', revealFoucElements);
  // core-ready (starts the .questions-column fade-in) ONLY from the real corePageReady, never from the
  // 7.5s safety net below: on slow mobile, load/pageshow can come after 7.5s, and the questions
  // would then start their countdown before the 321-go + timer do.
  document.addEventListener('corePageReady', () => document.body.classList.add('core-ready'));
  // Ensure corePageReady ALWAYS fires, even on non-game pages
  document.addEventListener('DOMContentLoaded', () => {
  const isGamePage = document.querySelector('.question-card') || document.getElementById('timer-display');
  // If there are no game components on this page, release corePageReady immediately
  if (!isGamePage) {
    document.dispatchEvent(new CustomEvent('corePageReady'));
  }
  // Last Global Safety Net: Force reveal after x seconds if corePageReady hung or failed
  setTimeout(() => {
    revealFoucElements();
  }, 7500);
});

// ──────────────── REUSABLE GLOBAL INFO POP GI ───────────────────────────────────────
// Pop up message dictionary 
const INFO_MESSAGES = {
  // Start Page / Tier Selection
  NOT_LOGGED_IN: "You need to log in first",
  NO_TIER_SELECTED: "Please select a tier!",
  LEVEL_TOO_LOW: (reqLvl) => `Progress to level ${reqLvl} to play this tier!`,
  // Score page
  NEW_HIGHSCORE: "New Highscore! Congratulations, your leaderboard position has been updated.",
  REVIEW_COST: "Cost for review is 10% of the Final Score. Affecting your global score but not your Highscore.",
  // LB
  NO_LB_RECORD_PLAYER: "Oops, no record for you in this leaderboard. Think you can make the top 100? Go play!",
  NO_LB_RECORD: "No records yet"
};

// Global info helper
// Two instances may exist: .gi-wrapper-base (one OK button) and .gi-wrapper-multi (Accept / Cancel).
// A page with only one .global-info (no wrappers) keeps working: that one is used for everything.
function getGlobalInfo(variant = 'base') {
  return document.querySelector(`.gi-wrapper-${variant} .global-info`) || document.querySelector('.global-info');
}
// the popup that is open right now (either variant), or null
function getOpenGlobalInfo() {
  return Array.from(document.querySelectorAll('.global-info')).find((gi) => {
    const s = getComputedStyle(gi);
    return s.display !== 'none' && s.visibility !== 'hidden';
  }) || null;
}
window.getGlobalInfo = getGlobalInfo;
window.getOpenGlobalInfo = getOpenGlobalInfo;

function showGlobalInfo(text, variant = 'base') {
  const globalInfo = getGlobalInfo(variant);
  if (!globalInfo) return;
  // only one popup at a time
  document.querySelectorAll('.global-info.is-visible').forEach((gi) => { if (gi !== globalInfo) hideGlobalInfo(gi); });
  const giText = globalInfo.querySelector('.gi-text') || document.querySelector('.gi-text');

  if (giText) { giText.textContent = String(text).replace(/Quiz Gamer/g, "Quiz\u00A0Gamer"); }

  // Make flex first
  globalInfo.style.display = 'flex';

  // Force a browser reflow/repaint so backdrop-filter initializes before opacity transitions
  void globalInfo.offsetWidth;

  requestAnimationFrame(() => {
    globalInfo.classList.add('is-visible');
  });
}

// no argument = close whichever popup is open
function hideGlobalInfo(target) {
  const list = target ? [target] : Array.from(document.querySelectorAll('.global-info'));
  list.forEach((globalInfo) => {
    globalInfo.classList.remove('is-visible');
    setTimeout(() => {
      if (!globalInfo.classList.contains('is-visible')) {
        globalInfo.style.display = 'none';
      }
    }, 200);
  });
}
 window.showGlobalInfo = showGlobalInfo;
  window.hideGlobalInfo = hideGlobalInfo;
  window.INFO_MESSAGES = INFO_MESSAGES;

// Global click handler: backdrop & OK button dismissal
document.addEventListener('click', (e) => {
  const globalInfo = e.target.closest('.global-info'); // the popup that was clicked (base or multi)
  if (!globalInfo || globalInfo.style.display === 'none') return;

  // 1. Click outside .container-borders (backdrop)
  const container = globalInfo.querySelector('.container-borders');
  if (container && !container.contains(e.target)) {
    hideGlobalInfo(globalInfo);
    return;
  }

  // 2. Click OK button inside .global-info
  if (e.target.closest('.button')) {
    e.preventDefault();
    hideGlobalInfo(globalInfo);
  }
});

// ── MULTI-BUTTON KEY LISTENERS (ESC/ENTER - SÄKER VERSION) ────────────────────────────
document.addEventListener('keydown', function(e) {
  const triggerKeys = ["Escape", "Enter"];
  if (!triggerKeys.includes(e.key)) return;
  if (e.key === 'Escape' && e.repeat) {
    e.preventDefault();
    e.stopImmediatePropagation();
    return;
  }
  if (getVisibleCreateProfileModal()) return;

  const globalInfo = getOpenGlobalInfo();
  if (globalInfo) {
    {
      e.preventDefault();
      e.stopImmediatePropagation();

      const isVisible = (button) => {
        const style = window.getComputedStyle(button);
        return button.getClientRects().length > 0 &&
          style.display !== 'none' &&
          style.visibility !== 'hidden' &&
          Number(style.opacity) > 0;
      };
      const buttons = Array.from(globalInfo.querySelectorAll('.button')).filter(isVisible);
      const preferredButton = e.key === 'Enter'
        ? buttons.find(button => button.classList.contains('accept'))
        : buttons.find(button => button.classList.contains('cancel'));
      const button = preferredButton || buttons[0];

      if (button && !e.repeat) {
        button.click();
      } else if (!button && e.key === 'Escape') {
        hideGlobalInfo(globalInfo);
      }
      return;
    }
  }

  // The inventory is always on top, so leave the key to the inventory listener (module-scripts)
  if (window.isInventoryOpen && window.isInventoryOpen()) return;
  const overlays = document.querySelectorAll('.rules-overlay, .leaderboard-overlay, .about-overlay');
  for (const overlay of overlays) {
    const style = window.getComputedStyle(overlay);
    // Open = displayed, visible, faded in, and something in it actually catches clicks in the middle of
    // its visible area. (Not pointer-events on the root itself: a root can be pointer-events none while
    // its content takes the clicks.)
    let isOpen = overlay.getClientRects().length > 0 &&
                 style.display !== 'none' &&
                 style.visibility !== 'hidden' &&
                 parseFloat(style.opacity) > 0.5;
    if (isOpen) {
      const r = overlay.getBoundingClientRect();
      const x = (Math.max(r.left, 0) + Math.min(r.right, innerWidth)) / 2;
      const y = (Math.max(r.top, 0) + Math.min(r.bottom, innerHeight)) / 2;
      isOpen = document.elementsFromPoint(x, y).some(h => overlay.contains(h));
    }

    if (isOpen) {
      if (e.key === 'Enter' && overlay.classList.contains('about-overlay')) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.repeat) return;
      // Overlay with data-close-event="lb-close": fire that Webflow custom event directly
      // (skips the fake button click, which Webflow sometimes ignores)
      const closeEvent = overlay.getAttribute('data-close-event');
      const ix = closeEvent && window.Webflow?.require?.('ix3');
      if (ix && typeof ix.emit === 'function') {
        if (typeof playSFX === 'function') playSFX('back');
        ix.emit(closeEvent);
        return;
      }
      // Its own close cross first (runs only this overlay's close interaction), else its first button
      const btn = overlay.querySelector('.exit-cross') || overlay.querySelector('.button');
      if (btn) btn.click();
      return;
    }
  }

 
  // Fallback for visible buttons
  const visibleWrapperBtn = Array.from(
    document.querySelectorAll('.button-wrapper .button, .button-wrapper .button-link')
  ).find(el => el.offsetParent !== null
    && !el.closest('.global-info')
    && !(e.key === 'Escape' && el.closest('.intro-overlay-grp, .button.intro-lobby')));

  if (visibleWrapperBtn) {
    // Esc is not a valid user gesture, so on a fresh visit it must not start the page (and the music).
    // A button that only closes the tab starts nothing, so it is exempt.
    const closesTab = visibleWrapperBtn.classList.contains('close-tab');
    if (e.key === 'Escape' && !closesTab &&
        navigator.userActivation && !navigator.userActivation.hasBeenActive) return;

    e.preventDefault();
    e.stopImmediatePropagation();
    visibleWrapperBtn.click();
  }
}, true);

// ──────────────────────────────────── GAME START PAGES ────────────────────────────────────────────────────────────────

window.SEASON_TOPICS = ["spring", "summer", "autumn", "winter"];
window.isSeasonTopic = (t) => window.SEASON_TOPICS.includes(t);
window.SEASON_TIER = 3;   // season specials are played as Tier 3 (must match GAMES keys in index.js, e.g. "winter-l3")

// ── TIER LEVEL REQUIREMENTS ──────────────────────────────────────────
const TIER_REQUIREMENTS = {
  1: 1,   // Tier 1 -> Player Lvl 1
  2: 10,  // Tier 2 -> Player Lvl 10
  3: 20,  // Tier 3 -> Player Lvl 20
  4: 25   // Tier 4 -> Player Lvl 25
};
// Hide lock symbols on tiers accordingly
function updateTierLocks(playerLevel = 1) {
  // Query all level options in the dropdown
  const options = document.querySelectorAll('.game-level-option');

  options.forEach(option => {
    // Read the tier level from the row (e.g. data-level="2")
    const tier = parseInt(option.getAttribute('data-level') || '1', 10);
    const requiredLevel = TIER_REQUIREMENTS[tier] || 1;

    // Find the lock image inside this row or check data-locked-tier
    const lockImg = option.querySelector('.lock-game, [data-locked-tier]');

        if (lockImg) {
      const unlocked = playerLevel >= requiredLevel;
      lockImg.style.opacity = unlocked ? '0' : '';
      lockImg.style.pointerEvents = unlocked ? 'none' : '';
      lockImg.classList.toggle('is-open', unlocked); // NEW: marks an unlocked tier's lock for CSS
    }
  });

}

// 2 COMPONENT .dropdown-gamelevel
document.addEventListener('DOMContentLoaded', () => {
  const dropdownComponent = document.querySelector('.dropdown-gamelevel');
  const dropdownToggle = document.querySelector('.dropdown-toggle-lvl');
  const dropdownList = document.querySelector('.dropdown-gllist');
  const gamelvlBtn = document.querySelector('.gamelevel-btn');
  const levelRows = Array.from(document.querySelectorAll('.game-level-option'));
  const startBtn = document.querySelector('.game-start-btn');

  if (!dropdownToggle || !dropdownList || !gamelvlBtn || !levelRows.length) return;

  // force close .dropdown-gamelevel
    const forceClosed = () => {
    dropdownComponent.dispatchEvent(new Event('w-close'));
    [dropdownToggle, dropdownList].forEach(el => el.classList.remove('w--open'));
    dropdownToggle.setAttribute('aria-expanded', 'false');
  };
  window.Webflow = window.Webflow || [];
  window.Webflow.push(() => setTimeout(forceClosed, 0)); // end force close
  
  levelRows.forEach(row => { row.__originalNextSibling = row.nextSibling; });
  function fitDropdownWidth() {
    const probe = document.createElement('div');
    probe.style.cssText = 'position:absolute;visibility:hidden;left:0;top:0;width:max-content;white-space:nowrap;pointer-events:none;';
    dropdownComponent.appendChild(probe);
    let widest = 0;
    levelRows.forEach(row => {
      const c = row.cloneNode(true);
      c.style.cssText = 'width:max-content;min-width:0;max-width:none;flex:none;';
      probe.appendChild(c);
      widest = Math.max(widest, c.getBoundingClientRect().width);
    });
    probe.remove();
    dropdownToggle.style.minWidth = Math.ceil(widest) + 'px';
  }
  document.fonts.ready.then(fitDropdownWidth);
  window.addEventListener('load', fitDropdownWidth);

  const slug = (typeof currentSlug !== 'undefined' && currentSlug) || window.location.pathname.split('/').pop();
  const startMatch = slug.match(/^([a-z0-9-]+)-start$/i);
  const topic = startMatch ? startMatch[1].toLowerCase() : null;

  let currentlyShown = null;
  let isProgrammaticClose = false;

  // 1. Listen for clicks on the toggle to play native open/close sounds
  dropdownToggle.addEventListener('click', () => {
    if (isProgrammaticClose) return; // Prevent double sound when script forces menu shut

    // If Webflow hasn't added w--open yet, it's opening
    const isOpening = !dropdownToggle.classList.contains('w--open');
    if (isOpening) {
      if (typeof playSFX === 'function') playSFX('select');
    } else {
      if (typeof playSFX === 'function') playSFX('back');
    }
  });

  // 2. Handle selecting a level
  levelRows.forEach(row => {
    row.addEventListener('click', (e) => {
      // CASE A: It's sitting at the top acting as the toggle
      if (row.parentElement !== dropdownList) {
        return; // Do nothing! Let the click bubble up and trigger the dropdownToggle natively
      }

      // CASE B: It's clicked INSIDE the dropdown list
      e.preventDefault();
      e.stopPropagation();

      if (typeof playSFX === 'function') playSFX('back');

      // Update Selection States
      levelRows.forEach(r => r.classList.remove('is-selected'));
      row.classList.add('is-selected');
      if (dropdownComponent) dropdownComponent.classList.add('has-selection');

      // Swap elements
      if (currentlyShown) {
        currentlyShown.style.width = '';
        dropdownList.insertBefore(currentlyShown, currentlyShown.__originalNextSibling);
      }
      gamelvlBtn.insertAdjacentElement('beforebegin', row);
      gamelvlBtn.style.display = 'none';
      currentlyShown = row;

      row.style.width = getComputedStyle(dropdownToggle).width;

      // Game logic update
      const labelEl = row.querySelector('.game-level');
      const selectedText = (labelEl ? labelEl.textContent : row.textContent).trim();
      const levelMatch = selectedText.match(/\d+/);
      const selectedLevel = levelMatch ? levelMatch[0] : '1';

      if (startBtn && topic) {
        startBtn.dataset.level = selectedLevel;
        startBtn.setAttribute('href', '/quiz-game');
      }

      if (typeof window.loadGameInfo === 'function') {
        window.loadGameInfo(topic, selectedLevel);
      }

      // Force Webflow's internal script to close the dropdown natively
      dropdownComponent.dispatchEvent(new Event('w-close'));
    });
  });
    // Enter = START, but only after a tier is selected and nothing else is open
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.repeat || !startBtn) return;
    if (getVisibleCreateProfileModal()) return;
    if (!document.querySelector('.game-level-option.is-selected')) return;
    if (dropdownToggle.classList.contains('w--open')) return;   // dropdown open: Enter belongs to it
    if (getOpenGlobalInfo()) return;   // popup open: its own Enter handler
    e.preventDefault();
    e.stopPropagation();   // capture phase below: we go first, so no other Enter handler also fires
    if (typeof playSFX === 'function') playSFX('select');
    startBtn.click();      // click the child link: plays the select sound and bubbles up to the start handler
  }, true);
});

// 4 ARROW ANCHOR BOUNCE— exact SVG bezier curve replay
document.addEventListener('DOMContentLoaded', () => {
  const arrowWrapper = document.querySelector('.arrow-anchor-wrapper');
  if (!arrowWrapper) return;

  // Your exact Webflow IX3 bezier path, parsed into segments.
  // Each segment: [P0, C1, C2, P1] as {x, y} points, taken directly from the path data.
  const rawPath = "M0,161 C14,160 30,-31 47,71 C64,173 65,101 70,24 C76,-114 75,-10 84,-1 C92,4 105,-5 120,10 C135,25 136,159 160,160";

  function parseBezierPath(d) {
    const nums = d.match(/-?\d*\.?\d+/g).map(Number);
    const points = [];
    for (let i = 0; i < nums.length; i += 2) {
      points.push({ x: nums[i], y: nums[i + 1] });
    }
    // points[0] is M (start). Then every 3 points after that = one C segment (C1, C2, end)
    const segments = [];
    let prev = points[0];
    for (let i = 1; i < points.length; i += 3) {
      segments.push({
        p0: prev,
        c1: points[i],
        c2: points[i + 1],
        p1: points[i + 2],
      });
      prev = points[i + 2];
    }
    return segments;
  }

  const segments = parseBezierPath(rawPath);
  const totalDuration = segments[segments.length - 1].p1.x; // 160 -> total "time" units in the path
  const startY = segments[0].p0.y; // baseline Y (161)

  // Cubic bezier evaluation at parameter u (0-1) for a single axis
  function cubicAt(u, p0, c1, c2, p1) {
    const mu = 1 - u;
    return (
      mu * mu * mu * p0 +
      3 * mu * mu * u * c1 +
      3 * mu * u * u * c2 +
      u * u * u * p1
    );
  }

  // Given target X (time), find u along the correct segment via binary search on X,
  // then return that segment's Y at that u.
  function evaluateY(targetX) {
    for (const seg of segments) {
      if (targetX >= seg.p0.x && targetX <= seg.p1.x) {
        // binary search for u where cubicAt(u, x-coords) == targetX
        let lo = 0, hi = 1, u = 0.5;
        for (let iter = 0; iter < 20; iter++) {
          u = (lo + hi) / 2;
          const x = cubicAt(u, seg.p0.x, seg.c1.x, seg.c2.x, seg.p1.x);
          if (x < targetX) lo = u; else hi = u;
        }
        return cubicAt(u, seg.p0.y, seg.c1.y, seg.c2.y, seg.p1.y);
      }
    }
    return segments[segments.length - 1].p1.y;
  }

  function startArrowAnimation(element) {
  const duration = 1870;
  let startTime = null;

  // Tweak these two to taste:
  const DIRECTION = -1;   // 1 = as-parsed, -1 = reversed
  const SCALE = 0.5;      // 1 = full movement, 0.5 = half, etc.

  function animate(currentTime) {
    if (element.classList.contains('is-hidden')) {
      startTime = null;
      requestAnimationFrame(animate);
      return;
    }
    if (!startTime) startTime = currentTime;
    const elapsed = currentTime - startTime;
    const progress = (elapsed % duration) / duration;

    const targetX = progress * totalDuration;
    const y = evaluateY(targetX);
    const offsetPercent = (y - startY) * DIRECTION * SCALE;

    element.style.transform = `translateY(${offsetPercent}%)`;
    requestAnimationFrame(animate);
  }
  requestAnimationFrame(animate);
}

  setTimeout(() => {
    arrowWrapper.classList.add('is-loaded');
    startArrowAnimation(arrowWrapper);
  }, 1800);
});

// 3 COMPONENT game-start-btn
// ── START BUTTON HANDLER game start pages ──────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  // Leta efter BÅDE standard-knapparna och GMA-knappen
  const startBtns = document.querySelectorAll('.game-start-btn-wrapper, #game-start-btn-gma, .game-start-btn-gma');
    if (startBtns.length === 0) return;
  startBtns.forEach(startBtn => {
    startBtn.addEventListener('click', async (e) => {
      e.preventDefault();
      e.stopPropagation();

      // Kontrollera om det är GMA-knappen vi klickade på
      const isGma = startBtn.id === 'game-start-btn-gma' || startBtn.classList.contains('game-start-btn-gma');
      let selectedTier = null;
      let topic = null;

      // Hämta topic från URL (fungerar för både science-start och gma-start)
      const topicMatch = currentSlug.match(/^([a-z0-9-]+)-start$/i);
      if (topicMatch) {
        topic = topicMatch[1];
      }
      if (!topic) {
        console.error("Could not read topic from slug:", currentSlug);
        return;
      }
      if (isGma) {
        // SPECIAL FÖR GMA: Eftersom GMA saknar dropdown, låtsas vi att användaren valde Level 1
        selectedTier = 1;
        topic = "gma"; 
      } else if (isSeasonTopic(topic)) {
        // Season Special: no dropdown, always Tier 3 of its own topic
        selectedTier = SEASON_TIER;
      } else {

        // 1. Identify selected tier (DITT VANLIGA SYSTEM)
        const activeOption = document.querySelector('.game-level-option.is-selected') 
                           || document.querySelector('.gamelevel-btn');
                if (activeOption) {
          const dataLvl = activeOption.getAttribute('data-level');
          if (dataLvl) {
            selectedTier = parseInt(dataLvl, 10);
          } else {
            const match = activeOption.textContent.match(/(?:Tier|Level)\s*(\d+)/i);
            if (match) selectedTier = parseInt(match[1], 10);
          }
        }
        // SCENARIO 1: No tier selected
        if (!selectedTier) {
          showGlobalInfo(INFO_MESSAGES.NO_TIER_SELECTED);
          return;
        }
        // SCENARIO 2: Player level too low
        const playerLevel = window.currentUserData?.level || 1;
        const requiredLevel = TIER_REQUIREMENTS[selectedTier] || 1;
        if (playerLevel < requiredLevel) {
          showGlobalInfo(INFO_MESSAGES.LEVEL_TOO_LOW(requiredLevel));
          return;
        }
      }
      window.launchGame(topic, selectedTier);
    });
  });

  // Enter = START on season pages (no dropdown/tier to pick, so no tier check)
  const seasonMatch = currentSlug.match(/^([a-z0-9-]+)-start$/i);
  if (seasonMatch && isSeasonTopic(seasonMatch[1])) {
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.repeat) return;
      if (getVisibleCreateProfileModal()) return;
      if (getOpenGlobalInfo()) return;   // popup open: its own Enter handler
      e.preventDefault();
      e.stopPropagation();
      if (typeof playSFX === 'function') playSFX('select');
      startBtns[0].click();   // runs the start handler above
    }, true);
  }
 });

// ── LAUNCH GAME: shared by the start buttons and the score page #replay-btn ──
// Creates a new session (new attempt) and goes to the right game page for the topic.
window.launchGame = async function(topic, tier) {
  // Already starting a game (double click / Enter + click): ignore the second one
  const nowMs = Date.now();
  if (nowMs - (window.lastStartAttempt || 0) < 3000) return;
  window.lastStartAttempt = nowMs;
  // FADE OUT IMMEDIATELY (also starts the 1.2s Lottie timer)
  window.showGameLoadingOverlay();
  try {
    const session = await window.triggerStartGame(topic, tier);
    sessionStorage.setItem('activeSessionId', session.sessionId);
    sessionStorage.setItem('activeQuestions', JSON.stringify(session.questions || []));
    sessionStorage.setItem('activeTimeLimit', String(session.timeLimit || 0));   // seconds, 0 = no limit
    // New session created: unlock answers for the next game page
    sessionStorage.removeItem('gameFinished');
    sessionStorage.setItem('activeTopic', topic);
    sessionStorage.setItem('activeTier', String(tier));
    sessionStorage.setItem('activeSessionGame', `${topic}-${tier}`);
    sessionStorage.setItem('navFrom', currentSlug);
    const targetUrl = topic === 'gma' ? '/gma-game' : isSeasonTopic(topic) ? `/${topic}-game` : '/quiz-game';

    if (typeof window.triggerPageExit === 'function') {
      window.triggerPageExit(targetUrl);
    } else {
      setTimeout(() => { window.location.href = targetUrl; }, 300);
    }
  } catch (err) {
    console.error("Failed to start game session:", err);
    window.lastStartAttempt = 0;   // let the player try again right away
    window.hideGameLoadingOverlay();
  }
};

// ── REPLAY BUTTON (#replay-btn in .share-score-grp): new attempt of the game shown on the score page ──
// Capture phase + stopPropagation: the global link handler must not also navigate this link.
document.addEventListener('click', (e) => {
  const replayBtn = e.target.closest('#replay-btn');
  if (!replayBtn) return;
  e.preventDefault();
  e.stopPropagation();

  // The result on screen is the source of truth; fall back to the last started game
  let topic = null, tier = null;
  try {
    const data = JSON.parse(sessionStorage.getItem('lastGameResultView') || 'null');
    if (data?.topic) { topic = String(data.topic).toLowerCase(); tier = parseInt(data.tier, 10) || null; }
  } catch (err) {}
  if (!topic) topic = sessionStorage.getItem('activeTopic');
  if (!tier && topic === sessionStorage.getItem('activeTopic')) tier = parseInt(sessionStorage.getItem('activeTier'), 10) || null;
  // Fixed-tier games don't need a stored tier
  if (topic === 'gma') tier = 1;
  else if (topic && isSeasonTopic(topic)) tier = SEASON_TIER;

  if (!topic || !tier) {
    // Fallback: the game's own start page (e.g. /science-start), or the lobby if even the topic is unknown.
    // GMA goes to the lobby: gma-start needs gmaAuthorized and would bounce there anyway.
    const fallbackUrl = (topic && topic !== 'gma') ? `/${topic}-start` : '/';
    console.warn('Replay: no last game found, going to', fallbackUrl);
    window.triggerPageExit ? window.triggerPageExit(fallbackUrl) : (window.location.href = fallbackUrl);
    return;
  }
  window.launchGame(topic, tier);
}, true);

 function getGameContext() {
  const topic = sessionStorage.getItem('activeTopic');
  const tier = parseInt(sessionStorage.getItem('activeTier'), 10);
  return (topic && tier) ? { topic, level: tier } : null;
}

// SCROLL: GAME-START-BTN-WRAPPER visibility + arrow hide/show
document.addEventListener('DOMContentLoaded', () => {
  const targetWrappers = document.querySelectorAll('.game-start-btn-wrapper, .game-start-btn-gma');
  const arrowWrapper = document.querySelector('.arrow-anchor-wrapper');

  if (targetWrappers.length === 0) return;
  function showButton(wrapper) {
    if (wrapper) wrapper.classList.add('is-visible');
    if (arrowWrapper) arrowWrapper.classList.add('is-hidden');
  }
  function hideButton(wrapper) {
    if (wrapper) wrapper.classList.remove('is-visible');
    if (arrowWrapper) arrowWrapper.classList.remove('is-hidden');
  }

  // --- 1. INTERSECTION OBSERVER ---
  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        // Target the WRAPPER inside the intersecting row
        const wrapper = entry.target.querySelector('.game-start-btn-wrapper, .game-start-btn-gma');
        if (!wrapper) return;

        if (entry.isIntersecting) {
          showButton(wrapper);
        } else {
          if (!isAtBottom()) {
            hideButton(wrapper);
          }
        }
      });
    },
    {
      threshold: 0.1,
      rootMargin: "0px 0px -35% 0px"
    }
  );
  targetWrappers.forEach((wrapper) => {
    const parentRow = wrapper.closest('.row-gamestart, .row-2');
    if (parentRow) observer.observe(parentRow);
  });

  // --- 2. DYNAMIC BOTTOM SAFETY NET ---
  function isAtBottom() {
    return window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 5;
  }
  let lastScrollPos = 0;

  window.addEventListener('scroll', () => {
    const currentScrollPos = window.scrollY;
    const scrollingUp = currentScrollPos < lastScrollPos;

    if (isAtBottom() && !scrollingUp) {
      targetWrappers.forEach((wrapper) => showButton(wrapper));
    } else if (scrollingUp && !isAtBottom()) {
      targetWrappers.forEach((wrapper) => {
        const parentRow = wrapper.closest('.row-gamestart, .row-2');
        if (parentRow) {
          const rect = parentRow.getBoundingClientRect();
          const containerRect = { top: 0, bottom: window.innerHeight };
          
          if (rect.top > containerRect.bottom || rect.bottom < containerRect.top) {
            hideButton(wrapper);
          }
        }
      });
    }

    lastScrollPos = currentScrollPos;
  }, { passive: true });
});

// ───────────────────────── BANNER-RESPONSIVE ────────────────────────────────
  
  document.addEventListener("DOMContentLoaded", function() {
  const banner = document.querySelector('.banner-responsive');
  if(!banner) return;

  // 1. Variabler för skroll (Scrub)
  let lastScrollY = window.scrollY;
  let baseY = 0; // Skrollens position (0 till -80)
  const maxScrub = 90; // Max scrub percentage. How far the banner can move up (in % of its height) when scrolling down.
  
  // 2. Bottom stroke fade: .banner-stroke inside the banner (its color/size set in Webflow).
  //    Fades by opacity, so the Designer color is what shows.
  const stroke = banner.querySelector('.banner-stroke');
  const startAlpha = 1.0; // fully visible at scroll 0
  const endAlpha = 0.0;   // invisible at the banner's full move up
  let lastStrokeAlpha = -1;

  // Content fade (the banner's children), as share of the full move up (0 = resting, 1 = fully up)
  const contentFadeStart = 0.80; // starts fading here
  const contentFadeEnd = 0.96;   // fully invisible here
  let lastContentAlpha = 1;
  // Only these fade; everything else (e.g. .timer-wrapper) stays visible
  const contentFadeTargets = '.audio-toggle, .link-to-lobby';

  // 3. Variabler för Ambient Animation
  const ambientDelayMs = 1500;
  const cycleDurationMs = 3000;
  const ambientAmplitude = 7;
  const startTime = performance.now() + ambientDelayMs;

  // Lyssna på skroll-hjulet och räkna ut "Base Y"
  window.addEventListener('scroll', () => {
      let currentScrollY = window.scrollY;
      let scrollDelta = currentScrollY - lastScrollY;
      
      if (currentScrollY <= 0) {
          baseY = 0;
      } else {
          let scrubDistance = window.innerHeight * 0.11; // % of viewport height
          let percentPerPixel = maxScrub / scrubDistance; 
          baseY -= (scrollDelta * percentPerPixel);
          
          // Kläm fast skrollet mellan -maxScrub% och 0%
          if (baseY < -maxScrub) baseY = -maxScrub;
          if (baseY > 0) baseY = 0;
      }
      lastScrollY = currentScrollY;
  });

  // Själva "Motorn" som uppdaterar skärmen (Render Loop)
  function renderLoop(currentTime) {
      let ambientY = 0;
      if (currentTime > startTime) {
          let elapsed = currentTime - startTime;
          let cycleProgress = (elapsed % cycleDurationMs) / cycleDurationMs;
          let waveFactor = (1 - Math.cos(cycleProgress * Math.PI * 2)) / 2;
          ambientY = waveFactor * -ambientAmplitude; 
      }

      // 1. Beräkna Y-position
      let totalY = baseY + ambientY;
      banner.style.transform = `translateY(${totalY}%)`;
      // the float part in px, so FADE UNDER BANNER can ignore it (only follows the scroll part)
      banner.__ambientPx = (ambientY / 100) * banner.offsetHeight;

      // 2. Beräkna synkad Border Alpha utifrån skroll-progress (0 till 1)
      let progress = Math.abs(baseY) / maxScrub; // 0 i toppen, 1 vid full scrub
      let currentAlpha = startAlpha - (progress * (startAlpha - endAlpha));
      currentAlpha = Math.round(Math.min(1, Math.max(0, currentAlpha)) * 100) / 100;

      // Fade the stroke; written only when it changes
      if (stroke && currentAlpha !== lastStrokeAlpha) {
        lastStrokeAlpha = currentAlpha;
        stroke.style.opacity = currentAlpha;
      }

      // 3. Content fade: fully visible until contentFadeStart of the way up,
      //    then fades to 0 at contentFadeEnd. Written only when it changes.
      let contentAlpha = 1 - (progress - contentFadeStart) / (contentFadeEnd - contentFadeStart);
      contentAlpha = Math.round(Math.min(1, Math.max(0, contentAlpha)) * 100) / 100;
      if (contentAlpha !== lastContentAlpha) {
          lastContentAlpha = contentAlpha;
          for (const child of banner.querySelectorAll(contentFadeTargets)) {
              // 'important' so it beats CSS like .audio-toggle.audio-toggle.is-visible { opacity: 1 !important }.
              // At full alpha the property is removed, handing control back to Webflow/CSS.
              if (contentAlpha >= 1) child.style.removeProperty('opacity');
              else child.style.setProperty('opacity', contentAlpha, 'important');
              // invisible content must not catch clicks (logo link, buttons)
              if (contentAlpha <= 0) child.style.setProperty('pointer-events', 'none', 'important');
              else child.style.removeProperty('pointer-events');
          }
      }

      requestAnimationFrame(renderLoop);
  }
  // Starta motorn!
  requestAnimationFrame(renderLoop);
});

// 2 TIMER DISPLAY
var Webflow = window.Webflow || [];
Webflow.push(function() {
  if (!document.getElementById('timer-display')) return;

  let timerInterval = null;
  let clientStartTime = null;
  
  window.FinalTimeStr = "00:00"; 
  window.FinalTimeSecs = 0;      
  window.TimerRunning = false;

  // Time-limit games (game pages only): two rows "01:59" over a smaller "/2:00", see .has-limit in global-styles
  const isGamePagePath = /^\/(quiz-game|gma-game|(spring|summer|autumn|winter)-game)\/?$/.test(window.location.pathname);
  const timeLimitSecs = isGamePagePath ? (parseInt(sessionStorage.getItem('activeTimeLimit'), 10) || 0) : 0;
  const limitStr = timeLimitSecs > 0
    ? `${String(Math.floor(timeLimitSecs / 60)).padStart(2, '0')}:${String(timeLimitSecs % 60).padStart(2, '0')}`
    : '';
  const TIME_WARNING_SECS = 5;  // timer turns yellow this many seconds before the limit
  let lastTimerStr = "00:00";   // elapsed digits only (never the limit row)
  function renderTimer(el, str) {
    lastTimerStr = str;
    if (!el) return;
    if (limitStr) el.innerHTML = `<span class="timer-elapsed">${str}</span><span class="timer-limit">/${limitStr}</span>`;
    else el.innerText = str;
  }

  const displayElInit = document.getElementById('timer-display');
  if (displayElInit) displayElInit.classList.toggle('has-limit', !!limitStr);
  renderTimer(displayElInit, "00:00");

  // HELPER FUNCTION: Safely emit Webflow IX3 / IX2 custom events
  function emitWebflowEvent(eventName) {
    const wfIx = Webflow.require("ix3") || Webflow.require("ix2");
    if (wfIx) {
      wfIx.emit(eventName);
      console.log(`Webflow Event Emitted: ${eventName}`);
    } else {
      console.warn(`Webflow IX engine not ready for event: ${eventName}`);
    }
  }

  // THE MASTER GATEKEEPER: Wait for Firebase cards to load
  document.addEventListener('corePageReady', () => {
    if (!/^\/(quiz-game|gma-game|(spring|summer|autumn|winter)-game)\/?$/.test(window.location.pathname)) return;   // timer + 321-go only on game pages
    
    // 1. Fire "321-go"
    setTimeout(function() {
      if (window.FinalTimeSecs > 0 || window.FinalTimeStr !== "00:00") return;
      emitWebflowEvent("321-go");
    }, 1300); 

    // 2. Start stopwatch Lottie
    setTimeout(function() {
      if (window.FinalTimeSecs > 0 || window.FinalTimeStr !== "00:00") return;
      emitWebflowEvent("start-stopwatch");
    }, 2400); 

    // 3. Start running numbers
    setTimeout(function() {
      if (window.FinalTimeSecs > 0 || window.FinalTimeStr !== "00:00") return;
      window.TimerRunning = true;
      
      clientStartTime = Date.now();
      
      timerInterval = setInterval(function() {
        const elapsedMs = Date.now() - clientStartTime;
        const currentSeconds = Math.floor(elapsedMs / 1000);
        
        let minutes = Math.floor(currentSeconds / 60);
        let seconds = currentSeconds % 60;
        let minStr = String(minutes).padStart(2, '0');
        let secStr = String(seconds).padStart(2, '0');
        
        const displayEl = document.getElementById('timer-display');
        renderTimer(displayEl, minStr + ':' + secStr);

        if (minutes >= 99 && seconds >= 59) {
          const finishBtn = document.getElementById('finish-btn');
          if (finishBtn) finishBtn.click();
        }

        // Last 5s of a time-limit game: timer turns yellow (.time-warning in global-styles)
        if (timeLimitSecs > 0 && displayEl) {
          displayEl.classList.toggle('time-warning', timeLimitSecs - currentSeconds <= TIME_WARNING_SECS);
        }

        // TIME LIMIT (GAMES.timeLimit on the server, seconds): animation + sound, then auto-submit
        if (timeLimitSecs > 0 && currentSeconds >= timeLimitSecs && !window.timeUpAt && window.TimerRunning) {
          window.timeUpAt = Date.now();   // finish handler waits >= 2.1s from here before going to /score
          emitWebflowEvent("timeisup");
          if (typeof playSFX === 'function') playSFX('finish');
          const finishBtn = document.getElementById('finish-btn');
          if (finishBtn) finishBtn.click();   // same as the player pressing Finish
        }
      }, 250);
    }, 3400);

  });

  // 4. FINISH LISTENER
  function setupFinishListener() {
    const finishBtn = document.getElementById('finish-btn');
    
    if (finishBtn) {
      finishBtn.addEventListener('click', function() {
        clearInterval(timerInterval);
        window.TimerRunning = false; 
          // Lock all answers immediately, and remember it for back-navigation
        document.body.classList.add('game-finished');
        sessionStorage.setItem('gameFinished', 'true');

        if (clientStartTime) {
          const elapsedMs = Date.now() - clientStartTime;
          window.FinalTimeSecs = Math.max(elapsedMs / 1000, 1);
        }

        const lottieContainer = document.getElementById('stopwatch-lottie');
        if (lottieContainer) {
          const frozenSVG = lottieContainer.innerHTML;
          const frozenDiv = document.createElement('div');
          frozenDiv.className = lottieContainer.className;
          frozenDiv.innerHTML = frozenSVG;
          lottieContainer.parentNode.replaceChild(frozenDiv, lottieContainer);
        }

        window.FinalTimeStr = lastTimerStr;   // digits only, without the "/2:00" limit row

        console.log("Finished! Sluttid:", window.FinalTimeStr, "| Sekunder:", window.FinalTimeSecs);
      });
    } else {
      setTimeout(setupFinishListener, 200);
    }
  }
  setupFinishListener();
});

// 5 GAME ALTERNATIVE-ROW - Click animation
document.addEventListener("DOMContentLoaded", function() {
      // If the game was already finished (e.g. user came back with the browser's back button), keep answers locked
  if (sessionStorage.getItem('gameFinished') === 'true') {
    document.body.classList.add('game-finished');
  }

  const scrollDuration = 260; 
  const topOffsetPercent = window.innerWidth < 600 ? 0.16 : 0.20;
  const animationDelay = 310;  // Väntar tills keyframe-animationen är klar

  const alternativeRows = document.querySelectorAll('.alternative-row');

  // ── LOCK: no answers selectable for the first 2s after page load ──
  alternativeRows.forEach(row => {
    row.style.pointerEvents = 'none';
  });
  setTimeout(() => {
    alternativeRows.forEach(row => {
      row.style.pointerEvents = 'auto';
    });
  }, 2000);

  alternativeRows.forEach(row => {
    // VIKTIGT: Vi lyssnar på 'mousedown' precis som ditt SFX-script! 
    // Då sker båda exakt samtidigt.
row.addEventListener('pointerdown', function(e) {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  const currentQuestionWrapper = this.closest('.question-wrapper');
  if (!currentQuestionWrapper) return;

  const clickedCheckbox = this.querySelector('.checkbox');
  const wasAlreadyActive = clickedCheckbox && clickedCheckbox.classList.contains('is-active');

  // 1. Nollställ ALLA checkboxar
  const allCheckboxesInQuestion = currentQuestionWrapper.querySelectorAll('.checkbox');
  allCheckboxesInQuestion.forEach(cb => {
    cb.classList.remove('is-active');
  });

 if (clickedCheckbox) {
  if (wasAlreadyActive) {
    // Snap instantly to the "off" look (no transition), reflow, then re-enable the transition and animate back in — otherwise start and end values are identical and nothing visibly moves.
    clickedCheckbox.classList.add('no-transition');
    clickedCheckbox.classList.remove('is-active');
    void clickedCheckbox.offsetWidth;
    clickedCheckbox.classList.remove('no-transition');
    void clickedCheckbox.offsetWidth;
    clickedCheckbox.classList.add('is-active');
  } else {
    void clickedCheckbox.offsetWidth;
    clickedCheckbox.classList.add('is-active');
  }
}

  // 3. Skip the scroll-to-next logic entirely if this answer was already selected —
  //    just replay the graphic, no navigation.
  if (wasAlreadyActive) return;

  if (currentQuestionWrapper.scrollTimeout) {
    clearTimeout(currentQuestionWrapper.scrollTimeout);
  }
  const currentTableRow = this.closest('.question-card');
  if (!currentTableRow) return;

  // NEW: skip hidden/removed cards (display:none), so a discarded question can't become the target
  let nextTableRow = currentTableRow.nextElementSibling;
  while (nextTableRow && nextTableRow.getClientRects().length === 0) {
    nextTableRow = nextTableRow.nextElementSibling;
  }
  if (nextTableRow) {
    currentQuestionWrapper.scrollTimeout = setTimeout(() => {
      const start = window.scrollY;
      const end = nextTableRow.getBoundingClientRect().top + window.scrollY - (window.innerHeight * topOffsetPercent);
      // NEW: auto-advance only ever moves down; if the target is already above the line, do nothing
      if (end <= start) return;
      const distance = end - start;
      let startTime = null;

      function easeInOut(t) {
        return t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t;
      }
      function smoothScrollStep(timestamp) {
        if (!startTime) startTime = timestamp;
        const progress = Math.min((timestamp - startTime) / scrollDuration, 1);
        window.scrollTo(0, start + distance * easeInOut(progress));

        if (progress < 1) {
          requestAnimationFrame(smoothScrollStep);
        }
      }

      requestAnimationFrame(smoothScrollStep);
    }, animationDelay);
  }
});
});
});

/* // --- HINDRA CTRL + SCROLL ZOOM ---
window.addEventListener('wheel', function(e) {
  if (e.ctrlKey) { e.preventDefault(); }
}, { passive: true }); */



// ── KATEGORI / ÄMNES-SYSTEM FÖR MUSIK & FÄRGER ────────────────────────
const TOPICS = {
    lobby: { 
        url: 'https://cdn.prod.website-files.com/693d8d6b18be20357a9cf397/69b08a22396c27a611026d0c_The%20end%20of%20tyreen%20remix.mp3',
        volume: 0.6, 
        startTime: 18.75,
        fadeColor: '#000000'
    },  
    'quiz-game': {
        url: 'https://cdn.prod.website-files.com/693d8d6b18be20357a9cf397/6a9ca192f2ca5d16042302f8_SunoAI-chrome-lotus-run.mp3', 
        volume: 0.6,
        startTime: 0,
        fadeColor: '#000000'
    },
    spring: { 
        url: 'https://cdn.prod.website-files.com/693d8d6b18be20357a9cf397/6b244b6a320bc40dfd520168_winter-music.mp3',
        volume: 0.6, 
        startTime: 0,
        fadeColor: '#000000'
    },
    summer: { 
        url: 'https://cdn.prod.website-files.com/693d8d6b18be20357a9cf397/6b244b6a320bc40dfd520168_winter-music.mp3',
        volume: 0.6, 
        startTime: 0,
        fadeColor: '#000000'
    },
    autumn: { 
        url: 'https://cdn.prod.website-files.com/693d8d6b18be20357a9cf397/6b244b6a320bc40dfd520168_winter-music.mp3',
        volume: 0.6, 
        startTime: 0,
        fadeColor: '#000000'
    },            
    winter: { 
        url: 'https://cdn.prod.website-files.com/693d8d6b18be20357a9cf397/6b244b6a320bc40dfd520168_winter-music.mp3',
        volume: 0.6, 
        startTime: 0,
        fadeColor: '#ffffff'
    },
    science: {
        url: 'https://cdn.prod.website-files.com/693d8d6b18be20357a9cf397/6a9ca192f2ca5d16042302f8_SunoAI-chrome-lotus-run.mp3', 
        volume: 0.6,
        startTime: 0,
        fadeColor: '#000000'
    },
    cars: {
        url: '', 
        volume: 0.6,
        startTime: 0,
        fadeColor: '#000000'
    },
    history: { 
        url: 'https://cdn.prod.website-files.com/693d8d6b18be20357a9cf397/6a9ca192f2ca5d16042302f8_SunoAI-chrome-lotus-run.mp3', 
        volume: 0.6, 
        startTime: 0,
        fadeColor: '#000000'
    },
    gma: { 
        url: 'https://cdn.prod.website-files.com/693d8d6b18be20357a9cf397/6b244b6a320bc40dfd520168_winter-music.mp3',
        volume: 0.6, 
        startTime: 0,
        fadeColor: '#ffffff'
    },    
    uc: { 
        url: 'https://cdn.prod.website-files.com/693d8d6b18be20357a9cf397/69b08a22396c27a611026d0c_The%20end%20of%20tyreen%20remix.mp3',
        volume: 0.6, 
        startTime: 19.64,
        fadeColor: '#000000'
    },
    terms: { 
        url: 'https://cdn.prod.website-files.com/693d8d6b18be20357a9cf397/69b08a22396c27a611026d0c_The%20end%20of%20tyreen%20remix.mp3',
        volume: 0.0, 
        startTime: 19.64,
        fadeColor: '#000000'
    },
    privacy: { 
        url: 'https://cdn.prod.website-files.com/693d8d6b18be20357a9cf397/69b08a22396c27a611026d0c_The%20end%20of%20tyreen%20remix.mp3',
        volume: 0.0, 
        startTime: 19.64,
        fadeColor: '#000000'
    }
};
function getTopicFromUrl(url) {
    const lowerUrl = url.toLowerCase();
    if (lowerUrl.includes('quiz-game')) return 'quiz-game';
    if (lowerUrl.includes('science')) return 'science';
    if (lowerUrl.includes('spring')) return 'spring';
    if (lowerUrl.includes('summer')) return 'summer';
    if (lowerUrl.includes('autumn')) return 'autumn';
    if (lowerUrl.includes('winter')) return 'winter';
    if (lowerUrl.includes('gma')) return 'gma';
    if (lowerUrl.includes('cars')) return 'cars';
    if (lowerUrl.includes('history')) return 'history';
    if (lowerUrl.includes('uc')) return 'uc';
    if (lowerUrl.includes('terms')) return 'terms';  
    if (lowerUrl.includes('privacy')) return 'privacy';
    return 'lobby'; // If not in list, fallback to Lobby
}
const currentTopicId = getTopicFromUrl(window.location.pathname);
const currentSlug = window.location.pathname.split('/').filter(Boolean).pop() || 'lobby';
const currentConfig = TOPICS[currentTopicId];
const audioKey = currentTopicId + 'AudioTime';
// ── ONE AUDIO ENGINE (Web Audio) for music AND sfx ──
// iOS Safari ignores audio.volume, so music fades are done on a GainNode in the same AudioContext
// as the sfx. That works on every browser, iPhone included.
const AudioContext = window.AudioContext || window.webkitAudioContext;
// Vi låser sampleRate till 44100 Hz, vilket alla Bluetooth-lurar fixar utan att krascha
const sfxCtx = new AudioContext({
    latencyHint: 'interactive',
    sampleRate: 44100
});
// Initiera Audio. The <audio> element still streams and loops the file (no big download/decode),
// but its sound goes through musicGain instead of straight to the speakers.
const audio = new Audio();
audio.crossOrigin = 'anonymous';   // required for Web Audio; must be set BEFORE src (the CDN sends CORS, same as for the sfx)
audio.src = currentConfig.url || '';
audio.preload = 'auto';
window.bgMusic = audio;
audio.loop = true;
audio.volume = 1;                  // fixed: musicGain does all the volume work
const musicGain = sfxCtx.createGain();
musicGain.gain.value = 0;          // silent until a fade brings it up
sfxCtx.createMediaElementSource(audio).connect(musicGain);
musicGain.connect(sfxCtx.destination);
let isMuted = false;

// ── FADE LOGIK ────────────────────────────────────────────────────────
window.forceAudioUnmute = function() {
    if (isMuted) {
        const toggleBtn = getAudioToggles().find(t => t.offsetParent !== null) || getAudioToggles()[0];
        if (toggleBtn) toggleBtn.click(); 
    }
};
// THE ONE music fade. Every fade (in, out, tab return) goes through here, and a new fade
// cancels the running one, so two fades can never pull the volume in opposite directions.
// Curved, not linear: fade out drops fast and ends in a soft tail, so the last bit before
// silence is very quiet (no click). Fade in is the mirror image.
// Runs on musicGain inside the audio engine (sample-accurate, works on iPhone), not on audio.volume.
// FADE_MS: defined at the very top of this file (one number for every fade).
let musicFadeTimer = null;   // set while a fade runs (startMusic checks it)
function musicLevel() { return musicGain.gain.value; }
function fadeMusicTo(target, ms) {
    clearTimeout(musicFadeTimer);
    musicFadeTimer = null;
    target = Math.max(0, Math.min(1, target));
    const g = musicGain.gain;
    const now = sfxCtx.currentTime;
    const start = g.value;                 // where the gain is right now, even mid-fade
    g.cancelScheduledValues(now);
    g.setValueAtTime(start, now);
    if (!ms || ms <= 0 || start === target) { g.setValueAtTime(target, now); return; }
    const goingDown = target < start;
    const secs = ms / 1000, STEPS = 12;    // the curve, drawn as 12 short straight segments
    for (let i = 1; i <= STEPS; i++) {
        const p = i / STEPS;
        const curve = goingDown ? 1 - (1 - p) * (1 - p) : p * p;
        g.linearRampToValueAtTime(start + (target - start) * curve, now + secs * p);
    }
    musicFadeTimer = setTimeout(() => { musicFadeTimer = null; }, ms);
}
window.fadeMusicTo = fadeMusicTo;
// Fade to silence before a page change (default FADE_MS). The page must not unload before it
// reaches 0, or the sound is cut mid-wave: that's the "blip".
window.fadeOutMusic = function(ms = FADE_MS) {
    if (audio && !audio.paused && musicLevel() > 0) fadeMusicTo(0, ms);
};
function seekWhenReady(t) {
    if (audio.readyState >= 1) {
        audio.currentTime = t;
    } else {
        audio.addEventListener('loadedmetadata', () => { audio.currentTime = t; }, { once: true });
    }
}
// forceInstant: full volume at once. fadeMs: length of the fade in (default 1 s).
window.startMusic = function(forceInstant = false, fadeMs = FADE_MS) {
    if (!currentConfig.url) return;
    if (sfxCtx.state !== 'running') sfxCtx.resume().catch(() => {});   // the engine must run, or the music is silent
    if (!audio.paused) {
        // Playing but silent = left faded out (e.g. back button restored the page from cache): fade back up
        if (musicLevel() < 0.01 && !musicFadeTimer) fadeMusicTo(currentConfig.volume, forceInstant ? 0 : fadeMs);
        return;
    }
    if (!forceInstant) fadeMusicTo(0, 0);   // silent from the first sample, then fade up
    let playPromise = audio.play();

    if (playPromise !== undefined) {
        playPromise.then(() => {
            if (forceInstant) fadeMusicTo(currentConfig.volume, 0);
            else fadeMusicTo(currentConfig.volume, fadeMs);
                }).catch(() => {
            console.log("Autoplay blockerat. Väntar på interaktion.");
            if (window.musicRetryArmed) return;
            window.musicRetryArmed = true;
            const retry = (e) => {
                // Esc never counts as a user gesture, so ignore it
                if (e.type === 'keydown' && e.key === 'Escape') return;
                window.musicRetryArmed = false;
                ['pointerdown', 'keydown'].forEach(t => document.removeEventListener(t, retry, true));
                window.startMusic(forceInstant, fadeMs);
            };
            ['pointerdown', 'keydown'].forEach(t => document.addEventListener(t, retry, true));
        });   
      }
 }

const MUTE_KEY = 'audioMuted';
let muteTimer = null;
function applyMuteState(muted, save = true, sfxDelayMs = 0) {
    isMuted = muted;
    clearTimeout(muteTimer);          // cancel a pending delayed mute
    audio.muted = muted;              // music: immediate
    const setSfx = () => {
        if (window.sfxMaster) window.sfxMaster.gain.setTargetAtTime(muted ? 0 : 1, sfxCtx.currentTime, 0.01);
    };
    if (muted && sfxDelayMs > 0) muteTimer = setTimeout(setSfx, sfxDelayMs);
    else setSfx();
    if (save) { try { localStorage.setItem(MUTE_KEY, muted ? '1' : '0'); } catch (e) {} }
    getAudioToggles().forEach(t => t.classList.toggle('is-muted', muted));
}
// Every audio toggle on the page. A page can hold more than one banner (e.g. review: default + winter),
// each with its own toggle. Found by class: an ID would repeat, and getElementById only finds the first.
function getAudioToggles() {
    return Array.from(document.querySelectorAll('.audio-toggle'));
}

  // ── WEB AUDIO API: 0 MS FÖRDRÖJNING (RAM-BUFFER) ──
// sfxCtx (the one audio engine) is created in the music section above, so music and sfx share it.
  const sfxMaster = sfxCtx.createGain();
  sfxMaster.connect(sfxCtx.destination);
  window.sfxMaster = sfxMaster;
  sfxMaster.gain.value = isMuted ? 0 : 1;   // in case mute was applied before this line ran
  const sfxBuffers = {}; 	
// Mobiler (särskilt iOS) blockerar ljudmotorn tills användaren rör skärmen.
// Det här låser upp ljudmotorn vid allra första klicket/touchen.
(function() {
    const types = ['mousedown', 'touchstart', 'keydown'];
    function unlock(e) {
        if (e.type === 'keydown' && e.key === 'Escape') return; // Esc doesn't count as a gesture
        if (sfxCtx.state !== 'running') sfxCtx.resume();
        types.forEach(t => document.body.removeEventListener(t, unlock));
    }
    types.forEach(t => document.body.addEventListener(t, unlock));
})();
// Funktion för att i bakgrunden hämta och spara ljudet direkt i RAM-minnet
async function preloadBuffer(key, url) {
    try {
        const res = await fetch(url);
        const arrayBuffer = await res.arrayBuffer();
        sfxBuffers[key] = await sfxCtx.decodeAudioData(arrayBuffer);
    } catch (e) {
        console.log("Kunde inte buffra SFX:", key);
    }
}
// ── SFX KONFIGURATION ──
const SFX_CONFIG = {
    finish: 'https://cdn.prod.website-files.com/693d8d6b18be20357a9cf397/6a1a2dff7a1f0df596ecc446_bd746b87bc96d389d43e488276181697_finish-magic-1.ogg',
    select: 'https://cdn.prod.website-files.com/693d8d6b18be20357a9cf397/6a1a2dffba03ba59ac3cf57e_fbdab5a348821e99033e07ea1d05fe36_click-btn-select.ogg',
    back: 'https://cdn.prod.website-files.com/693d8d6b18be20357a9cf397/6a1a2dffc231e9d57618b399_5b327d85abc436094132122fc0bebd69_click-btn-back.ogg',
    qalt1: 'https://cdn.prod.website-files.com/693d8d6b18be20357a9cf397/6a9ddb46f90085c11e4abbe6_qalt-wave-001.ogg',
    qalt2: 'https://cdn.prod.website-files.com/693d8d6b18be20357a9cf397/6a9ddb466752a64faa2e9c8a_qalt-wave-002.ogg',
    qalt3: 'https://cdn.prod.website-files.com/693d8d6b18be20357a9cf397/6a9ddb468b1a0a8fdca1c45c_qalt-wave-003.ogg',
    qalt4: 'https://cdn.prod.website-files.com/693d8d6b18be20357a9cf397/6a9ddb45dc2eadae3b74007a_qalt-wave-004.ogg',
    qalt5: 'https://cdn.prod.website-files.com/693d8d6b18be20357a9cf397/6a9ddb458b1a0a8fdca1c43c_qalt-wave-005.ogg',
    deny: 'https://cdn.prod.website-files.com/693d8d6b18be20357a9cf397/6a1af8aa81c60eedf18e0c0f_a7982f0695a5917df328945f1a32c008_deny.ogg',
    scoreFlash: 'https://cdn.prod.website-files.com/693d8d6b18be20357a9cf397/6ac4f01d1b08cc98e6778d48_d40f31f1284edad04844d3286edf94ce_score-flash.ogg',
    finalScore: 'https://cdn.prod.website-files.com/693d8d6b18be20357a9cf397/6ac4e2072ebe3b1a3f994b43_b708d5dedbc863182a6f21715776a86f_final-score.ogg',
    levelUp: 'https://cdn.prod.website-files.com/693d8d6b18be20357a9cf397/6ac4e2072759160b75a1fbbf_level-up.ogg'

};
// ── SFX VOLYMER (per ljud) ──
const SFX_VOLUMES = {
    finish: 0.9,
    select: 0.5,
    back: 0.9,
    qalt1: 0.5,
    qalt2: 0.5,
    qalt3: 0.5,
    qalt4: 0.5,
    qalt5: 0.5,
    deny: 0.9,
    scoreFlash: 0.9,
    finalScore: 0.9,
    levelUp: 0.9
};
// ── QALT CYCLE CONFIG ──
let qaltIndex = 0; 
// Här sparar vi *namnet* på egenskapen (key) istället för url:en
const qaltKeys = ['qalt1', 'qalt2', 'qalt3', 'qalt4', 'qalt5'];
// Sätt igång buffringen för alla ljud i SFX_CONFIG omedelbart
Object.entries(SFX_CONFIG).forEach(([key, url]) => preloadBuffer(key, url));
// ── BLIXTSNABB UPPSPELNING ──
function playSFX(type, vol) {
    if (sfxCtx.state !== 'running') sfxCtx.resume();
    let bufferKey = type;
    // Snurra index för qalt-ljuden
    if (type === 'qalt') {
        bufferKey = qaltKeys[qaltIndex];
        qaltIndex = (qaltIndex + 1) % qaltKeys.length;
    }
    const finalVol = vol !== undefined ? vol : (SFX_VOLUMES[bufferKey] ?? 0.9);
    const buffer = sfxBuffers[bufferKey];
    if (buffer) {
        const source = sfxCtx.createBufferSource();
        const gainNode = sfxCtx.createGain();
        
        source.buffer = buffer;
        gainNode.gain.value = finalVol;
        
        source.connect(gainNode);
          gainNode.connect(sfxMaster);
        
        source.start(0); // 0 ms fördröjning
    } else {
        console.log("Ljudet buffras fortfarande i bakgrunden...");
    }
}

// ── 1. KEYBOARD CONTROLS (Enter, Space, Escape) ──
let lastActualKeyPressTime = 0;

window.addEventListener('keydown', (e) => {
    if (["Enter", "Escape", " "].includes(e.key)) {
        lastActualKeyPressTime = Date.now();
    }
    // Play 'back' sound instantly whenever ESC is pressed to close modals/inventory
/*     if (e.key === "Escape") {
        playSFX('back');
    }
 */
}, true);

function playButtonSoundHandler(e) {
    const btn = e.target.closest('[class*="play-sfx-"], .alternative-row, .profile-pic-option');
        if (btn) {
        let type;
        if (btn.classList.contains('profile-pic-option')) {
            type = 'back';
        } else if (btn.classList.contains('alternative-row')) {
            type = 'qalt';
        } else {
            const className = Array.from(btn.classList).find(c => c.startsWith('play-sfx-'));
            if (className) {
                type = className.split('-')[2];
            }
        }
        if (type) playSFX(type);
    }
}
// ── 2. POINTER DOWN: Triggers INSTANTLY for .alternative-row ──
document.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return; // Primary click/touch only

    const rowBtn = e.target.closest('.alternative-row');
    if (rowBtn) {
        playSFX('qalt');
    }
});
// ── 3. POINTER UP: Handles mouse/touch clicks for profile pics & buttons ──
document.addEventListener('pointerup', (e) => {
    if (e.button !== 0) return; // Primary click/touch only

    const btn = e.target.closest('[class*="play-sfx-"], .profile-pic-option');
    if (btn) {
        playButtonSoundHandler(e);
    }
});
// ── 4. CLICK: Handles Keyboard-triggered clicks (Enter / Space) & Script Clicks ──
document.addEventListener('click', (e) => {
   if (window.isSfxLocked) return;   // ← ny rad
    // Keyboard clicks (Enter/Space on focused elements) have detail === 0 or pointerType === ""
    const isKeyboardClick = e.detail === 0 || e.pointerType === "";
    if (isKeyboardClick) {
        playButtonSoundHandler(e);
        return;
    }
    // Handles programmatic script clicks triggered within 100ms of keypress
    if (!e.isTrusted && (Date.now() - lastActualKeyPressTime < 100)) {
        playButtonSoundHandler(e);
    }
});

// ── HUVUDFUNKTION FÖR LJUD-INITIALISERING ──────────────────────
function initAudio() {
    
    const fromTopic = sessionStorage.getItem('fromTopic');
    sessionStorage.removeItem('fromTopic');
    const savedTime = sessionStorage.getItem(audioKey);
    const isTopicPage = currentTopicId !== 'lobby';
    // Stenhård återställning av mute-variabeln och ikonen direkt vid laddning
        let storedMute = false;
    try { storedMute = localStorage.getItem(MUTE_KEY) === '1'; } catch (e) {}
    applyMuteState(storedMute, false);
    // FIXA HOVER & KLICK-ZONER DIREKT I JS FÖR ATT SLIPPA SLÖHET
    getAudioToggles().forEach(toggleBtn => {
     // Säkerställ att ALLA barn till knappen (ikoner/divar) har pointer-events none
        const children = toggleBtn.querySelectorAll('*');
        children.forEach(child => child.style.pointerEvents = 'none');
    });
    // TIDSHANTERING VID VANLIG PAGE LOAD (Från början)
    if (currentTopicId === 'lobby' || currentTopicId === 'uc') {
        // First load: start at this page's startTime from TOPICS (0 if missing)
        seekWhenReady(currentConfig.startTime || 0);
    } else {
        const isInternalNavigation = savedTime && (!fromTopic || fromTopic === currentTopicId);
        if (isInternalNavigation) {
            audio.currentTime = parseFloat(savedTime);
            // same song continues from here. It is started in revealArrival, together with the reveal.
        } else {
            audio.currentTime = currentConfig.startTime || 0;
        }
    }
    // Lobby intro button starts the music. (Topic pages start it on page show instead, see the pageshow handler.)
    if (!isTopicPage) {
        // Lobby intro button starts the music. Listened on WINDOW, not on one element: the button
        // component holds several buttons (hidden variants), so there can be more than one
        // .button.intro-lobby, and this catches a press on any of them.
        // click = keys and script clicks; pointerup = mouse/touch release (same moment as the select SFX).
        // startMusic ignores a second call while the music is already playing.
        const onIntroPress = (e) => {
            if (e.type === 'pointerup' && e.button !== 0) return;
            if (e.target.closest && e.target.closest('.button.intro-lobby')) window.startMusic(false);
        };
        window.addEventListener('click', onIntroPress, true);
        window.addEventListener('pointerup', onIntroPress, true);
    }

 // ── INTRO & VISIBILITETS-LOGIK ──
    getAudioToggles().forEach(toggleBtn => {
        const isLobby = currentTopicId === 'lobby';
        if (isLobby) {
            // Lobby: visible at once WITHOUT its own fade. The Webflow interaction
            // "menu items" (fade on the parent .menu-items) is the single source of
            // truth for when it appears, also after skip intro and keyboard start.
            toggleBtn.style.setProperty('transition', 'none', 'important'); // CSS transition is !important
            toggleBtn.classList.add('is-visible');
            void toggleBtn.offsetWidth;            // apply before restoring the transition
            toggleBtn.style.removeProperty('transition');
        } else {
            // En fördröjning på 50ms så att webbläsaren hinner starta opacity-transitionen på undersidor!
            setTimeout(() => {
                toggleBtn.classList.add('is-visible');
            }, 50);
        }
// DET ENDA KLICK-EVENTET FÖR AUDIO TOGGLE LOBBY -KNAPPEN
toggleBtn.addEventListener('click', (e) => {
    e.preventDefault();
    
    // 1. Om vi redan animerar, gör inget (förhindrar spam)
    if (toggleBtn.classList.contains('is-animating')) return;
  // 2. BYT BILD/STATUS DIREKT OCH SPELA RÄTT LJUD
          if (!isMuted) {
              if (typeof playSFX === 'function') playSFX('back'); // Spela "Av"-ljudet
              applyMuteState(true, true, 400); // Mute click
          } else {
              applyMuteState(false); // Höj volymen igen
              // window.startMusic(false); <-- Denna kan du kommentera bort/ta bort om den försöker starta om en låt som redan spelar!
              if (typeof playSFX === 'function') playSFX('select'); // Spela "På"-ljudet
          }
    // 3. Trigger Klick-stretch och Noise-animation
    toggleBtn.classList.add('is-clicked');
    toggleBtn.classList.add('is-animating');
    // 4. Städa upp animationerna efter 600ms (utan att röra statusen!)
    setTimeout(() => {
        toggleBtn.classList.remove('is-clicked');
        toggleBtn.classList.remove('is-animating');
    }, 600);  
	});
  });
}

// ────────────── NAVBAR ──────────────
document.addEventListener('DOMContentLoaded', function() {
  const myHamb = document.querySelector('.hamburger');
  const myMenu = document.querySelector('.burger-rows');
  const myClip = document.querySelector('.burger-rows-clip');
  const body = document.body; // 1. Skapa en referens till body
  
  if (!myHamb) return;

  const toggleAll = (open) => {
    const soundBtn = document.querySelector('.audio-toggle'); 
    const gamesClip = document.querySelector('.game-grid'); // gets is-skewed (the skewed mask) 
    
    if (open) {
      body.classList.add('menu-is-open'); // 2. Lägg till klassen när menyn öppnas
      myHamb.classList.add('is-active');
      if (myClip) myClip.classList.add('is-open');
      if (soundBtn) soundBtn.classList.add('is-hidden'); 
      if (gamesClip) gamesClip.classList.add('is-skewed'); 
      
      setTimeout(() => {
        if (myMenu) myMenu.classList.add('is-animating');
      }, 10);
    } else {
      body.classList.remove('menu-is-open'); // 3. Ta bort klassen när menyn stängs
      if (myMenu) myMenu.classList.remove('is-animating');
      myHamb.classList.remove('is-active');
      if (soundBtn) soundBtn.classList.remove('is-hidden'); 
      if (gamesClip) gamesClip.classList.remove('is-skewed'); 

      setTimeout(() => {
        if (!myHamb.classList.contains('is-active')) {
          if (myClip) myClip.classList.remove('is-open');
        }
      }, 400);
    }
  };

  // For other scripts (e.g. after logout): close the menu with its normal slide-up and fade
  window.closeNavMenu = () => { if (myHamb.classList.contains('is-active')) toggleAll(false); };

  myHamb.addEventListener('click', function(e) {
    e.preventDefault();
    e.stopPropagation();
    const isOpening = !myHamb.classList.contains('is-active');
    toggleAll(isOpening);
  });

  document.addEventListener('click', function(e) {
    const isOpen = myHamb.classList.contains('is-active');
    
    if (isOpen) {
      const clickedHamb = myHamb.contains(e.target);
      const clickedMenu = myMenu && myMenu.contains(e.target);

      // NYTT: Kolla om man klickade på Inventory eller ett spel i menyn
      const clickedInteractive = e.target.closest('#lobby-inventory-btn') || e.target.closest('.games-link-block');

      if (!clickedHamb && !clickedMenu) {
        e.preventDefault();
        e.stopImmediatePropagation();
        toggleAll(false);
      } 
      // NYTT: Stäng menyn omedelbart, men låt klicket gå vidare till Gatekeepern!
      else if (clickedInteractive) {
        toggleAll(false);
      }
    }
  }, true); 
});


// SKIP INTRO LOBBY
(function() {
  if (currentSlug !== 'lobby') return; // this whole thing is Lobby-only behavior
  console.log('[wake]', { discarded: document.wasDiscarded, nav: performance.getEntriesByType('navigation')[0]?.type });
  function hideIntro() {
    const el = document.querySelector('.intro-overlay-grp');
    if (el) el.style.display = 'none';
  }
    //NEW HELPER TO PREVENT INVISIBLE PAGE AFTER LONG SLEEP
    function waitFor(cond, timeoutMs = 8000, every = 100) {
    return new Promise(resolve => {
      const t0 = Date.now();
      (function check() {
        if (cond()) return resolve(true);
        if (Date.now() - t0 > timeoutMs) return resolve(false);
        setTimeout(check, every);
      })();
    });
  }
function isLobbyRevealed() {
  const g = document.querySelector('.game-grid');
  return !g || parseFloat(getComputedStyle(g).opacity) > 0.5;
}
function fireSkip() {
  const trigger = document.querySelector('.button.intro-lobby');
  if (trigger) {
    window.isSfxLocked = true;      // sätt precis innan
    trigger.click();
    window.isSfxLocked = false;     // släpp direkt efteråt (synkront, så click-lyssnaren hinner se true)
  }
  if (window.gsap) gsap.globalTimeline.seek(9999, false);
}
function forceReveal() {
  if (window.gsap) gsap.set('.game-grid', { opacity: 1, clearProps: 'transform' });
}
function lobbySkipFinished() {
  window.lobbySkipDone = true;
  document.dispatchEvent(new CustomEvent('lobbySkipDone'));
}
  function runSkip(isFromBack = false) {
    sessionStorage.removeItem('skipIntro');
    hideIntro();
    let fadeScreen = null;
    if (!isFromBack) {
      // OR ADD LOG HERE?
      const savedColor = sessionStorage.getItem('exitColor');
      const themeColor = document.body.getAttribute('data-theme') === 'light' ? '#ffffff' : '#000000';
      const bgColor = savedColor || themeColor;
      fadeScreen = document.createElement('div');
      fadeScreen.style.cssText = `position:fixed;inset:0;z-index:1000005;background:${bgColor};transition:opacity ${FADE_MS}ms ease;opacity:1;pointer-events:none;`;
      document.body.appendChild(fadeScreen);
    }
    waitFor(() => document.readyState === 'complete' && window.gsap).then(() => {
      setTimeout(function() {
        if (window.startMusic) {
          window.startMusic();
        }
        fireSkip();
        // watchdog: retry if the reveal didn't happen, then force it
        let tries = 0;
        const wd = setInterval(() => {
          if (isLobbyRevealed()) { clearInterval(wd); lobbySkipFinished(); return; }
          if (++tries > 5) { clearInterval(wd); forceReveal(); return; }
          fireSkip();
        }, 700);
        if (fadeScreen) {
          requestAnimationFrame(() => {
            fadeScreen.style.opacity = '0';
          });
          setTimeout(() => { fadeScreen.remove(); }, FADE_MS + 50);
        }
      }, 300);
    });
  }

  function showBackOverlay() {
    hideIntro();
    if (document.getElementById('back-overlay')) return;
    const themeColor = document.body.getAttribute('data-theme') === 'light' ? '#ffffff' : '#000000';
    const textColor = document.body.getAttribute('data-theme') === 'light' ? '#000000' : '#ffffff';
    const overlay = document.createElement('div');
    overlay.id = 'back-overlay';
    overlay.style.cssText = `position:fixed;inset:0;z-index:1000000;background:${themeColor};display:flex;align-items:center;justify-content:center;cursor:pointer;transition:opacity ${FADE_MS}ms ease;opacity:1;`;
    overlay.innerHTML = `<style>@keyframes softBlink {0%,100%{opacity:0;}50%{opacity:1;}}</style>
      <span style="font-size:1rem;color:${textColor};text-transform:uppercase;letter-spacing:0.08em;animation:softBlink 1.5s ease-in-out infinite;">Click to continue</span>`;
    
    const closeOverlay = function(e) {
      if (e) {
        e.preventDefault();
        e.stopPropagation(); 
      }
      if (document.activeElement && document.activeElement !== document.body) {
        document.activeElement.blur();
      }
      window.removeEventListener('keydown', blockAndClose, true);
        overlay.style.opacity = '0';
        setTimeout(function() {
        overlay.remove();
        runSkip(true);
      }, FADE_MS);
    };
    const blockAndClose = function(e) {
      e.preventDefault();
      e.stopPropagation();
      overlay.click(); 
    };
    window.addEventListener('keydown', blockAndClose, { capture: true, once: true });
    overlay.onclick = closeOverlay;
    document.body.appendChild(overlay);
  }
      const navTypeAtLoad = performance.getEntriesByType('navigation')[0]?.type;
    if (sessionStorage.getItem('skipIntro') === 'true') {
    hideIntro();
    if (navTypeAtLoad !== 'back_forward') {   // Back gets the click-to-continue overlay, which runs the skip
      if (document.readyState === 'complete') { runSkip(false); } 
      else { window.addEventListener('load', function() { runSkip(false); }); }
    }
  }

  window.addEventListener('pageshow', function(event) {
    const navEntry = performance.getEntriesByType('navigation')[0];
    const isBack = (navEntry && navEntry.type === 'back_forward') || event.persisted;
    // Chrome froze/discarded the idle tab and reloaded it on return. That reload also reads as
    // "back_forward", but the player never pressed Back: skip straight to the lobby, no click overlay.
    // (Music may stay off until the first click: browsers need a click before playing sound.)
    if (isBack && document.wasDiscarded && !event.persisted) {
      sessionStorage.removeItem('skipIntro');
      hideIntro();
      runSkip(false);
      return;
    }
    if (isBack) {
      sessionStorage.removeItem('skipIntro');
      showBackOverlay();
    }
  });
})();
  
// ── SFX GRACE PERIOD VID SIDLADDNING & BACKNING ──
window.addEventListener('pageshow', () => {
    window.isSfxLocked = true; // Lås ljudet direkt
    // Släpp låset efter 1 sekund (Då har skip-intro och alla overlay-spökklick kört klart)
    setTimeout(() => {
        window.isSfxLocked = false;
    }, 1000); 
});
  
window.addEventListener('DOMContentLoaded', initAudio);
// Skottsäker bfcache-fix för BACK/FORWARD-knapparna!
// ──────── BACK BUTTON: Skip intro on return to lobby ────────────────────
window.addEventListener('pageshow', (event) => {
    // Läs sparat mute-läge (translated: read the saved mute state) so icon and sound match after back/forward
    let storedMute = false;
    try { storedMute = localStorage.getItem(MUTE_KEY) === '1'; } catch (e) {}
    applyMuteState(storedMute, false);
    
    // Only handle intro skip on lobby
    const isLobby = currentTopicId === 'lobby';
    const navEntry = performance.getEntriesByType("navigation")[0];
    const isBack = (navEntry && navEntry.type === "back_forward") || event.persisted;
    
    if (isLobby && isBack && sessionStorage.getItem('skipIntro') === 'true') {
        // Intro overlay is already hidden by the skipIntro flag
        sessionStorage.removeItem('skipIntro'); // Clear it so it doesn't re-fire
        return; // Skip audio timing logic below
    }
    
    // Lobby (and uc) song: where to start playing. startTime is set per page in TOPICS.
    // Coming back from inside the site starts 8s further in, so it doesn't replay the same bit.
    if (currentTopicId === 'lobby' || currentTopicId === 'uc') {
        const baseStart = currentConfig.startTime || 0;

        // Extra skip only when returning from inside the site, never on a fresh visit
        const isInternalReturn =
            event.persisted ||
            navEntry?.type === "back_forward" ||
            (navEntry?.type === "navigate" && sessionStorage.getItem('navFrom'));

        if (isInternalReturn) {
            seekWhenReady(baseStart + 8);
        } else {
            seekWhenReady(baseStart);
        }
    }
    // Starta musiken direkt om vi backat eller hoppat via länk
    const introOverlay = document.querySelector('.intro-overlay-grp');
    const isIntroActive = introOverlay && introOverlay.style.display !== 'none';
    
    // Topic pages: a normal arrival starts the music in revealArrival, TOGETHER with the reveal.
    // Only a back-button restore from cache (which skips that) starts it here.
    if (currentTopicId === 'lobby' ? !isIntroActive : event.persisted) {
        window.startMusic(false);   // fade in: the page faded the music out when it was left
    }
});

window.addEventListener('storage', (e) => {
    if (e.key === MUTE_KEY) applyMuteState(e.newValue === '1', false);
});

// Spara tid när man lämnar en undersida
window.addEventListener('beforeunload', () => {
    if (!audio.paused && currentTopicId !== 'lobby' && currentTopicId !== 'uc') {
        sessionStorage.setItem(audioKey, audio.currentTime);
    }
});
  
// ── MASTER SWITCH (AUTO PAUSE/PLAY VID TAB-BYTE) ──────────────────────
document.addEventListener("visibilitychange", function() {
  if (document.hidden) {
    if (!audio.paused && !isMuted) {
      audio.dataset.wasPlaying = "true";
      audio.pause();
    }
    document.querySelectorAll('video').forEach(v => v.pause());
  } else {
    if (audio.dataset.wasPlaying === "true" && !isMuted) {
      fadeMusicTo(0, 0);
      // iOS suspends/interrupts the audio engine in the background: wake it before playing
      if (sfxCtx.state !== 'running') sfxCtx.resume().catch(() => {});
      audio.play().catch(() => {});
      fadeMusicTo(currentConfig.volume, FADE_MS);
      audio.dataset.wasPlaying = "false";
    }
    document.querySelectorAll('video').forEach(v => {
      // decoder/network may have died while the tab was in the background
      if (v.error || v.readyState === 0 || v.networkState === HTMLMediaElement.NETWORK_NO_SOURCE) {
        v.load();
      }
      if (v.hasAttribute('autoplay')) v.play().catch(err => console.warn('video resume failed:', err));
    });
  }
});

// ── POWER SAVE (VIDEO) ──────────────────────────────────────
const powerSaveVideos = () => {
  const observer = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      const video = entry.target;
      if (entry.isIntersecting) { video.play().catch(() => {}); } 
      else { video.pause(); }
    });
  }, { threshold: 0.1 }); 
  document.querySelectorAll('video').forEach(v => observer.observe(v));
};
if (document.readyState === 'complete') { powerSaveVideos(); } 
else { window.addEventListener('load', powerSaveVideos); }

// Pauses videos covered by an open fullscreen overlay, resumes them as soon as it closes
const overlaySelectors = ['.about-overlay', '.inventory-overlay'];
const OVERLAY_OPEN_OPACITY = 0.7;   // below this, the overlay no longer counts as covering the page
const isShown = (el) => {
  const s = window.getComputedStyle(el);
  return s.display !== 'none' && s.visibility !== 'hidden' && parseFloat(s.opacity) > OVERLAY_OPEN_OPACITY;
};

const syncVideos = () => {
    if (document.hidden) return;   // don't resume videos while the tab is in the background
  // all matching overlays, not just the first one
const openOverlays = [...document.querySelectorAll(overlaySelectors.join(','))]
  .filter(o => isShown(o) && [...o.querySelectorAll('video')].some(v => v.offsetWidth > 0 && v.offsetHeight > 0));

  document.querySelectorAll('video').forEach(v => {
    const style = window.getComputedStyle(v);
    const coveredByOverlay = openOverlays.length > 0 && !openOverlays.some(o => o.contains(v));
    const isHidden = (v.offsetWidth === 0 && v.offsetHeight === 0) || style.opacity === '0' || style.visibility === 'hidden' || coveredByOverlay;
    if (v.error) { v.load(); }
    if (isHidden && !v.paused) { v.pause(); }
    else if (!isHidden && v.paused && v.hasAttribute('autoplay')) { v.play().catch(() => {}); }
  });
};

// After a click or change, re-check every 50ms for 1.5s so we catch the moment the fade crosses the threshold
let burstUntil = 0, burstTimer = null;
const queueSync = () => {
  burstUntil = Math.max(burstUntil, performance.now() + 1500);
  if (burstTimer) return;
  const tick = () => {
    syncVideos();
    burstTimer = performance.now() < burstUntil ? setTimeout(tick, 50) : null;
  };
  tick();
};
document.addEventListener('click', queueSync, true);
['transitionend', 'animationend'].forEach(t => document.addEventListener(t, (e) => {
  if (e.target instanceof Element && e.target.closest(overlaySelectors.join(','))) queueSync();
}, true));
const overlayWatcher = new MutationObserver(queueSync);
document.querySelectorAll(overlaySelectors.join(',')).forEach(o => {
  overlayWatcher.observe(o, { attributes: true, attributeFilter: ['class', 'style'] });
});
setInterval(syncVideos, 1000);   // fallback only


// This covers a tab that stayed alive but was hidden for a long time
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); return; }
  if (hiddenAt && Date.now() - hiddenAt > 30 * 60 * 1000 && !isGamePage && !isReviewPage) {
    // lobby: come back skipped, not to the welcome intro (only works if the skip flag is read on load)
    if (typeof currentSlug !== 'undefined' && currentSlug === 'lobby') sessionStorage.setItem('skipIntro', 'true');
    location.reload();   // a fresh load beats a half-asleep page
  }
});

// ────────────────── PAGE TRANSITIONS: black fade + music fade + loading Lottie + page exit + link clicks ──────────
// Everything here is timed by FADE_MS (top of this file). The music fade itself (fadeMusicTo) lives
// in the music section, next to the audio element.
 // LOTTIE PLAYER NEEDED FOR TRANSITION LOADING SCREEN
  // ── LADDA LOTTIE-SPELAREN ─────────────────────────────────────────────
if (!document.querySelector('script[src*="lottie-player"]')) {
    const script = document.createElement('script');
    script.src = "https://unpkg.com/@lottiefiles/lottie-player@latest/dist/lottie-player.js";
    document.head.appendChild(script);
}
// 1. SETTINGS
// All timing comes from FADE_MS (see the music section). The loading Lottie is only for REAL
// waits: it appears once the screen has been fully black for one more FADE_MS and the next page
// still isn't ready. A quick page change never shows it.
const LOTTIE_DELAY_MS = FADE_MS;   // counted from when the screen is fully black
const LOTTIE_SRC = 'https://cdn.prod.website-files.com/693d8d6b18be20357a9cf397/6a159263c0394fc57a0ee84a_962792dc67ce51e5c4c257e12e5f7b7f_loading-game-2.json';
const revealDuration = `${FADE_MS}ms`;
const isGamePage = /^\/(quiz-game|gma-game|(spring|summer|autumn|winter)-game)\/?$/.test(window.location.pathname);
const isReviewPage = /^\/score-review\/?$/.test(window.location.pathname);
const waitsForData = isGamePage || isReviewPage;   // pages that fire 'questionsLoaded' themselves
let lottieDelayTimeout = null;
let cleanupTimeout = null;
let isExiting = false;

// 2. ONE TIMER ACROSS PAGES (start time lives in sessionStorage)
function startLottieTimer() {
  clearTimeout(lottieDelayTimeout);
  let start = parseInt(sessionStorage.getItem('transitionStart'), 10);
  if (!start || Date.now() - start > 15000) {   // missing or stale
    start = Date.now();
    sessionStorage.setItem('transitionStart', start);
  }
  const remaining = Math.max(LOTTIE_DELAY_MS - (Date.now() - start), 0);
  lottieDelayTimeout = setTimeout(() => window.injectLottiePlayer(remaining === 0), remaining);
}

window.injectLottiePlayer = function(instant = false) {
  const overlay = document.getElementById('global-transition-overlay');
  if (!overlay || overlay.querySelector('lottie-player')) return;
  // The previous page may already have shown the Lottie (start button waiting for the backend).
  // Then continue from where it was instead of restarting from frame 0.
  const shownAt = parseInt(sessionStorage.getItem('lottieShownAt'), 10);
  const offsetMs = (shownAt && Date.now() - shownAt < 20000) ? Date.now() - shownAt : 0;
  if (!offsetMs) sessionStorage.setItem('lottieShownAt', Date.now());
  if (offsetMs) instant = true;   // already visible on the previous page, so no fade-in blink
/*   console.log('[lottie] injected', { page: location.pathname, instant, offsetMs, t: Math.round(performance.now()) }); */
  const wrap = document.createElement('div');
  wrap.className = 'lottie-wrapper-inner';
  wrap.style.cssText = `display:flex;justify-content:center;align-items:center;height:100svh;width:100vw;opacity:${instant ? 1 : 0};transition:opacity ${FADE_MS}ms ease;`;
  // white (or near-white) overlay: flip the Lottie so it stays visible
  const bg = (getComputedStyle(overlay).backgroundColor.match(/[\d.]+/g) || [0, 0, 0]).map(Number);
  const brightness = 0.299 * bg[0] + 0.587 * bg[1] + 0.114 * bg[2];   // standard perceived brightness, 0-255
  if (brightness > 245) wrap.style.filter = 'invert(1)';

  wrap.innerHTML = `
    <style>
      .transition-lottie { width: 8rem; height: 8rem; }
      @media (max-width: 991px) { .transition-lottie { width: 7rem; height: 7rem; } }
    </style>
    <lottie-player class="transition-lottie" src="${LOTTIE_SRC}"
      background="transparent" speed="1" ${offsetMs ? '' : 'autoplay'}></lottie-player>`;
  overlay.appendChild(wrap);
  const player = wrap.querySelector('lottie-player');
  if (offsetMs) {
    player.addEventListener('ready', () => {
      const anim = player.getLottie && player.getLottie();
      if (anim) anim.goToAndPlay(offsetMs, false);   // continue; past the end it stays on the last frame
    });
  }

  if (!instant) requestAnimationFrame(() => requestAnimationFrame(() => { wrap.style.opacity = '1'; }));
};
// 3. THE ONE FADE PAIR (sound + picture together, both FADE_MS long)
//   showGameLoadingOverlay = PAGE OUT: screen fades to black and the music fades to silence
//   hideGameLoadingOverlay = PAGE IN:  screen is revealed and playing music fades back up
// (Music that hasn't started yet is started by its own page logic at the same moment as the reveal.)
window.showGameLoadingOverlay = function(enableLottieDelay = true) {
  const speed = `${FADE_MS}ms`;
  if (window.fadeOutMusic) window.fadeOutMusic();
  fetch(LOTTIE_SRC).catch(() => {});
  const overlay = document.getElementById('global-transition-overlay');
  if (!overlay) return;

  clearTimeout(cleanupTimeout);   // <-- kills the race from point 2

  const currentTheme = document.body.getAttribute('data-theme');
  overlay.style.background = currentTheme === 'light' ? '#ffffff' : '#000000';
  overlay.style.pointerEvents = 'all';
  overlay.style.cursor = 'default';

  if (overlay.style.display === 'none') {
    overlay.style.opacity = '0';
    overlay.style.display = 'block';
    void overlay.offsetWidth;
  }
  overlay.style.transition = `opacity ${speed} ease`;
  overlay.style.opacity = '1';

    if (!sessionStorage.getItem('transitionStart')) {
    // count from when the screen is fully covered, not from the click
    sessionStorage.setItem('transitionStart', Date.now() + FADE_MS);
  }
  clearTimeout(lottieDelayTimeout);
  if (enableLottieDelay) startLottieTimer();
};

window.hideGameLoadingOverlay = function() {
  const overlay = document.getElementById('global-transition-overlay');
  if (!overlay) return;

  clearTimeout(lottieDelayTimeout);
  lottieDelayTimeout = null;
  sessionStorage.removeItem('transitionStart');
  sessionStorage.removeItem('lottieShownAt');
  // music that is still playing (faded out, e.g. a failed start) comes back up with the picture
  if (typeof audio !== 'undefined' && !audio.paused && window.fadeMusicTo) window.fadeMusicTo(currentConfig.volume, FADE_MS);
  overlay.style.transition = `opacity ${revealDuration} ease`;
  overlay.style.opacity = '0';
  overlay.style.pointerEvents = 'none';
  overlay.style.cursor = 'auto';

  clearTimeout(cleanupTimeout);
  cleanupTimeout = setTimeout(() => {
    if (overlay.style.opacity !== '0') return;  // a new transition has started, leave it alone
    overlay.style.display = 'none';
    overlay.innerHTML = '';
  }, FADE_MS + 50);
};

// ── PAGE EXIT (every navigation goes through here) ─────────────────────────────
// isFinishBtn: lets the next page be /score (score pages refuse visitors without it).
window.triggerPageExit = function(url, isFinishBtn = false) {
    if (isExiting) return;
    isExiting = true;
    if (typeof currentSlug !== 'undefined') sessionStorage.setItem('navFrom', currentSlug);
    
    if (isFinishBtn || /^\/score\/?$/.test(url)) {
    sessionStorage.setItem('scoreAuthorized', 'true');
    }
    // The shared /scorecard link is an entry page for new visitors: they get the lobby intro
    if (typeof currentSlug === 'undefined' || currentSlug !== 'scorecard') sessionStorage.setItem('skipIntro', 'true');

    if (typeof getTopicFromUrl === 'function' && typeof currentTopicId !== 'undefined') {
        const targetTopicId = getTopicFromUrl(url);
        const changingTopic = currentTopicId !== targetTopicId;

        if (changingTopic) {
            sessionStorage.setItem('fromTopic', currentTopicId);
        } else {
            sessionStorage.removeItem('fromTopic');
        }
    }

    // PAGE OUT: black screen + music to silence, together (FADE_MS). Navigate only when both are
    // done + 80 ms margin, so the unload never cuts audible sound (the "blip").
    // If the screen was already black (start button waited for the server), only the margin is left.
    window.showGameLoadingOverlay(true);
    const coveredAt = parseInt(sessionStorage.getItem('transitionStart'), 10) || (Date.now() + FADE_MS);
    setTimeout(() => {
        clearTimeout(lottieDelayTimeout);   // never start a Lottie on a page that is already leaving
        window.location.href = url;
    }, Math.max(80, coveredAt + 80 - Date.now()));
};

// ────────────── OVERLAY CLOSE BUTTON (the snake button's Close-overlay variant: .link-to-lobby.close) ──────
// One shared button for every overlay. It needs no Webflow trigger of its own: it presses the .exit-cross of
// the overlay it sits in, so only THAT overlay's own close interaction runs (no other overlay re-closes).
// Its link is ignored (no page change), whatever the Link property says. Esc clicks this button too.
window.addEventListener('click', (e) => {
  const btn = e.target.closest && e.target.closest('.link-to-lobby.close');
  if (!btn) return;
  e.preventDefault(); // no navigation; the click still reaches the button (sound, press animation)
  const overlay = btn.closest('.about-overlay, .rules-overlay, .leaderboard-overlay');
  const cross = overlay && [...overlay.querySelectorAll('.exit-cross')].find(x => !btn.contains(x));
  if (cross) cross.click();
  else console.warn('overlay close: no .exit-cross found in', overlay || 'any overlay');
}, true);

// ────────────── CLICK HANDLER FOR LINKS ──────────────────────────────────────────
document.addEventListener('click', function(e) {
    const link = e.target.closest('a');
    if (!link || link.target === '_blank' || e.metaKey || e.ctrlKey) return;
    const href = link.getAttribute('href');
    if (!href || href === '#' || href.startsWith('#') || link.classList.contains('is-password-gma') || link.closest('.i-closer-game, .button.i-lobby-back, .games-link-block, .link-to-lobby.close, .burger-links.logout, .burger-links.login')) return;
    e.preventDefault();

    // Check if the user is clicking the finish button / navigating to the score page
    const isHeadingToScore = /\/score(?:[?#]|$)/.test(href) || link.classList.contains('finish-btn'); // /score only, not /scorecard

    // Short pause before the fade, so the click sound and press animation are seen and heard.
    // Tied to FADE_MS (200 ms at 500). The boss level gets a longer, dramatic pause (1000 ms at 500).
    const clickPauseMs = link.id === 'boss-level-game-1' ? FADE_MS * 2 : Math.round(FADE_MS * 0.4);
    setTimeout(() => window.triggerPageExit(href, isHeadingToScore), clickPauseMs);
});

// ── TRANSITION OVERLAY INITIALIZATION ON PAGE LOAD ─────────────────────────────────
const overlay = document.createElement('div');
overlay.id = 'global-transition-overlay';

overlay.style.cssText = `position:fixed;inset:0;z-index:999999;pointer-events:none;transition:opacity ${revealDuration} ease;opacity:1;display:block;`;

const savedColor = sessionStorage.getItem('exitColor');
const bodyTheme  = document.body.getAttribute('data-theme');
const initColor  = savedColor || (bodyTheme === 'light' ? '#ffffff' : '#000000');

overlay.style.background = initColor;
document.body.appendChild(overlay);

// If we arrived via a transition (or this is a game page), continue the SAME timer
if (waitsForData || sessionStorage.getItem('transitionStart')) startLottieTimer();

let pageShown = false;
let questionsReady = !waitsForData;
let arrivalRevealed = false;
function revealArrival(fromBfcache) {
  if (arrivalRevealed) return;
  arrivalRevealed = true;
  window.hideGameLoadingOverlay();

  if (!fromBfcache) {
    document.dispatchEvent(new CustomEvent('corePageReady'));
    if (typeof currentTopicId !== 'undefined') {
      const isTopicPage = currentTopicId !== 'lobby';
      if (isTopicPage && typeof audio !== 'undefined' && audio.paused) window.startMusic(false);
    }
  }
}
function tryReveal(fromBfcache) { if (pageShown && questionsReady) revealArrival(fromBfcache); }

// Listen from the start, NOT inside pageshow, so the event can't be missed
document.addEventListener('questionsLoaded', () => { questionsReady = true; tryReveal(); }, { once: true });
setTimeout(() => { questionsReady = true; tryReveal(); }, isReviewPage ? 10000 : 2500); // fallback, measured from script start

window.addEventListener('pageshow', (e) => {
  sessionStorage.removeItem('exitColor');
  isExiting = false;
  pageShown = true;
  if (e.persisted) {    // back button / bfcache: nothing reloads
    arrivalRevealed = false;
    questionsReady = true;
    tryReveal(true);
  } else {
    tryReveal();
  }
});

// ── KEYBOARD START FOR THE LOBBY INTRO (ENTER / SPACE) ─────────────────────────
// The only key path into the intro: Enter and Space both click .button.intro-lobby, exactly like a
// mouse click (that click starts the Webflow interaction and, via initAudio, the music).
// On WINDOW in capture phase, so it runs before the general Enter/Esc button handler.
let triggered = false;
window.addEventListener("keydown", function(e) {
  if (triggered) return;
  if (getVisibleCreateProfileModal()) return;
  
  // NEW: Block if any modal is open (create-profile, login, etc)
  const blockingModals = [
    '.login-modal-wrapper',
    '.create-profile',
    '.change-username'
  ];
  
  for (let selector of blockingModals) {
    const modal = document.querySelector(selector);
    if (modal && window.getComputedStyle(modal).display !== 'none') {
      return; // Exit early - don't trigger intro
    }
  }
  
  if (document.getElementById('back-overlay')) return; 
  
  if (e.key === "Enter" || e.key === " ") {
    const welcomeTarget = document.querySelector(".button.intro-lobby");
    if (!welcomeTarget) return;
    // Only while the intro is still showing, and never while typing in a field
    const intro = document.querySelector('.intro-overlay-grp');
    if (!intro || window.getComputedStyle(intro).display === 'none') return;
    if (window.lobbySkipDone) return;
    if (e.target.closest('input, textarea, [contenteditable="true"]')) return;
    
    if (e.repeat) return;
    triggered = true;
    e.preventDefault();            // Space would otherwise scroll the page
    e.stopImmediatePropagation();  // nothing else handles this key press
    welcomeTarget.click();
  }
}, true);

// ───────── FOCUS OVERLAYS ON LOBBY ─────────
(function() {
  const isOverlayOpen = {}; // Spårning för att undvika "dubbelkörning"

  function fakeClick() {
    const x = window.innerWidth / 2;
    const y = window.innerHeight / 2;
    const el = document.elementFromPoint(x, y);
    const skipReasonEl = el ? el.closest('.i-closer-game, .button.i-lobby-back, .profile-pic-option, .pp-grid-wrapper, .dropdown-gamelevel, .w-dropdown') : null;
    if (!el) return;

    // Skip if it lands on the avatar picker or the inventory's close triggers
    if (skipReasonEl) {
      return;
    }
    window.__syntheticClickRunning = true;

    ['mousedown', 'mouseup', 'click'].forEach(type => {
      const evt = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y });
      evt._synthetic = true;
      try {
        el.dispatchEvent(evt);
      } catch (err) {
        console.warn('fakeClick: dispatch error', err);
      }
    });
    setTimeout(() => {
      window.__syntheticClickRunning = false;
    }, 80);
  }

  // Lista över dina overlays
  // (Not the inventory: it's a side panel that is always displayed; it resets its own scroll on open.)
  const targets = ['.rules-overlay', '.leaderboard-overlay', '.about-overlay'];
    targets.forEach(selector => {
    document.querySelectorAll(selector).forEach(overlay => {
      new MutationObserver(() => {
        const style = window.getComputedStyle(overlay);
        const isVisible = style.display !== 'none' && style.visibility !== 'hidden' && parseFloat(style.opacity) > 0;

        // Om den är synlig OCH vi inte redan har kört koden för denna öppning:
        if (isVisible && !isOverlayOpen[selector]) {
          isOverlayOpen[selector] = true; // Lås

          // 1. Nollställ skroll på själva overlay-fönstret (fixar rules, about, leaderboard)
          overlay.scrollTop = 0;
            // 1b. Reset the inner scroller (About scrolls in .about-wrapper, not in the overlay)
          const innerScroller = overlay.querySelector('.about-wrapper');
          if (innerScroller) {
            innerScroller.scrollTop = 0;
          }


          // 3. Fokus-klick (behåller ditt fungerande fokus)
          if (document.body.dataset.page === 'lobby') {
            setTimeout(fakeClick, 150);
          }       

        } else if (!isVisible) {
          isOverlayOpen[selector] = false; // Lås upp när den stängs
        }
      }).observe(overlay, { attributes: true, attributeFilter: ['style', 'class'] });
    });
  });
})();

// ------- DISABLE SCROLL RESTORATION (START AT TOP) ------------
if ('scrollRestoration' in history) { 
  history.scrollRestoration = 'manual'; 
}

/* // Auto scroll to top
if ('scrollRestoration' in history) { history.scrollRestoration = 'manual'; }
window.addEventListener('load', function() {
  window.scrollTo(0, 0);
}); */

// ────────────────── ABOUT OVERLAY ──────────────────
function initAboutSpinner() {
  const overlay = document.querySelector('.about-overlay');
  if (!overlay) return;

  const spinner = overlay.querySelector('.spinner-1');
  const focus = overlay.querySelector('.focus');
  const lottieModule = window.Webflow?.require?.('lottie');
  let spinnerAnimation = null;
  let focusAnimation = null;

  const wiggle = [0, 0.2, 0.01, 0.25, 0.6, 0.85, 0.5, 0.95, 0.67, 1, 0.9, 0.4, 0.65, 0.3, 0.1, 0.34, 0.08, 0, 0.24, 0.1, 0.47, 0.2, 0.55, 0.28, 0.1, 0.03, 0.41, 0.78, 0.98, 0.3, 0.62, 0.37, 0.26, 0];
  let overlayOpen = false;
  let spinnerDelayTimer = null;
  let spinnerPlaybackTimer = null;
  let wiggleTimer = null;
  let clickReplayTimer = null;
  let clickReplayTarget = null;
  let clickReplayStyles = null;
  let focusDelayTimer = null;
  let focusFirstOpen = true;
  let focusHoldTimer = null;

  // CHANGED: opacity now counts, so an invisible (opacity 0) overlay is "closed"
  const isVisible = () => {
    const style = window.getComputedStyle(overlay);
    return style.display !== 'none' &&
      style.visibility !== 'hidden' &&
      parseFloat(style.opacity) > 0;
  };

  function findAnim(el) {
    const registered = lottieModule?.lottie?.getRegisteredAnimations?.() || [];
    return el ? (registered.find(a => a.wrapper === el) || null) : null;
  }

  function refreshAnimations() {
    spinnerAnimation = findAnim(spinner) || spinnerAnimation;
    focusAnimation = findAnim(focus) || focusAnimation;
  }

  function clearSpinnerTimers() {
    clearTimeout(spinnerDelayTimer);
    clearTimeout(spinnerPlaybackTimer);
    cancelAnimationFrame(wiggleTimer);
    spinnerDelayTimer = null;
    spinnerPlaybackTimer = null;
    wiggleTimer = null;
  }

  function restoreClickReplayTarget() {
    if (!clickReplayTarget || !clickReplayStyles) return;
    if (clickReplayStyles.transition) {
      clickReplayTarget.style.setProperty('transition', clickReplayStyles.transition, clickReplayStyles.transitionPriority);
    } else {
      clickReplayTarget.style.removeProperty('transition');
    }
    if (clickReplayStyles.opacity) {
      clickReplayTarget.style.setProperty('opacity', clickReplayStyles.opacity, clickReplayStyles.opacityPriority);
    } else {
      clickReplayTarget.style.removeProperty('opacity');
    }
    clickReplayTarget = null;
    clickReplayStyles = null;
  }

  function clearClickReplay() {
    clearTimeout(clickReplayTimer);
    clickReplayTimer = null;
    restoreClickReplayTarget();
  }

  function replaySpinnerAfterFade(target) {
    if (!overlayOpen) return;
    if (clickReplayTarget === target) {
      if (!clickReplayTimer) playFull(1);
      return;
    }
    if (clickReplayTimer) return;
    clickReplayTarget = target;
    clickReplayStyles = {
      opacity: target.style.getPropertyValue('opacity'),
      opacityPriority: target.style.getPropertyPriority('opacity'),
      transition: target.style.getPropertyValue('transition'),
      transitionPriority: target.style.getPropertyPriority('transition'),
      visibleOpacity: window.getComputedStyle(target).opacity
    };
    target.style.setProperty('transition', 'opacity 300ms ease-out');
    void target.offsetWidth;
    target.style.setProperty('opacity', '0');
    clickReplayTimer = setTimeout(() => {
      clickReplayTimer = null;
      if (!overlayOpen || !isVisible()) {
        restoreClickReplayTarget();
        return;
      }
      target.style.setProperty('transition', 'none');
      target.style.setProperty('opacity', clickReplayStyles.visibleOpacity);
      void target.offsetWidth;
      restoreClickReplayTarget();
      playFull(1);
    }, 300);
  }

  function getPlaybackDuration(animation) {
    const seconds = animation.getDuration?.(false);
    if (Number.isFinite(seconds) && seconds > 0) return seconds * 1000;
    const frameRate = animation.frameRate;
    return frameRate > 0 ? (animation.totalFrames / frameRate) * 1000 : 1000;
  }

  function holdFocus() {
    if (!focus) return;
    refreshAnimations();
    if (focusAnimation) {
      focusAnimation.pause();
      focusAnimation.goToAndStop(0, true);
    }
  }

  function playFocus(attempt = 0) {
    if (!overlayOpen || !isVisible()) return;
    refreshAnimations();
    if (focusAnimation) {
      focusAnimation.loop = true;
      focusAnimation.goToAndPlay(0, true);
      return;
    }
    if (attempt < 30) {
      focusDelayTimer = setTimeout(() => playFocus(attempt + 1), 100);
    } else {
      console.warn('About overlay: .focus Lottie did not initialize.');
    }
  }

  function startWiggle() {
    refreshAnimations();
    if (!spinnerAnimation || !isVisible()) return;

    wiggleIndex = 0;
    const startFrame = Math.round(spinnerAnimation.totalFrames * 0.49);
    const endFrame = Math.round(spinnerAnimation.totalFrames * 0.62);
    const setFrame = (progress) => {
      spinnerAnimation.goToAndStop(startFrame + (endFrame - startFrame) * progress, true);
    };

    const wiggleDuration = 2000;
    const segmentDuration = wiggleDuration / (wiggle.length - 1);
    const cycleStart = performance.now();
    const animateWiggle = (timestamp) => {
      if (!isVisible()) {
        closeOverlay();
        return;
      }
      const position = ((timestamp - cycleStart) % wiggleDuration) / segmentDuration;
      const index = Math.min(Math.floor(position), wiggle.length - 2);
      const progress = position - index;
      const value = wiggle[index] + (wiggle[index + 1] - wiggle[index]) * progress;
      setFrame(value);
      wiggleTimer = requestAnimationFrame(animateWiggle);
    };

    setFrame(wiggle[0]);
    wiggleTimer = requestAnimationFrame(animateWiggle);
  }

  function playFull(count, attempt = 0) {
    if (!overlayOpen || !isVisible()) return;
    clearSpinnerTimers();
    refreshAnimations();
    if (!spinnerAnimation) {
      if (attempt < 30) {
        spinnerPlaybackTimer = setTimeout(() => playFull(count, attempt + 1), 100);
      } else {
        console.warn('About overlay: .spinner-1 Lottie did not initialize.');
      }
      return;
    }

    let remaining = count;
    const playOnce = () => {
      if (!isVisible()) {
        closeOverlay();
        return;
      }

      spinnerAnimation.loop = false;
      spinnerAnimation.setDirection(1);
      spinnerAnimation.setSpeed(1);
      spinnerAnimation.stop();
      spinnerAnimation.play();
      spinnerPlaybackTimer = setTimeout(() => {
        remaining -= 1;
        if (remaining > 0) {
          playOnce();
        } else {
          spinnerPlaybackTimer = setTimeout(startWiggle, 300);
        }
      }, getPlaybackDuration(spinnerAnimation) + 50);
    };
    playOnce();
  }

  function openOverlay() {
    overlayOpen = true;
    console.log('overlay open detected, firstOpen:', focusFirstOpen); // DEBUG: remove later
    clearSpinnerTimers();
    clearTimeout(focusDelayTimer);
    refreshAnimations();
    if (spinner) spinnerDelayTimer = setTimeout(() => playFull(2), 160);
    if (spinnerAnimation) {
      spinnerAnimation.pause();
      spinnerAnimation.stop();
    }
    if (focus) {
      holdFocus();
      clearInterval(focusHoldTimer);
      focusHoldTimer = setInterval(holdFocus, 50);
      focusDelayTimer = setTimeout(() => {
        clearInterval(focusHoldTimer);
        playFocus();
      }, focusFirstOpen ? 2000 : 0);
      focusFirstOpen = false;
    }
  }

  function closeOverlay() {
    if (!overlayOpen) return;
    overlayOpen = false;
    focusFirstOpen = true; // reset so the delay applies again on the next open
    clearSpinnerTimers();
    clearClickReplay();
    clearTimeout(focusDelayTimer);
    clearInterval(focusHoldTimer);
    focusDelayTimer = null;
    if (spinnerAnimation) {
      spinnerAnimation.pause();
      spinnerAnimation.stop();
    }
    if (focusAnimation) {
      focusAnimation.pause();
      focusAnimation.stop();
    }
  }

  function syncVisibility() {
    const visible = isVisible();
    if (visible && !overlayOpen) openOverlay();
    else if (!visible && overlayOpen) closeOverlay();
  }

  new MutationObserver(syncVisibility).observe(overlay, {
    attributes: true,
    attributeFilter: ['class', 'style']
  });
  overlay.addEventListener('transitionend', (event) => {
    if (event.target === overlay && event.propertyName === 'opacity') syncVisibility();
  });
  const visibilityPoll = setInterval(syncVisibility, 100);
  window.addEventListener('pagehide', () => clearInterval(visibilityPoll), { once: true });
  document.addEventListener('pointerup', (event) => {
    if (event.button !== 0 || !event.isPrimary) return;
    const target = event.target instanceof Element ? event.target.closest('.spinner-clip.play-sfx-select') : null;
    if (target && overlayOpen) replaySpinnerAfterFade(target);
  }, true);
  document.addEventListener('click', (event) => {
    if (event.detail !== 0) return;
    const target = event.target instanceof Element ? event.target.closest('.spinner-clip.play-sfx-select') : null;
    if (target && overlayOpen) replaySpinnerAfterFade(target);
  }, true);
  syncVisibility();
}
window.Webflow = window.Webflow || [];
window.Webflow.push(initAboutSpinner);

// Play noise on Submit click
function initVanillaSubmitNoise() {
  const submitButton = document.getElementById('submit-btn-vanilla');
  const noise = document.querySelector('.input-field-noise-2');
  if (!submitButton || !noise) return;

  submitButton.addEventListener('click', () => {
    const lottieModule = window.Webflow?.require?.('lottie');
    const animation = lottieModule?.lottie
      ?.getRegisteredAnimations?.()
      .find(a => a.wrapper === noise);

    if (!animation) {
      console.warn('Submit noise: animation not found at click time.');
      return;
    }
    animation.goToAndPlay(0, true);
  });
}
window.Webflow.push(initVanillaSubmitNoise);

/* ────── ABOUT contact flip ────── */
document.addEventListener('DOMContentLoaded', () => {
  const contactEl = document.querySelector('.contact-wrapper');
  if (!contactEl) return;

  // The element that actually scrolls (fires the scroll events): the nearest .overlay-scroll above
  // the contact form (the overlay root, or .about-wrapper if the class moves there).
  const scrollContainer = contactEl.closest('.overlay-scroll') || null;

  // Stable anchor: the parent row is never rotated, so its position
  // does not change while the flip animation plays
  const anchor = contactEl.parentElement;

  const TRIGGER = 0.58;  // trigger line, xx% from the top of the container
  const DEAD_ZONE = 60;  // px of extra scroll needed before it flips back

  let ticking = false;

  function update() {
    ticking = false;
    const rootTop = scrollContainer ? scrollContainer.getBoundingClientRect().top : 0;
    const rootHeight = scrollContainer ? scrollContainer.clientHeight : window.innerHeight;
    const line = rootTop + rootHeight * TRIGGER;
    const anchorTop = anchor.getBoundingClientRect().top;
    const isFlipped = contactEl.classList.contains('is-flipped');

    if (!isFlipped && anchorTop < line) {
      contactEl.classList.add('is-flipped');
    } else if (isFlipped && anchorTop > line + DEAD_ZONE) {
      contactEl.classList.remove('is-flipped'); // plays back in reverse
    }
  }

  function onScroll() {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(update);
  }

  (scrollContainer || window).addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll);
  update();
});

// ── FADE UNDER BANNER: content fades out where it scrolls under the header/banner ──
// Pairs: [content that fades, banner it fades under]. The CSS mask on the content is one
// screen tall; --mask-y keeps it pinned to the screen while the page scrolls, and
// --fade-top follows the banner's bottom edge, so the fade moves away when the banner does.
// Add a page by putting the content class on its scrolling wrapper (or a new pair here + in the CSS).
document.addEventListener('DOMContentLoaded', () => {
  const PAIRS = [
    ['.game-grid', '.lobby-header'],         // lobby
    ['.game-wrapper', '.banner-responsive'], // start pages and others
    ['.questions-column', '.banner-responsive'], // game pages, review page
  ];
  const items = PAIRS
    .map(([contentSel, bannerSel]) => ({
      el: document.querySelector(contentSel),
      banner: document.querySelector(bannerSel),
      lastY: null,
      lastTop: null,
    }))
    .filter((it) => it.el);
  if (!items.length) return;

  // Measured EVERY frame (not only on scroll): intros and the banner's own movement change
  // positions without any scroll, and a stale mask hides content.
  // Writes only when a value changed, so an idle page costs ~nothing. rAF pauses in hidden tabs.
  function updateMasks() {
    for (const it of items) {
      const y = Math.round(-it.el.getBoundingClientRect().top);
      // .banner-responsive also floats gently up and down; that part (__ambientPx, set by the
      // banner code) is subtracted so the fade only follows the scroll movement and doesn't
      // repaint the content every frame.
      const top = it.banner
        ? Math.round(Math.max(0, it.banner.getBoundingClientRect().bottom - (it.banner.__ambientPx || 0)))
        : 0;
      if (y !== it.lastY) { it.el.style.setProperty('--mask-y', `${y}px`); it.lastY = y; }
      if (top !== it.lastTop) { it.el.style.setProperty('--fade-top', `${top}px`); it.lastTop = top; }
    }
    requestAnimationFrame(updateMasks);
  }
  updateMasks();
});

// ── OVERLAY SCROLL LOCK: one scrollbar at a time ──
// While any .overlay-scroll is visible, the page behind stops scrolling (html.overlay-is-open),
// so only the overlay's own scrollbar shows. The CSS keeps the page scrollbar's space reserved,
// so nothing jumps sideways. Only locks when the page actually scrolls; otherwise
// the reserved space would show up as a new empty strip.
document.addEventListener('DOMContentLoaded', () => {
  const overlays = [...document.querySelectorAll('.overlay-scroll')];
  if (!overlays.length) return;
  const root = document.documentElement;
  const isShown = (el) => {
    if (!el.getClientRects().length) return false; // display:none on it or a parent
    const s = getComputedStyle(el);
    // Inline opacity first = where a CSS transition is HEADING (inventory fades with a CSS
    // transition, whose computed opacity is still ~0 on the first frame and then never mutates again)
    const op = el.style.opacity !== '' ? parseFloat(el.style.opacity) : parseFloat(s.opacity);
    if (s.visibility === 'hidden' || op <= 0.05) return false;
    // Must actually be ON SCREEN and catch clicks: take the part of it that is inside the window and
    // hit-test the middle of THAT part. A full-screen overlay is tested at the screen center; a side
    // panel (game inventory) at its own middle. Slid off-screen, too small, or pointer-events none
    // (the closed game inventory is always display:flex) = not open, so it never locks the page.
    const r = el.getBoundingClientRect();
    const x0 = Math.max(r.left, 0), x1 = Math.min(r.right, innerWidth);
    const y0 = Math.max(r.top, 0), y1 = Math.min(r.bottom, innerHeight);
    if (x1 - x0 < 40 || y1 - y0 < 40) return false;
    const hits = document.elementsFromPoint((x0 + x1) / 2, (y0 + y1) / 2);
    return hits.some(h => el.contains(h));
  };
  let queued = false;
  function check() {
    queued = false;
    const open = overlays.some(isShown);
    if (open === root.classList.contains('overlay-is-open')) return;
    if (open && root.scrollHeight <= root.clientHeight) return; // page doesn't scroll: nothing to lock
    root.classList.toggle('overlay-is-open', open);
  }

  const queue = () => { if (!queued) { queued = true; requestAnimationFrame(check); } };
  // Webflow IX opens/closes overlays by writing style/class on the overlay, its parent, OR inside it:
  // on game pages the inventory overlay stays displayed and only .inventory-slider slides, so the
  // children are watched too (subtree). check() runs at most once per frame, so this stays cheap.
  const mo = new MutationObserver(queue);
  overlays.forEach(el => {
    mo.observe(el, { attributes: true, attributeFilter: ['style', 'class'], subtree: true });
    if (el.parentElement) mo.observe(el.parentElement, { attributes: true, attributeFilter: ['style', 'class'] });
    el.addEventListener('transitionend', queue); // backup: re-check when a CSS fade finishes
  });
  check();
});

// ─────────────────── GLOBAL CLICK DELAY prevents double-clicking and spamming buttons  ────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  let locked = false;
  document.addEventListener('click', (e) => {
    if (e.target.closest('a, input, textarea, select, .i-closer-game, .button.i-lobby-back, .profile-pic-option, .pp-grid-wrapper, .dropdown-gamelevel')) return;
    if (!e.isTrusted) return; // clicks made by code (el.click(), fakeClick) are deliberate: never blocked, never lock
    if (locked) { e.stopPropagation(); e.preventDefault(); return; }
    locked = true;
    setTimeout(() => { locked = false; }, 250);
  }, true);
});

// ── GLOBALT STOPP FÖR STANDARD TAB-FOKUS ────────────────────────────
window.addEventListener('keydown', function(e) {
    if (e.key !== 'Tab') return;
    const profileModal = getVisibleCreateProfileModal();
    if (profileModal && profileModal.contains(e.target)) return;
          
    if (e.target.closest('.form-block-contact, .email-auth-modal')) {
            return; // innuti, gör inget, låt Tab bete sig normalt
        }
        e.preventDefault(); // utanför formuläret: blockera Tab helt
     
}, true); // 'true' gör att den fångar tangenten direkt innan något annat händer

// ══════════════════════════════════════════════════════════════════════
// GENERISKT HOVER- & PRESS-SCALE-SYSTEM
// Ersätter individuella Webflow IX2 hover/click-scale-interactions.
// Lägg bara till/ta bort klassnamn i listorna nedan - ingen ny IX2 behövs
// för nya element, bara lägg till klassen i rätt lista här.
// ══════════════════════════════════════════════════════════════════════
 
// Klasser som ska skalas upp vid hover (stor effekt)
const HOVER_SCALE_CLASSES = [
    'burger-links',
    'button',
    'button-link',
    'button.i-lobby-back',
    'cancel-merge-btn',
    /* 'cp-exit', */
    'cp-submit-btn',
    'current-profile-pic',
    'eam-cancel-btn',
    'eam-submit-btn',
    'email-auth-toggle-link',
    'exit-cross',
    'exit-cross-inv',
    'fat-cat-logo',
    'find-me-btn',
    'finish-btn',
    'game-level-option',
    'game-start-btn',
    'game-start-btn-gma',
    'gamelevel-btn',
    'games-link-block',
    'inv-btn-wrapper',
    'link-score',
    'link-to-lobby',
    'merge-google-btn',
    'player-info.username',
    'profile-pic-option',
    'scorecard-text.link',
    'share-copy-btn',
    'share-download',
    'share-icon',
    'share-native',
    'share-score-btn',
    'spinner-clip',
    'submit-button',
    'text-link'
];

// ---- Small hover scale ---
const HOVER_SCALE_CLASSES_SM = [
    'login-modal-btn',
    /* 'welcome-text-container' */
    
];
// Click on the intro button (.button.intro-lobby) moves the welcome box up (Y) and clears hover
/* document.addEventListener('DOMContentLoaded', () => {
    const btn = document.querySelector('.button.intro-lobby');
    if (!btn) return;
    btn.addEventListener('click', () => {
        document.querySelectorAll('.welcome-text-container').forEach(el => {
            el.classList.add('is-clicked');
            el.classList.remove('is-hovered'); // Tar bort eventuell kvarliggande hover-skalning direkt
        });
    });
}); */

// Klasser som ska ändra scale vid press (pointerdown -> pointerup)
const PRESS_SCALE_CLASSES = [
    'burger-links',
    'button',
    'button-link',
    'button.i-lobby-back',
    'cancel-merge-btn',
    /* 'cp-exit', */
    'cp-submit-btn',
    'current-profile-pic',
    'eam-cancel-btn',
    'eam-submit-btn',
    'exit-cross',
    'exit-cross-inv',
    'fat-cat-logo',
    'find-me-btn',
    'finish-btn',
    'game-level-option',
    'game-start-btn',
    'game-start-btn-gma',
    'gamelevel-btn',
    'games-link-block',
    'inv-btn-wrapper',
    'link-score',
    'link-to-lobby',
    'login-modal-btn',
    'merge-google-btn',
    'profile-pic-option',
    /* 'q-logo', */
    'scorecard-text.link',
    'share-copy-btn',
    'share-download', 
    'share-icon',     
    'share-native',
    'share-score-btn',
    'spinner-clip',
    'submit-button',
    'text-link'
];

const supportsRealHover = window.matchMedia('(hover: hover) and (pointer: fine)').matches;

// scaleClass = 'js-hover-scale' (1.15) eller 'js-hover-scale-sm' (1.08)
function bindHoverScale(el, scaleClass) {
    el.classList.add(scaleClass);

    el.addEventListener('mouseenter', () => {
        clearTimeout(el._leaveT);
        if (!el.classList.contains('is-click-blocked')) {
            el.classList.add('is-hovered');
        }
    });

    el.addEventListener('mouseleave', () => {
        clearTimeout(el._leaveT);
        el._leaveT = setTimeout(() => {
            el.classList.remove('is-hovered');
            el.classList.remove('is-click-blocked');
        }, 60);
    });
}
window.bindHoverScale = bindHoverScale;

// scaleClass = 'js-hover-scale' (1.15) eller 'js-hover-scale-sm' (1.08)
function initHoverScale(classList, scaleClass) {
    classList.forEach(cls => {
        document.querySelectorAll('.' + cls).forEach(el => bindHoverScale(el, scaleClass));
    });
}

// Hur länge (minst) press-effekten ska synas, även vid ett blixtsnabbt klick
const MIN_PRESS_VISIBLE_MS = 140;
function bindPressScale(el) {
          el.classList.add('js-press-scale');
          let pressStartTime = 0;
          let releaseTimeoutId = null;
          el.addEventListener('pointerdown', (e) => {
              // Om ett tidigare, väntande release inte hunnit köra - avbryt det, ny press har börjat
              if (releaseTimeoutId) {
                  clearTimeout(releaseTimeoutId);
                  releaseTimeoutId = null;
              }
              pressStartTime = performance.now();
              if (e.pointerType === 'mouse') {
                  el.classList.add('is-pressed-down'); // Mus -> skala NER
              } else {
                  el.classList.add('is-pressed-up');   // Touch/penna -> skala UPP
              }
          });
          // Den faktiska återställningen - körs antingen direkt eller efter fördröjning
          const CLICK_BLOCK_DURATION_MS = 350; // safety auto-clear window

          const doRelease = () => {
          el.classList.remove('is-pressed-down');
          el.classList.remove('is-pressed-up');
          el.classList.remove('is-hovered');
          el.classList.add('is-click-blocked');
          releaseTimeoutId = null;

          // NEW: guarantee this clears itself even if mouseleave never fires
          if (el._clickBlockTimeout) clearTimeout(el._clickBlockTimeout);
              el._clickBlockTimeout = setTimeout(() => {
              el.classList.remove('is-click-blocked');
            }, CLICK_BLOCK_DURATION_MS);
          };
          const release = () => {
              const elapsed = performance.now() - pressStartTime;
              const remaining = MIN_PRESS_VISIBLE_MS - elapsed;
              if (remaining > 0) {
                  // Trycket var kortare än minimitiden - vänta ut resten innan vi återställer
                  releaseTimeoutId = setTimeout(doRelease, remaining);
              } else {
                  // Trycket varade redan längre än minimitiden - återställ direkt
                  doRelease();
              }
          };
            el.addEventListener('pointerup', release);
            el.addEventListener('pointercancel', release);
            el.addEventListener('pointerleave', () => {
        if (el.classList.contains('is-pressed-down') || el.classList.contains('is-pressed-up')) release();
      });
}
window.bindPressScale = bindPressScale;

function initPressScale(classList) {
  classList.forEach(cls => {
    document.querySelectorAll('.' + cls).forEach(bindPressScale);
  });
}
document.addEventListener('DOMContentLoaded', () => {
    if (supportsRealHover) {
        initHoverScale(HOVER_SCALE_CLASSES, 'js-hover-scale');
        initHoverScale(HOVER_SCALE_CLASSES_SM, 'js-hover-scale-sm');
    }
    initPressScale(PRESS_SCALE_CLASSES);
});

// ══════════════════════════════════════════════════════════════════════
// SCROLL-PULSE SYSTEM (FÖR CUSTOM <LOTTIE-PLAYER>)
// ══════════════════════════════════════════════════════════════════════
const SCROLL_PULSE_DELAY_MS = 700;
const pulsePendingTimeouts = new Map();
function startSnake(wrapperEl) {
    const snake = wrapperEl.querySelector('lottie-player.return-snake');
    if (!snake) return;
    
    // Använd Lottie-spelarens inbyggda metoder
    if (typeof snake.seek === 'function') snake.seek(0);
    if (typeof snake.play === 'function') snake.play();
}
function stopSnake(wrapperEl) {
    const snake = wrapperEl.querySelector('lottie-player.return-snake');
    if (!snake) return;
    
    // Stoppa och backa snabbt till början
    if (typeof snake.stop === 'function') snake.stop();
    if (typeof snake.seek === 'function') snake.seek(0);
}
function resetPulse(wrapperEl) {
    if (pulsePendingTimeouts.has(wrapperEl)) {
        clearTimeout(pulsePendingTimeouts.get(wrapperEl));
        pulsePendingTimeouts.delete(wrapperEl);
    }
    wrapperEl.querySelectorAll('.button, .button-link').forEach(btn => btn.classList.remove('is-pulsing'));
    stopSnake(wrapperEl);
}
function startPulse(wrapperEl) {
    if (pulsePendingTimeouts.has(wrapperEl)) return;
    const timeoutId = setTimeout(() => {
        pulsePendingTimeouts.delete(wrapperEl);
        wrapperEl.querySelectorAll('.button, .button-link').forEach(btn => btn.classList.add('is-pulsing'));
        startSnake(wrapperEl);
    }, SCROLL_PULSE_DELAY_MS);
    pulsePendingTimeouts.set(wrapperEl, timeoutId);
}
function initScrollPulse() {
    const wrappers = document.querySelectorAll('.button-wrapper');
    if (!wrappers.length) return;

    const observer = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
            if (entry.isIntersecting) startPulse(entry.target);
            else resetPulse(entry.target);
        });
    }, { threshold: 0.2 });

    wrappers.forEach(w => {
        observer.observe(w);
        // Reset via knappklick inuti wrappern
        w.querySelectorAll('.button, .button-link').forEach(btn => {
            btn.addEventListener('click', () => resetPulse(w));
        });
    });

    // Reset via klick på burgarmenyn (för overlays)
    document.addEventListener('click', (e) => {
        if (!e.target.closest('.burger-links')) return;
        wrappers.forEach(resetPulse);
    });
}

// Ladda scriptet när Lottie-biblioteket är redo
if (customElements.get('lottie-player')) {
    document.addEventListener('DOMContentLoaded', initScrollPulse);
} else {
    customElements.whenDefined('lottie-player').then(() => {
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', initScrollPulse);
        } else {
            initScrollPulse();
        }
    });
}

// Stäng flik för terms and privacy
document.addEventListener("click", (e) => {
  // Leta efter klick på din komboklass (eller något inuti den)
  const closeBtn = e.target.closest(".button-link.close-tab");
  
  if (closeBtn) {
    e.preventDefault();
    
    // 1. Försök stänga fliken
    window.close();
    
    // 2. Fallback: Om fliken fortfarande är öppen efter 200ms, backa eller gå till länk
    setTimeout(() => {
      if (history.length > 1) {
        history.back();
      } else {
        window.location.href = closeBtn.getAttribute("href") || "/";
      }
    }, 200);
  }
});

//temporary skip intro debug log
/* window.addEventListener('pageshow', (e) => console.log('[pageshow]', {
  persisted: e.persisted,
  navType: performance.getEntriesByType('navigation')[0]?.type,
  skipIntro: sessionStorage.getItem('skipIntro')
})); */

/* ────────────────── PASSWORD INPUT ────────────────── */
document.addEventListener("DOMContentLoaded", function() {
    const input = document.querySelector('.invisible-input');
    const display = document.querySelector('.text-input');
    const box = document.querySelector('.input-box');
    const overlay = document.querySelector('.password-overlay');
    
    if (!input || !display) return;

    let focusTimeout = null;
    let isNavigating = false;
    let isProcessing = false;
    let userHasInteracted = false;

    function resetInteractionFlag() {
        userHasInteracted = false;
        document.addEventListener('mousedown',  () => { userHasInteracted = true; }, { once: true });
        document.addEventListener('keydown',    () => { userHasInteracted = true; }, { once: true });
        document.addEventListener('touchstart', () => { userHasInteracted = true; }, { once: true });
    }
    resetInteractionFlag();
    // ── FAILSAFE STÄNGNING OCH RENSLING ──
    function forceCloseAndClear() {
        if (focusTimeout) clearTimeout(focusTimeout);
        if (input) {
            input.blur();
            input.disabled = true;
            input.style.display = 'none';
            input.value = "";
            refresh();
        }
                const closer = overlay ? overlay.querySelector('[class*="close"]') : null;
        if (closer) {
            closer.click();
        } else if (overlay) {
            overlay.style.display = 'none';
            overlay.style.opacity = '0';
        }
    }
    // ── POINTER UP (NÄR MAN SLÄPPER MUSKNAPPEN UTANFÖR) ──
    if (overlay) {
        overlay.addEventListener('pointerup', (e) => {
            if (!e.target.closest('.input-box')) {
                /* if (typeof playSFX === 'function') playSFX('back', 0.95); */
                forceCloseAndClear();
            }
        });
    }
    // ── ESCAPE-TANGENT (LJUD + STÄNG OMEDELBART) ──
    document.addEventListener('keydown', function(e) {
        if (e.key === 'Escape') {
            if (!overlay) return;
            const style = window.getComputedStyle(overlay);
            const isOpen = style.display !== 'none' && parseFloat(style.opacity) > 0.1;
            if (!isOpen) return;
            /* if (typeof playSFX === 'function') playSFX('back', 0.95); */
            forceCloseAndClear();
        }
    });
    // ── BACK/FORWARD CACHE FIX ──
    window.addEventListener('pageshow', function(event) {
        if (event.persisted || (performance.getEntriesByType('navigation')[0] && performance.getEntriesByType('navigation')[0].type === 'back_forward')) {
            isNavigating = false;
            resetInteractionFlag(); 
            forceCloseAndClear();
        }
    });
    // ── INPUT EGENSKAPER ──
    input.setAttribute('autocomplete', 'one-time-code');
    input.setAttribute('name', 'pw-' + Math.random().toString(36).substring(7));
    input.setAttribute('type', 'text');
    input.addEventListener('selectstart', e => e.preventDefault());
    input.addEventListener('select', () => {
        const pos = input.selectionEnd;
        input.setSelectionRange(pos, pos);
    });
    function refresh() {
        const val = input.value;
        if (val.length === 0) {
            display.innerHTML = '<span class="is-placeholder">ENTER PASSWORD</span><span class="fake-caret"></span>';
        } else {
            display.innerHTML = '<span>' + val + '</span><span class="fake-caret"></span>';
        }
    }
    input.addEventListener('input', refresh);
    input.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && ['a', 'c', 'x'].includes(e.key)) { e.preventDefault(); }
        if (e.shiftKey && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) { e.preventDefault(); }
    });
    input.addEventListener('copy', e => e.preventDefault());
    input.addEventListener('cut', e => e.preventDefault());

    // ── THE FUNCTION (PASSWORD CHECK) WITH ENTER-PRESS ──
    input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            if (input.value.toLowerCase() === "bosse") {
                if (typeof playSFX === 'function') playSFX('select');
                sessionStorage.setItem('gmaAuthorized', 'true');

                const isStaging = window.location.hostname.includes('webflow.io');
                const targetUrl = isStaging
                    ? "https://quizgamer-nexus.webflow.io/gma-start"
                    : "https://www.quizgamer.nexus/gma-start";

                if (focusTimeout) clearTimeout(focusTimeout);
                input.blur();

                if (window.triggerPageExit) {
                    isNavigating = true;
                    window.triggerPageExit(targetUrl);
                    setTimeout(forceCloseAndClear, 500);
                } else {
                    window.location.href = targetUrl;
                }
            } else {
                if (typeof playSFX === 'function') playSFX('deny', 0.5);

                display.innerText = "Incorrect";
                input.value = "";
                box?.classList.add('shake-now');
                setTimeout(() => {
                    box?.classList.remove('shake-now');
                    refresh();
                }, 1800);
            }
        }
    });

    // ── OBSERVER FÖR ÖPPNING & STÄNGNING ──
    if (overlay) {
        let wasOpen = false;
        const obs = new MutationObserver(() => {
            if (isProcessing || isNavigating) return;
            const style = window.getComputedStyle(overlay);
            const isCurrentlyOpen = style.display !== 'none' && parseFloat(style.opacity) > 0.1;

            if (isCurrentlyOpen && !wasOpen) {
                // ÖPPNA
                if (!userHasInteracted) {
                    forceCloseAndClear();
                    return;
                }
                wasOpen = true;
                isProcessing = true;
                
                input.disabled = false;
                input.style.display = 'block';
                input.value = "";
                refresh();

                if (focusTimeout) clearTimeout(focusTimeout);
                focusTimeout = setTimeout(() => {
                    input.focus();
                    isProcessing = false;
                }, 50);

            } else if (!isCurrentlyOpen && wasOpen) {
                // STÄNG
                wasOpen = false;
                isProcessing = true;

                if (focusTimeout) clearTimeout(focusTimeout);
                input.blur();
                input.disabled = true;
                input.style.display = 'none';
                input.value = "";
                refresh();
                
                setTimeout(() => { isProcessing = false; }, 300);
            }
        });
        obs.observe(overlay, { attributes: true, attributeFilter: ['style', 'class'] });
    }
    // Initial nollställning vid laddning
    input.disabled = true;
    input.style.display = 'none';
    refresh();
});

// BANNER SEASON IMG REPEAT X
document.querySelectorAll(".banner-winter-img").forEach((img) => {
    const applyTile = () => {
      if (!img.currentSrc) return;
      img.style.backgroundImage = `url("${img.currentSrc}")`;
      img.style.color = "transparent";
    };

    if (img.complete) applyTile();
    img.addEventListener("load", applyTile);
  });

// BANNER SEASON MOVEMENT
document.addEventListener("DOMContentLoaded", function() {
  const banner = document.querySelector('.banner-winter');
  if(!banner) return;

  // 1. Scroll scrub: scrolling down slides the banner up, scrolling up brings it back.
  //    At the top of the page it is always fully down.
  //    Distances are % of the ICICLE IMAGE's height (not the whole banner), because the
  //    banner's own height changes with what's inside it (e.g. the timer on game pages).
  const scrollTravel = 46;          // how far up the banner slides, in % of the icicle image height
  const scrubDistanceFactor = 0.17; // ...over this much scrolling (% of the screen height)
  let baseY = 0; // 0 → -scrollTravel
  const sizeRef = banner.querySelector('.banner-winter-img') || banner;

  // 2. Ambient float
  const ambientDelayMs = 1500;  // wait before it starts
  const cycleDurationMs = 3000; // one full up-and-down loop
  const ambientAmplitude = 2;   // max 2% of the icicle image height
  const startTime = performance.now() + ambientDelayMs;

  // Scrolling down slides the banner up. Scrolling UP brings it back from anywhere on the
  // page (after a small deadzone), so the navbar is reachable without going to the very top.
  // Near the top it's always tied to the scroll position, so at scroll 0 it's fully down.
  // On a short page that can't scroll the full distance, the distance shrinks to what
  // the page can scroll, so the banner still reaches its end position.
  const deadzoneFactor = 0.10; // upward scroll ignored before it reverses, in % of the icicle image height
  let progress = 0;            // 0 = banner down, 1 = fully slid up
  let lastScrollY = window.scrollY;
  let upAccum = 0;             // upward scroll collected toward the deadzone

  function scrubDistance() {
      const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
      return Math.min(window.innerHeight * scrubDistanceFactor, Math.max(maxScroll, 1));
  }

  function updateBaseY() {
      const y = Math.max(window.scrollY, 0);
      const delta = y - lastScrollY;
      lastScrollY = y;
      const dist = scrubDistance();

      if (delta > 0) {                       // scrolling down
          upAccum = 0;
          progress += delta / dist;
      } else if (delta < 0) {                // scrolling up
          const deadzone = sizeRef.offsetHeight * deadzoneFactor;
          upAccum += -delta;
          if (upAccum > deadzone) {
              progress -= (upAccum - deadzone) / dist;
              upAccum = deadzone;
          }
      }
      // never more hidden than the scroll position allows → fully down at the top
      progress = Math.min(Math.max(progress, 0), 1, y / dist);
      baseY = -progress * scrollTravel;
  }
  window.addEventListener('scroll', updateBaseY, { passive: true });
  window.addEventListener('resize', updateBaseY);
  progress = Math.min(1, Math.max(window.scrollY, 0) / scrubDistance()); // page may load already scrolled
  updateBaseY();

  // Själva "Motorn" som uppdaterar skärmen (Render Loop)
  function renderLoop(currentTime) {
      let ambientY = 0;

      // Kolla om 2 sekunder har gått
      if (currentTime > startTime) {
          // Räkna ut var i loopen vi är
          let elapsed = currentTime - startTime;
          let cycleProgress = (elapsed % cycleDurationMs) / cycleDurationMs;
          
          // Matematisk formel för att skapa en mjuk "Ease In Out" (Cosinus-våg)
          let waveFactor = (1 - Math.cos(cycleProgress * Math.PI * 2)) / 2;
          
          // Omvandlar vågen till ett värde mellan 0 och -2%
          ambientY = waveFactor * -ambientAmplitude; 
      }

      // Scroll position + ambient float, as % of the icicle image height → px
      let totalY = baseY + ambientY;
      const px = (totalY / 100) * sizeRef.offsetHeight;
      banner.style.transform = `translateY(${px}px)`;

      // Be webbläsaren köra loopen igen inför nästa bildruta
      requestAnimationFrame(renderLoop);
  }

  // Starta motorn!
  requestAnimationFrame(renderLoop);
});

// ── WAKE STUCK LOTTIE ──────────────────────────────────────────
// After a sleeping/frozen tab comes back, a looping Lottie (looped by a Webflow interaction,
// so its own Loop setting is off) can stay frozen mid-animation.
// On return: if it hasn't moved within 400ms, restart it and let it loop by itself.
// If the interaction wakes up later it simply takes over again.
// Only list Lotties that should ALWAYS be moving (not ones stopped on a frame on purpose).
(function () {
  const WAKE_SELECTOR = '.logo';   // add more looping Lotties here, e.g. '.logo, .intro-icon'
  function wakeLottie() {
    if (document.hidden) return;
    const lot = window.Webflow?.require?.('lottie')?.lottie;
    const anims = (lot?.getRegisteredAnimations?.() || [])
      .filter(a => a.wrapper?.closest?.(WAKE_SELECTOR));
    anims.forEach((a) => {
      const before = a.currentFrame;
      setTimeout(() => {
        if (a.currentFrame !== before) return;   // it's moving: leave it alone
        a.loop = true;
        a.goToAndPlay(0, true);
      }, 400);
    });
  }
  document.addEventListener('visibilitychange', wakeLottie);
  document.addEventListener('resume', wakeLottie);   // tab un-frozen (Chrome/Edge sleeping tabs)
})();
