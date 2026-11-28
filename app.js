'use strict';

(function () {
  const prefersReducedMotion = window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---- Navbar scroll state ---- */
  const nav = document.getElementById('nav');
  function updateScrollState() {
    if (nav) nav.classList.toggle('scrolled', window.scrollY > 40);
  }
  window.addEventListener('scroll', updateScrollState, { passive: true });
  updateScrollState();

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
        slideTimer = setInterval(advanceSlide, 3800);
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

  /* ---- Active Navbar Section Highlighting ---- */
  const navAnchorEls = Array.from(document.querySelectorAll('.nav-links a[href^="#"]'));
  if (navAnchorEls.length && 'IntersectionObserver' in window) {
    const sectionMap = new Map();
    navAnchorEls.forEach((a) => {
      const id = (a.getAttribute('href') || '').slice(1);
      const sec = id ? document.getElementById(id) : null;
      if (sec) sectionMap.set(sec, a);
    });

    const navObs = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        const activeLink = sectionMap.get(entry.target);
        if (!activeLink) return;
        navAnchorEls.forEach((link) => link.classList.toggle('is-active-nav', link === activeLink));
      });
    }, { rootMargin: '-35% 0px -55% 0px', threshold: 0 });

    sectionMap.forEach((_, sec) => navObs.observe(sec));
  }

  /* ---- Consoles Interactive Hardware Spotlight ---- */
  const CONSOLES_DATA = {
    ps5: {
      brand: 'PlayStation',
      tagText: 'Popular',
      tagClass: 'badge badge-amber',
      title: 'PS5 Standard Edition',
      desc: '4K gaming up to 120fps, DualSense adaptive trigger haptics, and ultra-fast NVMe SSD loading.',
      priceLabel: 'Store Price',
      price: '₹49,990',
      mrp: '',
      img: 'assets/ps5-showcase.jpg',
      alt: 'PlayStation 5 Standard Edition with DualSense controller',
      askLabel: 'Ask Assistant',
      prompt: 'Tell me about the PS5 Standard Edition price, key specs, and setup support at Adarsh Video Games.',
      specs: [
        ['Output', '4K · 120Hz HDR'],
        ['Storage', '825GB Ultra-Fast SSD'],
        ['Controller', 'DualSense Haptics'],
        ['Dispatch', 'Pan-India · 3–8 Days']
      ]
    },
    xbox: {
      brand: 'Xbox',
      tagText: 'In Stock',
      tagClass: 'badge badge-green',
      title: 'Xbox Series X',
      desc: '12 teraflops of RDNA 2 graphics power, Quick Resume, and 4-generation backward compatibility.',
      priceLabel: 'Store Price',
      price: '₹49,990',
      mrp: '',
      img: 'assets/xbox-showcase.jpg',
      alt: 'Xbox Series X console with wireless controller',
      askLabel: 'Ask Assistant',
      prompt: 'Tell me about the Xbox Series X price, specs, and backward compatibility at Adarsh Video Games.',
      specs: [
        ['Graphics', '12 TFLOPS RDNA 2'],
        ['Storage', '1TB Custom NVMe'],
        ['Feature', 'Quick Resume'],
        ['Dispatch', 'Pan-India · 3–8 Days']
      ]
    },
    switch: {
      brand: 'Nintendo',
      tagText: 'In Stock',
      tagClass: 'badge badge-green',
      title: 'Switch OLED',
      desc: '7-inch OLED screen with wide adjustable stand, wired LAN dock, and 64GB internal storage.',
      priceLabel: 'Store Price',
      price: '₹27,499',
      mrp: '',
      img: 'assets/switch-showcase.jpg',
      alt: 'Nintendo Switch OLED handheld console',
      askLabel: 'Ask Assistant',
      prompt: 'Tell me about the Nintendo Switch OLED price, screen, and best starter games at Adarsh Video Games.',
      specs: [
        ['Display', '7-inch Vivid OLED'],
        ['Storage', '64GB Internal'],
        ['Modes', 'TV · Tabletop · Handheld'],
        ['Dispatch', 'Pan-India · 3–8 Days']
      ]
    },
    'ps4-1tb': {
      brand: 'PlayStation · Refurbished',
      tagText: 'Save ₹3,000',
      tagClass: 'badge badge-save',
      title: 'PlayStation 4 (1TB)',
      desc: 'Non-jailbreak refurbished 1TB console, bench-tested in Jammu for thermals, disc drive, and PSN play. (+₹220 shipping)',
      priceLabel: 'Refurbished Price',
      price: '₹20,500',
      mrp: '₹23,500',
      img: 'assets/ps4-showcase.jpg',
      alt: 'PlayStation 4 1TB Refurbished with DualShock 4',
      askLabel: 'Ask Assistant',
      prompt: 'Tell me about the refurbished PlayStation 4 1TB non-jailbreak console condition, price, and shipping.',
      specs: [
        ['Storage', '1TB Internal HDD'],
        ['Firmware', 'Official Non-Jailbreak'],
        ['Condition', 'Refurbished · Tested'],
        ['Shipping', '+₹220 · 3–8 Days']
      ]
    },
    'psp-3000': {
      brand: 'Sony Handheld',
      tagText: 'Save ₹1,901',
      tagClass: 'badge badge-save',
      title: 'PSP 3000 Bundle',
      desc: 'Pre-owned PSP 3000 with 32GB SanDisk SD card loaded with 60+ classics, charger, jack, and box. (+₹220 shipping)',
      priceLabel: 'Bundle Price',
      price: '₹8,599',
      mrp: '₹10,500',
      img: 'assets/psp-showcase.jpg',
      alt: 'PSP 3000 Handheld pre-loaded with 60+ games',
      askLabel: 'Ask Assistant',
      prompt: 'What comes inside the PSP 3000 bundle at Adarsh Video Games and what games are pre-loaded?',
      specs: [
        ['Library', '60+ Pre-Loaded Games'],
        ['Storage', '32GB SanDisk SD Card'],
        ['Included', 'Charger · Jack · Box'],
        ['Shipping', '+₹220 · 3–8 Days']
      ]
    },
    'psp-2000': {
      brand: 'Sony Handheld',
      tagText: 'Save ₹2,310',
      tagClass: 'badge badge-save',
      title: 'PSP 2000 Bundle',
      desc: 'Slim PSP 2000 pre-owned bundle with 32GB SanDisk SD card (60+ classics), charger, jack, and box. (+₹150 shipping)',
      priceLabel: 'Bundle Price',
      price: '₹7,490',
      mrp: '₹9,800',
      img: 'assets/psp-showcase.jpg',
      alt: 'PSP 2000 Handheld pre-loaded with 60+ games',
      askLabel: 'Ask Assistant',
      prompt: 'Tell me about the PSP 2000 bundle price and included accessories.',
      specs: [
        ['Library', '60+ Pre-Loaded Games'],
        ['Storage', '32GB SanDisk SD Card'],
        ['Included', 'Charger · Jack · Box'],
        ['Shipping', '+₹150 · 3–8 Days']
      ]
    },
    'psp-street': {
      brand: 'Sony Handheld',
      tagText: 'Save ₹2,200',
      tagClass: 'badge badge-save',
      title: 'PSP Street Bundle',
      desc: 'Matte-black PSP Street bundle with 32GB SanDisk SD card (60+ classics), charger, jack, and box. (+₹190 shipping)',
      priceLabel: 'Bundle Price',
      price: '₹6,700',
      mrp: '₹8,900',
      img: 'assets/psp-showcase.jpg',
      alt: 'PSP Street Handheld pre-loaded with 60+ games',
      askLabel: 'Ask Assistant',
      prompt: 'Tell me about the PSP Street bundle price and pre-loaded games.',
      specs: [
        ['Library', '60+ Pre-Loaded Games'],
        ['Storage', '32GB SanDisk SD Card'],
        ['Included', 'Charger · Jack · Box'],
        ['Shipping', '+₹190 · 3–8 Days']
      ]
    }
  };

  const spotlightEl = document.getElementById('consoleSpotlight');
  const spotlightImg = document.getElementById('spotlightImg');
  const spotlightBrand = document.getElementById('spotlightBrand');
  const spotlightTag = document.getElementById('spotlightTag');
  const spotlightTitle = document.getElementById('spotlightTitle');
  const spotlightDesc = document.getElementById('spotlightDesc');
  const spotlightSpecs = document.getElementById('spotlightSpecs');
  const spotlightPriceLabel = document.getElementById('spotlightPriceLabel');
  const spotlightPrice = document.getElementById('spotlightPrice');
  const spotlightMrp = document.getElementById('spotlightMrp');
  const spotlightAskBtn = document.getElementById('spotlightAskBtn');
  const consoleTabs = document.querySelectorAll('[data-console-tab]');
  const consoleCards = document.querySelectorAll('.product-card[data-console]');

  const consoleOrder = ['ps5', 'xbox', 'switch', 'ps4-1tb', 'psp-3000'];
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

  function applySpotlightContent(key) {
    const item = CONSOLES_DATA[key];
    if (!item || !spotlightEl) return;

    if (spotlightImg) {
      spotlightImg.setAttribute('src', item.img);
      spotlightImg.setAttribute('alt', item.alt);
    }
    if (spotlightBrand) spotlightBrand.textContent = item.brand;
    if (spotlightTag) {
      spotlightTag.className = item.tagClass;
      spotlightTag.textContent = item.tagText;
    }
    if (spotlightTitle) spotlightTitle.textContent = item.title;
    if (spotlightDesc) spotlightDesc.textContent = item.desc;
    if (spotlightPriceLabel) spotlightPriceLabel.textContent = item.priceLabel || 'Store Price';
    if (spotlightPrice) spotlightPrice.textContent = item.price;
    if (spotlightMrp) {
      if (item.mrp) {
        spotlightMrp.textContent = item.mrp;
        spotlightMrp.classList.remove('is-hidden');
      } else {
        spotlightMrp.textContent = '';
        spotlightMrp.classList.add('is-hidden');
      }
    }
    if (spotlightAskBtn) {
      spotlightAskBtn.setAttribute('data-ask-console', key);
      spotlightAskBtn.textContent = item.askLabel || 'Ask Assistant';
    }
    const spotlightBuyBtn = document.getElementById('spotlightBuyBtn');
    const spotlightAddBtn = document.getElementById('spotlightAddBtn');
    if (spotlightBuyBtn) spotlightBuyBtn.setAttribute('data-buy-now', key);
    if (spotlightAddBtn) spotlightAddBtn.setAttribute('data-add-cart', key);
    renderSpotlightSpecs(item.specs);
  }

  /* ---- Hardware & Accessories Category Filters ---- */
  function setupCategoryFilter(pillAttr, cardSelector, categoryAttr) {
    const pills = document.querySelectorAll(`[${pillAttr}]`);
    const cards = document.querySelectorAll(cardSelector);
    if (!pills.length || !cards.length) return;

    pills.forEach((pill) => {
      pill.addEventListener('click', () => {
        const filterVal = pill.getAttribute(pillAttr) || 'all';
        pills.forEach((p) => p.classList.toggle('is-active', p === pill));

        cards.forEach((card) => {
          const cat = card.getAttribute(categoryAttr);
          const show = filterVal === 'all' || cat === filterVal;
          card.classList.toggle('is-filtered-out', !show);
          if (show) {
            card.classList.add('visible');
            card.classList.remove('is-filter-entering');
            if (!prefersReducedMotion) {
              requestAnimationFrame(() => card.classList.add('is-filter-entering'));
            }
          }
        });
      });
    });
  }

  setupCategoryFilter('data-hw-filter', '.product-card[data-hw-category]', 'data-hw-category');
  setupCategoryFilter('data-acc-filter', '.catalog-card[data-acc-category]', 'data-acc-category');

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
      if (e.target && e.target.closest('button, a')) return;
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
    'ps4-1tb': { id: 'ps4-1tb', name: 'PlayStation 4 (1TB Refurbished)', subtitle: 'Non-Jailbreak · Tested', priceINR: 20500, img: 'assets/ps4-showcase.jpg' },
    'psp-3000': { id: 'psp-3000', name: 'PSP 3000 (60+ Games)', subtitle: '32GB SanDisk · Charger · Box', priceINR: 8599, img: 'assets/psp-showcase.jpg' },
    'psp-2000': { id: 'psp-2000', name: 'PSP 2000 (60+ Games)', subtitle: '32GB SanDisk · Charger · Box', priceINR: 7490, img: 'assets/psp-showcase.jpg' },
    'psp-street': { id: 'psp-street', name: 'PSP Street (60+ Games)', subtitle: '32GB SanDisk · Charger · Box', priceINR: 6700, img: 'assets/psp-showcase.jpg' },
    'xbox-wireless-ctrl': { id: 'xbox-wireless-ctrl', name: 'Xbox Wireless Controller', subtitle: 'Wireless · Xbox / PC', priceINR: 5650, icon: '🎮' },
    'xbox360-wireless-ctrl': { id: 'xbox360-wireless-ctrl', name: 'Xbox 360 Wireless Controller', subtitle: '2.4GHz Wireless', priceINR: 1750, icon: '🎮' },
    'mario-light': { id: 'mario-light', name: 'Mario Light', subtitle: 'Collectible Lamp', priceINR: 1690, icon: '💡' },
    '8bit-retro': { id: '8bit-retro', name: '8-Bit Games Retro System', subtitle: 'Classic 8-Bit Setup', priceINR: 1250, icon: '🕹️' },
    'xbox360-wired-ctrl': { id: 'xbox360-wired-ctrl', name: 'Xbox 360 Wired Controller', subtitle: 'USB Wired · Xbox 360 / PC', priceINR: 890, icon: '🎮' },
    'psp-battery': { id: 'psp-battery', name: 'PSP Battery (2000 / 3000)', subtitle: 'Replacement Battery', priceINR: 750, icon: '🔋' },
    'ps2-wireless-ctrl': { id: 'ps2-wireless-ctrl', name: 'PS2 Play X Wireless Controller', subtitle: 'Wireless · PlayStation 2', priceINR: 690, icon: '🎮' },
    'ps2-wired-ctrl': { id: 'ps2-wired-ctrl', name: 'PS2 Controller', subtitle: 'Wired · PlayStation 2', priceINR: 350, icon: '🎮' },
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
    if (typeof cartAlert.scrollIntoView === 'function') {
      cartAlert.scrollIntoView({ behavior: prefersReducedMotion ? 'auto' : 'smooth', block: 'nearest' });
    }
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

    if (cartCount && !prefersReducedMotion) {
      cartCount.classList.remove('is-pop');
      void cartCount.offsetWidth;
      cartCount.classList.add('is-pop');
    }

    if (openDrawer) {
      setCartOpen(true);
    } else if (typeof showBagToast === 'function') {
      showBagToast(STORE_CATALOG[id].name);
    }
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

    const checkoutController = new AbortController();
    const checkoutTimeoutId = setTimeout(() => checkoutController.abort(), 15000);

    try {
      const orderRes = await fetch('/api/checkout/create-order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: cart.map((entry) => ({ id: entry.id, qty: entry.qty })),
          customer: { name, email, phone, fulfillment, address }
        }),
        signal: checkoutController.signal
      });
      clearTimeout(checkoutTimeoutId);

      const orderData = await orderRes.json().catch(() => null);
      if (!orderRes.ok || !orderData?.orderId) {
        throw new Error(orderData?.error || 'Could not start Razorpay checkout.');
      }

      let paymentFailedMsg = '';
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
            showCartAlert(paymentFailedMsg || 'Payment cancelled. Your bag is saved if you would like to try again.');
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
        paymentFailedMsg = resp?.error?.description || 'Payment failed. Please try another method.';
        showCartAlert(paymentFailedMsg);
      });

      rzp.open();
    } catch (err) {
      if (err && err.name === 'AbortError') {
        showCartAlert('Order creation timed out. Please try again.');
      } else {
        showCartAlert(err.message || 'Unable to initiate payment right now.');
      }
    } finally {
      clearTimeout(checkoutTimeoutId);
      isProcessingPayment = false;
      if (payWithRazorpayBtn) {
        payWithRazorpayBtn.disabled = false;
        payWithRazorpayBtn.textContent = 'Pay with Razorpay';
      }
    }
  }

  const bagToast = document.getElementById('bagToast');
  const bagToastText = document.getElementById('bagToastText');
  const bagToastBtn = document.getElementById('bagToastBtn');
  let toastTimer = null;

  function showBagToast(itemName) {
    if (!bagToast || !bagToastText) return;
    bagToastText.textContent = `Added ${itemName} to Bag`;
    bagToast.classList.add('open');
    bagToast.setAttribute('aria-hidden', 'false');
    if (toastTimer !== null) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      bagToast.classList.remove('open');
      bagToast.setAttribute('aria-hidden', 'true');
    }, 3200);
  }

  if (bagToastBtn) {
    bagToastBtn.addEventListener('click', () => {
      if (bagToast) {
        bagToast.classList.remove('open');
        bagToast.setAttribute('aria-hidden', 'true');
      }
      setCartOpen(true);
    });
  }

  const orderCodBtn = document.getElementById('orderCodBtn');
  if (orderCodBtn) {
    orderCodBtn.addEventListener('click', () => {
      if (!cart.length) return;
      clearCartAlert();
      const name = custNameInput ? custNameInput.value.trim() : '';
      const phone = custPhoneInput ? custPhoneInput.value.trim() : '';
      const fulfillment = getSelectedFulfillment();
      const address = custAddressInput ? custAddressInput.value.trim() : '';

      if (name.length < 2) {
        showCartAlert('Please enter your full name for Cash on Delivery.');
        if (custNameInput) custNameInput.focus();
        return;
      }
      if (!/^\+?\d{10,15}$/.test(phone.replace(/[\s()-]/g, ''))) {
        showCartAlert('Please enter a valid phone/WhatsApp number.');
        if (custPhoneInput) custPhoneInput.focus();
        return;
      }
      if (fulfillment === 'delivery' && address.length < 5) {
        showCartAlert('Please enter your shipping address with PIN code.');
        if (custAddressInput) custAddressInput.focus();
        return;
      }

      let total = 0;
      const lines = cart.map((entry) => {
        const p = STORE_CATALOG[entry.id];
        if (!p) return '';
        total += p.priceINR * entry.qty;
        return `- ${p.name} x${entry.qty} (${formatINR(p.priceINR * entry.qty)})`;
      }).filter(Boolean);

      const summary = [
        'Hi Adarsh Video Games! I would like to place a COD order:',
        ...lines,
        `Estimated Total: ${formatINR(total)}`,
        `Name: ${name}`,
        `Phone: ${phone}`,
        fulfillment === 'delivery' ? `Delivery Address: ${address}` : 'Fulfillment: Jammu Store Pickup'
      ].join('\n');

      const waUrl = `https://wa.me/918899822334?text=${encodeURIComponent(summary)}`;
      window.open(waUrl, '_blank', 'noopener,noreferrer');
    });
  }

  /* ---- Store Policies Modal ---- */
  const POLICIES_DATA = {
    shipping: {
      title: 'Pan-India Shipping & Dispatch',
      sections: [
        ['Delivery Window', 'Orders are dispatched safely from our Jammu store across India and typically arrive within 3 to 8 business days.'],
        ['Tested Before Dispatch', 'All consoles, refurbished PS4 systems, PSP bundles (32GB SanDisk SD, charger, jack & box), and controllers are tested before shipping.'],
        ['Shipping Charges', 'Select refurbished and pre-owned systems carry nominal flat shipping fees (₹150–₹220) as noted on the product card.']
      ]
    },
    returns: {
      title: 'Returns, Cancellations & 24h Defect Support',
      sections: [
        ['Final-Sale Return Policy', 'All sales are final. Voluntary returns or refunds for change of mind are not offered after dispatch.'],
        ['24-Hour Damage Reporting', 'If an item arrives damaged or defective, report it within 24 hours of delivery on WhatsApp (+91 88998 22334) with your order reference and unboxing video/photos.'],
        ['Order Cancellations', 'There is no guaranteed cancellation window once an order is packed. Contact contact@adarshvideogames.com or +91 88998 22334 immediately for urgent requests.']
      ]
    },
    cod: {
      title: 'Cash on Delivery & Online Checkout',
      sections: [
        ['Cash on Delivery (COD)', 'Pan-India COD orders can be booked directly through your Bag via WhatsApp confirmation (+91 88998 22334).'],
        ['Razorpay Online Payments', 'Instant checkout via UPI, Credit/Debit Cards, NetBanking, and Wallets is protected with server-side HMAC signature verification.'],
        ['Store Pickup (Jammu)', 'Visit us at Near Dudhadhari Mandir, Shastri Nagar, Gandhi Nagar, Jammu 180004 (opens 9:00 AM).']
      ]
    }
  };

  const policyBackdrop = document.getElementById('policyBackdrop');
  const policyModal = document.getElementById('policyModal');
  const policyTitle = document.getElementById('policyTitle');
  const policyBody = document.getElementById('policyBody');
  const policyClose = document.getElementById('policyClose');
  let isPolicyOpen = false;

  function openPolicyModal(key) {
    const info = POLICIES_DATA[key] || POLICIES_DATA.shipping;
    if (!policyModal || !policyBackdrop || !policyTitle || !policyBody) return;

    policyTitle.textContent = info.title;
    policyBody.replaceChildren();
    info.sections.forEach(([heading, text]) => {
      const block = document.createElement('div');
      block.className = 'policy-block';
      const h4 = document.createElement('h4');
      h4.textContent = heading;
      const p = document.createElement('p');
      p.textContent = text;
      block.append(h4, p);
      policyBody.appendChild(block);
    });

    isPolicyOpen = true;
    policyModal.classList.add('open');
    policyBackdrop.classList.add('open');
    policyModal.setAttribute('aria-hidden', 'false');
    policyBackdrop.setAttribute('aria-hidden', 'false');
    if (policyClose) policyClose.focus();
  }

  function closePolicyModal() {
    if (!policyModal || !policyBackdrop) return;
    isPolicyOpen = false;
    policyModal.classList.remove('open');
    policyBackdrop.classList.remove('open');
    policyModal.setAttribute('aria-hidden', 'true');
    policyBackdrop.setAttribute('aria-hidden', 'true');
  }

  document.querySelectorAll('[data-open-policy]').forEach((btn) => {
    btn.addEventListener('click', () => {
      openPolicyModal(btn.getAttribute('data-open-policy') || 'shipping');
    });
  });

  if (policyClose) policyClose.addEventListener('click', closePolicyModal);
  if (policyBackdrop) policyBackdrop.addEventListener('click', closePolicyModal);

  document.querySelectorAll('[data-add-cart]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const id = btn.getAttribute('data-add-cart');
      if (!id) return;
      addToCart(id, false);
      if (!btn.dataset.origLabel) btn.dataset.origLabel = btn.textContent;
      btn.textContent = 'Added ✓';
      clearTimeout(Number(btn.dataset.labelTimer || 0));
      const tid = setTimeout(() => {
        btn.textContent = btn.dataset.origLabel || '+ Bag';
      }, 950);
      btn.dataset.labelTimer = String(tid);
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
    if (e.key === 'Escape') {
      if (isPolicyOpen) closePolicyModal();
      if (isCartOpen) setCartOpen(false);
    }
  });

  renderCart();
})();
