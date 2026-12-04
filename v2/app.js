(() => {
  'use strict';
  const $ = selector => document.querySelector(selector);
  const $$ = selector => Array.from(document.querySelectorAll(selector));
  const themeButton = $('[data-theme-toggle]');
  const preference = matchMedia('(prefers-color-scheme: dark)');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  // Preserve the early choice if storage becomes unreadable before this script loads.
  let chosenTheme = document.documentElement.dataset.themePreference || null;
  delete document.documentElement.dataset.themePreference;
  let unsavedTheme = false;
  function refreshThemePreference() {
    // A failed write must not undo this document's explicit choice on return.
    if (!unsavedTheme) {
      try {
        const saved = localStorage.getItem('qs-space-theme');
        chosenTheme = saved === 'light' || saved === 'dark' ? saved : null;
      } catch { /* Keep the current choice when browser storage cannot be read. */ }
    }
    applyTheme(chosenTheme || (preference.matches ? 'dark' : 'light'));
  }

  function applyTheme(theme) {
    document.documentElement.dataset.theme = theme;
    themeButton.disabled = false;
    themeButton.setAttribute('aria-pressed', String(theme === 'dark'));
    themeButton.setAttribute('aria-label', theme === 'dark' ? '切换为日间模式' : '切换为夜间模式');
    const color = $('meta[name="theme-color"]');
    color.content = theme === 'dark' ? '#14231f' : '#f5f6f2';
    color.removeAttribute('media');
  }
  refreshThemePreference();
  themeButton.addEventListener('click', () => {
    chosenTheme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    applyTheme(chosenTheme);
    try {
      localStorage.setItem('qs-space-theme', chosenTheme);
      unsavedTheme = false;
    } catch { unsavedTheme = true; }
    saveViewState();
  });
  preference.addEventListener('change', event => {
    if (!chosenTheme) applyTheme(event.matches ? 'dark' : 'light');
  });
  addEventListener('storage', event => {
    if (event.key !== null && event.key !== 'qs-space-theme') return;
    try { if (event.storageArea !== localStorage) return; } catch { return; }
    // Keep this document's explicit choice when it could not be persisted.
    refreshThemePreference();
  });

  // A shorter paper layout can clamp the screen's scroll position while printing.
  let printView = null;
  addEventListener('beforeprint', () => {
    printView = { x: scrollX, y: scrollY, focus: document.activeElement };
  });
  addEventListener('afterprint', () => {
    const view = printView;
    printView = null;
    if (!view) return;
    requestAnimationFrame(() => {
      if (view.focus?.isConnected) view.focus.focus({ preventScroll: true });
      scrollTo({ left: view.x, top: view.y, behavior: 'instant' });
    });
  });

  const poses = {
    front: { file: './assets/penguin-front.webp?v=hq-20261117', label: '正面', note: '正面 · 很高兴遇见你。' },
    side: { file: './assets/penguin-side.webp?v=hq-20261117', label: '侧面', note: '侧面 · 换个角度，想法也会不同。' },
    back: { file: './assets/penguin-back.webp?v=hq-20261117', label: '背面', note: '背面 · 祥云也藏在身后。' }
  };
  const poseOrder = Object.keys(poses);
  let heroPose = 'front';
  let studioPose = 'front';
  function saveViewState(scope, name) {
    try {
      const saved = history.state?.qsSpace;
      // Keep the other view's last success while a rebuilt image is still decoding.
      const view = {
        hero: Object.hasOwn(poses, saved?.hero) ? saved.hero : heroPose,
        studio: Object.hasOwn(poses, saved?.studio) ? saved.studio : studioPose,
        theme: chosenTheme
      };
      if (scope) view[scope] = name;
      history.replaceState({ ...history.state, qsSpace: view }, '');
    } catch { /* History storage may be unavailable; keep the current page usable. */ }
  }
  let heroRequest = 0;
  let heroPoseAnimation = null;
  function finishHeroPoseAnimation() {
    const animation = heroPoseAnimation;
    heroPoseAnimation = null;
    if (animation && ['running', 'pending', 'paused'].includes(animation.playState)) animation.finish();
  }
  reducedMotion.addEventListener('change', event => {
    if (event.matches) finishHeroPoseAnimation();
  });
  let studioRequest = 0;
  const imageCache = new Map();
  // Slow pose requests stop on their own instead of spinning the loading state forever.
  const IMAGE_TIMEOUT = 15000;
  const heroControls = $('.pose-switch');
  const studioControls = $('.studio-controls');
  heroControls.setAttribute('aria-busy', 'false');
  studioControls.setAttribute('aria-busy', 'false');
  $('[data-next-pose]').disabled = false;
  // Let the browser choose a display candidate; original files remain available.
  const originalWidths = { front: 1296, side: 1126, back: 1228 };
  function poseSources(name) {
    return './assets/penguin-' + name + '-480.webp 480w, ./assets/penguin-' + name + '-768.webp 768w, ' + poses[name].file + ' ' + originalWidths[name] + 'w';
  }
  function loadImage(name, target) {
    const sizes = target.sizes || Math.ceil(target.getBoundingClientRect().width) + 'px';
    const key = name + '/' + sizes + '/' + devicePixelRatio + '/' + Math.ceil(target.getBoundingClientRect().width);
    if (!imageCache.has(key)) {
      const promise = new Promise((resolve, reject) => {
        const image = new Image();
        let settled = false;
        const settle = (ok, error) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          if (ok) resolve({ sizes, srcset: poseSources(name) });
          else reject(error);
        };
        // A stalled request must release its cache slot so the next choice retries fresh.
        const timer = setTimeout(() => {
          image.onload = null;
          image.onerror = null;
          image.src = '';
          settle(false, new Error('Image timed out'));
        }, IMAGE_TIMEOUT);
        image.onload = async () => {
          try { await image.decode(); settle(true); }
          catch (error) { settle(false, error); }
        };
        image.onerror = () => settle(false, new Error('Image unavailable'));
        image.sizes = sizes;
        image.srcset = poseSources(name);
        image.src = poses[name].file;
      });
      imageCache.set(key, promise);
      promise.catch(() => imageCache.delete(key));
    }
    return imageCache.get(key);
  }
  async function setHeroPose(name) {
    if (!poses[name]) return;
    const request = ++heroRequest;
    const pose = poses[name];
    const status = $('[data-pose-status]');
    heroControls.setAttribute('aria-busy', 'true');
    status.textContent = '正在加载' + pose.label + '视角…';
    const slowHint = setTimeout(() => {
      if (request === heroRequest) status.textContent = '网络有点慢，仍在加载' + pose.label + '视角…';
    }, 4000);
    try {
      const loaded = await loadImage(name, $('#hero-penguin'));
      if (request !== heroRequest) return;
      const image = $('#hero-penguin');
      image.sizes = loaded.sizes;
      image.srcset = loaded.srcset;
      image.src = pose.file;
      // The selected candidate was decoded before this synchronous UI commit.
      image.alt = '穿着祥云青衫的小企鹅，' + pose.label + '视角';
      heroPose = name;
      saveViewState('hero', name);
      $$('[data-pose]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.pose === name)));
      status.textContent = '当前为' + pose.label + '视角';
      finishHeroPoseAnimation();
      if (!reducedMotion.matches && image.animate) {
        const animation = image.animate([{ opacity: .4, transform: 'translateY(5px)' }, { opacity: 1, transform: 'translateY(0)' }], { duration: 240, easing: 'ease-out' });
        heroPoseAnimation = animation;
        animation.addEventListener('finish', () => {
          if (heroPoseAnimation === animation) heroPoseAnimation = null;
        }, { once: true });
      }
    } catch (error) {
      if (request !== heroRequest) return;
      status.textContent = error?.message === 'Image timed out'
        ? '等了一会儿还没加载出来，已停下，仍显示' + poses[heroPose].label + '，可再点一次重试。'
        : pose.label + '视角加载失败，仍显示' + poses[heroPose].label + '，可再次选择重试。';
      notify('这个角度暂时加载不了，请稍后再试。');
    } finally {
      clearTimeout(slowHint);
      if (request === heroRequest) heroControls.setAttribute('aria-busy', 'false');
    }
  }
  $$('[data-pose]').forEach(button => button.addEventListener('click', () => setHeroPose(button.dataset.pose)));
  $('[data-next-pose]').addEventListener('click', () => setHeroPose(poseOrder[(poseOrder.indexOf(heroPose) + 1) % poseOrder.length]));

  async function setStudioPose(name) {
    if (!poses[name]) return;
    const request = ++studioRequest;
    const status = $('[data-studio-status]');
    studioControls.setAttribute('aria-busy', 'true');
    status.textContent = '正在加载' + poses[name].label + '视角…';
    const slowHint = setTimeout(() => {
      if (request === studioRequest) status.textContent = '网络有点慢，仍在加载' + poses[name].label + '视角…';
    }, 4000);
    try {
      const loaded = await loadImage(name, $('#studio-penguin'));
      if (request !== studioRequest) return;
      const image = $('#studio-penguin');
      image.sizes = loaded.sizes;
      image.srcset = loaded.srcset;
      image.src = poses[name].file;
      // The selected candidate was decoded before this synchronous UI commit.
      image.alt = '青衫企鹅，' + poses[name].label + '视角';
      studioPose = name;
      saveViewState('studio', name);
      $('[data-original-image]').href = poses[name].file;
      $$('[data-studio-pose]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.studioPose === name)));
      status.textContent = poses[name].note;
    } catch (error) {
      if (request !== studioRequest) return;
      status.textContent = error?.message === 'Image timed out'
        ? '等了一会儿还没加载出来，已停下，仍保留上一视角，可再点一次重试。'
        : '这个角度暂时加载不了，仍保留上一视角，可再次选择重试。';
      notify('这个角度暂时加载不了，请稍后再试。');
    } finally {
      clearTimeout(slowHint);
      if (request === studioRequest) studioControls.setAttribute('aria-busy', 'false');
    }
  }
  $$('[data-studio-pose]').forEach(button => button.addEventListener('click', () => setStudioPose(button.dataset.studioPose)));

  // A deliberate wheel input during an in-flight native fragment scroll takes control back.
  let fragmentNavigationCandidate = false;
  let fragmentScrollPending = false;
  let fragmentScrollStartY = 0;
  document.addEventListener('click', event => {
    const link = event.target.closest?.('a[href^="#"]');
    if (!link || event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const target = document.getElementById(decodeURIComponent(link.hash.slice(1)));
    if (!target) return;
    const style = getComputedStyle(document.documentElement);
    const pad = parseFloat(style.scrollPaddingTop) || 0;
    const targetY = Math.max(0, Math.min(document.documentElement.scrollHeight - innerHeight, target.getBoundingClientRect().top + scrollY - pad));
    if (Math.abs(targetY - scrollY) <= 1) return;
    fragmentNavigationCandidate = true;
    fragmentScrollPending = false;
    fragmentScrollStartY = scrollY;
  }, true);
  addEventListener('scroll', () => {
    if (fragmentNavigationCandidate && Math.abs(scrollY - fragmentScrollStartY) > 1) fragmentScrollPending = true;
  }, { passive: true });
  addEventListener('scrollend', () => { fragmentNavigationCandidate = false; fragmentScrollPending = false; });
  addEventListener('wheel', event => {
    if (!fragmentScrollPending || (!event.deltaX && !event.deltaY)) return;
    fragmentNavigationCandidate = false;
    fragmentScrollPending = false;
    if (event.cancelable) event.preventDefault();
    const scale = event.deltaMode === WheelEvent.DOM_DELTA_LINE
      ? parseFloat(getComputedStyle(document.body).lineHeight) || 24
      : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? innerHeight : 1;
    scrollTo({
      left: scrollX + event.deltaX * scale,
      top: scrollY + event.deltaY * scale,
      behavior: 'instant'
    });
  }, { capture: true, passive: false });

  const openers = new WeakMap();
  const navigatingDialogs = new WeakSet();
  let priorOverflow = '';
  let leaving = false;
  let shareRequest = 0;
  function openDialog(dialog, opener) {
    if (!dialog || dialog.open) return;
    // Opening a dialog supersedes any clipboard result still in flight.
    shareRequest++;
    openers.set(dialog, opener || document.activeElement);
    priorOverflow = document.body.style.overflow;
    dialog.showModal();
    document.body.style.overflow = 'hidden';
    dialog.querySelector('[data-close-dialog]')?.focus();
  }
  $$('[data-open-dialog]').forEach(button => button.addEventListener('click', () => openDialog(document.getElementById(button.dataset.openDialog), button)));
  // A shorter viewport must keep the active control inside the modal's scrollport.
  addEventListener('resize', () => {
    requestAnimationFrame(() => {
      const focused = document.activeElement;
      const dialog = focused?.closest('dialog[open]');
      if (!dialog) return;
      const bounds = dialog.getBoundingClientRect();
      const rect = focused.getBoundingClientRect();
      const top = bounds.top + dialog.clientTop + 8;
      const bottom = bounds.top + dialog.clientTop + dialog.clientHeight - 8;
      if (rect.top < top) dialog.scrollTop += rect.top - top;
      else if (rect.bottom > bottom) dialog.scrollTop += rect.bottom - bottom;
    });
  });
  $$('dialog').forEach(dialog => {
    dialog.querySelector('[data-close-dialog]')?.addEventListener('click', () => dialog.close());
    dialog.addEventListener('keydown', event => {
      if (event.key !== 'Tab') return;
      const targets = Array.from(dialog.querySelectorAll('button:not([disabled]), a[href], input:not([disabled]), [tabindex="0"]'))
        .filter(element => element.getClientRects().length > 0);
      const first = targets[0];
      const last = targets[targets.length - 1];
      if (!first) { event.preventDefault(); return; }
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault(); last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault(); first.focus();
      }
    });
    dialog.addEventListener('close', () => {
      document.body.style.overflow = priorOverflow;
      const opener = openers.get(dialog);
      const navigating = navigatingDialogs.delete(dialog);
      if (!leaving && !navigating && opener?.isConnected) opener.focus({ preventScroll: true });
    });
    let startedOutside = false;
    const outside = event => {
      const rect = dialog.getBoundingClientRect();
      return event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom;
    };
    dialog.addEventListener('pointerdown', event => { startedOutside = outside(event); });
    // Touch click coordinates can retain the start point; also check the release.
    dialog.addEventListener('pointerup', event => { startedOutside = startedOutside && outside(event); });
    dialog.addEventListener('pointercancel', () => { startedOutside = false; });
    dialog.addEventListener('click', event => {
      if (event.target === dialog && startedOutside && outside(event)) dialog.close();
      startedOutside = false;
    });
    dialog.querySelectorAll('[data-close-on-link]').forEach(link => link.addEventListener('click', event => {
      // Let an in-page navigation keep the browser's sequential focus starting point.
      if (!event.defaultPrevented && event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) navigatingDialogs.add(dialog);
      dialog.close();
    }));
  });

  let toastTimer;
  function notify(message) {
    const toast = $('[data-toast]');
    clearTimeout(toastTimer);
    toast.textContent = message;
    toast.classList.add('visible');
    toastTimer = setTimeout(() => toast.classList.remove('visible'), 3200);
  }
  // Preserve the successful UI for this history entry; the browser owns scroll restoration.
  addEventListener('pagehide', () => {
    leaving = true;
    shareRequest++;
    // A pending image must not commit after this document has left and later resumes.
    heroRequest++;
    studioRequest++;
    heroControls.setAttribute('aria-busy', 'false');
    studioControls.setAttribute('aria-busy', 'false');
    $('[data-pose-status]').textContent = '当前为' + poses[heroPose].label + '视角';
    $('[data-studio-status]').textContent = poses[studioPose].note;
    $$('dialog[open]').forEach(dialog => dialog.close());
    document.body.style.overflow = priorOverflow;
    clearTimeout(toastTimer);
    $('[data-toast]').classList.remove('visible');
    $('[data-toast]').textContent = '';
  });
  addEventListener('pageshow', event => {
    leaving = false;
    if (event.persisted) {
      refreshThemePreference();
      restoreViewState();
    }
  });
  function restoreViewState() {
    try {
      const saved = history.state?.qsSpace;
      if (saved) {
        // Theme preference belongs to storage/current memory, not an old history entry.
        if (Object.hasOwn(poses, saved.hero) && saved.hero !== heroPose) setHeroPose(saved.hero);
        if (Object.hasOwn(poses, saved.studio) && saved.studio !== studioPose) setStudioPose(saved.studio);
      }
    } catch { /* Restore is optional when history access is blocked. */ }
  }
  restoreViewState();

  $('[data-copy-link]').addEventListener('click', async event => {
    const opener = event.currentTarget;
    const request = ++shareRequest;
    const canonical = $('link[rel="canonical"]').href;
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(canonical);
      if (leaving || request !== shareRequest) return;
      notify('网址已复制，欢迎把这里分享给朋友。');
    } catch {
      if (leaving || request !== shareRequest) return;
      const input = $('#share-url');
      input.value = canonical;
      openDialog($('#share-dialog'), opener);
      input.focus();
      input.select();
    }
  });

  const realmsToggle = $('[data-realms-toggle]');
  const realmsMap = $('#five-realms-map');
  const realmRoute = $('[data-realm-route]');
  const realmCard = $('[data-realm-card]');
  const realmProjects = {
    lantai: { name: '兰台', kind: 'AI · MEMORY ENGINE', line: '给 AI 一个靠得住的长期记忆', url: 'https://github.com/JIUSHIQINGSHAN/Lantai' },
    router: { name: '10Router', kind: 'AI · GATEWAY', line: '在一个地方连上各家模型，额度与用量一眼看清。', url: 'https://github.com/JIUSHIQINGSHAN/10router' },
    init: { name: '项目初始化', kind: 'PROJECT-INIT · HANDOFF', line: '换一个 AI 接手，也能马上读懂项目的来龙去脉。', url: 'https://github.com/JIUSHIQINGSHAN/project-init' },
    suite: { name: '开发便携包', kind: 'DEV-SUITE · TOOLKIT', line: '一份装好就能带走的开发工具箱，中文菜单点数字就能用。', url: 'https://github.com/JIUSHIQINGSHAN/dev-suite' },
    space: { name: '青衫个人空间', kind: 'QINGSHAN · PERSONAL SPACE', line: '企鹅、项目和一些小互动，一点点长成更像自己的样子。', url: 'https://github.com/JIUSHIQINGSHAN/qingshan-notes' }
  };
  let selectedRealm = null;
  let realmOpenFrame = 0;
  function setRealmsOpen(open) {
    realmsToggle.setAttribute('aria-expanded', String(open));
    realmsToggle.setAttribute('aria-label', open ? '收起五境图' : '展开五境图');
    realmsToggle.querySelector('.realm-toggle-label').textContent = open ? '收起五境图' : '展开五境图';
    realmsToggle.querySelector('span[aria-hidden="true"]').textContent = open ? '↙' : '↗';
    realmsMap.classList.toggle('instant-motion', reducedMotion.matches);
    if (!open) {
      cancelAnimationFrame(realmOpenFrame);
      realmsMap.classList.remove('is-open');
      realmsMap.hidden = true;
      realmCard.hidden = true;
      realmsMap.classList.remove('has-selection');
      $('[data-character-stage]').classList.remove('has-realm-card');
      selectedRealm = null;
      realmRoute.setAttribute('d', '');
      $$('[data-realm-node]').forEach(button => button.setAttribute('aria-pressed', 'false'));
      return;
    }
    realmsMap.hidden = false;
    if (reducedMotion.matches) {
      realmsMap.classList.add('is-open');
      return;
    }
    realmsMap.classList.remove('is-open');
    cancelAnimationFrame(realmOpenFrame);
    realmOpenFrame = requestAnimationFrame(() => realmsMap.classList.add('is-open'));
  }
  function drawRealmRoute(button) {
    const svg = $('.realm-terrain');
    const svgBounds = svg.getBoundingClientRect();
    const nodeBounds = button.getBoundingClientRect();
    if (!svgBounds.width || !svgBounds.height) return;
    const endX = ((nodeBounds.left + nodeBounds.width / 2 - svgBounds.left) / svgBounds.width) * 700;
    const endY = ((nodeBounds.top + nodeBounds.height / 2 - svgBounds.top) / svgBounds.height) * 650;
    const startX = 350, startY = 325;
    const dx = endX - startX, dy = endY - startY;
    const distance = Math.hypot(dx, dy);
    const bend = Math.min(76, distance * .17) * (dx < 0 ? -1 : 1);
    const controlOneX = startX + dx * .28 - dy / (distance || 1) * bend;
    const controlOneY = startY + dy * .28 + dx / (distance || 1) * bend;
    const controlTwoX = startX + dx * .74 - dy / (distance || 1) * bend;
    const controlTwoY = startY + dy * .74 + dx / (distance || 1) * bend;
    realmRoute.setAttribute('d', `M ${startX} ${startY} C ${controlOneX.toFixed(1)} ${controlOneY.toFixed(1)}, ${controlTwoX.toFixed(1)} ${controlTwoY.toFixed(1)}, ${endX.toFixed(1)} ${endY.toFixed(1)}`);
  }
  function selectRealm(id, button) {
    const project = realmProjects[id];
    if (!project) return;
    selectedRealm = id;
    $$('[data-realm-node]').forEach(node => node.setAttribute('aria-pressed', String(node === button)));
    realmCard.className = 'realm-signature realm-signature--' + id;
    realmCard.hidden = false;
    $('[data-character-stage]').classList.add('has-realm-card');
    $('[data-realm-kicker]').textContent = project.kind;
    $('[data-realm-title]').textContent = project.name;
    $('[data-realm-line]').textContent = project.line;
    $('[data-realm-link]').href = project.url;
    realmsMap.classList.add('has-selection');
    drawRealmRoute(button);
    // A changed destination gets a fresh, short line reveal without blocking another tap.
    realmRoute.style.strokeDashoffset = '1';
    if (reducedMotion.matches) {
      realmRoute.style.strokeDashoffset = '0';
    } else {
      requestAnimationFrame(() => {
        if (selectedRealm === id) realmRoute.style.strokeDashoffset = '0';
      });
    }
  }
  realmsToggle.addEventListener('click', () => setRealmsOpen(realmsToggle.getAttribute('aria-expanded') !== 'true'));
  $$('[data-realm-node]').forEach(button => button.addEventListener('click', () => selectRealm(button.dataset.realmNode, button)));
  realmsToggle.disabled = false;

  // Keep a reading link visible if interactions arrive while it has focus.
  if ($('.no-script-reading').contains(document.activeElement)) {
    document.documentElement.dataset.keepReading = 'true';
    const readingFocus = document.activeElement;
    const fragment = location.hash;
    addEventListener('load', () => {
      // A deferred fragment jump can run after the reader has already tabbed on.
      if (fragment && location.hash === fragment &&
          document.activeElement === document.getElementById(fragment.slice(1))) {
        readingFocus.focus();
      }
    }, { once: true });
  }
  $$('[data-open-dialog], [data-pose], [data-copy-link]').forEach(button => {
    button.disabled = false;
  });
  $('[data-interaction-status]').textContent = '互动已就绪，也可以继续阅读介绍，或直接查看图片与公开项目。';
  document.documentElement.dataset.interactionsReady = 'true';
})();
