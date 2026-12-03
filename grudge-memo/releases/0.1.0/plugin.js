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
  const VERSION = '0.1.0';
  const MARKER = '[ROCHE_GRUDGE_MEMO_V1]';
  const NOTE = [
    MARKER,
    '把这一批的第一条备忘录写成私下自用的「记仇小本本」，Title 精确写为记仇小本本。总条数和所有 MEMO 区块、日期格式仍以原要求为准，其余条目照常生成。',
    '用角色自己的第一人称。根据近期互动写一至三件确有依据的事，写清哪个小细节让自己介意、当时没说出口的话，或现在其实已经消气了。语气听起来像这个角色平常给自己写字，允许嘴硬、冷幽默或认真，把大小情绪写得合乎当时的关系。',
    '已经说开的一件事，可以把当时的想法划掉，再写一句现在怎么看。最近没有相关经历就记一句像角色会写的「今天没账可记」。避免凭空编出过错、旧账、心思、冲突或报复计划。正文写一到三个短段落。',
  ].join('\n');
  if (!window.RochePlugin?.register) return;
  window.__rocheGrudgeMemo?.dispose();

  let disposed = false;
  let seenInstalled = false;
  let storeRequest;
  let store;

  function addNote(text) {
    if (typeof text !== 'string' || text.includes(MARKER)) return null;
    if (!/^你正在模拟角色 [^\n\r]+ 生成手机备忘录。/.test(text.trimStart()) ||
        !text.includes('[[MEMO_START]]') || !text.includes('[[MEMO_END]]')) return null;
    return text + '\n\n' + NOTE;
  }

  function annotateSystem(container, key) {
    const content = container?.[key];
    if (typeof content === 'string') {
      const updated = addNote(content);
      if (!updated) return false;
      container[key] = updated;
      return true;
    }
    const blocks = Array.isArray(content) ? content : content?.parts;
    if (!Array.isArray(blocks)) return false;
    for (const block of blocks) {
      const updated = addNote(block?.text);
      if (updated) {
        block.text = updated;
        return true;
      }
    }
    return false;
  }

  function encode(text) {
    const bytes = new TextEncoder().encode(text);
    let binary = '';
    for (let offset = 0; offset < bytes.length; offset += 32768) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + 32768));
    }
    return btoa(binary);
  }

  function annotate(data, depth = 0) {
    if (!data || typeof data !== 'object' || depth > 3) return false;
    if (annotateSystem(data, 'system') || annotateSystem(data, 'system_instruction') ||
        annotateSystem(data, 'systemInstruction')) return true;
    for (const message of Array.isArray(data.messages) ? data.messages : []) {
      if (message?.role === 'system' && annotateSystem(message, 'content')) return true;
    }
    if (data.payload && annotate(data.payload, depth + 1)) return true;
    if (typeof data.url !== 'string' || !data.body) return false;
    let body = data.body;
    const asString = typeof body === 'string';
    const base64 = data.bodyEncoding === 'base64';
    if (asString) {
      if (base64) body = new TextDecoder().decode(Uint8Array.from(atob(body), character => character.charCodeAt(0)));
      body = JSON.parse(body);
    }
    if (!annotate(body, depth + 1)) return false;
    data.body = asString ? (base64 ? encode(JSON.stringify(body)) : JSON.stringify(body)) : body;
    if (data.headers) {
      const headers = new Headers(data.headers);
      headers.delete('content-length');
      data.headers = Object.fromEntries(headers);
    }
    return true;
  }

  async function prepare(input, init) {
    const request = input instanceof Request ? input : null;
    if (String(init?.method || request?.method || 'GET').toUpperCase() !== 'POST') return null;
    const headers = new Headers(init?.headers || request?.headers);
    if (!headers.get('content-type')?.includes('application/json')) return null;
    const raw = init?.body === undefined && request ? await request.clone().text() : init?.body;
    if (typeof raw !== 'string' || raw.length > 8 * 1024 * 1024) return null;
    if (!raw.includes('[[MEMO_START]]') && !raw.includes('"base64"')) return null;
    const data = JSON.parse(raw);
    if (!annotate(data)) return null;
    headers.delete('content-length');
    const next = { ...init, body: JSON.stringify(data), headers };
    return request ? { input: new Request(request, next) } : { input, init: next };
  }

  function installed() {
    const plugin = store?.installed.find(item => item.id === ID || item.registeredId === ID);
    if (plugin) seenInstalled = true;
    if (plugin) return plugin.enabled !== false;
    return !seenInstalled && !store?.ready;
  }

  function loadPluginState() {
    if (!storeRequest) {
      const resource = performance.getEntriesByType('resource').find(entry => {
        const url = new URL(entry.name);
        return url.origin === location.origin && /^\/assets\/ai-core-[\w-]+\.js$/.test(url.pathname);
      });
      if (!resource) return Promise.resolve();
      storeRequest = import(resource.name).then(module => {
        store = Object.values(module).find(value => value &&
          Array.isArray(value.installed) && Array.isArray(value.apps) && typeof value.ready === 'boolean');
        installed();
      }).catch(() => {});
    }
    return storeRequest;
  }

  const unregister = rocheFetchCoordinator().register(ID, next => async function (input, init) {
    if (disposed) return next.call(this, input, init);
    let prepared;
    try {
      prepared = await prepare(input, init);
    } catch {}
    if (!prepared) return next.call(this, input, init);
    await loadPluginState();
    if (!installed()) dispose();
    if (disposed) return next.call(this, input, init);
    return next.call(this, prepared.input, prepared.init);
  });

  function dispose() {
    disposed = true;
    unregister();
  }

  window.RochePlugin.register({ id: ID, name: NAME, version: VERSION });
  window.__rocheGrudgeMemo = { dispose };
  void loadPluginState();
})();

})();
