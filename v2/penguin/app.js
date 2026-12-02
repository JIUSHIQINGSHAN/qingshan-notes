(() => {
  'use strict';
  const $ = selector => document.querySelector(selector);
  const $$ = selector => [...document.querySelectorAll(selector)];
  const poses = {
    front: { label: '正面', width: 1296, height: 1380, note: '很高兴遇见你。' },
    side: { label: '侧面', width: 1126, height: 1392, note: '圆圆的脸颊，藏不住的好奇。' },
    back: { label: '背面', width: 1228, height: 1362, note: '身后也有一片祥云。' }
  };
  const order = Object.keys(poses);
  const gallery = $('#gallery');
  const viewer = $('#viewer');
  const shareDialog = $('#share-dialog');
  const sizes = $('#main-image').sizes;
  let active = 'front', wanted = 'front', request = 0, viewerRequest = 0, failed = null, toastTimer;
  const modalStates = new Map();
  const file = name => `./assets/penguin-${name}.webp`;
  const alt = name => `穿着祥云青衫、系着珊瑚红绳的毛绒企鹅，${poses[name].label}视角`;

  async function prepare(name, full = false) {
    const pose = poses[name];
    const image = new Image(pose.width, pose.height);
    image.alt = alt(name);
    image.decoding = 'async';
    if (!full) {
      image.sizes = sizes;
      image.srcset = `./assets/penguin-${name}-480.webp 480w, ./assets/penguin-${name}-768.webp 768w, ${file(name)} ${pose.width}w`;
    }
    image.src = full ? file(name) : `./assets/penguin-${name}-768.webp`;
    if (typeof image.decode === 'function') await image.decode();
    else await new Promise((resolve, reject) => {
      if (image.complete) return image.naturalWidth ? resolve() : reject(new Error('Image unavailable'));
      image.onload = resolve;
      image.onerror = reject;
    });
    return image;
  }

  function replaceImage(id, image) {
    image.id = id;
    $('#' + id).replaceWith(image);
  }
  function setStatus(message, viewerMessage = message) {
    $('#gallery-status').textContent = message;
    $('#viewer-status').textContent = viewerMessage;
  }
  function clearFailure() {
    failed = null;
    $$('[data-retry]').forEach(button => { button.hidden = true; });
  }
  function failure(name, onlyFull = false) {
    failed = name;
    setStatus(onlyFull ? `${poses[active].label} · 当前显示清晰预览。` : `${poses[name].label}暂时打不开，保留上一张图片。`, onlyFull ? '原尺寸图片暂时打不开，当前显示清晰预览。' : `${poses[name].label}暂时打不开，保留上一张图片。`);
    $$('[data-retry]').forEach(button => { button.hidden = false; });
  }
  function syncPose() {
    $$('[data-pose]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.pose === active)));
    $$('[data-current-original]').forEach(anchor => { anchor.href = file(active); });
    $('.image-open').setAttribute('aria-label', `放大查看青衫企鹅，${poses[active].label}视角`);
    $('[data-view-number]').textContent = `0${order.indexOf(active) + 1} / 03`;
    setStatus(`${poses[active].label} · ${poses[active].note}`, `${poses[active].label} · 原尺寸图片`);
    clearFailure();
  }
  async function upgradeViewer() {
    const name = active, token = ++viewerRequest;
    $('#viewer-status').textContent = `${poses[name].label} · 正在打开原尺寸图片…`;
    try {
      const image = await prepare(name, true);
      if (token !== viewerRequest || !viewer.open || name !== active) return;
      replaceImage('viewer-image', image);
      $('#viewer-status').textContent = `${poses[name].label} · 原尺寸图片`;
    } catch {
      if (token === viewerRequest && viewer.open && name === active) failure(name, true);
    }
  }
  async function choosePose(name) {
    if (!Object.hasOwn(poses, name)) return;
    wanted = name;
    const token = ++request;
    gallery.setAttribute('aria-busy', 'true');
    setStatus(`正在打开${poses[name].label}…`);
    try {
      const image = await prepare(name);
      if (token !== request) return;
      active = name;
      ++viewerRequest;
      replaceImage('main-image', image);
      syncPose();
      if (viewer.open) {
        replaceImage('viewer-image', image.cloneNode(true));
        void upgradeViewer();
      }
    } catch {
      if (token === request) { wanted = active; failure(name); }
    } finally {
      if (token === request) gallery.removeAttribute('aria-busy');
    }
  }

  function canShowModal(dialog) { return typeof dialog.showModal === 'function'; }
  function showModal(dialog, opener) {
    modalStates.set(dialog, { opener, overflow: document.body.style.overflow, x: scrollX, y: scrollY });
    dialog.showModal();
    document.body.style.overflow = 'hidden';
  }
  for (const dialog of [viewer, shareDialog]) {
    let pointerOutside = false;
    const outside = event => {
      const rect = dialog.getBoundingClientRect();
      return event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom;
    };
    dialog.addEventListener('pointerdown', event => { pointerOutside = event.target === dialog && outside(event); });
    dialog.addEventListener('click', event => { if (pointerOutside && event.target === dialog && outside(event)) dialog.close(); pointerOutside = false; });
    dialog.addEventListener('close', () => {
      if (dialog === viewer) ++viewerRequest;
      const state = modalStates.get(dialog);
      modalStates.delete(dialog);
      if (!state) return;
      document.body.style.overflow = state.overflow;
      if (state.opener?.isConnected) state.opener.focus({ preventScroll: true });
      scrollTo({ left: state.x, top: state.y, behavior: 'instant' });
    });
  }
  $$('[data-close]').forEach(button => button.addEventListener('click', () => $('#' + button.dataset.close).close()));
  $$('[data-pose]').forEach(button => {
    button.disabled = false;
    button.addEventListener('click', () => { void choosePose(button.dataset.pose); });
  });
  $$('[data-retry]').forEach(button => button.addEventListener('click', () => { void choosePose(failed || active); }));
  $$('[data-open-viewer]').forEach(anchor => anchor.addEventListener('click', event => {
    if (!canShowModal(viewer) || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    replaceImage('viewer-image', $('#main-image').cloneNode(true));
    showModal(viewer, anchor);
    $('[data-close="viewer"]').focus();
    void upgradeViewer();
  }));
  function arrowKey(event) {
    if (event.altKey || event.metaKey || event.ctrlKey || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    const delta = event.key === 'ArrowRight' ? 1 : -1;
    void choosePose(order[(order.indexOf(wanted) + delta + order.length) % order.length]);
  }
  gallery.addEventListener('keydown', arrowKey);
  viewer.addEventListener('keydown', arrowKey);
  gallery.addEventListener('error', event => {
    if (event.target.id === 'main-image') failure(active);
  }, true);
  if ($('#main-image').complete && !$('#main-image').naturalWidth) failure(active);

  function showToast(message) {
    clearTimeout(toastTimer);
    $('#toast').textContent = message;
    $('#toast').hidden = false;
    toastTimer = setTimeout(() => { $('#toast').hidden = true; }, 4500);
  }
  function manualShare(opener) {
    const url = location.href;
    $('#share-url').value = url;
    if (canShowModal(shareDialog)) {
      showModal(shareDialog, opener);
      $('#share-url').focus();
      $('#share-url').select();
    } else {
      $('#share-fallback').hidden = false;
      $('#fallback-url').value = url;
      $('#fallback-url').focus();
      $('#fallback-url').select();
    }
  }
  $('[data-share]').disabled = false;
  $('[data-share]').addEventListener('click', async event => {
    const opener = event.currentTarget;
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(location.href);
      showToast('链接已复制，可以发给朋友了。');
    } catch { manualShare(opener); }
  });
  $('[data-copy]').addEventListener('click', async () => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(location.href);
      $('#share-status').textContent = '链接已复制，可以发给朋友了。';
    } catch {
      $('#share-status').textContent = '请选择上方地址，长按或按 Ctrl+C 复制。';
      $('#share-url').focus();
      $('#share-url').select();
    }
  });
})();
