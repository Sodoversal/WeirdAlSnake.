/* ============================================================================
   Weird Al Snake: Jelly Bean Pickle Panic!
   Classic snake mechanics + a rotating Weird Al head sprite, two kinds of
   food, voice/SFX clips (js/audio.js), touch + keyboard controls. No VFX.

   To customise:
   - Snake picture: assets/images/weird-al.jpg — drawn once per segment,
     chained head-to-tail; growing = one more copy in the chain.
   - Food sprites : assets/images/apple.png , assets/images/sandwich.png
   - Voice clips  : see the CLIPS list at the top of js/audio.js
   ============================================================================ */
(function () {
  "use strict";

  /* ---------------- Configuration ---------------- */
  var COLS = 24, ROWS = 24;             // board size in cells
  var viewW = 720, viewH = 720;         // canvas size in px (fills the window: a rectangle)
  function cellW() { return viewW / COLS; }
  function cellH() { return viewH / ROWS; }
  function cellMin() { return Math.min(cellW(), cellH()); }
  var START_MS = 165, MIN_MS = 72;      // tick interval shrinks as you eat
  var POINTS = { apple: 10, sandwich: 25 };
  var HIGH_KEY = "weirdAlSnakeHighScore";

  var DIRS = {
    up: { x: 0, y: -1, angle: -90 },
    down: { x: 0, y: 1, angle: 90 },
    left: { x: -1, y: 0, angle: 180 },
    right: { x: 1, y: 0, angle: 0 }
  };
  var OPPOSITE = { up: "down", down: "up", left: "right", right: "left" };

  /* ---------------- DOM ---------------- */
  var canvas = document.getElementById("game-canvas");
  var ctx = canvas.getContext("2d");
  var wrap = document.getElementById("board-wrap");
  var el = {
    muteBtn: document.getElementById("mute-btn"),
    pauseBtn: document.getElementById("pause-btn"),
    overScreen: document.getElementById("gameover-screen"),
    overEmoji: document.getElementById("gameover-emoji"),
    dpadPlay: document.getElementById("dpad-play"),
    topControls: document.getElementById("top-controls"),
    touchControls: document.getElementById("touch-controls"),
    cheatVideo: document.getElementById("cheat-video")
  };

  /* ---------------- Sprites (with graceful fallbacks) ---------------- */
  function loadSprite(src) {
    var img = new Image();
    img.src = src;
    return img;
  }
  var snakeImg = loadSprite("assets/images/weird-al.jpg");
  var foodImgs = {
    apple: loadSprite("assets/images/apple.png"),
    sandwich: loadSprite("assets/images/sandwich.png")
  };
  function imgReady(img) { return img && img.complete && img.naturalWidth > 0; }

  /* ---------------- State ---------------- */
  var state = "playing"; // playing | paused | over | video (cheat-code video; no start screen, boots into playing)
  // Cheat code (Konami-style, directions only so it works with arrow keys,
  // WASD, the touch D-pad, and swipes — phones have no B/A keys):
  // ↑ ↑ ↓ ↓ ← → ← → ↑ ↓ — tracked observationally: every input still steers
  // normally (an earlier version swallowed ↑ presses as combo candidates,
  // which broke the up key entirely).
  var CHEAT_CODE = ["up", "up", "down", "down", "left", "right", "left", "right", "up", "down"];
  var cheatProgress = 0;
  var videoReturnState = "playing"; // state to go back to when the video ends
  var snake = [], prevSnake = [], dir = "right", dirQueue = [];
  var foods = []; // always one apple + one sandwich on the board
  var score = 0, foodsEaten = 0;
  var high = 0;
  try { high = parseInt(localStorage.getItem(HIGH_KEY) || "0", 10) || 0; } catch (e) { high = 0; }

  var accumulator = 0, lastTime = 0;
  var headAngle = 0;          // smoothed rotation, degrees (0 = facing right)

  function tickMs() { return Math.max(MIN_MS, START_MS - foodsEaten * 2.2); }

  function resetSnake() {
    var cy = Math.floor(ROWS / 2), cx = Math.floor(COLS / 2);
    snake = [{ x: cx, y: cy }, { x: cx - 1, y: cy }, { x: cx - 2, y: cy }];
    prevSnake = snake.map(function (s) { return { x: s.x, y: s.y }; });
    dir = "right"; dirQueue = [];
    headAngle = 0;
  }

  function emptyCells() {
    var occupied = {};
    snake.forEach(function (s) { occupied[s.x + "," + s.y] = true; });
    foods.forEach(function (f) { occupied[f.x + "," + f.y] = true; });
    var cells = [];
    for (var y = 0; y < ROWS; y++)
      for (var x = 0; x < COLS; x++)
        if (!occupied[x + "," + y]) cells.push({ x: x, y: y });
    return cells;
  }

  function spawnFood(type) {
    var cells = emptyCells();
    if (!cells.length) return false;
    var c = cells[Math.floor(Math.random() * cells.length)];
    foods.push({ x: c.x, y: c.y, type: type });
    return true;
  }

  /* ---------------- High score (internal only; no text on screen) ---------------- */
  function saveHigh() {
    if (score > high) {
      high = score;
      try { localStorage.setItem(HIGH_KEY, String(high)); } catch (e) { /* ignore */ }
      return true;
    }
    return false;
  }

  /* ---------------- Core step ---------------- */
  function step() {
    prevSnake = snake.map(function (s) { return { x: s.x, y: s.y }; });

    if (dirQueue.length) {
      var nextDir = dirQueue.shift();
      if (nextDir !== dir) {
        dir = nextDir;
        // Squidward's heavy footsteps on every turn (stacks with everything else).
        if (window.GameAudio) window.GameAudio.play("sandwich");
      }
    }
    var d = DIRS[dir];
    var head = { x: snake[0].x + d.x, y: snake[0].y + d.y };

    // Wall collision
    if (head.x < 0 || head.y < 0 || head.x >= COLS || head.y >= ROWS) {
      return gameOver("wall");
    }

    var eatenIdx = -1;
    for (var f = 0; f < foods.length; f++) {
      if (foods[f].x === head.x && foods[f].y === head.y) { eatenIdx = f; break; }
    }
    var eating = eatenIdx >= 0;

    // Self collision (tail cell frees up unless we're growing this step)
    var bodyToCheck = eating ? snake : snake.slice(0, -1);
    for (var i = 0; i < bodyToCheck.length; i++) {
      if (bodyToCheck[i].x === head.x && bodyToCheck[i].y === head.y) {
        return gameOver("self");
      }
    }

    snake.unshift(head);

    if (eating) {
      var type = foods[eatenIdx].type;
      score += POINTS[type];
      foodsEaten++;
      foods.splice(eatenIdx, 1);
      // Voice/SFX clip: different per food, random pick, never overlapping.
      if (window.GameAudio) window.GameAudio.play(type);

      // The eaten type respawns somewhere else, so there's always one of each.
      if (!spawnFood(type)) return gameOver("win"); // board full — you win?!
    } else {
      snake.pop();
    }
  }

  /* ---------------- Game flow ---------------- */
  function startGame(silent) {
    if (!silent && window.GameAudio) { window.GameAudio.unlock(); window.GameAudio.play("start"); }
    resetSnake();
    score = 0; foodsEaten = 0;
    accumulator = 0;
    foods = [];
    spawnFood("apple");
    spawnFood("sandwich");
    state = "playing";
    el.overScreen.hidden = true;
    el.pauseBtn.textContent = "⏸️";
    el.pauseBtn.setAttribute("aria-pressed", "false");
    el.dpadPlay.textContent = "⏸";
    if (document.activeElement) document.activeElement.blur();
  }

  function gameOver(reason) {
    state = "over";
    saveHigh();

    var emoji = { wall: "💥", self: "🌀", win: "🏆" }[reason] || "💥";
    el.overEmoji.textContent = emoji;
    el.overScreen.hidden = false;
    el.dpadPlay.textContent = "▶";
    el.pauseBtn.textContent = "▶️";
    el.pauseBtn.setAttribute("aria-pressed", "false");

    if (window.GameAudio) window.GameAudio.play("gameOver");
  }

  function setPaused(paused) {
    if (state !== "playing" && state !== "paused") return;
    state = paused ? "paused" : "playing";
    lastTime = performance.now();
    el.pauseBtn.textContent = paused ? "▶️" : "⏸️";
    el.pauseBtn.setAttribute("aria-pressed", paused ? "true" : "false");
    el.dpadPlay.textContent = paused ? "▶" : "⏸";
  }

  function togglePause() {
    if (state === "playing") setPaused(true);
    else if (state === "paused") setPaused(false);
  }

  /* ---------------- Cheat-code video ---------------- */
  function activateCheatVideo() {
    if ((state !== "playing" && state !== "paused") || !el.cheatVideo) return;
    videoReturnState = state;
    state = "video"; // game frozen: step() only runs while "playing"
    if (window.GameAudio) window.GameAudio.pauseAll(); // music + stacked SFX off
    el.cheatVideo.currentTime = 0;
    el.cheatVideo.hidden = false;
    var p = el.cheatVideo.play(); // autoplay — the key combo counts as the gesture
    if (p && typeof p.catch === "function") p.catch(function () { /* visuals still show */ });
  }

  function endCheatVideo() {
    if (state !== "video" || !el.cheatVideo) return;
    try { el.cheatVideo.pause(); } catch (e) { /* ignore */ }
    el.cheatVideo.hidden = true;
    if (window.GameAudio) window.GameAudio.resumeAll();
    state = videoReturnState === "paused" ? "paused" : "playing";
    lastTime = performance.now();
  }

  if (el.cheatVideo) {
    el.cheatVideo.addEventListener("ended", endCheatVideo);
    el.cheatVideo.addEventListener("error", endCheatVideo); // never leave the game frozen
  }

  function queueDirection(next) {
    if (state === "over" || state === "video") return;
    var last = dirQueue.length ? dirQueue[dirQueue.length - 1] : dir;
    if (next === last || next === OPPOSITE[last]) return; // no reversing into yourself
    if (dirQueue.length < 3) dirQueue.push(next);
  }

  /* ---------------- Rendering ---------------- */
  // Still no stylesheet anywhere: the few bits of layout this page needs
  // (fullscreen canvas, floating buttons) are set inline from JS.
  function applyLayoutStyles() {
    document.documentElement.style.background = "#14532d";
    document.body.style.margin = "0";
    document.body.style.background = "#14532d";
    document.body.style.overflow = "hidden";
    canvas.style.display = "block";

    function floatBar(node, css) {
      if (!node) return;
      node.style.position = "fixed";
      node.style.zIndex = "10";
      Object.keys(css).forEach(function (k) { node.style[k] = css[k]; });
    }
    floatBar(el.topControls, { top: "10px", right: "10px" });
    floatBar(el.touchControls, {
      bottom: "14px", left: "50%", transform: "translateX(-50%)", whiteSpace: "nowrap"
    });
    [el.overScreen].forEach(function (node) {
      if (!node) return;
      node.style.position = "fixed";
      node.style.inset = "0";
      node.style.zIndex = "20";
      node.style.textAlign = "center";
      node.style.paddingTop = "28vh";
      node.style.background = "rgba(20,83,45,.45)";
      node.style.pointerEvents = "none"; // no buttons in overlays anymore: taps fall through to the floating ▶
    });

    document.querySelectorAll("button").forEach(function (btn) {
      btn.style.fontSize = "22px";
      btn.style.padding = "10px 14px";
      btn.style.margin = "4px";
      btn.style.borderRadius = "12px";
      btn.style.border = "3px solid #052e16";
      btn.style.background = "rgba(255,255,255,.88)";
      btn.style.cursor = "pointer";
    });
    if (el.touchControls) {
      el.touchControls.querySelectorAll("button").forEach(function (btn) {
        btn.style.minWidth = "58px";
        btn.style.minHeight = "58px";
        btn.style.borderRadius = "50%";
        btn.style.fontSize = "26px";
      });
    }
    if (el.overEmoji) el.overEmoji.style.fontSize = "64px";
    if (el.cheatVideo) {
      el.cheatVideo.style.position = "fixed";
      el.cheatVideo.style.inset = "0";
      el.cheatVideo.style.width = "100%";
      el.cheatVideo.style.height = "100%";
      el.cheatVideo.style.objectFit = "contain";
      el.cheatVideo.style.background = "#000";
      el.cheatVideo.style.zIndex = "30";
    }
  }

  function isMobileDevice() {
    // Shown only on mobile-ish devices: a coarse (touch) pointer, any touch
    // points at all, or a phone-sized narrow window. Plain desktop: hidden.
    var coarse = false;
    try { coarse = !!(window.matchMedia && window.matchMedia("(pointer: coarse)").matches); } catch (e) { /* older jsdom etc. */ }
    return coarse ||
      (navigator.maxTouchPoints || 0) > 0 ||
      (window.innerWidth || 9999) <= 820;
  }

  function updateTouchVisibility() {
    if (el.touchControls) el.touchControls.hidden = !isMobileDevice();
  }

  function resizeCanvas() {
    // The board fills the whole window (a rectangle on anything but a square screen).
    viewW = window.innerWidth || 720;
    viewH = window.innerHeight || 720;
    canvas.width = Math.round(viewW);
    canvas.height = Math.round(viewH);
    renderBoardCache(); // board art depends on size — rebuild the cache
    updateTouchVisibility();
  }
  window.addEventListener("resize", resizeCanvas);

  function shortestAngleDelta(from, to) {
    var d = (to - from) % 360;
    if (d > 180) d -= 360;
    if (d < -180) d += 360;
    return d;
  }

  // The board never changes between frames, so render it once to an
  // offscreen canvas (rebuilt on resize) and blit it each frame.
  var boardCache = document.createElement("canvas");
  var boardCacheCtx = null;

  function paintBoard(c) {
    // Dark green checkerboard filling the whole rectangle
    var cw = cellW(), ch = cellH();
    c.fillStyle = "#14532d";
    c.fillRect(0, 0, viewW, viewH);
    c.fillStyle = "#1b6b3a";
    for (var y = 0; y < ROWS; y++) {
      for (var x = 0; x < COLS; x++) {
        if ((x + y) % 2 === 0) continue;
        c.fillRect(x * cw, y * ch, cw, ch);
      }
    }
    c.strokeStyle = "rgba(255,255,255,.07)";
    c.lineWidth = 1;
    for (var g = 1; g < COLS; g++) {
      c.beginPath(); c.moveTo(g * cw, 0); c.lineTo(g * cw, viewH); c.stroke();
    }
    for (var g2 = 1; g2 < ROWS; g2++) {
      c.beginPath(); c.moveTo(0, g2 * ch); c.lineTo(viewW, g2 * ch); c.stroke();
    }
  }

  function renderBoardCache() {
    boardCache.width = Math.round(viewW);
    boardCache.height = Math.round(viewH);
    boardCacheCtx = boardCache.getContext("2d"); // null in headless/jsdom — drawBoard falls back
    if (boardCacheCtx) paintBoard(boardCacheCtx);
  }

  function drawBoard() {
    if (boardCacheCtx) ctx.drawImage(boardCache, 0, 0);
    else paintBoard(ctx);
  }

  function drawFoods() {
    var cw = cellW(), ch = cellH(), cm = cellMin();
    var size = cm * 3.2; // comically big food photos
    foods.forEach(function (food) {
      var cx = (food.x + 0.5) * cw, cy = (food.y + 0.5) * ch;
      var img = foodImgs[food.type];
      if (imgReady(img)) {
        // Fit inside the size box preserving aspect ratio (the sandwich
        // photo is landscape, the apple photo is square).
        var iw = img.naturalWidth || size, ih = img.naturalHeight || size;
        var scale = Math.min(size / iw, size / ih);
        var dw = iw * scale, dh = ih * scale;
        ctx.drawImage(img, cx - dw / 2, cy - dh / 2, dw, dh);
      } else {
        // Fallback if the PNG is missing: big friendly emoji
        ctx.font = cm * 1.15 + "px serif";
        ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText(food.type === "sandwich" ? "🥪" : "🍎", cx, cy);
      }
    });
  }

  function drawSnake(progress, dt) {
    if (!snake.length) return;

    // Interpolated segment positions (smooth gliding between grid ticks)
    var pts = snake.map(function (seg, i) {
      var prev = prevSnake[i] || seg;
      var gx = prev.x + (seg.x - prev.x) * progress;
      var gy = prev.y + (seg.y - prev.y) * progress;
      return { x: (gx + 0.5) * cellW(), y: (gy + 0.5) * cellH() };
    });

    /* ---- The entire snake is one picture, duplicated: every segment
       (head included) draws the same image, chained head-to-tail.
       Growing just means the chain gets one more copy. Copies are drawn
       tail-first so the head ends up on top. ---- */
    var targetAngle = DIRS[dir].angle;
    var delta = shortestAngleDelta(headAngle, targetAngle);
    headAngle += delta * Math.min(1, dt / 70); // snappy but smooth turns
    if (Math.abs(delta) < 1) headAngle = targetAngle;

    var segSize = cellMin() * 4.25; // comically big chained copies
    for (var i = pts.length - 1; i >= 0; i--) {
      var angle;
      if (i === 0) {
        angle = headAngle;
      } else {
        // Face along the body: towards the segment ahead of this one,
        // so the chain bends around corners instead of all rotating at once.
        var dx = pts[i - 1].x - pts[i].x, dy = pts[i - 1].y - pts[i].y;
        angle = (dx || dy) ? Math.atan2(dy, dx) * 180 / Math.PI : headAngle;
      }
      ctx.save();
      ctx.translate(pts[i].x, pts[i].y);
      ctx.rotate(angle * Math.PI / 180);
      if (imgReady(snakeImg)) {
        ctx.drawImage(snakeImg, -segSize / 2, -segSize / 2, segSize, segSize);
      } else {
        // Fallback if weird-al.jpg is missing: the picture's job, as an emoji
        ctx.font = segSize * 0.7 + "px serif";
        ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText("🕺", 0, 0);
      }
      ctx.restore();
    }
  }

  function render(now, dt) {
    var progress = state === "playing" ? Math.min(1, accumulator / tickMs()) : 1;
    ctx.setTransform(1, 0, 0, 1, 0, 0);

    drawBoard();
    drawSnake(progress, dt);
    drawFoods(); // food last, on top of the big chained pictures, so it's never buried
  }

  /* ---------------- Main loop ---------------- */
  function loop(now) {
    requestAnimationFrame(loop);
    if (!lastTime) lastTime = now;
    var dt = Math.min(100, now - lastTime);
    lastTime = now;

    if (state === "playing") {
      accumulator += dt;
      var interval = tickMs(); // computed once per frame, not per tick
      while (accumulator >= interval && state === "playing") {
        accumulator -= interval;
        step();
      }
    }
    render(now, dt);
  }

  /* ---------------- Input: keyboard ---------------- */
  // Single-char keys are lowercased before lookup, so only lowercase WASD
  // entries are needed (WASD and wasd both work).
  var KEYMAP = {
    ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right",
    w: "up", s: "down", a: "left", d: "right"
  };

  // Advance the cheat-code tracker by one direction (or null for a
  // non-direction input, which breaks the combo); returns true when the
  // full code was just completed. Observational only — never blocks
  // steering (swallowing ↑ here is what broke the up key before).
  function trackCheatDir(dir) {
    if (dir && dir === CHEAT_CODE[cheatProgress]) {
      cheatProgress++;
      if (cheatProgress >= CHEAT_CODE.length) {
        cheatProgress = 0;
        return true;
      }
    } else {
      cheatProgress = (dir === CHEAT_CODE[0]) ? 1 : 0;
    }
    return false;
  }

  document.addEventListener("keydown", function (e) {
    if (state === "video") return; // game is frozen under the cheat video
    var key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    var dir = KEYMAP[key] || null;

    if (trackCheatDir(dir)) {
      activateCheatVideo();
      return;
    }

    if (dir) {
      e.preventDefault(); // stop page scrolling
      if (window.GameAudio) window.GameAudio.unlock();
      if (state === "playing") queueDirection(dir);
      return;
    }
    if (key === " " || key === "Enter") {
      e.preventDefault();
      primaryAction();
      return;
    }
    if (key === "p" || key === "Escape") { togglePause(); return; }
    if (key === "m") { toggleMute(); return; }
  });

  /* ---------------- Input: touch swipe + D-pad ---------------- */
  var touchStart = null;
  wrap.addEventListener("touchstart", function (e) {
    if (e.touches.length) touchStart = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  }, { passive: true });

  wrap.addEventListener("touchmove", function (e) {
    // Swipe-and-steer continuously while dragging, and don't scroll the page
    if (!touchStart || state !== "playing") return;
    e.preventDefault();
    var dx = e.touches[0].clientX - touchStart.x;
    var dy = e.touches[0].clientY - touchStart.y;
    if (Math.abs(dx) < 24 && Math.abs(dy) < 24) return;
    var swipeDir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "right" : "left") : (dy > 0 ? "down" : "up");
    queueDirection(swipeDir);
    if (trackCheatDir(swipeDir)) activateCheatVideo();
    touchStart = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  }, { passive: false });

  wrap.addEventListener("touchend", function () { touchStart = null; }, { passive: true });

  document.querySelectorAll("[data-dir]").forEach(function (btn) {
    var dirName = btn.getAttribute("data-dir");
    var lastTouchAt = 0;
    function press(e) {
      e.preventDefault();
      if (state === "video") return; // frozen under the cheat video
      var isTouch = e.type === "touchstart";
      if (isTouch) lastTouchAt = Date.now();
      if (window.GameAudio) window.GameAudio.unlock();
      if (state === "playing") queueDirection(dirName);
      // Feed the cheat tracker once per real tap: a touch tap also fires a
      // synthetic mousedown right after, which must not double-count.
      var duplicateMouse = !isTouch && (Date.now() - lastTouchAt < 500);
      if (!duplicateMouse && trackCheatDir(dirName)) activateCheatVideo();
    }
    btn.addEventListener("touchstart", press, { passive: false });
    btn.addEventListener("mousedown", press);
  });

  /* ---------------- Buttons / mute ---------------- */
  function syncMuteButton() {
    var muted = window.GameAudio ? window.GameAudio.isMuted() : false;
    el.muteBtn.textContent = muted ? "🔇" : "🔊";
    el.muteBtn.setAttribute("aria-pressed", muted ? "true" : "false");
    el.muteBtn.setAttribute("aria-label", muted ? "Unmute sound" : "Mute sound");
  }
  function toggleMute() {
    if (!window.GameAudio) return;
    window.GameAudio.unlock();
    window.GameAudio.setMuted(!window.GameAudio.isMuted());
    syncMuteButton();
    if (!window.GameAudio.isMuted()) window.GameAudio.play("click");
  }
  document.addEventListener("mutechange", syncMuteButton);

  // One shared action for pause button, centre touch button, and Space:
  // restart after a crash, otherwise toggle pause.
  function primaryAction() {
    if (state === "over") startGame();
    else togglePause();
  }

  el.muteBtn.addEventListener("click", toggleMute);
  el.pauseBtn.addEventListener("click", primaryAction);
  el.dpadPlay.addEventListener("click", primaryAction);

  /* ---------------- Boot ---------------- */
  applyLayoutStyles();
  resizeCanvas();
  startGame(true); // straight into playing — no start screen, no button to press
  syncMuteButton();
  requestAnimationFrame(function (t) { lastTime = t; loop(t); });
})();
