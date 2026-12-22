/* Local wallpaper glass and full-wave playback for the Roche iMessage theme. */
(() => {
  'use strict';
  const slot = '__rocheIMessageVoiceMotion';
  window[slot]?.dispose();
  const id = 'roche-imessage-voice-motion';
  const name = 'iMessage 稳定壁纸毛玻璃与全段语音';
  const version = '0.4.17';
  const rootSelector = '.chat-viewport-root';
  const cardSelector = '.chat-card--voice[data-card-type="voice"]';
  const playerSelector = 'audio#tts-audio-player';
  const marker = 'data-im-voice-playing';
  const wallpaperMarker = 'data-im-wallpaper-appearance';
  const themeMarker = 'data-im-frost-theme';
  const surfaceMarker = 'data-im-frost-surface';
  const textureProp = '--im-frost-wallpaper';
  const rimProp = '--im-frost-rim';
  const sizeProp = '--im-frost-wallpaper-size';
  const offsetProp = '--im-frost-offset';
  const washProp = '--im-frost-local-wash';
  const capsuleTone = 'data-im-capsule-tone';
  const receivedText = '.chat-bubble--text.chat-bubble--received > .message-text';
  const translatedText = ':has(> span:first-child > .translation-block):not(:has(strong,em,code,b,i,u,s,del,br))';
  const typingSelector = '.bubble-received:has(> div > .typing-dot)';
  const typingScope = rootSelector + '[' + themeMarker + '][' + wallpaperMarker + '] .chat-scroll-area ' +
    typingSelector + '[' + surfaceMarker + '="typing"]';
  const receivedVoice = '.chat-card--voice.chat-card--received';
  const quote = ':is(.chat-bubble,.chat-card,.chat-message-body) [class*="border-l-[2px]"]';
  const preview = rootSelector + '[' + themeMarker + '] .chat-scroll-area ' + quote + '[data-im-quote-author]';
  const receivedCards = [
    '.chat-card--received:not(.chat-card--sent,.chat-card--voice,.chat-card--image,.chat-card--sticker)',
    '.chat-card--image.chat-card--received > .image-card--generating',
    '.chat-message--received .roche-plugin-message-card'
  ].join(',');
  const footerSelector = '.legacy-bottom-bar, .chat-input-bar';
  const controls = '.chat-header:has(.chat-header-title) .chat-header__inner, .chat-header .chat-header-title, ' +
    '.chat-header .chat-header-button--settings, .chat-input-bar .chat-input-plus, .chat-input-bar .chat-input-field';
  const aborter = new AbortController();
  const listen = {capture: true, signal: aborter.signal};
  const coreReaders = new Map();
  const wallpapers = new Map();
  const wallpaperCache = new Map();
  const pendingWallpapers = new Map();
  const wallpaperCacheLimit = 3;
  const themeRoots = new Map();
  // Windows WebKit accepts the property but can leave the text behind controls sharp.
  const liveControls = (CSS.supports('backdrop-filter','blur(1px)') ||
    CSS.supports('-webkit-backdrop-filter','blur(1px)')) &&
    !(/^Win/.test(navigator.platform) && /AppleWebKit/.test(navigator.userAgent) &&
      !/Chrom(e|ium)\//.test(navigator.userAgent));
  const frostRadius = 4;
  const glassStyle = document.createElement('style');
  glassStyle.id = `${id}-glass`;
  glassStyle.textContent = `
    .chat-viewport-root[${themeMarker}] {
      --im-frost-bubble-wash: rgba(246,247,249,.70);
      --im-frost-bubble-base: #f5f5f7;
      --im-frost-bubble-edge: rgba(106,113,122,.24);
      --im-frost-control-wash: rgba(248,249,252,.85);
      --im-frost-control-base: #f8f8fa;
      --im-frost-control-edge: rgba(255,255,255,.70);
      --im-frost-control-rim: rgba(255,255,255,.65);
    }
    .chat-viewport-root[${themeMarker}] [${surfaceMarker}="bubble"] {
      --im-char-rim-paint: var(${rimProp}) var(${offsetProp}) / var(${sizeProp}) no-repeat;
    }
    @supports (color: light-dark(white, black)) {
      .chat-viewport-root[${themeMarker}] {
        --im-frost-bubble-wash: light-dark(rgba(246,247,249,.70), rgba(24,25,28,.64));
        --im-frost-bubble-base: light-dark(#f5f5f7, #242528);
        --im-frost-bubble-edge: light-dark(rgba(106,113,122,.24), rgba(230,232,238,.27));
        --im-frost-control-wash: light-dark(rgba(248,249,252,.85), rgba(13,14,17,.80));
        --im-frost-control-base: light-dark(#f8f8fa, #141518);
        --im-frost-control-edge: light-dark(rgba(255,255,255,.70), rgba(228,231,237,.17));
        --im-frost-control-rim: light-dark(rgba(255,255,255,.65), rgba(248,248,250,.09));
      }
    }
    .chat-viewport-root[${themeMarker}] ${receivedVoice}[${surfaceMarker}="bubble"],
    .chat-viewport-root[${themeMarker}] ${receivedText}[${surfaceMarker}="bubble"],
    .chat-viewport-root[${themeMarker}] ${receivedText}:has(> [${surfaceMarker}="bubble"]) {
      --im-incoming-edge: var(--im-frost-bubble-edge);
    }
    .chat-viewport-root[${themeMarker}] ${receivedText}[${surfaceMarker}="bubble"]::before,
    .chat-viewport-root[${themeMarker}] ${receivedText}${translatedText} > span:first-child[${surfaceMarker}="bubble"]::before,
    .chat-viewport-root[${themeMarker}] ${receivedVoice}[${surfaceMarker}="bubble"]::before {
      --im-frost-wash: var(--im-frost-local-wash, var(--im-frost-bubble-wash));
      background: linear-gradient(var(--im-frost-wash), var(--im-frost-wash)) 0 0 / 100% 100% no-repeat,
        var(${textureProp}) var(${offsetProp}) / var(${sizeProp}) no-repeat var(--im-frost-bubble-base) !important;
      opacity: 1 !important;
      -webkit-backdrop-filter: none !important;
      backdrop-filter: none !important;
    }
    /* Outrank the old direction-only CSS even when pasted after the plugin. */
    .chat-viewport-root[${themeMarker}] .chat-scroll-area {
      --im-quote-outline: var(--im-char-rim, rgba(51,61,76,.25));
    }
    ${preview}:not([${surfaceMarker}="quote"])::before {
      background: var(--im-quote-fill) !important;
    }
    ${preview} > span:nth-child(2) {
      color: var(--im-quiet-ink) !important;
      -webkit-text-fill-color: currentColor !important;
    }
    ${preview}[${surfaceMarker}="quote"] > span:nth-child(2) {
      color: var(--im-quote-glass-ink) !important;
    }
    .chat-viewport-root[${themeMarker}] ${quote}[${surfaceMarker}="quote"]::before,
    ${preview}[${surfaceMarker}="quote"]::before {
      --im-frost-wash: var(--im-frost-local-wash, var(--im-quote-glass-tint));
      background: linear-gradient(var(--im-frost-wash), var(--im-frost-wash)) 0 0 / 100% 100% no-repeat,
        var(${textureProp}) var(${offsetProp}) / var(${sizeProp}) no-repeat var(--im-quote-fill) !important;
      -webkit-backdrop-filter: none !important;
      backdrop-filter: none !important;
    }
    ${preview}[data-im-quote-author="user"]::before {
      background: var(--im-sent-surface, #0A84FF) !important;
    }
    ${preview}[data-im-quote-author="user"] > span:nth-child(2) {
      color: #fff !important;
    }
    .chat-viewport-root[${themeMarker}] .chat-scroll-area div:has(> [data-im-quote-author="user"]) {
      --im-quote-outline: transparent;
    }
    .chat-viewport-root[${themeMarker}] [${surfaceMarker}="card"] {
      --im-frost-wash: var(--im-frost-local-wash, var(--im-frost-bubble-wash));
      background: linear-gradient(var(--im-frost-wash), var(--im-frost-wash)) 0 0 / 100% 100% no-repeat border-box,
        var(${textureProp}) var(${offsetProp}) / var(${sizeProp}) no-repeat border-box var(--im-frost-bubble-base) !important;
      border-color: var(--im-frost-bubble-edge) !important;
      -webkit-backdrop-filter: none !important;
      backdrop-filter: none !important;
    }
    /* The two tail circles share the same wallpaper coordinates as the typing pill. */
    ${typingScope}, ${typingScope}::before, ${typingScope}::after {
      --im-frost-wash: var(--im-frost-local-wash, var(--im-frost-bubble-wash));
      background: linear-gradient(var(--im-frost-wash), var(--im-frost-wash)) 0 0 / 100% 100% no-repeat border-box,
        var(${textureProp}) var(${offsetProp}) / var(${sizeProp}) no-repeat border-box var(--im-frost-bubble-base) !important;
    }
    ${typingScope}::before {
      background-position: 0 0, calc(var(--im-typing-x) + 3px) calc(var(--im-typing-bottom) + 7px) !important;
    }
    ${typingScope}::after {
      background-position: 0 0, calc(var(--im-typing-x) + 9px) calc(var(--im-typing-bottom) - 5px) !important;
    }
    ${typingScope} > div > .typing-dot { background: #38383e !important; }
    .chat-viewport-root[${themeMarker}][${wallpaperMarker}="dark"] .chat-scroll-area
      ${typingSelector}[${surfaceMarker}="typing"] > div > .typing-dot { background: #f2f2f7 !important; }
    /* The Word theme owns capsule geometry. Only auto wallpaper rooms opt in. */
    .chat-viewport-root[${themeMarker}][${wallpaperMarker}] .chat-scroll-area {
      --im-message-fade: linear-gradient(to bottom, transparent 0, rgba(0,0,0,.18) calc(env(safe-area-inset-top) + 24px),
        #000 min(var(--chat-header-space,106px),var(--im-composer-fade-start,100%)),
        #000 var(--im-composer-fade-start,100%), rgba(0,0,0,.46) var(--im-composer-fade-mid,100%),
        transparent var(--im-composer-fade-end,100%));
      scroll-padding-bottom: auto !important;
    }
    .chat-viewport-root[${themeMarker}][${wallpaperMarker}] :is(.chat-header,.chat-input-bar) [${surfaceMarker}="control"][data-im-capsule-tone] {
      --im-control-ink: #111114;
      --im-unread-fill: #202022;
      --im-unread-ink: white;
      --im-hint-ink: #41444c;
      --im-glint: rgba(255,255,255,.69);
      --im-reflection: rgba(255,255,255,.48);
      --im-glass-edge: rgba(45,61,78,.21);
      color: var(--im-control-ink) !important;
      /* Match the incoming bubbles at the control's own wallpaper coordinates. */
      --im-frost-wash: var(--im-frost-local-wash, var(--im-frost-bubble-wash));
      background: linear-gradient(var(--im-frost-wash), var(--im-frost-wash)) 0 0 / 100% 100% no-repeat border-box,
        var(${textureProp}) var(${offsetProp}) / var(${sizeProp}) no-repeat border-box var(--im-frost-bubble-base) !important;
      border-color: var(--im-glass-edge) !important;
      box-shadow: inset .65px 1.15px 1.35px -.55px var(--im-glint),
        inset -.55px -.85px 1.2px -.5px var(--im-reflection), 0 2px 4px rgba(25,38,57,.10) !important;
      -webkit-backdrop-filter: none !important;
      backdrop-filter: none !important;
    }
    ${liveControls ? `
    .chat-viewport-root[${themeMarker}][${wallpaperMarker}] :is(.chat-header,.chat-input-bar) [${surfaceMarker}="control"][data-im-capsule-tone] {
      background: var(--im-frost-local-wash) border-box !important;
      -webkit-backdrop-filter: blur(var(--im-control-blur)) !important;
      backdrop-filter: blur(var(--im-control-blur)) !important;
    }
    /* A filter on the inner wrapper would reposition the absolutely placed title and camera. */
    .chat-viewport-root[${themeMarker}][${wallpaperMarker}] .chat-header .chat-header__inner[${surfaceMarker}="control"][data-im-capsule-tone] {
      background: transparent !important;
      -webkit-backdrop-filter: none !important;
      backdrop-filter: none !important;
    }
    .chat-viewport-root[${themeMarker}][${wallpaperMarker}] .chat-header .chat-header__inner[${surfaceMarker}="control"][data-im-capsule-tone]::before {
      content: "";
      position: absolute;
      pointer-events: none;
      left: var(--im-back-x); top: var(--im-back-y);
      width: var(--im-back-width); height: var(--im-back-height); border-radius: inherit;
      background: var(--im-frost-local-wash);
      -webkit-backdrop-filter: blur(var(--im-control-blur));
      backdrop-filter: blur(var(--im-control-blur));
      z-index: -1;
    }
    ` : ""}
    .chat-viewport-root[${themeMarker}][${wallpaperMarker}] :is(.chat-header,.chat-input-bar) [${surfaceMarker}="control"][data-im-capsule-tone="dark"] {
      --im-control-ink: #fff;
      --im-unread-fill: #fafafa;
      --im-unread-ink: #171717;
      --im-hint-ink: #e3e6ed;
      --im-glint: rgba(234,246,255,.43);
      --im-reflection: rgba(222,239,255,.28);
      --im-glass-edge: rgba(220,235,252,.31);
    }
    .chat-viewport-root[${themeMarker}] .chat-header .chat-header-profile,
    .chat-viewport-root[${themeMarker}] .chat-header .chat-header-profile .chat-header-title {
      max-width: min(60vw,300px) !important;
    }
    .chat-viewport-root[${themeMarker}] .chat-header .chat-header-profile .chat-header-title {
      position: relative !important;
      display: block !important;
      box-sizing: border-box !important;
      padding-inline: 25px !important;
      text-align: center !important;
    }
    .chat-viewport-root[${themeMarker}] .chat-header .chat-header-profile .chat-header-title::after {
      position: absolute;
      top: 50%;
      right: 10px;
      transform: translateY(-50%);
      pointer-events: none;
    }
    /* 转账单层细边与 Cash 标识对齐 */
    .chat-viewport-root[${themeMarker}] {
      --im-wallet-card-light-rim: rgba(48, 60, 78, .22);
      --im-wallet-card-received-rim: var(--im-wallet-card-light-rim);
    }
    @supports (color: light-dark(white, black)) {
      .chat-viewport-root[${themeMarker}] {
        --im-wallet-card-received-rim: light-dark(var(--im-wallet-card-light-rim), rgba(234, 240, 250, .27));
      }
    }
    .chat-viewport-root[${themeMarker}] :is(.chat-card.chat-card--transfer, .chat-card.chat-card--payment-notice) {
      --im-wallet-card-rim: var(--im-wallet-card-light-rim);
      border: 0 !important;
      box-shadow: inset 0 0 0 .65px var(--im-wallet-card-rim) !important;
    }
    .chat-viewport-root[${themeMarker}] :is(.chat-card.chat-card--transfer, .chat-card.chat-card--payment-notice).chat-card--received {
      --im-wallet-card-rim: var(--im-wallet-card-received-rim);
    }
    .chat-viewport-root[${themeMarker}] .chat-card:is(.chat-card--transfer, .chat-card--payment-notice)::after {
      border: 0 !important;
      inset: .65px;
    }
    .chat-viewport-root[${themeMarker}] .chat-card:is(.chat-card--transfer, .chat-card--payment-notice) > .justify-between > .flex {
      min-height: 16px;
      gap: 2.5px !important;
    }
    .chat-viewport-root[${themeMarker}] .chat-card:is(.chat-card--transfer, .chat-card--payment-notice) > .justify-between > .flex::before {
      width: 12px;
      height: 14px;
      flex-basis: 12px;
      transform: translateY(-.35px);
    }
    .chat-viewport-root[${themeMarker}] .chat-card:is(.chat-card--transfer, .chat-card--payment-notice) > .justify-between > .flex > span {
      display: flex;
      align-items: center;
    }
    .chat-viewport-root[${themeMarker}] .chat-card:is(.chat-card--transfer, .chat-card--payment-notice) > .justify-between > .flex > span::after {
      display: block;
      line-height: 16px;
    }

    /* 语音译文沿用语音原文排版；普通消息和引用译文保留原样。 */
    .chat-viewport-root[${themeMarker}] .chat-card--voice .voice-transcript-area .translation-content {
      font: inherit !important;
      letter-spacing: inherit !important;
      border-top: 0 !important;
      padding-top: 0 !important;
      overflow-wrap: anywhere;
    }
    .chat-viewport-root[${themeMarker}] .chat-card--voice .voice-transcript-area .translation-content,
    .chat-viewport-root[${themeMarker}] .chat-card--voice .voice-transcript-area .translation-content * {
      color: inherit !important;
      -webkit-text-fill-color: currentColor !important;
      -webkit-text-stroke: 0 transparent !important;
      text-shadow: none !important;
    }
    /* 礼物卡保留原有布局，只用转账卡的单层细边。 */
    .chat-viewport-root[${themeMarker}] .checkout-card.checkout-card--gift:is(.checkout-card--received, .checkout-card--sent, [data-card-type="checkout_gift"]) {
      --im-wallet-card-rim: var(--im-wallet-card-light-rim);
      border-color: transparent !important;
      box-shadow: inset 0 0 0 .65px var(--im-wallet-card-rim) !important;
    }
    .chat-viewport-root[${themeMarker}] .checkout-card.checkout-card--gift:is(.checkout-card--received, .chat-card--received) {
      --im-wallet-card-rim: var(--im-wallet-card-received-rim);
    }
  `;
  document.head.append(glassStyle);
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

  function coreSources() {
    const resources = performance.getEntriesByType('resource').map(entry => entry.name);
    const preloads = [...document.querySelectorAll('link[rel="modulepreload"][href]')].map(link => link.href);
    return new Set([...resources, ...preloads].filter(source => {
      const url = new URL(source, location.href);
      return url.origin === location.origin && /\/ai-core-[\w-]+\.js$/.test(url.pathname);
    }));
  }

  // A row's side belongs to the reply, never to its preview. Resolve the
  // preview from the same conversation, without adding chat data to the DOM.
  const quoteKey = value => String(value ?? '').trim();
  let quoteStore;
  async function getQuoteStore() {
    if (quoteStore) return quoteStore;
    for (const url of coreSources()) {
      try {
        const module = await import(url);
        const stores = new Set();
        for (const value of Object.values(module)) {
          const store = value?.store || value;
          if (store?.messages && Array.isArray(store.personas) && Array.isArray(store.contacts)) stores.add(store);
        }
        if (stores.size === 1) return quoteStore = [...stores][0];
      } catch { /* The local message index can still supply the original. */ }
    }
  }

  // Older pages may no longer be in the Vue store. Read only the requested
  // primary keys, never opening a new database or loading the full history.
  async function readQuoteRows(ids) {
    const rows = new Map();
    if (!ids.size) return rows;
    let db;
    try {
      if (!(await indexedDB.databases()).some(item => item.name === 'Roche_db')) return rows;
      db = await new Promise((resolve, reject) => {
        const request = indexedDB.open('Roche_db');
        request.onupgradeneeded = () => request.transaction.abort();
        request.onerror = () => reject(request.error);
        request.onsuccess = () => resolve(request.result);
      });
      await new Promise((resolve, reject) => {
        const tx = db.transaction('messages', 'readonly');
        tx.oncomplete = resolve;
        tx.onabort = () => reject(tx.error);
        const table = tx.objectStore('messages');
        for (const id of ids) {
          const request = table.get(id);
          request.onsuccess = () => {
            if (request.result) rows.set(quoteKey(id), request.result);
          };
        }
      });
    } catch { /* Storage may be unavailable in a restricted webview. */ }
    finally { db?.close(); }
    return rows;
  }

  function quoteIdentity(store, cid, messages) {
    const room = store?.conversations?.find(item => quoteKey(item.id) === cid);
    const local = room?.localSettings;
    const personaId = quoteKey(local?.myActivePersonaId || room?.myActivePersonaId || store?.activePersonaId);
    const me = store?.personas?.find(item => quoteKey(item.id) === personaId);
    const peers = new Set([room?.contactId, ...(room?.participants || [])].map(quoteKey).filter(Boolean));
    peers.delete('me');
    peers.delete(personaId);
    const names = new Map();
    function add(name, owner) {
      const key = quoteKey(name);
      if (!key || !owner || key === 'Unknown') return;
      names.set(key, names.has(key) && names.get(key) !== owner ? null : owner);
    }
    function author(row) {
      if (typeof row?.isMe === 'boolean') return row.isMe ? 'user' : 'peer';
      const id = quoteKey(row?.senderId);
      if (id === 'me' || (id && id === personaId)) return 'user';
      if (id && peers.has(id)) return 'peer';
    }
    function ownerOf(m) {
      const side = author(m);
      if (side === 'user') return 'user';
      const id = quoteKey(m.senderId);
      if (side === 'peer' && id) return 'peer:' + id;
    }
    add(me?.handle, 'user');
    add(me?.name, 'user');
    add(local?.myNicknameOverride, 'user');
    for (const m of messages) {
      const id = quoteKey(m.senderId);
      if (id && m.isMe === false) peers.add(id);
      add(m.senderName, ownerOf(m));
    }
    for (const person of store?.contacts || []) {
      if (!peers.has(quoteKey(person.id))) continue;
      const owner = 'peer:' + quoteKey(person.id);
      add(person.handle, owner);
      add(person.name, owner);
      add(local?.memberOverrides?.[person.id]?.nickname, owner);
    }
    return {author, fallback(ref, reply) {
      // For unknown_quote, require one local identity AND an exact earlier
      // message by that identity. A later echo or a partial string is not proof.
      const owner = names.get(quoteKey(ref.senderName));
      const text = quoteKey(ref.text);
      if (!owner || !text || quoteKey(ref.senderId)) return 'unknown';
      const end = messages.indexOf(reply);
      for (let i = end - 1; i >= 0; i--) {
        const m = messages[i];
        if (m.timestamp && reply.timestamp && m.timestamp > reply.timestamp) continue;
        if (ownerOf(m) === owner && quoteKey(m.text) === text &&
            (!ref.type || !m.type || m.type === ref.type)) return author(m);
      }
      return 'unknown';
    }};
  }

  function trackQuoteAuthors(scroll) {
    if (!scroll) return () => {};
    let generation = 0, scheduled = 0, marked = new Set();
    const marker = 'data-im-quote-author';
    function paint(el, side) {
      if (el.getAttribute(marker) !== side) el.setAttribute(marker, side);
    }
    async function update(ticket) {
      const elements = new Set(scroll.querySelectorAll(quote));
      for (const el of marked) if (!elements.has(el)) el.removeAttribute(marker);
      marked = elements;
      if (!elements.size) return;
      const current = () => ticket === generation && scroll.isConnected && !aborter.signal.aborted;
      const store = await getQuoteStore();
      if (!current()) return;
      const active = quoteKey(store?.aiRequestState?.activeConversationId || store?.notificationState?.activeChatId);
      const messages = active ? store?.messages?.[active] : null;
      const list = Array.isArray(messages) ? messages.filter(m => m && (!m.conversationId || quoteKey(m.conversationId) === active)) : [];
      const index = new Map(list.map(m => [quoteKey(m.id), m]));
      const previews = [];
      const missing = new Set();
      for (const el of elements) {
        const id = el.closest('[id^="msg-"]')?.id.slice(4);
        if (!id) { paint(el, 'unknown'); continue; }
        if (!index.has(id)) missing.add(id);
        previews.push({el, id});
      }
      const saved = await readQuoteRows(missing);
      if (!current()) return;
      const identity = quoteIdentity(store, active, list);
      const pending = [], needed = new Set();
      for (const {el, id} of previews) {
        const reply = index.get(id) || saved.get(id);
        const ref = reply?.replyTo;
        const cid = quoteKey(reply?.conversationId) || (index.has(id) ? active : '');
        const name = quoteKey(el.firstElementChild?.textContent);
        if (!ref || !cid || (active && active !== cid) ||
            (name && ref.senderName && name !== quoteKey(ref.senderName))) {
          paint(el, 'unknown');
          continue;
        }
        const key = quoteKey(ref.id);
        if (!key || key === 'unknown_quote') {
          paint(el, identity.author(ref) || (cid === active ? identity.fallback(ref, reply) : 'unknown'));
        } else if (key === id) {
          paint(el, 'unknown');
        } else if (index.has(key)) {
          paint(el, identity.author(index.get(key)) || identity.author(ref) || 'unknown');
        } else {
          needed.add(ref.id);
          pending.push({el, ref, cid, key});
        }
      }
      if (!pending.length) return;
      const originals = await readQuoteRows(needed);
      if (!current()) return;
      for (const {el, ref, cid, key} of pending) {
        const original = originals.get(key);
        if (original && quoteKey(original.conversationId) !== cid) paint(el, 'unknown');
        else paint(el, identity.author(original) || identity.author(ref) || 'unknown');
      }
    }
    function schedule() {
      generation++;
      if (!scheduled) scheduled = requestAnimationFrame(() => {
        scheduled = 0;
        const ticket = generation;
        update(ticket).catch(() => {
          if (ticket === generation) for (const el of marked) paint(el, 'unknown');
        });
      });
    }
    const observer = new MutationObserver(records => {
      if (records.some(record => record.type === 'attributes' ||
          (record.target.parentElement?.closest(quote) || record.target.matches?.(quote)) ||
          (record.type === 'childList' && [...record.addedNodes, ...record.removedNodes].some(node =>
            node.matches?.('[id^="msg-"],[class*="border-l-[2px]"]') ||
            node.querySelector?.('[id^="msg-"],[class*="border-l-[2px]"]'))))) schedule();
    });
    observer.observe(scroll, {subtree:true, childList:true, characterData:true, attributes:true, attributeFilter:['id']});
    schedule();
    return () => {
      generation++;
      cancelAnimationFrame(scheduled);
      observer.disconnect();
      for (const el of marked) el.removeAttribute(marker);
      marked.clear();
    };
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

    const sources = coreSources();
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
      if (url.protocol === 'data:') return /^data:image\//i.test(url.href) ? url.href : '';
      return /^(https?:|blob:)$/.test(url.protocol) ? url.href : '';
    } catch { return ''; }
  }

  function makeFrostTexture(image) {
    const scale = Math.min(1, 384 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    const width = canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    const height = canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d');
    if (!context) return null;
    try {
      context.drawImage(image, 0, 0, width, height);
      const pixels = context.getImageData(0, 0, width, height);
      const original = pixels.data.slice();
      const buffer = new Uint8ClampedArray(pixels.data.length);
      // Smooth small patterns, keep the larger areas of local wallpaper colour.
      const radius = frostRadius;
      for (let pass = 0; pass < 2; pass++) {
        for (const horizontal of [true, false]) {
          const source = horizontal ? pixels.data : buffer;
          const target = horizontal ? buffer : pixels.data;
          const lines = horizontal ? height : width;
          const length = horizontal ? width : height;
          const step = horizontal ? 4 : width * 4;
          for (let line = 0; line < lines; line++) {
            const start = line * (horizontal ? width * 4 : 4);
            for (let channel = 0; channel < 4; channel++) {
              const origin = start + channel;
              let sum = 0;
              for (let i = -radius; i <= radius; i++) {
                sum += source[origin + Math.min(length - 1, Math.max(0, i)) * step];
              }
              for (let i = 0; i < length; i++) {
                target[origin + i * step] = sum / (2 * radius + 1);
                sum += source[origin + Math.min(length - 1, i + radius + 1) * step] -
                  source[origin + Math.max(0, i - radius) * step];
              }
            }
          }
        }
      }
      return {width, height, brightness: imageLightness(original), pixels: pixels.data, original, materials: new Map()};
    } catch { return null; }
  }

  function loadWallpaper(url) {
    let pending = wallpaperCache.get(url) || pendingWallpapers.get(url);
    if (!pending) {
      pending = new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => {
          if (!image.naturalWidth || !image.naturalHeight) {
            reject(new Error('Wallpaper is empty'));
            return;
          }
          const texture = aborter.signal.aborted ? null : makeFrostTexture(image);
          resolve({image, texture});
        };
        image.onerror = () => reject(new Error('Wallpaper could not be loaded'));
        if (/^https?:/.test(url) && new URL(url).origin !== location.origin) image.crossOrigin = 'anonymous';
        image.src = url;
      });
      pendingWallpapers.set(url, pending);
      const finish = texture => {
        pendingWallpapers.delete(url);
        if (!texture && wallpaperCache.get(url) === pending) wallpaperCache.delete(url);
      };
      pending.then(result => finish(result.texture), () => finish(null));
    }
    wallpaperCache.delete(url);
    wallpaperCache.set(url, pending);
    if (wallpaperCache.size > wallpaperCacheLimit) wallpaperCache.delete(wallpaperCache.keys().next().value);
    return pending;
  }

  function resolveLength(value, available) {
    if (value?.endsWith('%')) return available * parseFloat(value) / 100;
    if (value?.endsWith('px')) return parseFloat(value);
    return null;
  }

  function wallpaperBounds(root, image) {
    const style = getComputedStyle(root);
    const box = root.getBoundingClientRect();
    const fixed = style.backgroundAttachment === 'fixed';
    const width = fixed ? window.innerWidth : box.width;
    const height = fixed ? window.innerHeight : box.height;
    if (!width || !height) return null;
    const ratio = image.naturalWidth / image.naturalHeight;
    let imageWidth;
    let imageHeight;
    if (style.backgroundSize === 'cover' || style.backgroundSize === 'contain') {
      const horizontal = width / image.naturalWidth;
      const vertical = height / image.naturalHeight;
      const scale = style.backgroundSize === 'cover' ? Math.max(horizontal, vertical) : Math.min(horizontal, vertical);
      imageWidth = image.naturalWidth * scale;
      imageHeight = image.naturalHeight * scale;
    } else {
      const [x, y] = style.backgroundSize.split(/\s+/);
      const w = resolveLength(x, width);
      const h = resolveLength(y, height);
      imageWidth = w ?? (h === null ? image.naturalWidth : h * ratio);
      imageHeight = h ?? imageWidth / ratio;
    }
    if (!(imageWidth > 0 && imageHeight > 0)) return null;
    const offsetX = resolveLength(style.backgroundPositionX, width - imageWidth);
    const offsetY = resolveLength(style.backgroundPositionY, height - imageHeight);
    return {
      x: (fixed ? 0 : box.left) + (offsetX ?? (width - imageWidth) / 2),
      y: (fixed ? 0 : box.top) + (offsetY ?? (height - imageHeight) / 2),
      width: imageWidth,
      height: imageHeight
    };
  }

  function putStyle(element, property, value) {
    if (element.style.getPropertyValue(property) !== value) element.style.setProperty(property, value);
  }

  function removeFrost(element) {
    if (element.getAttribute(surfaceMarker) === 'typing') {
      element.style.removeProperty('--im-typing-x');
      element.style.removeProperty('--im-typing-bottom');
    }
    if (element.hasAttribute(capsuleTone)) {
      for (const name of ['x','y','width','height']) element.style.removeProperty('--im-back-'+name);
      element.removeAttribute(capsuleTone);
    }
    element.style.removeProperty(washProp);
    element.removeAttribute(surfaceMarker);
    element.style.removeProperty(offsetProp);
  }

  const luma = (r, g, b) => .2126 * r + .7152 * g + .0722 * b;
  const linear = Array.from({length: 256}, (_, value) => {
    const channel = value / 255;
    return channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4;
  });
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

  function imageLightness(data) {
    let weight = 0, sum = 0;
    for (let i = 0; i < data.length; i += 4) {
      const alpha = data[i+3];
      weight += alpha;
      sum += alpha * luma(linear[data[i]], linear[data[i+1]], linear[data[i+2]]);
    }
    return weight ? sum / weight : null;
  }

  // Protect the text on high-contrast regions without dimming the whole bubble.
  function veilStrength(rgb, tint, light, minimum) {
    let lo = minimum, hi = 96;
    const readable = n => {
      const c = i => linear[Math.round(rgb[i] + (tint[i] - rgb[i]) * (n / 100))];
      const y = luma(c(0), c(1), c(2));
      return light ? y >= .207 : y <= .165;
    };
    if (readable(lo)) return lo;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (readable(mid)) hi = mid;
      else lo = mid + 1;
    }
    return lo;
  }

  // Choose one wash per wallpaper. Keep the actual texture moving behind it.
  // A black-text readability test alone lets pale bubbles vanish on near-white walls.
  function brightWash({original, brightness}) {
    const totals = [0, 0, 0];
    let weight = 0;
    for (let i = 0; i < original.length; i += 4) {
      const alpha = original[i+3];
      weight += alpha;
      for (let c = 0; c < 3; c++) totals[c] += alpha * linear[original[i+c]];
    }
    const encode = y => 255 * (y <= .0031308 ? 12.92*y : 1.055*y**(1/2.4) - .055);
    const mean = totals.map(sum => encode(sum / weight));
    const gray = encode(brightness);
    // Cool neutral with a little wallpaper hue. Calibrated on a pale blue background.
    const tint = [173,179,189].map((base, c) => clamp(Math.round(
      base + .33 * (gray - encode(.70)) + .4 * (mean[c] - gray)
    ), 0, 255));
    const target = (brightness + .05) / 1.40 - .05;
    let minimum = 58;
    while (minimum < 76) {
      const blended = mean.map((v,c) => linear[Math.round(v + (tint[c]-v)*minimum/100)]);
      if (luma(...blended) <= target) break;
      minimum++;
    }
    // Preserve the previous mean colour using a thinner, deeper blue-grey layer.
    const thin = Math.round(minimum * .72);
    const adjusted = mean.map((v,c) => clamp(Math.round(v + (tint[c]-v)*minimum/thin),0,255));
    return {tint: adjusted, minimum: thin};
  }

  function wallpaperTints(texture, tone) {
    const light = tone === 'light';
    const {tint, minimum} = light ? brightWash(texture)
      : {tint: [23,29,34], minimum: Math.round(31 + 27 * Math.min(1, texture.brightness / .55))};
    const base = light ? 255 : 0;
    const {pixels, width, height} = texture;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    const local = context.createImageData(width, height);
    const field = new Uint8Array(width * height);
    // Bake only the extra contrast into the wallpaper. No per-bubble maximum
    // that changes the entire fill when a small dark object scrolls into view.
    for (let i = 0; i < field.length; i++) {
      const alpha = pixels[4*i+3] / 255;
      const rgb = [0,1,2].map(c => pixels[4*i+c]*alpha + base*(1-alpha));
      field[i] = veilStrength(rgb, tint, light, minimum);
      const extra = (field[i] - minimum) / (100 - minimum);
      for (let c = 0; c < 3; c++) local.data[4*i+c] = rgb[c] + extra*(tint[c]-rgb[c]);
      local.data[4*i+3] = 255;
    }
    context.putImageData(local, 0, 0);
    return {
      url: canvas.toDataURL('image/png'),
      bubble: 'rgba(' + tint.join(',') + ',' + minimum/100 + ')',
      rim: makeRimTexture(texture, base, {tint, field})
    };
  }

  function makeRimTexture(texture, backdrop, {tint, field}) {
    const {width, height, original, pixels} = texture;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) return '';
    const edge = context.createImageData(width, height);
    const light = backdrop === 255;
    const [red, green, blue] = light ? [51, 61, 76] : [232, 238, 250];
    const low = light ? .11 : .12;
    const high = light ? .43 : .46;
    const onBase = (value, opacity) => value * opacity + backdrop * (1 - opacity);
    for (let i = 0; i < original.length; i += 4) {
      const sourceAlpha = original[i + 3] / 255;
      const blurAlpha = pixels[i + 3] / 255;
      const source = luma(
        linear[Math.round(onBase(original[i], sourceAlpha))],
        linear[Math.round(onBase(original[i + 1], sourceAlpha))],
        linear[Math.round(onBase(original[i + 2], sourceAlpha))]
      );
      const alpha = field[i/4] / 100;
      const fillChannel = channel => linear[Math.round(onBase(pixels[i + channel], blurAlpha) * (1 - alpha) + tint[channel] * alpha)];
      const fill = luma(fillChannel(0), fillChannel(1), fillChannel(2));
      const contrast = (Math.max(source, fill) + .05) / (Math.min(source, fill) + .05);
      const t = clamp((contrast - 1.12) / .57, 0, 1);
      const opacity = high - (high - low) * (t * t * (3 - 2 * t));
      edge.data[i] = red;
      edge.data[i + 1] = green;
      edge.data[i + 2] = blue;
      edge.data[i + 3] = Math.round(255 * opacity);
    }
    context.putImageData(edge, 0, 0);
    return canvas.toDataURL('image/png');
  }

  function trackMessageFade(root) {
    const scroll = root.querySelector('.chat-scroll-area');
    const footer = root.querySelector('.legacy-bottom-bar');
    const input = footer?.querySelector('.chat-input-bar');
    const stopQuotes = trackQuoteAuthors(scroll);
    const overlapMarker = 'data-im-composer-overlap';
    const overlapProp = '--im-composer-overlap';
    const properties = ['--im-composer-fade-start', '--im-composer-fade-mid',
      '--im-composer-fade-end', '--im-scroll-end-pad'];
    const field = input?.querySelector('.chat-input-field');
    function reset() {
      for (const property of properties) scroll?.style.removeProperty(property);
    }
    function setOverlap(value) {
      if (value > 0) {
        putStyle(footer, overlapProp, `${value}px`);
        if (!footer.hasAttribute(overlapMarker)) footer.setAttribute(overlapMarker, '');
      } else {
        footer.removeAttribute(overlapMarker);
        footer.style.removeProperty(overlapProp);
      }
    }
    function measure() {
      if (!scroll || !footer || !input) return;
      const oldOverlap = parseFloat(footer.style.getPropertyValue(overlapProp)) || 0;
      const oldPadding = scroll.style.getPropertyValue(properties[3]);
      const distance = scroll.scrollHeight - scroll.clientHeight;
      const atEnd = distance > 2 && distance - scroll.scrollTop <= 2;
      const rootStyle = getComputedStyle(root);
      const scrollStyle = getComputedStyle(scroll);
      const footerStyle = getComputedStyle(footer);
      const roomBox = root.getBoundingClientRect();
      let scrollBox = scroll.getBoundingClientRect();
      let footerBox = footer.getBoundingClientRect();
      let inputBox = input.getBoundingClientRect();
      const inFlow = scroll.parentElement === root && footer.parentElement === root &&
        rootStyle.display === 'flex' && rootStyle.flexDirection === 'column' &&
        Number(scrollStyle.flexGrow) > 0 && !['absolute', 'fixed'].includes(scrollStyle.position) &&
        !['absolute', 'fixed'].includes(footerStyle.position) &&
        footerStyle.getPropertyValue('--im-flow-composer').trim() === 'on';
      // The flex lane grows by the same amount as the footer's negative margin.
      // Keep the footer in flow so its bottom stays where Roche placed it.
      const adjacent = Math.abs(footerBox.top - (scrollBox.bottom - oldOverlap)) <= 8;
      const docked = Math.abs(footerBox.bottom - roomBox.bottom) <= 36;
      const overlap = inFlow && adjacent && docked && scrollBox.height >= 140 && inputBox.height
        ? Math.round(footerBox.height) : 0;
      if (overlap !== oldOverlap) {
        setOverlap(overlap);
        scrollBox = scroll.getBoundingClientRect();
        footerBox = footer.getBoundingClientRect();
        inputBox = input.getBoundingClientRect();
      }
      if (!scrollBox.height || !inputBox.height || inputBox.top >= scrollBox.bottom ||
          inputBox.top - scrollBox.top < Math.min(145, scrollBox.height * .42)) {
        reset();
        if (atEnd && (oldPadding || overlap !== oldOverlap)) scroll.scrollTop = scroll.scrollHeight;
        return;
      }
      if (field && root.hasAttribute(wallpaperMarker)) {
        const box = field.getBoundingClientRect();
        if (box.height && box.top < scrollBox.bottom && box.top > scrollBox.top) {
          // Keep the entire field over live messages. Fade only below its lower edge.
          const end = scrollBox.height;
          const start = Math.min(end, box.bottom - scrollBox.top);
          const gap = Math.ceil(scrollBox.bottom - box.top + box.height * .16);
          [start, start + (end - start) * .53, end, gap].forEach((value, index) =>
            putStyle(scroll, properties[index], Math.round(value) + 'px'));
          return;
        }
      }
      const inputTop = inputBox.top - scrollBox.top;
      const inputBottom = inputTop + inputBox.height;
      const footerBottom = footerBox.bottom - scrollBox.top;
      const stop = Math.round(clamp(clamp(footerBottom, inputBottom + 16, inputBottom + 56), 1, scrollBox.height));
      const start = Math.round(clamp(inputTop - 19, 0, stop - 1));
      const mid = Math.round(clamp(inputTop + inputBox.height * .68, start, stop));
      const pad = Math.round(Math.max(24, scrollBox.height - start + 8));
      [start, mid, stop, pad].forEach((value, index) =>
        putStyle(scroll, properties[index], `${Math.round(value)}px`));
      if (atEnd && (oldPadding !== `${pad}px` || overlap !== oldOverlap)) scroll.scrollTop = scroll.scrollHeight;
    }
    // Padding and overlap can resize the observed lane. Keep writes out of
    // the ResizeObserver delivery cycle, including during mode changes.
    let measureFrame = 0;
    const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(() => {
      if (!measureFrame) measureFrame = requestAnimationFrame(() => {
        measureFrame = 0;
        measure();
      });
    }) : null;
    if (scroll) resize?.observe(scroll);
    if (input) resize?.observe(input);
    if (field) resize?.observe(field);
    if (footer) resize?.observe(footer);
    measure();
    return {
      matches: () => scroll === root.querySelector('.chat-scroll-area') &&
        footer === root.querySelector('.legacy-bottom-bar') && input === footer?.querySelector('.chat-input-bar') &&
        field === input?.querySelector('.chat-input-field'),
      measure,
      dispose() {
        stopQuotes();
        resize?.disconnect();
        cancelAnimationFrame(measureFrame);
        if (footer) setOverlap(0);
        reset();
      }
    };
  }

  function makeFrostController(root, state) {
    const targets = new Map();
    const visible = new Set();
    const painted = new Set();
    const scrollArea = root.querySelector('.chat-scroll-area');
    const gestures = new AbortController();
    const touches = new Set();
    const quietPeriod = 160;
    const overscan = 48;
    const resized = typeof ResizeObserver === 'function' ? new ResizeObserver(requestFrost) : null;
    const intersections = typeof IntersectionObserver === 'function' ? new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting && targets.has(entry.target)) visible.add(entry.target);
        else {
          visible.delete(entry.target);
          lastPaint.delete(entry.target);
        }
      }
      requestFrost(false);
    }, {root: scrollArea || root, rootMargin: overscan + 'px 0px'}) : null;
    resized?.observe(root);
    const list = scrollArea?.querySelector('.message-list');
    if (list) resized?.observe(list);
    let frame = 0;
    let disposed = false;
    let chromeDirty = true;
    let previousWall;
    const quotesEnabled = () => getComputedStyle(root).getPropertyValue('--im-quote-glass').trim() === 'on';
    let showQuotes;
    let scanPending = false;
    let scanTimer = 0;
    let scanFrame = 0;
    let scrollSettlesAt = 0;

    // Keep history out of the hot path. Only reconcile a whole room on initial
    // setup, a change of theme/quote settings, or a change outside the list.
    const pending = new Set();
    const lastPaint = new WeakMap();
    let shapes = new WeakMap();

    function untrack(el) {
      if (!targets.delete(el)) return;
      intersections?.unobserve(el);
      resized?.unobserve(el);
      visible.delete(el);
      shapes.delete(el);
      lastPaint.delete(el);
      if (painted.delete(el)) removeFrost(el);
    }

    function track(el, kind, immediate) {
      if (targets.get(el) === kind) return;
      untrack(el);
      targets.set(el, kind);
      if (kind === 'control' || kind === 'typing') {
        visible.add(el);
        resized?.observe(el);
      } else {
        // Paint a newly received row before the first intersection callback.
        if (!intersections || immediate) visible.add(el);
        intersections?.observe(el);
      }
    }

    function reconcile(scope, full = false) {
      const next = new Map();
      const find = (selector, add) => {
        if (!full && scope.matches(selector)) add(scope);
        for (const node of scope.querySelectorAll(selector)) add(node);
      };
      find(receivedText, el => next.set(el.matches(translatedText) ? el.firstElementChild : el, 'bubble'));
      find(receivedVoice, el => next.set(el, 'bubble'));
      find(receivedCards, el => next.set(el, 'card'));
      if (showQuotes) find(quote, el => next.set(el, 'quote'));
      find(typingSelector, el => {
        if (scrollArea?.contains(el)) next.set(el, 'typing');
      });
      if (full) {
        find(controls, el => next.set(el, 'control'));
        for (const el of targets.keys()) if (!next.has(el)) untrack(el);
      } else {
        // Reused rows can change between text, translation, voice and cards.
        if (!next.has(scope)) untrack(scope);
        for (const el of scope.querySelectorAll('*')) {
          if (targets.has(el) && !next.has(el)) untrack(el);
        }
      }
      for (const [el, kind] of next) track(el, kind, !full && next.size <= 32);
    }

    function refreshTargets() {
      scanPending = false;
      pending.clear();
      showQuotes = quotesEnabled();
      reconcile(root, true);
      requestFrost();
    }

    function queueMessageChange(record) {
      const parent = record.target;
      if (record.type === 'childList') {
        for (const node of record.removedNodes) {
          if (node.nodeType !== 1 || root.contains(node)) continue;
          untrack(node);
          for (const el of node.querySelectorAll('*')) untrack(el);
        }
      }
      const row = parent.closest('.chat-message-row') ||
        parent.closest('.bubble-received,.chat-bubble,.chat-card,.chat-message-body');
      if (row) pending.add(row);
      else if (record.type === 'childList') {
        for (const node of record.addedNodes) if (node.nodeType === 1) pending.add(node);
      } else if (parent !== scrollArea && !parent.matches('.message-list')) {
        pending.add(parent);
      }
    }

    function reconcilePending() {
      for (const scope of pending) {
        if (!scrollArea?.contains(scope)) continue;
        let ancestor = scope.parentElement;
        while (ancestor && ancestor !== scrollArea && !pending.has(ancestor)) ancestor = ancestor.parentElement;
        if (!pending.has(ancestor)) reconcile(scope);
      }
      pending.clear();
    }

    let scrolling = false, settleTimer = 0, measureRows = true;
    let lastTop = 0, lastLeft = 0;
    function drawFrost() {
      frame = 0;
      if (disposed || document.hidden || !root.isConnected) return;
      // While the list simply translates, use its scroll delta once per frame.
      // Layout changes and rows entering the viewport still get real measurements.
      const top = scrollArea?.scrollTop || 0, left = scrollArea?.scrollLeft || 0;
      const translate = scrolling && !measureRows && !chromeDirty && !pending.size && !!previousWall;
      const shiftY = top - lastTop, shiftX = left - lastLeft;
      lastTop = top;
      lastLeft = left;
      measureRows = false;
      if (pending.size) reconcilePending();
      const wall = translate ? previousWall : wallpaperBounds(root, state.image);
      if (!wall) {
        previousWall = undefined;
        return;
      }
      const layoutChanged = !previousWall || ['x', 'y', 'width', 'height'].some(key => wall[key] !== previousWall[key]);
      const paintChrome = chromeDirty || layoutChanged;
      if (paintChrome) shapes = new WeakMap();
      previousWall = wall;
      chromeDirty = false;

      const positions = [];
      for (const target of visible) {
        const kind = targets.get(target);
        if (!kind || !root.contains(target)) continue;
        // A chat scroll moves messages; fixed room controls stay over the same wallpaper.
        if (!paintChrome && kind === 'control' && !scrollArea?.contains(target)) continue;
        const prev = lastPaint.get(target);
        if (translate && prev && prev.followsList && kind !== 'control') {
          if (shiftX || shiftY) positions.push({target, kind, prev,
            dx: prev.dx + shiftX, dy: prev.dy + shiftY,
            bottom: kind === 'typing' ? prev.bottom + shiftY : 0});
          continue;
        }
        const bounds = target.getBoundingClientRect();
        if (!bounds.width || !bounds.height) {
          lastPaint.delete(target);
          continue;
        }
        let x = bounds.left;
        let y = bounds.top;
        if (kind === 'bubble' || kind === 'quote') {
          let inset = shapes.get(target);
          if (!inset || inset.width !== bounds.width || inset.height !== bounds.height) {
            const shape = getComputedStyle(target, '::before');
            if (shape.content === 'none' || (kind !== 'quote' && !shape.getPropertyValue('--im-joined-shape').trim())) continue;
            inset = {
              width: bounds.width, height: bounds.height,
              x: target.clientLeft + (parseFloat(shape.left) || 0),
              y: target.clientTop + (parseFloat(shape.top) || 0)
            };
            shapes.set(target, inset);
          }
          x += inset.x;
          y += inset.y;
        }
        const dx = wall.x - x;
        const dy = wall.y - y;
        const bottom = kind === 'typing' ? wall.y - bounds.bottom : 0;
        const width = bounds.width, height = bounds.height;
        if (!layoutChanged && prev && prev.dx === dx && prev.dy === dy && prev.bottom === bottom &&
            prev.width === width && prev.height === height && prev.tone === state.tone) continue;
        const header = liveControls && kind === 'control' && target.matches('.chat-header__inner') ? target.closest('.chat-header').getBoundingClientRect() : null;
        positions.push({target, kind, dx, dy, bottom, width, height, header, backX: header && x-header.left, backY: header && y-header.top,
          followsList: kind !== 'control' && scrollArea?.contains(target)});
      }

      if (layoutChanged) {
        putStyle(root, sizeProp, `${wall.width.toFixed(2)}px ${wall.height.toFixed(2)}px`);
        if (liveControls) {
          // Two box passes per axis. Match their standard deviation in CSS pixels,
          // then soften the controls by one extra pixel at normal phone sizes.
          const scale = Math.max(wall.width / state.texture.width, wall.height / state.texture.height);
          const sigma = Math.sqrt(2 * frostRadius * (frostRadius + 1) / 3) * scale;
          putStyle(root, '--im-control-blur', clamp(sigma + 1, 2, 24).toFixed(2) + 'px');
        }
      }
      for (const {target, kind, dx, dy, bottom, width, height, header, backX, backY, prev, followsList} of positions) {
        if (kind === 'typing') {
          putStyle(target, '--im-typing-x', dx.toFixed(2) + 'px');
          putStyle(target, '--im-typing-bottom', bottom.toFixed(2) + 'px');
        }
        if (header) {
          putStyle(target, '--im-back-x', backX+'px');
          putStyle(target, '--im-back-y', backY+'px');
          putStyle(target, '--im-back-width', width+'px');
          putStyle(target, '--im-back-height', height+'px');
        }
        if (kind === 'control' && target.getAttribute(capsuleTone) !== state.tone) {
          target.setAttribute(capsuleTone, state.tone);
        }
        if (!prev) putStyle(target, washProp, state.texture.materials.get(state.tone).bubble);
        putStyle(target, offsetProp, `${dx.toFixed(2)}px ${dy.toFixed(2)}px`);
        if (prev) {
          prev.dx = dx;
          prev.dy = dy;
          prev.bottom = bottom;
          continue;
        }
        lastPaint.set(target, {dx, dy, bottom, width, height, followsList, tone: state.tone});
        if (!painted.has(target)) {
          target.setAttribute(surfaceMarker, kind);
          painted.add(target);
        }
      }
    }

    function requestFrost(includeChrome = true) {
      if (includeChrome) chromeDirty = true;
      if (!frame && !disposed) frame = requestAnimationFrame(drawFrost);
    }

    function flushScan() {
      clearTimeout(scanTimer);
      scanTimer = 0;
      if (!scanPending || touches.size || document.hidden) return;
      const remaining = scrollSettlesAt - performance.now();
      if (remaining > 0) {
        scanTimer = setTimeout(flushScan, Math.ceil(remaining));
        return;
      }
      scanPending = false;
      refreshTargets();
    }

    const gestureOptions = {capture: true, passive: true, signal: gestures.signal};
    root.addEventListener('scroll', event => {
      if (scrollArea && (event.target === scrollArea || scrollArea.contains(event.target))) {
        scrollSettlesAt = performance.now() + quietPeriod;
        scrolling = true;
        if (event.target !== scrollArea) measureRows = true;
        clearTimeout(settleTimer);
        settleTimer = setTimeout(() => {
          scrolling = false;
          requestFrost(false);
        }, 100);
        requestFrost(false);
      } else {
        requestFrost();
      }
    }, gestureOptions);
    root.addEventListener('touchstart', event => {
      if (scrollArea?.contains(event.target)) {
        for (const touch of event.changedTouches) touches.add(touch.identifier);
      }
    }, gestureOptions);
    function endTouches(event) {
      const hadTouches = touches.size > 0;
      for (const touch of event.changedTouches) touches.delete(touch.identifier);
      if (hadTouches && !touches.size) {
        scrollSettlesAt = performance.now() + quietPeriod;
        flushScan();
      }
    }
    document.addEventListener('touchend', endTouches, gestureOptions);
    document.addEventListener('touchcancel', endTouches, gestureOptions);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        touches.clear();
        return;
      }
      flushScan();
    }, {signal: gestures.signal});
    const changes = new MutationObserver(records => {
      let changedChrome = false;
      for (const record of records) {
        if (scrollArea?.contains(record.target)) {
          if (record.type === 'childList' || record.attributeName === 'class') queueMessageChange(record);
        } else {
          changedChrome = true;
          if (record.type === 'childList' || record.attributeName === 'class') scanPending = true;
        }
      }
      if (scanPending && !scanTimer && !scanFrame && !touches.size) {
        scanFrame = requestAnimationFrame(() => {
          scanFrame = 0;
          flushScan();
        });
      }
      measureRows = true;
      // Grouping can change the tail of the preceding message too.
      shapes = new WeakMap();
      requestFrost(changedChrome);
    });
    changes.observe(root, {subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'open', 'hidden']});
    refreshTargets();
    let paintedTone;
    return {
      matches() { return scrollArea === root.querySelector('.chat-scroll-area'); },
      request() {
        const firstPaint = !paintedTone;
        const changed = paintedTone !== state.tone;
        if (changed) {
          paintedTone = state.tone;
          const {materials} = state.texture;
          if (!materials.has(paintedTone)) materials.set(paintedTone, wallpaperTints(state.texture, paintedTone));
          const tints = materials.get(paintedTone);
          putStyle(root, textureProp, `url("${tints.url}")`);
          putStyle(root, washProp, tints.bubble);
          if (tints.rim) putStyle(root, rimProp, `url("${tints.rim}")`);
          else root.style.removeProperty(rimProp);
        }
        if (showQuotes !== quotesEnabled()) refreshTargets();
        if (changed) {
          // IntersectionObserver runs later. Seed only the visible rows at startup.
          if (firstPaint && intersections) {
            const viewport = (scrollArea || root).getBoundingClientRect();
            for (const [el, kind] of targets) {
              if (kind === 'control' || kind === 'typing') continue;
              const bounds = el.getBoundingClientRect();
              if (bounds.bottom >= viewport.top-overscan && bounds.top <= viewport.bottom+overscan) visible.add(el);
            }
          }
          cancelAnimationFrame(frame);
          chromeDirty = true;
          drawFrost();
        } else requestFrost();
      },
      dispose() {
        disposed = true;
        cancelAnimationFrame(frame);
        cancelAnimationFrame(scanFrame);
        clearTimeout(scanTimer);
        clearTimeout(settleTimer);
        pending.clear();
        gestures.abort();
        changes.disconnect();
        intersections?.disconnect();
        resized?.disconnect();
        for (const target of painted) removeFrost(target);
        root.style.removeProperty(sizeProp);
        root.style.removeProperty('--im-control-blur');
        root.style.removeProperty(textureProp);
        root.style.removeProperty(rimProp);
        root.style.removeProperty(washProp);
      }
    };
  }

  function wallpaperTone(texture, threshold) {
    return texture?.brightness == null
      ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
      : (texture.brightness >= threshold ? 'light' : 'dark');
  }

  function applyWallpaper(root, state) {
    if (aborter.signal.aborted || !root.isConnected || wallpapers.get(root) !== state || !state.ready) return;
    state.tone = wallpaperTone(state.texture, state.threshold);
    if (root.getAttribute(wallpaperMarker) !== state.tone) {
      root.setAttribute(wallpaperMarker, state.tone);
      themeRoots.get(root)?.measure();
    }
    if (state.glass && !state.glass.matches()) {
      state.glass.dispose();
      state.glass = null;
    }
    if (state.texture && !state.glass) state.glass = makeFrostController(root, state);
    state.glass?.request();
  }

  function clearWallpaper(root) {
    const current = wallpapers.get(root);
    current?.glass?.dispose();
    current?.previous?.dispose();
    wallpapers.delete(root);
    if (root.hasAttribute(wallpaperMarker)) {
      root.removeAttribute(wallpaperMarker);
      themeRoots.get(root)?.measure();
    }
  }

  function syncWallpapers() {
    wallpaperFrame = 0;
    const roots = document.querySelectorAll(rootSelector);
    for (const [root, fade] of themeRoots) {
      if (root.matches(rootSelector) && root.isConnected) continue;
      clearWallpaper(root);
      fade.dispose();
      root.removeAttribute(themeMarker);
      themeRoots.delete(root);
    }
    for (const root of roots) {
      const style = getComputedStyle(root);
      const isTheme = Boolean(style.getPropertyValue('--im-glass').trim() && style.getPropertyValue('--im-blue').trim());
      if (!isTheme) {
        clearWallpaper(root);
        themeRoots.get(root)?.dispose();
        root.removeAttribute(themeMarker);
        themeRoots.delete(root);
        continue;
      }
      let fade = themeRoots.get(root);
      if (!fade?.matches()) {
        fade?.dispose();
        fade = trackMessageFade(root);
        themeRoots.set(root, fade);
        root.setAttribute(themeMarker, '');
      }
      fade.measure();
      const isAutomatic = style.getPropertyValue('--im-wallpaper-mode').trim().toLowerCase() === 'auto' &&
        style.getPropertyValue('--im-theme-mode').trim().replace(/\s+/g, ' ').toLowerCase() === 'light dark' &&
        !['light', 'dark'].includes(root.getAttribute('data-im-appearance'));
      const url = isAutomatic ? readWallpaper(root, style) : '';
      if (!url) {
        clearWallpaper(root);
        continue;
      }
      // Old Word themes shipped .55 on the gamma-encoded scale.
      const legacy = style.getPropertyValue('--im-wallpaper-threshold').trim();
      const configured = style.getPropertyValue('--im-linear-threshold').trim() ||
        ([.55,.48].includes(Number(legacy)) ? '' : legacy);
      const value = Number(configured);
      const threshold = configured && value >= 0 && value <= 1 ? value : .70;
      let state = wallpapers.get(root);
      if (state?.url === url) {
        state.threshold = threshold;
        applyWallpaper(root, state);
        continue;
      }
      // Keep the existing frame while the replacement wallpaper is being decoded.
      state = {url, threshold, ready: false, previous: state?.glass || state?.previous};
      wallpapers.set(root, state);
      loadWallpaper(url).then(async ({image, texture}) => {
        if (aborter.signal.aborted || !root.isConnected || wallpapers.get(root) !== state) return;
        if (texture) {
          const tone = wallpaperTone(texture, state.threshold);
          if (!texture.materials.has(tone)) texture.materials.set(tone, wallpaperTints(texture, tone));
          const material = texture.materials.get(tone);
          if (!material.decoded) material.decoded = Promise.all([material.url,material.rim].filter(Boolean).map(src => {
            const preview = new Image();
            preview.src = src;
            return preview.decode?.().catch(() => {});
          }));
          await material.decoded;
        }
        if (aborter.signal.aborted || !root.isConnected || wallpapers.get(root) !== state) return;
        state.previous?.dispose();
        state.previous = null;
        state.image = image;
        state.texture = texture;
        state.ready = true;
        applyWallpaper(root, state);
      }).catch(() => {
        if (wallpapers.get(root) === state) clearWallpaper(root);
      });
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
  window.visualViewport?.addEventListener('resize', requestWallpaperSync, {signal: aborter.signal});
  const observer = new MutationObserver(records => {
    if (player && !player.isConnected) {
      player = null;
      mark(null);
    } else if (player) requestSync();
    const watched = `${rootSelector}, style, link[rel="stylesheet"], .chat-scroll-area, ${footerSelector}`;
    if (records.some(record => record.target.matches?.('style') ||
      (record.attributeName === 'style' && (record.target === document.documentElement || record.target === document.body)) ||
      (record.type === 'characterData' && record.target.parentElement?.matches('style')))) {
      requestWallpaperSync();
      return;
    }
    if (records.some(record => (record.attributeName !== 'style' || !record.target.matches?.('.chat-scroll-area')) &&
      (record.target.matches?.(watched) ||
      (record.attributeName === 'class' && record.target.querySelector?.(rootSelector)) ||
      [...record.addedNodes, ...record.removedNodes].some(node => node.matches?.(watched) || node.querySelector?.(watched))))) {
      requestWallpaperSync();
    }
  });
  observer.observe(document.documentElement, {childList: true, subtree: true, attributes: true, characterData: true,
    attributeFilter: ['style', 'class', 'data-im-appearance']});

  window[slot] = {dispose() {
    aborter.abort();
    observer.disconnect();
    cancelAnimationFrame(frame);
    cancelAnimationFrame(wallpaperFrame);
    for (const [root, fade] of themeRoots) {
      clearWallpaper(root);
      fade.dispose();
      root.removeAttribute(themeMarker);
    }
    themeRoots.clear();
    wallpaperCache.clear();
    pendingWallpapers.clear();
    glassStyle.remove();
    mark(null);
    delete window[slot];
  }};
  window.RochePlugin?.register({id, name, version});
  if (player) requestSync();
  requestWallpaperSync();
})();
