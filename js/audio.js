/* ============================================================================
   Voice / sound clips — EDIT THIS FILE to use your own recordings.

   HOW TO ADD YOUR OWN CLIPS
   1. Record yourself (or get permission to use clips) — .wav, .mp3, .ogg or .m4a.
   2. Drop the files into  assets/audio/apple/  or  assets/audio/sandwich/
   3. Add their paths to the lists below. That's it — they are picked at random.
   4. Only use audio you have the rights to. The clips shipped with this game
      are synthesized cartoon sound effects (tools/generate-audio.py) — they are
      placeholders, NOT recordings of anyone's voice.

   Behaviour: every play() gets its own <audio> element, so sound effects
   STACK — eats, turns and crashes all layer on top of each other — up to
   MAX_STACK (4) at once; beyond that the oldest sound is cut off.
   Muted state is remembered in localStorage. If a clip file is missing or
   fails to play, a built-in cartoon "boing" fallback sound is synthesized.
   ============================================================================ */
(function () {
  "use strict";

  var CLIPS = {
    apple: [
      // THE apple sound: played every time an apple is eaten.
      // (apple-1..3.wav synth placeholders are still in the folder if you
      // want to add them back to this list for random rotation.)
      "assets/audio/apple/weird-al-screaming.mp3"
    ],
    sandwich: [
      // THE sandwich sound: played every time a jelly bean pickle
      // sandwich is eaten. (sandwich-1..3.wav synth placeholders are
      // still in the folder if you want random rotation back.)
      "assets/audio/sandwich/squidward-walking.mp3"
    ],
    // The scream doubles as the game-over sound.
    gameOver: ["assets/audio/apple/weird-al-screaming.mp3"],
    start: ["assets/audio/ui/start.wav"],
    click: ["assets/audio/ui/click.wav"]
  };

  var MUTE_KEY = "weirdAlSnakeMuted";
  var muted = false;
  try { muted = localStorage.getItem(MUTE_KEY) === "1"; } catch (e) { /* private mode */ }

  // Polyphonic SFX: each play() spawns a fresh <audio> element, tracked here
  // until it ends, so effects stack — but only up to MAX_STACK at once.
  // Beyond that the OLDEST sound is cut off to make room (voice stealing),
  // so a fresh eat/crash sound is never the one that gets dropped.
  var MAX_STACK = 4;
  var activeSounds = [];
  // Preload every clip up front (throwaway elements just to warm the cache),
  // so the first eat plays instantly instead of waiting on a fresh download
  // while another sound interrupts it.
  Object.keys(CLIPS).forEach(function (type) {
    CLIPS[type].forEach(function (src) {
      var warmer = new Audio();
      warmer.preload = "auto";
      warmer.src = src;
    });
  });
  var lastPlayed = {};   // type -> src, so we avoid repeating the same clip twice
  var audioCtx = null;   // created lazily on first user gesture (browser policy)

  // Background song: its OWN <audio> element (eat clips play over it),
  // looping forever, a bit quieter than the SFX.
  var MUSIC_SRC = "assets/audio/music/weird-al-show-intro.mp3";
  var music = new Audio();
  music.src = MUSIC_SRC;
  music.loop = true; // repeats when it ends
  music.preload = "auto";
  music.volume = 0.5;

  var musicSuspended = false; // true while the cheat video has the stage

  function startMusic() {
    if (muted || musicSuspended || !music.paused) return;
    try {
      var p = music.play();
      // Before the first user gesture browsers reject this — harmless:
      // the gesture listeners below call unlock() -> startMusic() again.
      if (p && typeof p.catch === "function") p.catch(function () { /* wait for a gesture */ });
    } catch (e) { /* wait for a gesture */ }
  }

  function unlock() {
    // Call from a pointer/keydown handler. Resuming/creating the context here
    // satisfies autoplay policies; clip <audio> elements work after interaction too.
    try {
      if (!audioCtx) {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (AC) audioCtx = new AC();
      }
      if (audioCtx && audioCtx.state === "suspended") audioCtx.resume();
    } catch (e) { /* audio is optional */ }
    startMusic(); // a gesture is exactly what the background song needs
  }

  function pickRandom(list, type) {
    if (list.length === 1) return list[0];
    var src;
    do { src = list[Math.floor(Math.random() * list.length)]; } while (src === lastPlayed[type]);
    return src;
  }

  /** Cartoon fallback if a clip file is missing / cannot play. */
  function fallbackSound(kind) {
    if (muted) return;
    unlock();
    if (!audioCtx) return;
    try {
      var t = audioCtx.currentTime;
      var osc = audioCtx.createOscillator();
      var gain = audioCtx.createGain();
      osc.type = "triangle";
      if (kind === "sandwich") {          // wobbly boing
        osc.frequency.setValueAtTime(620, t);
        osc.frequency.exponentialRampToValueAtTime(180, t + 0.35);
      } else if (kind === "gameOver") {   // sad slide down
        osc.frequency.setValueAtTime(400, t);
        osc.frequency.exponentialRampToValueAtTime(110, t + 0.6);
      } else {                            // happy "yum" chirp
        osc.frequency.setValueAtTime(500, t);
        osc.frequency.exponentialRampToValueAtTime(980, t + 0.18);
      }
      gain.gain.setValueAtTime(0.22, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
      osc.connect(gain); gain.connect(audioCtx.destination);
      osc.start(t); osc.stop(t + 0.45);
    } catch (e) { /* stay silent rather than crash the game */ }
  }

  /**
   * Play a clip for `type` ("apple" | "sandwich" | "gameOver" | "start" | "click").
   * Polyphonic: a fresh element per call, so effects stack on top of each
   * other (turn footsteps over the music, scream over footsteps, etc.).
   * If the file fails to load/play, the synthesized fallback sound is used.
   */
  function play(type) {
    if (muted) return;
    var list = CLIPS[type] || CLIPS.apple;
    var src = pickRandom(list, type);
    lastPlayed[type] = src;

    while (activeSounds.length >= MAX_STACK) {
      var oldest = activeSounds.shift();
      oldest.onended = null;
      oldest.onerror = null;
      try { oldest.pause(); } catch (e) { /* ignore */ }
    }

    var snd = new Audio();
    snd.preload = "auto";
    snd.src = src;
    activeSounds.push(snd);

    function cleanup() {
      var i = activeSounds.indexOf(snd);
      if (i >= 0) activeSounds.splice(i, 1);
    }
    snd.onended = cleanup;

    var fellBack = false;
    function onFail(err) {
      if (fellBack) return;
      // AbortError = this element was paused mid-flight (e.g. mute) — normal.
      // NotAllowedError = autoplay policy blocked it (no gesture yet — the
      // synth fallback would be blocked too). MEDIA_ERR_ABORTED = same idea
      // via the error event. Only genuine load/decode failures fall back.
      if (err && (err.name === "AbortError" || err.name === "NotAllowedError")) { cleanup(); return; }
      if (snd.error && snd.error.code === 1) { cleanup(); return; }
      fellBack = true;
      cleanup();
      fallbackSound(type);
    }
    snd.onerror = function () { onFail(null); };

    var p = snd.play();
    if (p && typeof p.catch === "function") p.catch(onFail);
  }

  function setMuted(value) {
    muted = !!value;
    if (muted) {
      activeSounds.slice().forEach(function (snd) {
        try { snd.pause(); } catch (e) { /* ignore */ }
      });
      activeSounds.length = 0;
      try { music.pause(); } catch (e) { /* ignore */ }
    } else {
      startMusic();
    }
    try { localStorage.setItem(MUTE_KEY, muted ? "1" : "0"); } catch (e) { /* ignore */ }
    document.dispatchEvent(new CustomEvent("mutechange", { detail: { muted: muted } }));
  }

  function isMuted() { return muted; }

  // For the cheat-code video: silence everything (remembering whether the
  // song was on), then bring the song back when the video finishes.
  var musicWasPlaying = false;
  function pauseAll() {
    musicSuspended = true;
    musicWasPlaying = !music.paused && !muted;
    activeSounds.slice().forEach(function (snd) {
      try { snd.pause(); } catch (e) { /* ignore */ }
    });
    activeSounds.length = 0;
    try { music.pause(); } catch (e) { /* ignore */ }
  }

  function resumeAll() {
    musicSuspended = false;
    if (!muted && musicWasPlaying) startMusic();
    musicWasPlaying = false;
  }

  // Unlock audio on the first interaction anywhere (Play button counts, etc.).
  ["pointerdown", "keydown", "touchstart"].forEach(function (evt) {
    window.addEventListener(evt, unlock, { passive: true });
  });

  startMusic(); // try right away; if autoplay rules block it, first gesture starts it

  // Exposed for game.js (and for tinkering in the console).
  window.GameAudio = {
    play: play,
    unlock: unlock,
    setMuted: setMuted,
    isMuted: isMuted,
    startMusic: startMusic,
    pauseAll: pauseAll,
    resumeAll: resumeAll,
    activeCount: function () { return activeSounds.length; },
    MAX_STACK: MAX_STACK,
    music: music,
    MUSIC_SRC: MUSIC_SRC,
    CLIPS: CLIPS
  };
})();
