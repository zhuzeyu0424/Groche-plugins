/* Compact takeaway styling for native Roche gift cards. */
(() => {
  'use strict';

  const pluginId = 'roche-wechat-takeaway';
  const version = '0.1.2';
  const instance = '__rocheWeChatTakeaway';
  window[instance]?.dispose();

  const rootSelector = '.chat-viewport-root';
  const cardSelector = '.checkout-card[data-card-type="checkout_gift"]';
  const marker = 'data-wx-takeaway-card';
  const own = 'data-wx-takeaway-owned';
  const chineseFood = /奶茶|奶盖|珍珠奶|果茶|柠檬茶|拿铁|卡布奇诺|美式咖啡|热可可|牛奶|燕麦奶|豆浆|蛋[挞撻]|可颂|泡芙|布丁|炸鸡|汉堡|薯条|披萨|寿司|饭团|盖饭|炒饭|拉[面麵]|面条|麵條|汤面|湯麵|拌[面麵]|炒[面麵]|牛肉[面麵]|鸡蛋[面麵]|乌冬|意大利[面麵]|米线|米粉|麻辣烫|关东煮|便当|沙拉|小笼包|燕麦粥|三明治/;
  const dessertOrSoup = /[炖燉](?:[鲜鮮]|蒸)?奶|双皮奶|雙皮奶|姜撞奶|薑撞奶|芋圆|芋圓|西米露|奶冻|奶凍|糖水|豆花|[汤湯][圆圓]|[云雲]吞|馄饨|餛飩|抄手|粉丝汤|粉絲湯|[饺餃]子|[锅鍋][贴貼]|[鱼魚]丸[汤湯]/;
  const englishFood = /\b(?:milk|bubble tea|boba tea|fruit tea|latte|cappuccino|(?:egg|custard) tarts?|croissants?|pudding|fried chicken|burgers?|pizzas?|sushi|ramen|noodles?|udon|pasta|spaghetti|bento|rice bowls?|fries|sandwich(?:es)?)\b/i;
  const merchandise = /礼盒|礼篮|礼包|套装|摆件|香薰|香水|面膜|贴纸|挂件|周边|玩具|模型|手办|抱枕|仿真|餐具|杯垫|奶壶|保温杯|马克杯|杯套|奶茶杯|奶茶机|咖啡杯|咖啡豆|咖啡机|冲泡|速溶|原料|兑换券|代金券|\b(?:gift|set|kit|voucher|coupon|candles?|perfume|keychains?|plush|toys?|makers?|machines?|mugs?|tumblers?|stickers?|powder|beans|frothers?|jugs?|pitchers?|ceramic|porcelain|cookbooks?|pool noodles?)\b/i;

  const style = document.createElement('style');
  style.setAttribute(own, '');
  style.textContent = `
${rootSelector} ${cardSelector}[${marker}] {
  box-sizing:border-box!important; width:248px!important; max-width:100%!important;
  min-width:0!important; min-height:0!important; padding:0!important;
  border:0!important; border-radius:10px!important; background:#fff!important;
  box-shadow:none!important; overflow:hidden!important; color:#1d1d1d!important;
}
${rootSelector} [${marker}]::before, ${rootSelector} [${marker}]::after { content:none!important; }
${rootSelector} [${marker}] > :is(.checkout-card__content,.checkout-card__corner) { display:none!important; }
${rootSelector} [${marker}]:focus-visible { outline:2px solid #6e5700; outline-offset:2px; }
${rootSelector} [${marker}] .wx-takeaway {
  display:block; width:100%; color:#1d1d1d; background:#fff; pointer-events:none; text-align:left;
  font:14px/1.45 var(--wx-font,-apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif);
}
${rootSelector} .wx-takeaway *, ${rootSelector} .wx-takeaway *::before, ${rootSelector} .wx-takeaway *::after { box-sizing:border-box; }
${rootSelector} .wx-takeaway__top {
  display:flex; align-items:center; gap:6px; min-height:29px; padding:5px 10px;
  background:#ffd100; color:#24200d; font-size:11px; font-weight:650;
}
${rootSelector} .wx-takeaway__bag {
  position:relative; display:block; flex:none; width:13px; height:14px;
  border:1.45px solid currentColor; border-radius:3px;
}
${rootSelector} .wx-takeaway__bag::before {
  content:""; position:absolute; left:3px; top:2px; width:4px; height:4px;
  border:1.2px solid currentColor; border-top:0; border-radius:0 0 4px 4px;
}
${rootSelector} .wx-takeaway__product { display:flex; align-items:center; gap:9px; padding:9px 10px 8px; }
${rootSelector} .wx-takeaway__thumb {
  display:grid; place-items:center; flex:none; width:46px; height:46px; overflow:hidden;
  background:#fff3cc; color:#6d5518; border-radius:7px;
}
${rootSelector} .wx-takeaway__thumb > img { width:100%!important; height:100%!important; display:block; object-fit:cover; }
${rootSelector} .wx-takeaway__thumb .wx-takeaway__bag { transform:scale(1.4); }
${rootSelector} .wx-takeaway__info { flex:1; min-width:0; }
${rootSelector} .wx-takeaway__title, ${rootSelector} .wx-takeaway__sender {
  display:block; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;
}
${rootSelector} .wx-takeaway__title { font-weight:650; line-height:1.35; }
${rootSelector} .wx-takeaway__qty { display:block; color:#666; font-size:11px; margin-top:3px; }
${rootSelector} .wx-takeaway__price {
  flex:none; font-size:20px; font-weight:650; line-height:1.25; white-space:nowrap;
  letter-spacing:-.3px; font-variant-numeric:tabular-nums;
}
${rootSelector} .wx-takeaway__price small { font-size:12px; font-weight:500; }
${rootSelector} .wx-takeaway__bottom {
  display:flex; align-items:center; justify-content:space-between; gap:6px;
  color:#666; font-size:11px; padding:0 10px 9px;
}
${rootSelector} .wx-takeaway__link { display:flex; align-items:center; gap:4px; color:#535353; white-space:nowrap; }
${rootSelector} .wx-takeaway__link::after {
  content:""; width:5px; height:5px; transform:rotate(-45deg); border-right:1.3px solid currentColor;
  border-bottom:1.3px solid currentColor; border-radius:1px;
}
${rootSelector} [${marker}]:hover .wx-takeaway__link { color:#171717; }
`;
  document.head.append(style);

  function node(tag, className, text) {
    const element = document.createElement(tag);
    element.className = `wx-takeaway${className ? '__' + className : ''}`;
    if (text) element.textContent = text;
    return element;
  }

  function bag() {
    const icon = node('span', 'bag');
    icon.setAttribute('aria-hidden', 'true');
    return icon;
  }

  function isFood(item) {
    if ([item.type, item.category?.type].includes('eats') || String(item.cartId || '').startsWith('eats-')) return true;
    if (item.type || item.category?.type) return false;
    const title = typeof item.title === 'string' ? item.title.normalize('NFKC').replace(/\s+/g, ' ').trim() : '';
    return !merchandise.test(title) && (chineseFood.test(title) || dessertOrSoup.test(title) || englishFood.test(title));
  }

  function imageUrl(value) {
    if (typeof value !== 'string' || !value.trim()) return null;
    if (/^data:image\/(?:png|jpe?g|webp|gif|avif);base64,/i.test(value)) return value;
    try {
      const url = new URL(value, location.href);
      if (['http:', 'https:'].includes(url.protocol)) return url.href;
      if (url.protocol === 'blob:' && url.origin === location.origin) return url.href;
    } catch (_) { /* An unavailable image gets a bag icon. */ }
    return null;
  }

  function viewData(message, card) {
    const data = message?.cardData;
    const items = data?.items;
    if (message?.type !== 'checkout_gift' || !Array.isArray(items) || !items.length) return null;
    if (!items.every(item => item && typeof item.title === 'string' && item.title.trim() && isFood(item))) return null;
    const total = data.total == null || data.total === '' ? NaN : Number(data.total);
    const displayedPrice = card.querySelector('.checkout-card__money')?.textContent.trim();
    const amount = Number.isFinite(total) && total >= 0 ? '¥' + total.toFixed(2) : displayedPrice || '';
    const quantity = items.reduce((sum, item) => {
      const number = Number(item.quantity);
      return sum + (Number.isSafeInteger(number) && number > 0 ? number : 1);
    }, 0);
    const sender = data.senderName || message.senderName;
    const label = message.isMe ? '你下的订单' : sender ? String(sender).trim() + ' 为你下单' : '为你下单';
    return {title: items[0].title.trim(), quantity, amount, label, image: imageUrl(items[0].image)};
  }

  function render(data) {
    const content = node('div');
    content.setAttribute(own, '');
    const top = node('div', 'top');
    top.append(bag(), node('span', 'brand', '美团外卖'));
    const product = node('div', 'product');
    const thumb = node('span', 'thumb');
    const icon = bag();
    thumb.append(icon);
    if (data.image) {
      const img = document.createElement('img');
      img.alt = '';
      img.decoding = 'async';
      img.referrerPolicy = 'no-referrer';
      img.addEventListener('load', () => icon.replaceWith(img), {once:true});
      img.src = data.image;
    }
    const info = node('span', 'info');
    info.append(node('span', 'title', data.title), node('span', 'qty', `共 ${data.quantity} 件`));
    product.append(thumb, info);
    if (data.amount) {
      const amount = node('span', 'price');
      const parts = data.amount.match(/^([¥￥])(\d+)(\.\d{2})$/);
      if (parts) amount.append(node('small', 'currency', parts[1]), parts[2], node('small', 'cents', parts[3]));
      else amount.textContent = data.amount;
      product.append(amount);
    }
    const bottom = node('div', 'bottom');
    bottom.append(node('span', 'sender', data.label), node('span', 'link', '查看订单'));
    content.append(top, product, bottom);
    return content;
  }

  function readMessages(ids) {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open('Roche_db');
      request.onupgradeneeded = () => request.transaction.abort();
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(Error('Database blocked'));
      request.onsuccess = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains('messages')) { db.close(); resolve(new Map()); return; }
        const tx = db.transaction('messages', 'readonly');
        const store = tx.objectStore('messages');
        const messages = new Map();
        tx.oncomplete = () => { db.close(); resolve(messages); };
        tx.onabort = tx.onerror = () => { db.close(); reject(tx.error); };
        for (const id of ids) {
          const item = store.get(id);
          item.onsuccess = () => {
            if (item.result) { messages.set(id, item.result); return; }
            const numericId = Number(id);
            if (!Number.isSafeInteger(numericId) || String(numericId) !== id) return;
            const alternative = store.get(numericId);
            alternative.onsuccess = () => { if (alternative.result) messages.set(id, alternative.result); };
          };
        }
      };
    });
  }

  const states = new WeakMap();
  const styled = new Set();
  let wechatRoots = new Set();
  let frame = 0;
  let stopped = false;

  function isSelecting(card) {
    const row = card.closest('.chat-message-row');
    return !!row?.querySelector('[role="checkbox"],input[type="checkbox"],[class~="w-[42px]"][class~="opacity-100"]');
  }

  function setKeyTarget(card, state, active) {
    if (state.keyTarget === active) return;
    state.keyTarget = active;
    if (active) {
      if (!card.hasAttribute('role')) card.setAttribute('role', 'button');
      if (!card.hasAttribute('tabindex')) card.tabIndex = 0;
      card.addEventListener('keydown', state.onKey);
    } else {
      if (state.role === null && card.getAttribute('role') === 'button') card.removeAttribute('role');
      if (state.tabIndex === null && card.getAttribute('tabindex') === '0') card.removeAttribute('tabindex');
      card.removeEventListener('keydown', state.onKey);
    }
  }

  function remove(card, state) {
    if (!state) return;
    if (state.content) {
      setKeyTarget(card, state, false);
      state.content.remove();
      card.removeAttribute(marker);
      styled.delete(card);
    }
    states.delete(card);
  }

  function decorate(card, state, data) {
    state.content = render(data);
    state.role = card.getAttribute('role');
    state.tabIndex = card.getAttribute('tabindex');
    state.onKey = event => {
      if (event.target !== card || !['Enter', ' '].includes(event.key) || isSelecting(card)) return;
      event.preventDefault();
      card.click();
    };
    card.append(state.content);
    card.setAttribute(marker, '');
    setKeyTarget(card, state, !isSelecting(card));
    styled.add(card);
  }

  function rowId(card) {
    const row = card.closest('.chat-message-row');
    const element = card.closest('[id^="msg-"]');
    return row && element && row.contains(element) ? element.id.slice(4) : '';
  }

  async function scan() {
    frame = 0;
    wechatRoots = new Set([...document.querySelectorAll(rootSelector)].filter(root => {
      const theme = getComputedStyle(root);
      return theme.getPropertyValue('--wx-canvas').trim() && theme.getPropertyValue('--wx-self').trim();
    }));
    for (const card of styled) {
      if (!card.isConnected || !card.matches(cardSelector) || !wechatRoots.has(card.closest(rootSelector))) remove(card, states.get(card));
    }
    const pending = new Map();
    const candidates = [...wechatRoots].flatMap(root => [...root.querySelectorAll(cardSelector)]);
    for (const card of candidates) {
      const id = rowId(card);
      const existing = states.get(card);
      if (existing && (existing.id !== id || (existing.content && existing.content.parentElement !== card))) remove(card, existing);
      if (!id) continue;
      const state = states.get(card);
      if (state) {
        if (state.content) setKeyTarget(card, state, !isSelecting(card));
        continue;
      }
      const next = {id};
      states.set(card, next);
      pending.set(card, next);
    }
    if (!pending.size) return;
    let messages;
    try { messages = await readMessages(new Set([...pending.values()].map(state => state.id))); }
    catch (_) { messages = new Map(); }
    if (stopped) return;
    let missing = false;
    for (const [card, state] of pending) {
      if (!card.isConnected || states.get(card) !== state || rowId(card) !== state.id) continue;
      if (!wechatRoots.has(card.closest(rootSelector))) { states.delete(card); continue; }
      const message = messages.get(state.id);
      const data = viewData(message, card);
      if (data) decorate(card, state, data);
      else if (!message) {
        states.delete(card);
        missing = true;
      }
    }
    if (missing && !retry && retriesRemaining > 0) {
      retriesRemaining--;
      retry = setTimeout(() => { retry = 0; schedule(); }, 900);
    }
  }

  let retry = 0;
  let retriesRemaining = 2;
  function schedule() {
    if (!stopped && !frame) frame = requestAnimationFrame(scan);
  }
  function affected(element) {
    return element?.matches(`${rootSelector},.chat-message-row,${cardSelector}`) ||
      !!element?.querySelector(`${rootSelector},${cardSelector}`);
  }
  const observer = new MutationObserver(records => {
    if (records.some(record => {
      const target = record.target.nodeType === 1 ? record.target : record.target.parentElement;
      if (!target) return false;
      if (target.closest(`[${own}]`)) return false;
      if (target.matches('style')) return true;
      if (record.type === 'attributes') {
        if (record.attributeName === 'style') return target.matches(rootSelector);
        return target.matches(rootSelector) || record.attributeName === 'id' || !!target.closest(`${rootSelector} .chat-message-row`);
      }
      const touched = [...record.addedNodes, ...record.removedNodes].filter(n => n.nodeType === 1 && !n.hasAttribute(own));
      return touched.some(element => affected(element) || element.matches('style')) || (touched.length > 0 && !!target.closest(rootSelector));
    })) {
      retriesRemaining = 2;
      schedule();
    }
  });
  observer.observe(document.documentElement, {childList:true, subtree:true, characterData:true, attributes:true, attributeFilter:['id','class','style','data-card-type']});

  function dispose() {
    stopped = true;
    observer.disconnect();
    cancelAnimationFrame(frame);
    clearTimeout(retry);
    for (const card of styled) remove(card, states.get(card));
    style.remove();
    delete window[instance];
  }
  window[instance] = {dispose};
  window.RochePlugin?.register({id:pluginId, name:'微信外卖小卡', version});
  schedule();
})();
