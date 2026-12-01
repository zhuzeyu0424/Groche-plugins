(() => {
  'use strict';

  const ID = 'roche-photo-compress';
  const NAME = '照片自动压缩';
  const VERSION = '0.1.0';
  const MAX_EDGE = 1280;
  const MAX_BYTES = 512 * 1024;
  const FILE_INPUT = 'input[type="file"][accept="image/*"]:not([multiple])';
  const GALLERY = 'button[data-chat-plus-action="gallery"]';
  const TOGGLE = 'data-roche-photo-compress-toggle';
  const STATUS = 'data-roche-photo-compress-status';
  if (typeof window.RochePlugin?.register !== 'function') return;
  window.__rochePhotoCompress?.dispose();

  const owners = new WeakMap();
  const jobs = new WeakMap();
  const forwarded = new WeakSet();
  const statusTimers = new Map();
  let enabled = true;
  let frame = 0;
  let disposed = false;
  try {
    enabled = localStorage.getItem(ID) !== 'off';
  } catch {}

  function chatOwner(input) {
    const matches = owner => owner?.type?.__name === 'Chat' && owner.refs?.fileInput === input &&
      owner.props?.chatId && !owner.isUnmounted && !owner.isDeactivated;
    const cached = owners.get(input);
    if (matches(cached)) return cached;

    for (let owner = input.__vueParentComponent; owner; owner = owner.parent) {
      if (matches(owner)) {
        owners.set(input, owner);
        return owner;
      }
    }

    // Production Vue may omit the DOM-to-component pointer.
    const visited = new Set();
    function find(node) {
      if (!node || typeof node !== 'object' || visited.has(node)) return;
      visited.add(node);
      const instance = node.component;
      if (instance?.isUnmounted || instance?.isDeactivated) return;
      if (matches(instance)) return instance;
      const nested = find(instance?.subTree) || find(node.suspense?.activeBranch);
      if (nested) return nested;
      if (Array.isArray(node.children)) {
        for (const child of node.children) {
          const owner = find(child);
          if (owner) return owner;
        }
      }
    }
    for (let parent = input.parentElement; parent; parent = parent.parentElement) {
      const owner = find(parent._vnode || parent.__vue_app__?._container?._vnode);
      if (owner) {
        owners.set(input, owner);
        return owner;
      }
    }
  }

  function syncToggles() {
    for (const row of document.querySelectorAll(`[${TOGGLE}]`)) {
      row.shadowRoot.querySelector('input').checked = enabled;
    }
  }

  function mountToggles() {
    frame = 0;
    if (typeof DataTransfer !== 'function') return;
    for (const panel of document.querySelectorAll('.chat-plus-panel')) {
      if (panel.querySelector(`[${TOGGLE}]`) || !panel.querySelector(GALLERY)) continue;
      const input = panel.nextElementSibling;
      if (!input?.matches(FILE_INPUT) || !chatOwner(input)) continue;
      const row = document.createElement('div');
      row.setAttribute(TOGGLE, '');
      const root = row.attachShadow({ mode: 'open' });
      root.innerHTML = `<style>
        :host{display:block;margin-top:12px;border-top:1px solid color-mix(in srgb,currentColor 14%,transparent);font:inherit}
        label{min-height:44px;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:0 2px;
          font:inherit;font-size:.875rem;font-weight:600;cursor:pointer}
        input{flex:none;width:18px;height:18px;margin:0;accent-color:#52525b;cursor:pointer}
      </style><label><span>照片自动压缩</span><input type="checkbox"></label>`;
      const toggle = root.querySelector('input');
      toggle.checked = enabled;
      toggle.addEventListener('change', () => {
        enabled = toggle.checked;
        try {
          localStorage.setItem(ID, enabled ? 'on' : 'off');
        } catch {}
        syncToggles();
      });
      panel.append(row);
    }
  }

  function clearStatus(line) {
    if (!line?.hasAttribute(STATUS)) return;
    clearTimeout(statusTimers.get(line));
    statusTimers.delete(line);
    line.remove();
  }

  function showStatus(input, text, dismissAfter = 0) {
    let line = input.nextElementSibling;
    if (!line?.hasAttribute(STATUS)) {
      line = document.createElement('div');
      line.setAttribute(STATUS, '');
      line.setAttribute('role', 'status');
      line.style.cssText = 'padding:4px 16px 8px;font-size:.8125rem;font-weight:550;line-height:1.45;text-align:center';
      input.after(line);
    }
    clearTimeout(statusTimers.get(line));
    line.textContent = text;
    statusTimers.set(line, dismissAfter ? setTimeout(() => clearStatus(line), dismissAfter) : 0);
    for (const [node, timer] of statusTimers) {
      if (!node.isConnected) {
        clearTimeout(timer);
        statusTimers.delete(node);
      }
    }
  }

  async function compress(file) {
    const url = URL.createObjectURL(file);
    const image = new Image();
    const canvas = document.createElement('canvas');
    try {
      image.src = url;
      try {
        await image.decode();
      } catch {
        throw new Error('这张照片无法打开。可在相册另存为 JPEG 再选。');
      }
      const { naturalWidth: width, naturalHeight: height } = image;
      const longEdge = Math.max(width, height);
      if (!width || !height) throw new Error('无法读取照片尺寸，请重选。');
      if (longEdge <= MAX_EDGE && file.size <= MAX_BYTES && /^image\/(?:jpeg|png|webp)$/i.test(file.type)) {
        return file;
      }
      const context = canvas.getContext('2d', { alpha: false });
      if (!context) throw new Error('照片压缩失败，请重选。');
      for (const edge of [MAX_EDGE, 960, 720]) {
        const scale = Math.min(1, edge / longEdge);
        canvas.width = Math.max(1, Math.round(width * scale));
        canvas.height = Math.max(1, Math.round(height * scale));
        context.imageSmoothingQuality = 'high';
        context.fillStyle = '#fff';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        for (const quality of [.85, .72, .6]) {
          const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
          if (blob?.type === 'image/jpeg' && blob.size && blob.size <= MAX_BYTES) {
            const name = file.name.replace(/\.[^.]+$/, '') || 'photo';
            return new File([blob], name + '.jpg', { type: 'image/jpeg', lastModified: file.lastModified });
          }
        }
      }
      throw new Error('照片压缩失败，请重选。');
    } finally {
      canvas.width = canvas.height = 0;
      URL.revokeObjectURL(url);
    }
  }

  async function onPhotoChange(event) {
    const input = event.target;
    if (disposed || forwarded.has(event) || !input?.matches?.(FILE_INPUT) ||
        input.files?.length !== 1 || typeof DataTransfer !== 'function') return;
    const file = input.files[0];
    if ((!/^image\//i.test(file.type) && !/\.(?:jpe?g|png|webp|avif|heic|heif)$/i.test(file.name)) ||
        /(?:image\/gif|\.gif$)/i.test(file.type + file.name)) return;
    const owner = chatOwner(input);
    if (!owner) return;
    const chatId = owner.props.chatId;
    const previous = jobs.get(input);
    if (!enabled && previous?.chatId !== chatId) return;

    event.stopImmediatePropagation();
    input.value = '';
    if (previous?.chatId === chatId) {
      showStatus(input, '上一张照片正在压缩…');
      return;
    }
    const job = { chatId };
    const isCurrent = () => !disposed && input.isConnected && chatOwner(input) === owner &&
      owner.props.chatId === chatId && jobs.get(input) === job;
    jobs.set(input, job);
    showStatus(input, '正在压缩照片…');
    try {
      const photo = await compress(file);
      if (!isCurrent()) return;
      const transfer = new DataTransfer();
      transfer.items.add(photo);
      input.files = transfer.files;
      const nativeChange = new Event('change', { bubbles: true });
      forwarded.add(nativeChange);
      input.dispatchEvent(nativeChange);
      if (photo === file) clearStatus(input.nextElementSibling);
      else showStatus(input, '已压缩照片', 2200);
    } catch (error) {
      if (isCurrent()) showStatus(input, error?.message || '照片压缩失败，请重选。', 6500);
    } finally {
      if (jobs.get(input) === job) {
        if (!isCurrent()) clearStatus(input.nextElementSibling);
        jobs.delete(input);
      }
    }
  }

  const observer = new MutationObserver(() => {
    if (!frame) frame = requestAnimationFrame(mountToggles);
  });
  function dispose() {
    disposed = true;
    observer.disconnect();
    cancelAnimationFrame(frame);
    document.removeEventListener('change', onPhotoChange, true);
    for (const timer of statusTimers.values()) clearTimeout(timer);
    statusTimers.clear();
    document.querySelectorAll(`[${TOGGLE}],[${STATUS}]`).forEach(node => node.remove());
  }

  window.RochePlugin.register({ id: ID, name: NAME, version: VERSION });
  window.__rochePhotoCompress = { dispose };
  document.addEventListener('change', onPhotoChange, true);
  observer.observe(document.documentElement, { childList: true, subtree: true });
  mountToggles();
})();
