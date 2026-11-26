'use strict';

(function () {
  const prefersReducedMotion = window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---- Navbar scroll state ---- */
  const nav = document.getElementById('nav');
  if (nav) {
    window.addEventListener('scroll', () => {
      nav.classList.toggle('scrolled', window.scrollY > 40);
    }, { passive: true });
  }

  /* ---- Mobile menu ---- */
  const toggle = document.getElementById('navToggle');
  const links = document.getElementById('navLinks');

  function closeMenu() {
    if (!toggle || !links) return;
    toggle.classList.remove('active');
    links.classList.remove('open');
    toggle.setAttribute('aria-expanded', 'false');
  }

  if (toggle && links) {
    toggle.addEventListener('click', () => {
      const nextOpen = !links.classList.contains('open');
      toggle.classList.toggle('active', nextOpen);
      links.classList.toggle('open', nextOpen);
      toggle.setAttribute('aria-expanded', String(nextOpen));
    });

    links.querySelectorAll('a').forEach((a) => {
      a.addEventListener('click', closeMenu);
    });
  }

  /* ---- Video: sound toggle + auto-pause on scroll ---- */
  const heroVideo = document.getElementById('heroVideo');
  const soundBtn = document.getElementById('soundToggle');
  const iconMuted = document.getElementById('iconMuted');
  const iconUnmuted = document.getElementById('iconUnmuted');
  const videoWrap = document.getElementById('heroVideoWrap');

  function syncAudioIcons() {
    if (!heroVideo || !iconMuted || !iconUnmuted) return;
    iconMuted.classList.toggle('is-hidden', !heroVideo.muted);
    iconUnmuted.classList.toggle('is-hidden', heroVideo.muted);
    if (soundBtn) {
      soundBtn.setAttribute('aria-pressed', String(!heroVideo.muted));
    }
  }

  if (soundBtn && heroVideo) {
    soundBtn.addEventListener('click', () => {
      heroVideo.muted = !heroVideo.muted;
      syncAudioIcons();
    });
  }

  if (videoWrap && heroVideo && 'IntersectionObserver' in window) {
    const videoObs = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          if (!prefersReducedMotion) {
            const playPromise = heroVideo.play();
            if (playPromise && typeof playPromise.catch === 'function') {
              playPromise.catch(() => {});
            }
          }
        } else {
          heroVideo.pause();
          heroVideo.muted = true;
          syncAudioIcons();
        }
      });
    }, { threshold: 0.15 });

    videoObs.observe(videoWrap);
  }

  /* ---- Scroll reveal ---- */
  const revealEls = document.querySelectorAll('.reveal');
  if (prefersReducedMotion || !('IntersectionObserver' in window)) {
    revealEls.forEach((el) => el.classList.add('visible'));
  } else {
    const revealObs = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        if (e.isIntersecting) {
          e.target.classList.add('visible');
          revealObs.unobserve(e.target);
        }
      });
    }, { threshold: 0.1 });

    revealEls.forEach((el) => revealObs.observe(el));
  }

  /* ---- Counter animation ---- */
  const counters = document.querySelectorAll('[data-count]');
  function animateCount(el) {
    const target = Number.parseInt(el.dataset.count || '0', 10);
    if (!Number.isFinite(target) || target < 0) return;
    const suffix = target >= 10 ? '+' : '';

    if (prefersReducedMotion) {
      el.textContent = target.toLocaleString('en-IN') + suffix;
      return;
    }

    const dur = 1800;
    const start = performance.now();

    (function tick(now) {
      const t = Math.min((now - start) / dur, 1);
      const ease = 1 - Math.pow(1 - t, 3);
      el.textContent = Math.round(ease * target).toLocaleString('en-IN') + suffix;
      if (t < 1) requestAnimationFrame(tick);
    })(start);
  }

  if (!('IntersectionObserver' in window) || prefersReducedMotion) {
    counters.forEach((c) => animateCount(c));
  } else {
    const countObs = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        if (e.isIntersecting) {
          animateCount(e.target);
          countObs.unobserve(e.target);
        }
      });
    }, { threshold: 0.5 });

    counters.forEach((c) => countObs.observe(c));
  }

  /* ---- Smooth scrolling without inline handlers or unsafe selector evaluation ---- */
  document.querySelectorAll('[data-scroll-target]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetId = btn.getAttribute('data-scroll-target');
      const target = targetId ? document.getElementById(targetId) : null;
      if (target) {
        target.scrollIntoView({
          behavior: prefersReducedMotion ? 'auto' : 'smooth',
          block: 'start'
        });
      }
    });
  });

  document.querySelectorAll('a[href^="#"]').forEach((a) => {
    a.addEventListener('click', (e) => {
      const href = a.getAttribute('href') || '';
      if (href === '#') {
        e.preventDefault();
        return;
      }
      const id = href.slice(1);
      const target = id ? document.getElementById(id) : null;
      if (target) {
        e.preventDefault();
        target.scrollIntoView({
          behavior: prefersReducedMotion ? 'auto' : 'smooth',
          block: 'start'
        });
      }
    });
  });

  /* ---- Hero background slideshow ---- */
  const slides = document.querySelectorAll('.hero-bg-slide');
  if (slides.length > 1 && !prefersReducedMotion) {
    let current = 0;
    let slideTimer = null;

    function advanceSlide() {
      const prev = current;
      slides[prev].classList.remove('active');
      slides[prev].classList.add('fade-out');

      current = (current + 1) % slides.length;
      slides[current].classList.remove('fade-out');
      slides[current].classList.add('active');

      setTimeout(() => {
        slides[prev].classList.remove('fade-out');
      }, 1600);
    }

    function startSlideshow() {
      if (slideTimer === null) {
        slideTimer = setInterval(advanceSlide, 5000);
      }
    }

    function stopSlideshow() {
      if (slideTimer !== null) {
        clearInterval(slideTimer);
        slideTimer = null;
      }
    }

    startSlideshow();
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        stopSlideshow();
      } else {
        startSlideshow();
      }
    });
  }

  /* ---- Consoles Interactive Hardware Spotlight & 3D Tilt ---- */
  const CONSOLES_DATA = {
    ps5: {
      brand: 'PlayStation',
      tagText: 'Popular',
      tagClass: 'tag tag-hot',
      title: 'PS5 Standard Edition',
      desc: '4K gaming up to 120fps, DualSense adaptive trigger haptics, and ultra-fast NVMe SSD loading. Tested in-store with personal setup support.',
      price: '₹49,990',
      img: 'assets/ps5-showcase.jpg',
      alt: 'PlayStation 5 Standard Edition with DualSense controller',
      askLabel: 'Ask AI about PS5',
      prompt: 'Tell me about the PS5 Standard Edition price, key specs, and setup warranty at Adarsh Video Games.',
      specs: [
        ['Output', '4K · 120Hz HDR'],
        ['Storage', '825GB Ultra-Fast SSD'],
        ['Controller', 'DualSense Haptics'],
        ['In-Store Perk', 'Tested & Setup Ready']
      ]
    },
    xbox: {
      brand: 'Xbox',
      tagText: 'In stock',
      tagClass: 'tag tag-stock',
      title: 'Xbox Series X',
      desc: '12 teraflops of raw RDNA 2 graphics power, Quick Resume across multiple titles, and seamless 4-generation backward compatibility.',
      price: '₹49,990',
      img: 'assets/xbox-showcase.jpg',
      alt: 'Xbox Series X console with wireless controller',
      askLabel: 'Ask AI about Xbox',
      prompt: 'Tell me about the Xbox Series X price, specs, and backward compatibility at Adarsh Video Games.',
      specs: [
        ['Graphics', '12 TFLOPS RDNA 2'],
        ['Storage', '1TB Custom NVMe'],
        ['Feature', 'Quick Resume'],
        ['In-Store Perk', 'Tested & Setup Ready']
      ]
    },
    switch: {
      brand: 'Nintendo',
      tagText: 'New',
      tagClass: 'tag tag-new',
      title: 'Switch OLED',
      desc: 'Vibrant 7-inch OLED screen with deep contrast, wide adjustable stand, wired LAN dock, and 64GB storage for home or portable play.',
      price: '₹27,499',
      img: 'assets/switch-showcase.jpg',
      alt: 'Nintendo Switch OLED handheld console',
      askLabel: 'Ask AI about Switch',
      prompt: 'Tell me about the Nintendo Switch OLED price, screen, and best starter games at Adarsh Video Games.',
      specs: [
        ['Display', '7-inch Vivid OLED'],
        ['Storage', '64GB Internal'],
        ['Modes', 'TV · Tabletop · Handheld'],
        ['In-Store Perk', 'Tested & Setup Ready']
      ]
    }
  };

  const spotlightEl = document.getElementById('consoleSpotlight');
  const spotlightStage = document.getElementById('spotlightStage');
  const spotlightMediaWrap = document.getElementById('spotlightMediaWrap');
  const spotlightImg = document.getElementById('spotlightImg');
  const spotlightBrand = document.getElementById('spotlightBrand');
  const spotlightTag = document.getElementById('spotlightTag');
  const spotlightTitle = document.getElementById('spotlightTitle');
  const spotlightDesc = document.getElementById('spotlightDesc');
  const spotlightSpecs = document.getElementById('spotlightSpecs');
  const spotlightPrice = document.getElementById('spotlightPrice');
  const spotlightAskBtn = document.getElementById('spotlightAskBtn');
  const consoleTabs = document.querySelectorAll('[data-console-tab]');
  const consoleCards = document.querySelectorAll('.console-card[data-console]');

  const consoleOrder = ['ps5', 'xbox', 'switch'];
  let activeConsoleKey = 'ps5';
  let switchTimer = null;
  let autoCycleTimer = null;

  function renderSpotlightSpecs(specs) {
    if (!spotlightSpecs) return;
    spotlightSpecs.replaceChildren();
    specs.forEach(([label, val]) => {
      const box = document.createElement('div');
      box.className = 'spotlight-spec';
      const k = document.createElement('span');
      k.className = 'spec-k';
      k.textContent = label;
      const v = document.createElement('span');
      v.className = 'spec-v';
      v.textContent = val;
      box.append(k, v);
      spotlightSpecs.appendChild(box);
    });
  }

  function setSpotlightBrand(brandText) {
    if (!spotlightBrand) return;
    spotlightBrand.replaceChildren();
    const dot = document.createElement('span');
    dot.className = 'spotlight-live-dot';
    dot.setAttribute('aria-hidden', 'true');
    spotlightBrand.append(dot, document.createTextNode(' ' + brandText));
  }

  function applySpotlightContent(key) {
    const item = CONSOLES_DATA[key];
    if (!item || !spotlightEl) return;

    spotlightEl.classList.remove('console-spotlight--ps5', 'console-spotlight--xbox', 'console-spotlight--switch');
    spotlightEl.classList.add(`console-spotlight--${key}`);

    if (spotlightImg) {
      spotlightImg.setAttribute('src', item.img);
      spotlightImg.setAttribute('alt', item.alt);
    }
    setSpotlightBrand(item.brand);
    if (spotlightTag) {
      spotlightTag.className = item.tagClass;
      spotlightTag.textContent = item.tagText;
    }
    if (spotlightTitle) spotlightTitle.textContent = item.title;
    if (spotlightDesc) spotlightDesc.textContent = item.desc;
    if (spotlightPrice) spotlightPrice.textContent = item.price;
    if (spotlightAskBtn) {
      spotlightAskBtn.setAttribute('data-ask-console', key);
      const svg = spotlightAskBtn.querySelector('svg');
      const nodes = [document.createTextNode(item.askLabel + ' ')];
      if (svg) nodes.push(svg);
      spotlightAskBtn.replaceChildren(...nodes);
    }
    const spotlightBuyBtn = document.getElementById('spotlightBuyBtn');
    const spotlightAddBtn = document.getElementById('spotlightAddBtn');
    if (spotlightBuyBtn) spotlightBuyBtn.setAttribute('data-buy-now', key);
    if (spotlightAddBtn) spotlightAddBtn.setAttribute('data-add-cart', key);
    renderSpotlightSpecs(item.specs);
  }

  function selectConsole(key, manual = true) {
    if (!Object.prototype.hasOwnProperty.call(CONSOLES_DATA, key) || key === activeConsoleKey) {
      if (manual && autoCycleTimer !== null) {
        clearInterval(autoCycleTimer);
        autoCycleTimer = null;
      }
      return;
    }

    activeConsoleKey = key;

    consoleTabs.forEach((tab) => {
      const isMatch = tab.getAttribute('data-console-tab') === key;
      tab.classList.toggle('is-active', isMatch);
      tab.setAttribute('aria-selected', String(isMatch));
    });

    consoleCards.forEach((card) => {
      card.classList.toggle('is-active', card.getAttribute('data-console') === key);
    });

    if (manual && autoCycleTimer !== null) {
      clearInterval(autoCycleTimer);
      autoCycleTimer = null;
    }

    if (!spotlightEl || prefersReducedMotion) {
      applySpotlightContent(key);
      return;
    }

    if (switchTimer !== null) clearTimeout(switchTimer);
    spotlightEl.classList.add('is-switching');
    switchTimer = setTimeout(() => {
      applySpotlightContent(key);
      requestAnimationFrame(() => {
        spotlightEl.classList.remove('is-switching');
      });
    }, 170);
  }

  consoleTabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      const key = tab.getAttribute('data-console-tab');
      if (key) selectConsole(key, true);
    });
  });

  consoleCards.forEach((card) => {
    const key = card.getAttribute('data-console');
    if (!key) return;

    card.addEventListener('click', (e) => {
      if (e.target && e.target.closest('.console-ask-btn')) return;
      selectConsole(key, true);
    });

    card.addEventListener('keydown', (e) => {
      if ((e.key === 'Enter' || e.key === ' ') && e.target === card) {
        e.preventDefault();
        selectConsole(key, true);
      }
    });
  });

  if (spotlightEl && !prefersReducedMotion) {
    autoCycleTimer = setInterval(() => {
      if (document.hidden || spotlightEl.matches(':hover')) return;
      const nextIdx = (consoleOrder.indexOf(activeConsoleKey) + 1) % consoleOrder.length;
      selectConsole(consoleOrder[nextIdx], false);
    }, 7000);
  }

  /* 3D mouse parallax tilt on hardware stages */
  const finePointer = window.matchMedia && window.matchMedia('(pointer: fine)').matches;
  function attachParallax(container, target, maxDeg, zLift) {
    if (!container || !target || prefersReducedMotion || !finePointer) return;
    let rafId = null;

    container.addEventListener('mousemove', (e) => {
      const rect = container.getBoundingClientRect();
      const px = (e.clientX - rect.left) / rect.width;
      const py = (e.clientY - rect.top) / rect.height;
      const rx = ((0.5 - py) * maxDeg).toFixed(2);
      const ry = ((px - 0.5) * maxDeg).toFixed(2);

      if (rafId !== null) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        container.style.setProperty('--mx', `${(px * 100).toFixed(1)}%`);
        container.style.setProperty('--my', `${(py * 100).toFixed(1)}%`);
        target.style.transform = `perspective(950px) rotateX(${rx}deg) rotateY(${ry}deg) translateZ(${zLift}px)`;
      });
    });

    container.addEventListener('mouseleave', () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      target.style.transform = '';
    });
  }

  attachParallax(spotlightStage, spotlightMediaWrap, 9, 18);
  consoleCards.forEach((card) => {
    const stage = card.querySelector('.console-card-stage');
    const tilt = card.querySelector('.console-card-tilt');
    attachParallax(stage, tilt, 10, 14);
  });

  /* ---- Chat widget (calls secure server proxy /api/chat) ---- */
  const chatFab = document.getElementById('chatFab');
  const chatPanel = document.getElementById('chatPanel');
  const chatMessages = document.getElementById('chatMessages');
  const chatInput = document.getElementById('chatInput');
  const chatSend = document.getElementById('chatSend');
  const chatTyping = document.getElementById('chatTyping');

  if (!chatFab || !chatPanel || !chatMessages || !chatInput || !chatSend || !chatTyping) {
    return;
  }

  const ALLOWED_MSG_TYPES = new Set(['bot', 'user', 'error']);
  const MAX_MESSAGE_LEN = 500;
  const MAX_HISTORY_ENTRIES = 10;
  const REQUEST_TIMEOUT_MS = 25000;
  const SEND_COOLDOWN_MS = 1000;

  let isOpen = false;
  let isSending = false;
  let lastSendAt = 0;
  let chatHistory = [];

  function setChatOpen(nextState) {
    isOpen = nextState;
    chatFab.classList.toggle('open', isOpen);
    chatPanel.classList.toggle('open', isOpen);
    chatFab.setAttribute('aria-expanded', String(isOpen));
    chatPanel.setAttribute('aria-hidden', String(!isOpen));
    if (isOpen) {
      setTimeout(() => chatInput.focus(), 350);
    }
  }

  chatFab.addEventListener('click', () => setChatOpen(!isOpen));

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeMenu();
      if (isOpen) setChatOpen(false);
    }
  });

  function addMessage(text, type) {
    const safeType = ALLOWED_MSG_TYPES.has(type) ? type : 'bot';
    const msg = document.createElement('div');
    msg.className = `chat-msg ${safeType}`;
    msg.textContent = String(text);
    chatMessages.insertBefore(msg, chatTyping);
    chatMessages.scrollTop = chatMessages.scrollHeight;
  }

  function showTyping() {
    chatTyping.classList.add('visible');
    chatMessages.scrollTop = chatMessages.scrollHeight;
  }

  function hideTyping() {
    chatTyping.classList.remove('visible');
  }

  async function sendMessage() {
    const text = chatInput.value.trim();
    if (!text || isSending) return;

    if (text.length > MAX_MESSAGE_LEN) {
      addMessage(`Please keep messages under ${MAX_MESSAGE_LEN} characters.`, 'error');
      return;
    }

    const now = Date.now();
    if (now - lastSendAt < SEND_COOLDOWN_MS) {
      return;
    }
    lastSendAt = now;

    if (window.location.protocol === 'file:') {
      addMessage(text, 'user');
      chatInput.value = '';
      addMessage(
        'Chat requires the local server (run "node server.js") so the API key stays protected on the backend.',
        'error'
      );
      return;
    }

    isSending = true;
    chatSend.disabled = true;
    chatInput.value = '';

    addMessage(text, 'user');
    showTyping();

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: text,
          history: chatHistory.slice(-MAX_HISTORY_ENTRIES)
        }),
        signal: controller.signal
      });

      const data = await response.json().catch(() => null);

      if (!response.ok) {
        const safeError = typeof data?.error === 'string' && data.error.trim()
          ? data.error.trim()
          : 'Unable to reach the assistant right now. Please try again shortly.';
        throw new Error(safeError);
      }

      const reply = typeof data?.reply === 'string' && data.reply.trim()
        ? data.reply.trim()
        : "Sorry, I couldn't process that. Please try again!";

      chatHistory.push({ role: 'user', text });
      chatHistory.push({ role: 'model', text: reply });
      if (chatHistory.length > MAX_HISTORY_ENTRIES) {
        chatHistory = chatHistory.slice(-MAX_HISTORY_ENTRIES);
      }

      hideTyping();
      addMessage(reply, 'bot');
    } catch (error) {
      hideTyping();
      if (error.name === 'AbortError') {
        addMessage('Request timed out. Please try again.', 'error');
      } else {
        addMessage(error.message || 'Something went wrong. Please try again.', 'error');
      }
    } finally {
      clearTimeout(timeoutId);
      isSending = false;
      chatSend.disabled = false;
      chatInput.focus();
    }
  }

  chatSend.addEventListener('click', sendMessage);
  chatInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  });

  document.querySelectorAll('[data-ask-console]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const key = btn.getAttribute('data-ask-console');
      const item = key && CONSOLES_DATA[key];
      if (!item) return;
      selectConsole(key, true);
      if (!isOpen) setChatOpen(true);
      if (!isSending) {
        chatInput.value = item.prompt;
        sendMessage();
      }
    });
  });

  /* ---- Shopping Bag & Razorpay Standard Checkout ---- */
  const STORE_CATALOG = Object.freeze({
    ps5: { id: 'ps5', name: 'PS5 Standard Edition', subtitle: 'PlayStation Console', priceINR: 49990, img: 'assets/ps5-showcase.jpg' },
    xbox: { id: 'xbox', name: 'Xbox Series X', subtitle: 'Xbox Console', priceINR: 49990, img: 'assets/xbox-showcase.jpg' },
    switch: { id: 'switch', name: 'Switch OLED', subtitle: 'Nintendo Console', priceINR: 27499, img: 'assets/switch-showcase.jpg' },
    'elden-ring': { id: 'elden-ring', name: 'Elden Ring', subtitle: 'PS5 · Xbox · PC', priceINR: 3499, icon: '⚔️' },
    'spider-man-2': { id: 'spider-man-2', name: 'Spider-Man 2', subtitle: 'PS5 Exclusive', priceINR: 4999, icon: '🕸️' },
    'zelda-totk': { id: 'zelda-totk', name: 'Zelda: Tears of the Kingdom', subtitle: 'Nintendo Switch', priceINR: 4299, icon: '🗡️' },
    'forza-horizon-5': { id: 'forza-horizon-5', name: 'Forza Horizon 5', subtitle: 'Xbox · PC', priceINR: 3999, icon: '🏎️' }
  });

  const CART_STORAGE_KEY = 'avg_bag_v1';
  const cartBtn = document.getElementById('cartBtn');
  const cartCount = document.getElementById('cartCount');
  const cartBackdrop = document.getElementById('cartBackdrop');
  const cartDrawer = document.getElementById('cartDrawer');
  const cartClose = document.getElementById('cartClose');
  const cartEmpty = document.getElementById('cartEmpty');
  const cartItemsEl = document.getElementById('cartItems');
  const checkoutForm = document.getElementById('checkoutForm');
  const cartFooter = document.getElementById('cartFooter');
  const cartTotalEl = document.getElementById('cartTotal');
  const cartAlert = document.getElementById('cartAlert');
  const orderSuccessEl = document.getElementById('orderSuccess');
  const orderReceiptGrid = document.getElementById('orderReceiptGrid');
  const orderDoneBtn = document.getElementById('orderDoneBtn');
  const payWithRazorpayBtn = document.getElementById('payWithRazorpayBtn');
  const custNameInput = document.getElementById('custName');
  const custEmailInput = document.getElementById('custEmail');
  const custPhoneInput = document.getElementById('custPhone');
  const custAddressInput = document.getElementById('custAddress');
  const deliveryAddressGroup = document.getElementById('deliveryAddressGroup');
  const fulfillmentInputs = document.querySelectorAll('input[name="fulfillment"]');

  let cart = loadSavedCart();
  let isCartOpen = false;
  let isProcessingPayment = false;

  function loadSavedCart() {
    try {
      const raw = sessionStorage.getItem(CART_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      const safe = [];
      for (const entry of parsed) {
        if (!entry || typeof entry.id !== 'string') continue;
        if (!Object.prototype.hasOwnProperty.call(STORE_CATALOG, entry.id)) continue;
        const qty = Number.isInteger(entry.qty) ? Math.min(5, Math.max(1, entry.qty)) : 1;
        safe.push({ id: entry.id, qty });
      }
      return safe.slice(0, 10);
    } catch {
      return [];
    }
  }

  function saveCart() {
    try {
      sessionStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
    } catch {
      // Ignore storage quota / private mode restrictions
    }
  }

  function formatINR(amount) {
    return '₹' + Number(amount).toLocaleString('en-IN');
  }

  function showCartAlert(msg, isSuccess = false) {
    if (!cartAlert) return;
    cartAlert.textContent = msg;
    cartAlert.classList.toggle('is-success', isSuccess);
    cartAlert.classList.remove('is-hidden');
  }

  function clearCartAlert() {
    if (!cartAlert) return;
    cartAlert.textContent = '';
    cartAlert.classList.add('is-hidden');
    cartAlert.classList.remove('is-success');
  }

  function setCartOpen(nextOpen) {
    if (!cartDrawer || !cartBackdrop || !cartBtn) return;
    isCartOpen = nextOpen;
    cartDrawer.classList.toggle('open', isCartOpen);
    cartBackdrop.classList.toggle('open', isCartOpen);
    cartBtn.setAttribute('aria-expanded', String(isCartOpen));
    cartDrawer.setAttribute('aria-hidden', String(!isCartOpen));
    cartBackdrop.setAttribute('aria-hidden', String(!isCartOpen));
    if (isCartOpen) {
      renderCart();
      setTimeout(() => (cartClose ? cartClose.focus() : null), 150);
    }
  }

  function getSelectedFulfillment() {
    for (const input of fulfillmentInputs) {
      if (input.checked) return input.value === 'delivery' ? 'delivery' : 'pickup';
    }
    return 'pickup';
  }

  function syncDeliveryAddressVisibility() {
    if (!deliveryAddressGroup) return;
    deliveryAddressGroup.classList.toggle('is-hidden', getSelectedFulfillment() !== 'delivery');
  }

  fulfillmentInputs.forEach((input) => {
    input.addEventListener('change', syncDeliveryAddressVisibility);
  });

  function renderCart() {
    const totalCount = cart.reduce((sum, item) => sum + item.qty, 0);
    if (cartCount) cartCount.textContent = String(totalCount);

    const hasReceipt = orderSuccessEl && !orderSuccessEl.classList.contains('is-hidden');
    if (hasReceipt) {
      if (cartEmpty) cartEmpty.classList.add('is-hidden');
      if (cartItemsEl) cartItemsEl.classList.add('is-hidden');
      if (checkoutForm) checkoutForm.classList.add('is-hidden');
      if (cartFooter) cartFooter.classList.add('is-hidden');
      return;
    }

    const isEmpty = cart.length === 0;
    if (cartEmpty) cartEmpty.classList.toggle('is-hidden', !isEmpty);
    if (cartItemsEl) cartItemsEl.classList.toggle('is-hidden', isEmpty);
    if (checkoutForm) checkoutForm.classList.toggle('is-hidden', isEmpty);
    if (cartFooter) cartFooter.classList.toggle('is-hidden', isEmpty);

    if (!cartItemsEl) return;
    cartItemsEl.replaceChildren();

    let totalINR = 0;
    cart.forEach((entry) => {
      const product = STORE_CATALOG[entry.id];
      if (!product) return;
      totalINR += product.priceINR * entry.qty;

      const row = document.createElement('div');
      row.className = 'cart-item';

      const badge = document.createElement('div');
      badge.className = 'cart-item-badge';
      if (product.img) {
        const img = document.createElement('img');
        img.src = product.img;
        img.alt = product.name;
        badge.appendChild(img);
      } else {
        badge.textContent = product.icon || '🎮';
      }

      const meta = document.createElement('div');
      meta.className = 'cart-item-meta';
      const title = document.createElement('div');
      title.className = 'cart-item-title';
      title.textContent = product.name;
      const sub = document.createElement('div');
      sub.className = 'cart-item-sub';
      sub.textContent = `${formatINR(product.priceINR)} · ${product.subtitle}`;
      meta.append(title, sub);

      const ctrl = document.createElement('div');
      ctrl.className = 'cart-qty-ctrl';

      const decBtn = document.createElement('button');
      decBtn.type = 'button';
      decBtn.className = 'cart-qty-btn';
      decBtn.setAttribute('aria-label', `Decrease quantity of ${product.name}`);
      decBtn.textContent = '−';
      decBtn.addEventListener('click', () => updateItemQty(product.id, -1));

      const qtyVal = document.createElement('span');
      qtyVal.className = 'cart-qty-val';
      qtyVal.textContent = String(entry.qty);

      const incBtn = document.createElement('button');
      incBtn.type = 'button';
      incBtn.className = 'cart-qty-btn';
      incBtn.setAttribute('aria-label', `Increase quantity of ${product.name}`);
      incBtn.textContent = '+';
      incBtn.addEventListener('click', () => updateItemQty(product.id, 1));

      const remBtn = document.createElement('button');
      remBtn.type = 'button';
      remBtn.className = 'cart-remove-btn';
      remBtn.setAttribute('aria-label', `Remove ${product.name}`);
      remBtn.textContent = '×';
      remBtn.addEventListener('click', () => removeCartItem(product.id));

      ctrl.append(decBtn, qtyVal, incBtn, remBtn);
      row.append(badge, meta, ctrl);
      cartItemsEl.appendChild(row);
    });

    if (cartTotalEl) cartTotalEl.textContent = formatINR(totalINR);
    syncDeliveryAddressVisibility();
  }

  function addToCart(id, openDrawer = false) {
    if (!Object.prototype.hasOwnProperty.call(STORE_CATALOG, id)) return;
    if (orderSuccessEl) orderSuccessEl.classList.add('is-hidden');
    clearCartAlert();

    const existing = cart.find((item) => item.id === id);
    if (existing) {
      if (existing.qty >= 5) {
        showCartAlert('Maximum 5 units per item per order.');
      } else {
        existing.qty += 1;
      }
    } else if (cart.length >= 10) {
      showCartAlert('Cart limit reached (10 distinct items).');
    } else {
      cart.push({ id, qty: 1 });
    }

    saveCart();
    renderCart();
    if (openDrawer) setCartOpen(true);
  }

  function updateItemQty(id, delta) {
    clearCartAlert();
    const item = cart.find((entry) => entry.id === id);
    if (!item) return;
    const nextQty = item.qty + delta;
    if (nextQty <= 0) {
      cart = cart.filter((entry) => entry.id !== id);
    } else if (nextQty > 5) {
      showCartAlert('Maximum 5 units allowed per item.');
      return;
    } else {
      item.qty = nextQty;
    }
    saveCart();
    renderCart();
  }

  function removeCartItem(id) {
    clearCartAlert();
    cart = cart.filter((entry) => entry.id !== id);
    saveCart();
    renderCart();
  }

  function showVerifiedReceipt(receiptData) {
    if (!orderSuccessEl || !orderReceiptGrid) return;
    orderReceiptGrid.replaceChildren();

    const rows = [
      ['Order ID', receiptData.orderId],
      ['Payment ID', receiptData.paymentId],
      ['Receipt', receiptData.receipt],
      ['Amount Paid', formatINR(receiptData.amountINR)],
      ['Fulfillment', receiptData.fulfillment === 'delivery' ? 'Local Delivery' : 'In-Store Pickup']
    ];

    rows.forEach(([k, v]) => {
      const row = document.createElement('div');
      row.className = 'order-receipt-row';
      const label = document.createElement('span');
      label.textContent = k;
      const val = document.createElement('strong');
      val.textContent = String(v);
      row.append(label, val);
      orderReceiptGrid.appendChild(row);
    });

    orderSuccessEl.classList.remove('is-hidden');
    cart = [];
    saveCart();
    renderCart();
  }

  async function startRazorpayCheckout() {
    if (isProcessingPayment || !cart.length) return;
    clearCartAlert();

    if (window.location.protocol === 'file:') {
      showCartAlert('Checkout requires the backend server (run "node server.js").');
      return;
    }

    const name = custNameInput ? custNameInput.value.trim() : '';
    const email = custEmailInput ? custEmailInput.value.trim() : '';
    const phone = custPhoneInput ? custPhoneInput.value.trim() : '';
    const fulfillment = getSelectedFulfillment();
    const address = custAddressInput ? custAddressInput.value.trim() : '';

    if (name.length < 2) {
      showCartAlert('Please enter your full name.');
      if (custNameInput) custNameInput.focus();
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      showCartAlert('Please enter a valid email address.');
      if (custEmailInput) custEmailInput.focus();
      return;
    }
    if (!/^\+?\d{10,15}$/.test(phone.replace(/[\s()-]/g, ''))) {
      showCartAlert('Please enter a valid 10-15 digit phone number.');
      if (custPhoneInput) custPhoneInput.focus();
      return;
    }
    if (fulfillment === 'delivery' && address.length < 5) {
      showCartAlert('Please enter your delivery address.');
      if (custAddressInput) custAddressInput.focus();
      return;
    }

    if (typeof window.Razorpay !== 'function') {
      showCartAlert('Razorpay checkout failed to load. Check your connection or ad-blocker and refresh.');
      return;
    }

    isProcessingPayment = true;
    if (payWithRazorpayBtn) {
      payWithRazorpayBtn.disabled = true;
      payWithRazorpayBtn.textContent = 'Creating order…';
    }

    try {
      const orderRes = await fetch('/api/checkout/create-order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: cart.map((entry) => ({ id: entry.id, qty: entry.qty })),
          customer: { name, email, phone, fulfillment, address }
        })
      });

      const orderData = await orderRes.json().catch(() => null);
      if (!orderRes.ok || !orderData?.orderId) {
        throw new Error(orderData?.error || 'Could not start Razorpay checkout.');
      }

      const rzp = new window.Razorpay({
        key: orderData.keyId,
        amount: orderData.amount,
        currency: orderData.currency,
        name: 'Adarsh Video Games',
        description: `Order ${orderData.receipt}`,
        order_id: orderData.orderId,
        prefill: {
          name: orderData.customer?.name || name,
          email: orderData.customer?.email || email,
          contact: orderData.customer?.phone || phone
        },
        theme: { color: '#e53935' },
        modal: {
          ondismiss: () => {
            showCartAlert('Payment cancelled. Your bag is saved if you would like to try again.');
          }
        },
        handler: async (rzpResponse) => {
          try {
            const verifyRes = await fetch('/api/checkout/verify', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                razorpay_order_id: rzpResponse.razorpay_order_id,
                razorpay_payment_id: rzpResponse.razorpay_payment_id,
                razorpay_signature: rzpResponse.razorpay_signature
              })
            });
            const verifyData = await verifyRes.json().catch(() => null);
            if (!verifyRes.ok || !verifyData?.verified) {
              throw new Error(verifyData?.error || 'Payment verification failed.');
            }
            clearCartAlert();
            showVerifiedReceipt(verifyData);
          } catch (verifyErr) {
            showCartAlert(verifyErr.message || 'Could not verify payment. Contact the store with your Payment ID.');
          }
        }
      });

      rzp.on('payment.failed', (resp) => {
        const desc = resp?.error?.description || 'Payment failed. Please try another method.';
        showCartAlert(desc);
      });

      rzp.open();
    } catch (err) {
      showCartAlert(err.message || 'Unable to initiate payment right now.');
    } finally {
      isProcessingPayment = false;
      if (payWithRazorpayBtn) {
        payWithRazorpayBtn.disabled = false;
        payWithRazorpayBtn.textContent = 'Pay with Razorpay';
      }
    }
  }

  document.querySelectorAll('[data-add-cart]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const id = btn.getAttribute('data-add-cart');
      if (id) {
        addToCart(id, false);
        const orig = btn.textContent;
        btn.textContent = 'Added ✓';
        setTimeout(() => { btn.textContent = orig; }, 900);
      }
    });
  });

  document.querySelectorAll('[data-buy-now]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const id = btn.getAttribute('data-buy-now');
      if (id) addToCart(id, true);
    });
  });

  if (cartBtn) cartBtn.addEventListener('click', () => setCartOpen(true));
  if (cartClose) cartClose.addEventListener('click', () => setCartOpen(false));
  if (cartBackdrop) cartBackdrop.addEventListener('click', () => setCartOpen(false));
  if (cartEmpty) {
    cartEmpty.querySelectorAll('a[href^="#"]').forEach((link) => {
      link.addEventListener('click', () => setCartOpen(false));
    });
  }
  if (payWithRazorpayBtn) payWithRazorpayBtn.addEventListener('click', startRazorpayCheckout);
  if (orderDoneBtn) {
    orderDoneBtn.addEventListener('click', () => {
      if (orderSuccessEl) orderSuccessEl.classList.add('is-hidden');
      setCartOpen(false);
    });
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isCartOpen) {
      setCartOpen(false);
    }
  });

  renderCart();
})();
