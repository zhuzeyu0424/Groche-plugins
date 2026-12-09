/* Connects the iMessage theme to Roche's wallpaper and shared voice player. */
(() => {
  'use strict';
  const slot = '__rocheIMessageVoiceMotion';
  window[slot]?.dispose();
  const id = 'roche-imessage-voice-motion';
  const rootSelector = '.chat-viewport-root';
  const cardSelector = '.chat-card--voice[data-card-type="voice"]';
  const playerSelector = 'audio#tts-audio-player';
  const marker = 'data-im-voice-playing';
  const wallpaperMarker = 'data-im-wallpaper-appearance';
  const aborter = new AbortController();
  const listen = {capture: true, signal: aborter.signal};
  const coreReaders = new Map();
  const wallpapers = new Map();
  let player = document.querySelector(playerSelector);
  if (!(player?.readyState >= 3 && !player.paused && !player.ended && player.currentTime > 0)) player = null;
  let marked = null;
  let frame = 0;
  let wallpaperFrame = 0;
  let revision = 0;

  function mark(card) {
    if (marked === card) return;
    marked?.removeAttribute(marker);
    marked = card;
    marked?.setAttribute(marker, '');
  }

  function readCore(url) {
    if (!coreReaders.has(url)) {
      // The minified export name can change. The inspected native reader is a
      // single comparison with the shared player's message key.
      const comparison = /^([\w$]+)=>[\w$]+(?:\.value|\[(?:["']value["']|[\w$]+\(\d+,"[^"\r\n]*"\))\])===\1$/;
      coreReaders.set(url, import(url).then(core => {
        const readers = Object.values(core).filter(value => typeof value === 'function' &&
          comparison.test(Function.prototype.toString.call(value)));
        return readers.length === 1 ? readers[0] : null;
      }).catch(() => null));
    }
    return coreReaders.get(url);
  }

  async function sync() {
    frame = 0;
    const active = player;
    const ticket = ++revision;
    if (document.hidden || !active?.isConnected || active.paused || active.ended || active.error) {
      mark(null);
      return;
    }
    const roots = [...document.querySelectorAll(rootSelector)].filter(root =>
      getComputedStyle(root).getPropertyValue('--im-wave-period').trim());
    if (!roots.length) { mark(null); return; }

    const resources = performance.getEntriesByType('resource').map(entry => entry.name);
    const preloads = [...document.querySelectorAll('link[rel="modulepreload"][href]')].map(link => link.href);
    const sources = new Set([...resources, ...preloads].filter(source => {
      const url = new URL(source, location.href);
      return url.origin === location.origin && /\/ai-core-[\w-]+\.js$/.test(url.pathname);
    }));
    const readers = (await Promise.all([...sources].map(readCore))).filter(Boolean);
    if (aborter.signal.aborted || ticket !== revision || player !== active || !active.isConnected || document.hidden) return;

    const cards = roots.flatMap(root => [...root.querySelectorAll(cardSelector)]);
    const card = cards.find(candidate => {
      const row = candidate.closest('[id^="msg-"]');
      if (!candidate.isConnected || !row) return false;
      return readers.some(read => {
        try { return read('tts_' + row.id.slice(4)) === true; }
        catch { return false; }
      });
    });
    mark(card || null);
  }

  function requestSync() {
    if (!frame && !aborter.signal.aborted) frame = requestAnimationFrame(sync);
  }

  function readWallpaper(root, style) {
    // Roche puts a single centered, cover-sized image on the viewport.
    const background = root.style.backgroundImage || style.backgroundImage;
    const match = background.match(/^url\((?:"([^"]*)"|'([^']*)'|([^()]*))\)$/);
    if (!match) return '';
    try {
      const url = new URL(match[1] ?? match[2] ?? match[3], location.href);
      return /^(https?:|blob:|data:)$/.test(url.protocol) ? url.href : '';
    } catch { return ''; }
  }

  function sampleWallpaper(root, image) {
    const width = root.clientWidth;
    const height = root.clientHeight;
    if (!width || !height || !image.naturalWidth || !image.naturalHeight) return null;
    const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight);
    const shownWidth = width / scale;
    const shownHeight = height / scale;
    const canvas = document.createElement('canvas');
    canvas.width = 24;
    canvas.height = 32;
    const context = canvas.getContext('2d', {willReadFrequently: true});
    if (!context) return null;
    try {
      context.drawImage(image, (image.naturalWidth - shownWidth) / 2,
        (image.naturalHeight - shownHeight) / 2, shownWidth, shownHeight, 0, 0, canvas.width, canvas.height);
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
      let brightness = 0;
      let coverage = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        const alpha = pixels[i + 3] / 255;
        brightness += alpha * (0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2]);
        coverage += alpha;
      }
      return coverage > canvas.width * canvas.height / 4 ? brightness / (255 * coverage) : null;
    } catch { return null; }
  }

  function applyWallpaper(root, state) {
    if (aborter.signal.aborted || !root.isConnected || wallpapers.get(root) !== state || !state.ready) return;
    const size = `${root.clientWidth}x${root.clientHeight}`;
    if (size !== state.size) {
      state.size = size;
      state.brightness = sampleWallpaper(root, state.image);
    }
    if (state.brightness === null) root.removeAttribute(wallpaperMarker);
    else root.setAttribute(wallpaperMarker, state.brightness >= state.threshold ? 'light' : 'dark');
  }

  function syncWallpapers() {
    wallpaperFrame = 0;
    const roots = document.querySelectorAll(rootSelector);
    for (const root of wallpapers.keys()) if (!root.isConnected) wallpapers.delete(root);
    for (const root of roots) {
      const style = getComputedStyle(root);
      const isAutomatic = style.getPropertyValue('--im-wallpaper-mode').trim().toLowerCase() === 'auto' &&
        style.getPropertyValue('--im-theme-mode').trim().replace(/\s+/g, ' ').toLowerCase() === 'light dark';
      const url = isAutomatic ? readWallpaper(root, style) : '';
      if (!url) {
        wallpapers.delete(root);
        root.removeAttribute(wallpaperMarker);
        continue;
      }
      const configured = style.getPropertyValue('--im-wallpaper-threshold').trim();
      const value = Number(configured);
      const threshold = configured && value >= 0 && value <= 1 ? value : .55;
      let state = wallpapers.get(root);
      if (state?.url === url) {
        state.threshold = threshold;
        applyWallpaper(root, state);
        continue;
      }
      root.removeAttribute(wallpaperMarker);
      const image = new Image();
      state = {url, image, threshold, ready: false, size: null, brightness: null};
      wallpapers.set(root, state);
      image.onload = () => { state.ready = true; applyWallpaper(root, state); };
      if (/^https?:/.test(url) && new URL(url).origin !== location.origin) image.crossOrigin = 'anonymous';
      image.src = url;
    }
  }

  function requestWallpaperSync() {
    if (!wallpaperFrame && !aborter.signal.aborted) wallpaperFrame = requestAnimationFrame(syncWallpapers);
  }

  function onMedia(event) {
    const target = event.target;
    if (!target.matches?.(playerSelector)) return;
    if (event.type === 'playing') {
      if (player !== target) mark(null);
      player = target;
      requestSync();
    } else if (player === target) {
      player = null;
      mark(null);
    }
  }

  for (const name of ['playing', 'waiting', 'pause', 'ended', 'error', 'emptied', 'abort']) {
    document.addEventListener(name, onMedia, listen);
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) mark(null);
    else {
      if (player) requestSync();
      requestWallpaperSync();
    }
  }, listen);
  window.addEventListener('resize', requestWallpaperSync, {signal: aborter.signal});
  const observer = new MutationObserver(records => {
    if (player && !player.isConnected) {
      player = null;
      mark(null);
    } else if (player) requestSync();
    const watched = `${rootSelector}, style, link[rel="stylesheet"]`;
    if (records.some(record => record.target.matches?.(watched) ||
      [...record.addedNodes, ...record.removedNodes].some(node => node.matches?.(watched) || node.querySelector?.(watched)))) {
      requestWallpaperSync();
    }
  });
  observer.observe(document.documentElement, {childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class']});

  window[slot] = {dispose() {
    aborter.abort();
    observer.disconnect();
    cancelAnimationFrame(frame);
    cancelAnimationFrame(wallpaperFrame);
    for (const root of wallpapers.keys()) root.removeAttribute(wallpaperMarker);
    wallpapers.clear();
    mark(null);
    delete window[slot];
  }};
  window.RochePlugin?.register({id, name: 'iMessage 全段语音波纹', version: '0.2.0'});
  if (player) requestSync();
  requestWallpaperSync();
})();
