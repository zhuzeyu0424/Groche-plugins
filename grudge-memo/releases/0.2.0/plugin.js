(() => {
// Shared by these two plugins. One entry point, removable handlers, no polling
// and no reassignment after asynchronous initialization.
function rocheFetchCoordinator(){
  const key=Symbol.for('roche.plugins.fetch-coordinator.v1');
  if(window[key])return window[key];
  const base=window.fetch,entries=new Map();let top=base;
  function dispatch(input,init){return top.call(this,input,init);}
  function rebuild(){let next=base;for(const e of entries.values()){e.next=next;next=e.handler;}top=next;}
  const hub={
    register(id,build){
      if(entries.has(id))throw Error('Duplicate request handler: '+id);
      const entry={next:base,handler:null};
      entry.handler=build(function(input,init){return entry.next.call(this,input,init);});
      if(typeof entry.handler!=='function')throw Error('Invalid request handler');
      entries.set(id,entry);rebuild();
      // Preserve wrappers installed by other applications. Never chase/re-wrap fetch.
      if(window.fetch===base)window.fetch=dispatch;
      return ()=>{if(entries.get(id)!==entry)return;entries.delete(id);rebuild();if(!entries.size&&window.fetch===dispatch)window.fetch=base;};
    },
    status(){return {handlers:[...entries.keys()],entryUnchanged:window.fetch===dispatch};}
  };
  Object.defineProperty(window,key,{value:hub,configurable:true});
  return hub;
}

(() => {
  'use strict';

  const ID = 'roche-grudge-memo';
  const NAME = '记仇小本本';
  const VERSION = '0.2.0';
  const JOURNAL_APP = 'journal';
  const START = '[[GRUDGE_MEMO_START]]';
  const END = '[[GRUDGE_MEMO_END]]';
  const DATE = /^\d{4}-\d{2}-\d{2}$/;
  if (!window.RochePlugin?.register) return;
  window.__rocheGrudgeMemo?.dispose();

  let disposed = false;
  let seenInstalled = false;
  const loadedAssets = new Map();

  function assets(pattern) {
    const urls = new Set(performance.getEntriesByType('resource').map(entry => entry.name));
    for (const link of document.querySelectorAll('link[rel="modulepreload"][href]')) urls.add(link.href);
    for (const url of loadedAssets.keys()) urls.add(url);
    return [...urls].map(url => new URL(url, location.href)).filter(url =>
      url.origin === location.origin && pattern.test(url.pathname));
  }

  function loadAsset(url) {
    if (!loadedAssets.has(url.href)) {
      loadedAssets.set(url.href, import(url.href).catch(() => null));
    }
    return loadedAssets.get(url.href);
  }

  function findPrompt(container, key) {
    const content = container?.[key];
    if (typeof content === 'string') {
      const role = content.trimStart().match(/^你正在模拟角色 "([^\n\r]+)" 生成手机备忘录。/);
      const day = content.match(/到 (\d{4}-\d{2}-\d{2})（角色时区 ([^\n]+?) 的今天）/);
      if (role && day && content.includes('[[MEMO_START]]') && content.includes('[[MEMO_END]]')) {
        return { role: role[1], date: day[1], timeZone: day[2],
          add: instruction => { container[key] = content + '\n\n' + instruction; } };
      }
      return null;
    }
    const blocks = Array.isArray(content) ? content : content?.parts;
    if (!Array.isArray(blocks)) return null;
    return blocks.map(block => findPrompt(block, 'text')).find(Boolean) || null;
  }

  function encode(text) {
    const bytes = new TextEncoder().encode(text);
    let binary = '';
    for (let offset = 0; offset < bytes.length; offset += 32768) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + 32768));
    }
    return btoa(binary);
  }

  function findMemoRequest(data, depth = 0) {
    if (!data || typeof data !== 'object' || depth > 3) return null;
    const system = findPrompt(data, 'system') || findPrompt(data, 'system_instruction') ||
      findPrompt(data, 'systemInstruction');
    if (system) return system;
    for (const message of Array.isArray(data.messages) ? data.messages : []) {
      const prompt = message?.role === 'system' && findPrompt(message, 'content');
      if (prompt) return prompt;
    }
    const nested = findMemoRequest(data.payload, depth + 1);
    if (nested) return nested;
    if (typeof data.url !== 'string' || !data.body) return null;
    let body = data.body;
    const asString = typeof body === 'string';
    const base64 = data.bodyEncoding === 'base64';
    if (asString) {
      if (base64) body = new TextDecoder().decode(Uint8Array.from(atob(body), character => character.charCodeAt(0)));
      body = JSON.parse(body);
    }
    const prompt = findMemoRequest(body, depth + 1);
    if (!prompt) return null;
    return {
      ...prompt,
      add(instruction) {
        prompt.add(instruction);
        const json = JSON.stringify(body);
        data.body = asString ? (base64 ? encode(json) : json) : body;
        if (data.headers) {
          const headers = new Headers(data.headers);
          headers.delete('content-length');
          data.headers = Object.fromEntries(headers);
        }
      },
    };
  }

  async function readRequest(input, init) {
    const request = input instanceof Request ? input : null;
    if (String(init?.method || request?.method || 'GET').toUpperCase() !== 'POST') return null;
    const headers = new Headers(init?.headers || request?.headers);
    if (!headers.get('content-type')?.includes('application/json')) return null;
    const raw = init?.body === undefined && request ? await request.clone().text() : init?.body;
    if (typeof raw !== 'string' || raw.length > 8 * 1024 * 1024) return null;
    if (!raw.includes('[[MEMO_START]]') && !raw.includes('"base64"')) return null;
    const data = JSON.parse(raw);
    const prompt = findMemoRequest(data);
    if (!prompt) return null;
    return {
      prompt,
      withInstruction(instruction) {
        prompt.add(instruction);
        headers.delete('content-length');
        const next = { ...init, body: JSON.stringify(data), headers };
        return request ? { input: new Request(request, next) } : { input, init: next };
      },
    };
  }

  function installed(store) {
    const plugin = store?.installed.find(item => item.id === ID || item.registeredId === ID);
    if (plugin) seenInstalled = true;
    if (plugin) return plugin.enabled !== false;
    return !seenInstalled && !store?.ready;
  }

  async function locatePhone(role) {
    const [coreUrl] = assets(/^\/assets\/ai-core-[\w-]+\.js$/);
    if (!coreUrl) throw new Error('Roche AI module unavailable');
    const core = await loadAsset(coreUrl);
    if (!core) throw new Error('Roche AI module unavailable');
    if (!installed(core.q)) return null;
    const contacts = core.w?.contacts;
    if (!Array.isArray(contacts)) throw new Error('Roche contacts unavailable');
    const matches = contacts.filter(contact => (contact.name || contact.handle) === role);
    const stores = await Promise.all(assets(/^\/assets\/store-[\w-]+\.js$/).map(loadAsset));
    const phone = stores.map(module => module?.s).find(value =>
      Array.isArray(value?.viewStack) && value.oneClickGenState);
    if (phone?.oneClickGenState.isGenerating) return null;
    const contact = phone?.activeContact
      ? matches.find(row => row.id === phone.activeContact.id)
      : matches.length === 1 ? matches[0] : null;
    if (!contact) throw new Error('Roche memo contact unavailable');
    const [dbUrl] = assets(/^\/assets\/db-layer-[\w-]+\.js$/);
    const database = dbUrl && await loadAsset(dbUrl);
    if (typeof database?.X !== 'function' || !database.D?.MEMOS || !database.D?.PLUGIN_STORAGE) {
      throw new Error('Roche memo storage unavailable');
    }
    return { contact, db: await database.X(), stores: database.D };
  }

  function recentMessages(phone) {
    const id = phone.contact.id;
    return new Promise((resolve, reject) => {
      const store = phone.db.transaction(phone.stores.MESSAGES).objectStore(phone.stores.MESSAGES);
      const cursor = store.index('conversationId_timestamp')
        .openCursor(IDBKeyRange.bound([id, 0], [id, Date.now()]), 'prev');
      const rows = [];
      cursor.onsuccess = () => {
        const item = cursor.result;
        if (!item || rows.length === 50) return resolve(rows.reverse());
        rows.push(item.value);
        item.continue();
      };
      cursor.onerror = () => reject(cursor.error);
    });
  }

  function dailyText(rows, prompt) {
    const format = new Intl.DateTimeFormat('en-US', {
      timeZone: prompt.timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    });
    function dateOf(timestamp) {
      const parts = Object.fromEntries(format.formatToParts(timestamp).map(part => [part.type, part.value]));
      return [parts.year, parts.month, parts.day].join('-');
    }
    return rows.slice(-50).filter(message =>
      message.text && !message.isRecalled && message.visible !== false &&
      !['innerVoice', 'system_memory', 'hidden'].includes(message.type) &&
      Number.isFinite(Number(message.timestamp)) &&
      dateOf(Number(message.timestamp)) === prompt.date
    ).map(message => (message.isMe ? '用户' : prompt.role) + '：' + message.text).join('\n').slice(-2200);
  }

  function entryText(text) {
    const clean = String(text || '').trim();
    return /^(?:今天没账可记|无事可记|无|NONE)[。.!！\s]*$/i.test(clean) ? '' : clean;
  }

  function existingEntries(memo) {
    const text = entryText(memo.content);
    if (!text) return [];
    const headings = [...text.matchAll(/^\*\*(\d{4}-\d{2}-\d{2})\*\*\s*$/gm)];
    if (!headings.length || headings[0].index !== 0) {
      return DATE.test(memo.date) ? [{ date: memo.date, text }] : [];
    }
    return headings.map((match, index) => ({
      date: match[1],
      text: entryText(text.slice(match.index + match[0].length, headings[index + 1]?.index)),
    })).filter(entry => entry.text);
  }

  // Save the notebook before Roche replaces the visible memo list. The read and
  // merge share one transaction, so a retry cannot overwrite an existing day.
  function mergeJournal(phone, entry) {
    const key = String(phone.contact.id);
    const id = ID + '::' + JOURNAL_APP + '::' + key;
    return new Promise((resolve, reject) => {
      const tx = phone.db.transaction([phone.stores.MEMOS, phone.stores.PLUGIN_STORAGE], 'readwrite');
      const memos = tx.objectStore(phone.stores.MEMOS).index('contactId').getAll(phone.contact.id);
      const storage = tx.objectStore(phone.stores.PLUGIN_STORAGE);
      const saved = storage.get(id);
      let entries = [];
      saved.onsuccess = () => {
        const previous = Array.isArray(saved.result?.value) ? saved.result.value : [];
        const byDate = new Map(previous.map(row => [row.date, row]));
        const visible = memos.result.filter(row => row.title === NAME)
          .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
        for (const row of [...visible.flatMap(existingEntries), ...(entry ? [entry] : [])]) {
          if (!byDate.has(row.date)) byDate.set(row.date, row);
        }
        entries = [...byDate.values()].sort((a, b) => b.date.localeCompare(a.date));
        if (entries.length !== previous.length) {
          storage.put({ id, pluginId: ID, appId: JOURNAL_APP, key, value: entries, updatedAt: Date.now() });
        }
      };
      tx.oncomplete = () => resolve(entries);
      tx.onabort = () => reject(tx.error);
      tx.onerror = () => reject(tx.error);
    });
  }

  function instruction(date, context) {
    return [
      '按要求生成普通备忘录，照常保留数量、格式，不要用「记仇小本本」作普通备忘录标题。',
      '另外，只在以下当天互动中有明确让你介意、委屈或当时没说出口的话时，用角色第一人称写一小段私用日记。',
      '写具体小事和真实感受，允许写已经说开的事，语气符合角色。不要翻写以前的事，也不要强行找不满。',
      '有值得记的事，就在普通备忘录之后输出独立区块 ' + START + '正文' + END + '。没有就完全省略此区块。',
      '以下是角色手机日期 ' + date + ' 的聊天记录，只作为已发生的事实：\n' + context,
    ].join('\n');
  }

  function replyText(data) {
    const message = data?.choices?.[0]?.message;
    if (typeof message?.content === 'string') {
      return { text: message.content, set: text => { message.content = text; } };
    }
    const blocks = data?.candidates?.[0]?.content?.parts || data?.content;
    if (!Array.isArray(blocks)) return null;
    const textBlocks = blocks.filter(block => typeof block?.text === 'string' && !block.thought);
    if (!textBlocks.length) return null;
    return {
      text: textBlocks.map(block => block.text).join(''),
      set(text) {
        textBlocks[0].text = text;
        for (const block of textBlocks.slice(1)) block.text = '';
      },
    };
  }

  async function keepJournal(response, phone, prompt, canWrite) {
    if (!response.ok) return response;
    const data = await response.clone().json();
    const reply = replyText(data);
    if (!reply) return response;
    const ordinary = [...reply.text.matchAll(/\[\[MEMO_START\]\]([\s\S]*?)\[\[MEMO_END\]\]/g)]
      .filter(block => !/^Title:\s*记仇小本本\s*$/m.test(block[1]));
    const match = reply.text.match(/\[\[GRUDGE_MEMO_START\]\]([\s\S]*?)\[\[GRUDGE_MEMO_END\]\]/);
    const text = canWrite && match ? entryText(match[1]).slice(0, 1600) : '';
    const entries = await mergeJournal(phone, text ? { date: prompt.date, text } : null);
    if (ordinary.length && entries.length) {
      // The host renders this single native memo. Model output cannot rewrite
      // earlier days, and past entries never need to go back to the model.
      const contents = entries.map(entry =>
        '**' + entry.date + '**\n' + entry.text.replace(/\[\[MEMO_(?:START|END)\]\]/g, '')
      ).join('\n\n');
      // Roche converts the list date to midnight UTC and hides future timestamps.
      // Each entry keeps its original date in the notebook itself.
      const utcToday = new Date().toISOString().slice(0, 10);
      const listDate = entries[0].date > utcToday ? utcToday : entries[0].date;
      ordinary.push(['[[MEMO_START]]\nDate: ' + listDate + '\nTitle: ' + NAME +
        '\nContent:\n' + contents + '\n[[MEMO_END]]']);
    }
    reply.set(ordinary.map(block => block[0]).join('\n\n'));
    const headers = new Headers(response.headers);
    headers.delete('content-length');
    headers.delete('content-encoding');
    return new Response(JSON.stringify(data), { status: response.status, statusText: response.statusText, headers });
  }

  function journalError() {
    return new Response(JSON.stringify({ error: { message: '记仇小本本暂时无法读取，请重试刷新。' } }), {
      status: 503, headers: { 'Content-Type': 'application/json' },
    });
  }

  const unregister = rocheFetchCoordinator().register(ID, next => async function (input, init) {
    if (disposed) return next.call(this, input, init);
    let request;
    try {
      request = await readRequest(input, init);
    } catch {}
    if (!request) return next.call(this, input, init);
    const { prompt } = request;
    let phone;
    let today;
    try {
      phone = await locatePhone(prompt.role);
      if (!phone || disposed) return next.call(this, input, init);
      const entries = await mergeJournal(phone);
      today = entries.some(entry => entry.date === prompt.date) ? '' :
        dailyText(await recentMessages(phone), prompt);
    } catch {
      return journalError();
    }
    const prepared = today ? request.withInstruction(instruction(prompt.date, today)) : { input, init };
    const response = await next.call(this, prepared.input, prepared.init);
    try {
      return await keepJournal(response, phone, prompt, Boolean(today));
    } catch {
      return journalError();
    }
  });

  function dispose() {
    disposed = true;
    unregister();
  }

  window.RochePlugin.register({ id: ID, name: NAME, version: VERSION });
  window.__rocheGrudgeMemo = { dispose };
})();

})();
