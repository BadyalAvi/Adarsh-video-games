'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ALLOWED_SECTIONS = new Set(['consoles', 'accessories', 'games']);
const CATEGORY_BY_SECTION = {
  consoles: new Set(['current', 'refurbished', 'handheld']),
  accessories: new Set(['controllers', 'retro', 'parts']),
  games: new Set(['game'])
};
const ALLOWED_BADGE_STYLES = new Set(['default', 'green', 'save', 'amber']);
const ALLOWED_IMAGE_RE = /^assets\/[a-zA-Z0-9_-]+\.(png|jpe?g|webp)$/;

const DEFAULT_PRODUCTS = Object.freeze([
  {
    id: 'ps5',
    section: 'consoles',
    category: 'current',
    brand: 'PlayStation',
    name: 'PS5 Standard Edition',
    specLine: '4K 120Hz · 825GB SSD · DualSense',
    priceType: 'fixed',
    priceINR: 49990,
    mrpINR: null,
    badgeText: 'Popular',
    badgeStyle: 'amber',
    image: 'assets/ps5-showcase.jpg',
    darkBlend: false,
    variantClass: '',
    photoClass: '',
    minimalTag: '',
    minimalSub: '',
    inStock: true,
    visible: true,
    featuredSpotlight: true,
    spotlightDesc: '4K gaming up to 120fps, DualSense adaptive trigger haptics, and ultra-fast NVMe SSD loading.',
    spotlightAskPrompt: 'Tell me about the PS5 Standard Edition price, key specs, and setup support at Adarsh Video Games.',
    spotlightSpecs: [
      ['Output', '4K · 120Hz HDR'],
      ['Storage', '825GB Ultra-Fast SSD'],
      ['Controller', 'DualSense Haptics'],
      ['Dispatch', 'Pan-India · 3–8 Days']
    ]
  },
  {
    id: 'xbox',
    section: 'consoles',
    category: 'current',
    brand: 'Xbox',
    name: 'Xbox Series X',
    specLine: '12 TFLOPS · 1TB NVMe · Quick Resume',
    priceType: 'fixed',
    priceINR: 49990,
    mrpINR: null,
    badgeText: 'In Stock',
    badgeStyle: 'green',
    image: 'assets/xbox-showcase.jpg',
    darkBlend: false,
    variantClass: '',
    photoClass: '',
    minimalTag: '',
    minimalSub: '',
    inStock: true,
    visible: true,
    featuredSpotlight: true,
    spotlightDesc: '12 teraflops of RDNA 2 graphics power, Quick Resume, and 4-generation backward compatibility.',
    spotlightAskPrompt: 'Tell me about the Xbox Series X price, specs, and backward compatibility at Adarsh Video Games.',
    spotlightSpecs: [
      ['Graphics', '12 TFLOPS RDNA 2'],
      ['Storage', '1TB Custom NVMe'],
      ['Feature', 'Quick Resume'],
      ['Dispatch', 'Pan-India · 3–8 Days']
    ]
  },
  {
    id: 'switch',
    section: 'consoles',
    category: 'current',
    brand: 'Nintendo',
    name: 'Switch OLED',
    specLine: '7" OLED · 64GB · Dock & Handheld',
    priceType: 'fixed',
    priceINR: 27499,
    mrpINR: null,
    badgeText: 'New',
    badgeStyle: 'default',
    image: 'assets/switch-showcase.jpg',
    darkBlend: false,
    variantClass: '',
    photoClass: '',
    minimalTag: '',
    minimalSub: '',
    inStock: true,
    visible: true,
    featuredSpotlight: true,
    spotlightDesc: '7-inch OLED screen with wide adjustable stand, wired LAN dock, and 64GB internal storage.',
    spotlightAskPrompt: 'Tell me about the Nintendo Switch OLED price, screen, and best starter games at Adarsh Video Games.',
    spotlightSpecs: [
      ['Display', '7-inch Vivid OLED'],
      ['Storage', '64GB Internal'],
      ['Modes', 'TV · Tabletop · Handheld'],
      ['Dispatch', 'Pan-India · 3–8 Days']
    ]
  },
  {
    id: 'ps4-1tb',
    section: 'consoles',
    category: 'refurbished',
    brand: 'PlayStation · Refurbished',
    name: 'PlayStation 4 (1TB)',
    specLine: 'Non-Jailbreak · Tested · +₹220 shipping',
    priceType: 'fixed',
    priceINR: 20500,
    mrpINR: 23500,
    badgeText: 'Save ₹3,000',
    badgeStyle: 'save',
    image: 'assets/ps4-showcase.jpg',
    darkBlend: false,
    variantClass: '',
    photoClass: '',
    minimalTag: '',
    minimalSub: '',
    inStock: true,
    visible: true,
    featuredSpotlight: true,
    spotlightDesc: 'Non-jailbreak refurbished 1TB console, bench-tested in Jammu for thermals, disc drive, and PSN play. (+₹220 shipping)',
    spotlightAskPrompt: 'Tell me about the refurbished PlayStation 4 1TB non-jailbreak console condition, price, and shipping.',
    spotlightSpecs: [
      ['Storage', '1TB Internal HDD'],
      ['Firmware', 'Official Non-Jailbreak'],
      ['Condition', 'Refurbished · Tested'],
      ['Shipping', '+₹220 · 3–8 Days']
    ]
  },
  {
    id: 'psp-3000',
    section: 'consoles',
    category: 'handheld',
    brand: 'Sony Handheld',
    name: 'PSP 3000 Bundle',
    specLine: '60+ Games · 32GB SanDisk · Charger & Box',
    priceType: 'fixed',
    priceINR: 8599,
    mrpINR: 10500,
    badgeText: 'Save ₹1,901',
    badgeStyle: 'save',
    image: 'assets/psp-showcase.jpg',
    darkBlend: false,
    variantClass: '',
    photoClass: '',
    minimalTag: '',
    minimalSub: '',
    inStock: true,
    visible: true,
    featuredSpotlight: true,
    spotlightDesc: 'Pre-owned PSP 3000 with 32GB SanDisk SD card loaded with 60+ classics, charger, jack, and box. (+₹220 shipping)',
    spotlightAskPrompt: 'What comes inside the PSP 3000 bundle at Adarsh Video Games and what games are pre-loaded?',
    spotlightSpecs: [
      ['Library', '60+ Pre-Loaded Games'],
      ['Storage', '32GB SanDisk SD Card'],
      ['Included', 'Charger · Jack · Box'],
      ['Shipping', '+₹220 · 3–8 Days']
    ]
  },
  {
    id: 'psp-2000',
    section: 'consoles',
    category: 'handheld',
    brand: 'Sony Handheld',
    name: 'PSP 2000 Bundle',
    specLine: '60+ Games · 32GB SanDisk · +₹150 shipping',
    priceType: 'fixed',
    priceINR: 7490,
    mrpINR: 9800,
    badgeText: 'Save ₹2,310',
    badgeStyle: 'save',
    image: 'assets/psp-showcase.jpg',
    darkBlend: false,
    variantClass: 'img-variant-slim',
    photoClass: '',
    minimalTag: '',
    minimalSub: '',
    inStock: true,
    visible: true,
    featuredSpotlight: false,
    spotlightDesc: 'Slim PSP 2000 pre-owned bundle with 32GB SanDisk SD card (60+ classics), charger, jack, and box. (+₹150 shipping)',
    spotlightAskPrompt: 'Tell me about the PSP 2000 bundle price and included accessories.',
    spotlightSpecs: []
  },
  {
    id: 'psp-street',
    section: 'consoles',
    category: 'handheld',
    brand: 'Sony Handheld',
    name: 'PSP Street Bundle',
    specLine: '60+ Games · 32GB SanDisk · Charger & Box',
    priceType: 'fixed',
    priceINR: 6700,
    mrpINR: 8900,
    badgeText: 'Save ₹2,200',
    badgeStyle: 'save',
    image: 'assets/psp-showcase.jpg',
    darkBlend: false,
    variantClass: 'img-variant-matte',
    photoClass: '',
    minimalTag: '',
    minimalSub: '',
    inStock: true,
    visible: true,
    featuredSpotlight: false,
    spotlightDesc: 'Matte-black PSP Street bundle with 32GB SanDisk SD card (60+ classics), charger, jack, and box. (+₹190 shipping)',
    spotlightAskPrompt: 'Tell me about the PSP Street bundle price and pre-loaded games.',
    spotlightSpecs: []
  },
  {
    id: 'ps3-500gb',
    section: 'consoles',
    category: 'refurbished',
    brand: 'PlayStation · Legacy',
    name: 'PS3 Super Slim (500GB)',
    specLine: 'Tested unit · DualShock 3 · Live quote via WhatsApp',
    priceType: 'quote',
    priceINR: 0,
    mrpINR: null,
    badgeText: 'On Request',
    badgeStyle: 'amber',
    image: 'assets/ps3-showcase.jpg',
    darkBlend: false,
    variantClass: '',
    photoClass: '',
    minimalTag: 'PS3',
    minimalSub: 'Super Slim · 500GB',
    inStock: true,
    visible: true,
    featuredSpotlight: false,
    spotlightDesc: '',
    spotlightAskPrompt: '',
    spotlightSpecs: []
  },
  {
    id: 'xbox-wireless-ctrl',
    section: 'accessories',
    category: 'controllers',
    brand: 'Xbox / PC · Wireless',
    name: 'Xbox Wireless Controller',
    specLine: 'Controller + USB-C Cable · Bluetooth · Shipping ₹90',
    priceType: 'fixed',
    priceINR: 5650,
    mrpINR: 6200,
    badgeText: 'Save ₹550',
    badgeStyle: 'save',
    image: 'assets/acc-xbox-wireless.webp',
    darkBlend: false,
    variantClass: '',
    photoClass: '',
    minimalTag: '',
    minimalSub: '',
    inStock: true,
    visible: true,
    featuredSpotlight: false,
    spotlightDesc: '',
    spotlightAskPrompt: '',
    spotlightSpecs: []
  },
  {
    id: 'xbox360-wireless-ctrl',
    section: 'accessories',
    category: 'controllers',
    brand: 'Xbox 360 · Wireless',
    name: 'Xbox 360 Wireless Controller',
    specLine: '2.4GHz wireless · Dual vibration · Shipping ₹90',
    priceType: 'fixed',
    priceINR: 1750,
    mrpINR: 2249,
    badgeText: 'Save ₹499',
    badgeStyle: 'save',
    image: 'assets/acc-xbox360-wireless.webp',
    darkBlend: false,
    variantClass: '',
    photoClass: '',
    minimalTag: '',
    minimalSub: '',
    inStock: true,
    visible: true,
    featuredSpotlight: false,
    spotlightDesc: '',
    spotlightAskPrompt: '',
    spotlightSpecs: []
  },
  {
    id: 'mario-light',
    section: 'accessories',
    category: 'retro',
    brand: 'Collectible Lighting',
    name: 'Mario Light',
    specLine: 'Super Mario Bros Icons · 3 Light Modes · Shipping ₹99',
    priceType: 'fixed',
    priceINR: 1690,
    mrpINR: 2100,
    badgeText: 'Save ₹410',
    badgeStyle: 'save',
    image: 'assets/acc-mario-light.webp',
    darkBlend: false,
    variantClass: '',
    photoClass: '',
    minimalTag: '',
    minimalSub: '',
    inStock: true,
    visible: true,
    featuredSpotlight: false,
    spotlightDesc: '',
    spotlightAskPrompt: '',
    spotlightSpecs: []
  },
  {
    id: 'ps-icon-light',
    section: 'accessories',
    category: 'retro',
    brand: 'Collectible Lighting',
    name: 'PS Icon Light',
    specLine: 'PlayStation Symbols Light · Setup Lamp · Shipping ₹99',
    priceType: 'fixed',
    priceINR: 1590,
    mrpINR: 1950,
    badgeText: 'Save ₹360',
    badgeStyle: 'save',
    image: 'assets/acc-ps-icon-light.webp',
    darkBlend: false,
    variantClass: '',
    photoClass: '',
    minimalTag: '',
    minimalSub: '',
    inStock: true,
    visible: true,
    featuredSpotlight: false,
    spotlightDesc: '',
    spotlightAskPrompt: '',
    spotlightSpecs: []
  },
  {
    id: '8bit-retro',
    section: 'accessories',
    category: 'retro',
    brand: 'Classic Console',
    name: '8-Bit Games System',
    specLine: '2 Controllers · 1 Gun · 99 Games Loaded · Shipping ₹90',
    priceType: 'fixed',
    priceINR: 1250,
    mrpINR: 1440,
    badgeText: 'Save ₹190',
    badgeStyle: 'save',
    image: 'assets/acc-8bit-retro.webp',
    darkBlend: false,
    variantClass: '',
    photoClass: '',
    minimalTag: '',
    minimalSub: '',
    inStock: true,
    visible: true,
    featuredSpotlight: false,
    spotlightDesc: '',
    spotlightAskPrompt: '',
    spotlightSpecs: []
  },
  {
    id: 'xbox360-wired-ctrl',
    section: 'accessories',
    category: 'controllers',
    brand: 'Xbox 360 / PC · USB',
    name: 'Xbox 360 Wired Controller',
    specLine: 'Zero-latency USB cable for Windows & Xbox 360 · ₹90 shipping',
    priceType: 'fixed',
    priceINR: 890,
    mrpINR: null,
    badgeText: 'In Stock',
    badgeStyle: 'green',
    image: 'assets/acc-xbox360-wired.webp',
    darkBlend: false,
    variantClass: '',
    photoClass: '',
    minimalTag: '',
    minimalSub: '',
    inStock: true,
    visible: true,
    featuredSpotlight: false,
    spotlightDesc: '',
    spotlightAskPrompt: '',
    spotlightSpecs: []
  },
  {
    id: 'psp-battery',
    section: 'accessories',
    category: 'parts',
    brand: 'Handheld Power',
    name: 'PSP Battery (2000 / 3000)',
    specLine: 'Sony 3.6V 1200mAh pack · Shipping ₹49',
    priceType: 'fixed',
    priceINR: 750,
    mrpINR: 990,
    badgeText: 'Save ₹240',
    badgeStyle: 'save',
    image: 'assets/acc-psp-battery.webp',
    darkBlend: false,
    variantClass: '',
    photoClass: '',
    minimalTag: '',
    minimalSub: '',
    inStock: true,
    visible: true,
    featuredSpotlight: false,
    spotlightDesc: '',
    spotlightAskPrompt: '',
    spotlightSpecs: []
  },
  {
    id: 'ps2-wireless-ctrl',
    section: 'accessories',
    category: 'controllers',
    brand: 'PlayStation 2 · Wireless',
    name: 'PS2 Play X Wireless Controller',
    specLine: 'PlayX 2.4GHz dual-analog gamepad with receiver · ₹99 shipping',
    priceType: 'fixed',
    priceINR: 690,
    mrpINR: 850,
    badgeText: 'Save ₹160',
    badgeStyle: 'save',
    image: 'assets/acc-ps2-wireless.webp',
    darkBlend: false,
    variantClass: '',
    photoClass: '',
    minimalTag: '',
    minimalSub: '',
    inStock: true,
    visible: true,
    featuredSpotlight: false,
    spotlightDesc: '',
    spotlightAskPrompt: '',
    spotlightSpecs: []
  },
  {
    id: 'ps2-wired-ctrl',
    section: 'accessories',
    category: 'controllers',
    brand: 'PlayStation 2 · Wired',
    name: 'PS2 Controller',
    specLine: 'Classic DualShock-style wired controller',
    priceType: 'fixed',
    priceINR: 350,
    mrpINR: 550,
    badgeText: 'Save ₹200',
    badgeStyle: 'save',
    image: 'assets/acc-ps2-wired.webp',
    darkBlend: false,
    variantClass: '',
    photoClass: '',
    minimalTag: '',
    minimalSub: '',
    inStock: true,
    visible: true,
    featuredSpotlight: false,
    spotlightDesc: '',
    spotlightAskPrompt: '',
    spotlightSpecs: []
  },
  {
    id: 'elden-ring',
    section: 'games',
    category: 'game',
    brand: 'PS5 · Xbox · PC',
    name: 'Elden Ring',
    specLine: 'Action RPG · Physical Disc',
    priceType: 'fixed',
    priceINR: 3499,
    mrpINR: null,
    badgeText: '',
    badgeStyle: 'default',
    image: 'assets/game-elden-ring.jpg',
    darkBlend: false,
    variantClass: '',
    photoClass: 'game-photo-elden',
    minimalTag: '',
    minimalSub: '',
    inStock: true,
    visible: true,
    featuredSpotlight: false,
    spotlightDesc: '',
    spotlightAskPrompt: '',
    spotlightSpecs: []
  },
  {
    id: 'spider-man-2',
    section: 'games',
    category: 'game',
    brand: 'PlayStation 5',
    name: 'Spider-Man 2',
    specLine: 'PS5 Exclusive · Physical Disc',
    priceType: 'fixed',
    priceINR: 4999,
    mrpINR: null,
    badgeText: '',
    badgeStyle: 'default',
    image: 'assets/game-spiderman-2.jpg',
    darkBlend: false,
    variantClass: '',
    photoClass: 'game-photo-spiderman',
    minimalTag: '',
    minimalSub: '',
    inStock: true,
    visible: true,
    featuredSpotlight: false,
    spotlightDesc: '',
    spotlightAskPrompt: '',
    spotlightSpecs: []
  },
  {
    id: 'zelda-totk',
    section: 'games',
    category: 'game',
    brand: 'Nintendo Switch',
    name: 'Zelda: Tears of the Kingdom',
    specLine: 'Switch Cartridge · Sealed',
    priceType: 'fixed',
    priceINR: 4299,
    mrpINR: null,
    badgeText: '',
    badgeStyle: 'default',
    image: 'assets/game-zelda-totk.jpg',
    darkBlend: false,
    variantClass: '',
    photoClass: 'game-photo-zelda',
    minimalTag: '',
    minimalSub: '',
    inStock: true,
    visible: true,
    featuredSpotlight: false,
    spotlightDesc: '',
    spotlightAskPrompt: '',
    spotlightSpecs: []
  },
  {
    id: 'forza-horizon-5',
    section: 'games',
    category: 'game',
    brand: 'Xbox · PC',
    name: 'Forza Horizon 5',
    specLine: 'Open-World Racing · Disc / Code',
    priceType: 'fixed',
    priceINR: 3999,
    mrpINR: null,
    badgeText: '',
    badgeStyle: 'default',
    image: 'assets/game-forza-5.jpg',
    darkBlend: false,
    variantClass: '',
    photoClass: 'game-photo-forza',
    minimalTag: '',
    minimalSub: '',
    inStock: true,
    visible: true,
    featuredSpotlight: false,
    spotlightDesc: '',
    spotlightAskPrompt: '',
    spotlightSpecs: []
  }
]);

function stripCtrl(str) {
  return String(str || '').replace(/[\u0000-\u001F\u007F]/g, '').trim();
}

function slugifyProductId(raw) {
  const clean = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return clean;
}

function cloneProducts(list) {
  return JSON.parse(JSON.stringify(list));
}

function validateProductPayload(input, { isNew = false, existingIds = new Set(), rootDir = __dirname } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { error: 'Invalid product object.' };
  }

  const name = stripCtrl(input.name).slice(0, 90);
  if (name.length < 2) {
    return { error: 'Product name must be at least 2 characters.' };
  }

  let id = stripCtrl(input.id).toLowerCase();
  if (isNew) {
    id = slugifyProductId(id || name);
    if (!id || !/^[a-z0-9][a-z0-9-]{1,47}$/.test(id)) {
      return { error: 'Product ID must use lowercase letters, numbers, or hyphens.' };
    }
    if (existingIds.has(id)) {
      id = `${id}-${crypto.randomBytes(2).toString('hex')}`;
    }
  } else if (!/^[a-z0-9][a-z0-9-]{1,47}$/.test(id)) {
    return { error: 'Invalid product ID.' };
  }

  const section = stripCtrl(input.section).toLowerCase();
  if (!ALLOWED_SECTIONS.has(section)) {
    return { error: 'Section must be consoles, accessories, or games.' };
  }

  let category = stripCtrl(input.category).toLowerCase();
  const validCategories = CATEGORY_BY_SECTION[section];
  if (!validCategories.has(category)) {
    category = section === 'games' ? 'game' : Array.from(validCategories)[0];
  }

  const brand = stripCtrl(input.brand).slice(0, 60) || (section === 'games' ? 'Multi-Platform' : 'Adarsh Store');
  const specLine = stripCtrl(input.specLine).slice(0, 120);
  const priceType = input.priceType === 'quote' ? 'quote' : 'fixed';

  let priceINR = 0;
  if (priceType === 'fixed') {
    const parsedPrice = Number(input.priceINR);
    if (!Number.isInteger(parsedPrice) || parsedPrice < 1 || parsedPrice > 500000) {
      return { error: 'Fixed price must be a whole rupee amount between ₹1 and ₹5,00,000.' };
    }
    priceINR = parsedPrice;
  }

  let mrpINR = null;
  if (input.mrpINR !== undefined && input.mrpINR !== null && input.mrpINR !== '') {
    const parsedMrp = Number(input.mrpINR);
    if (!Number.isInteger(parsedMrp) || parsedMrp < 1 || parsedMrp > 600000) {
      return { error: 'MRP must be a whole rupee amount up to ₹6,00,000.' };
    }
    if (priceType === 'fixed' && parsedMrp > priceINR) {
      mrpINR = parsedMrp;
    }
  }

  const badgeText = stripCtrl(input.badgeText).slice(0, 32);
  const badgeStyle = ALLOWED_BADGE_STYLES.has(input.badgeStyle) ? input.badgeStyle : 'default';

  let image = stripCtrl(input.image);
  if (image) {
    if (!ALLOWED_IMAGE_RE.test(image) || image.includes('..') || !fs.existsSync(path.join(rootDir, image))) {
      return { error: 'Selected image must be an existing file inside assets/.' };
    }
  }

  const inStock = input.inStock === undefined ? true : Boolean(input.inStock);
  const visible = input.visible === undefined ? true : Boolean(input.visible);
  const darkBlend = Boolean(input.darkBlend);
  const featuredSpotlight = section === 'consoles' && Boolean(input.featuredSpotlight);
  const variantClass = /^[a-z0-9_-]{0,32}$/i.test(String(input.variantClass || '')) ? String(input.variantClass || '') : '';
  const photoClass = /^[a-z0-9_-]{0,32}$/i.test(String(input.photoClass || '')) ? String(input.photoClass || '') : '';
  const minimalTag = stripCtrl(input.minimalTag).slice(0, 12);
  const minimalSub = stripCtrl(input.minimalSub).slice(0, 48);
  const spotlightDesc = stripCtrl(input.spotlightDesc).slice(0, 260);
  const spotlightAskPrompt = stripCtrl(input.spotlightAskPrompt).slice(0, 220);

  let spotlightSpecs = [];
  if (Array.isArray(input.spotlightSpecs)) {
    spotlightSpecs = input.spotlightSpecs
      .slice(0, 4)
      .filter((pair) => Array.isArray(pair) && pair.length === 2)
      .map(([k, v]) => [stripCtrl(k).slice(0, 28), stripCtrl(v).slice(0, 48)])
      .filter(([k, v]) => k && v);
  }

  return {
    product: {
      id,
      section,
      category,
      brand,
      name,
      specLine,
      priceType,
      priceINR,
      mrpINR,
      badgeText,
      badgeStyle,
      image,
      darkBlend,
      variantClass,
      photoClass,
      minimalTag,
      minimalSub,
      inStock,
      visible,
      featuredSpotlight,
      spotlightDesc,
      spotlightAskPrompt,
      spotlightSpecs
    }
  };
}

function createCatalogStore(rootDir = __dirname) {
  const dataDir = process.env.DATA_DIR
    ? path.resolve(process.env.DATA_DIR)
    : path.join(rootDir, 'data');
  const catalogFile = path.join(dataDir, 'catalog.json');
  const assetsDir = path.join(rootDir, 'assets');

  let state = {
    version: 1,
    updatedAt: new Date().toISOString(),
    products: cloneProducts(DEFAULT_PRODUCTS)
  };

  function persist() {
    fs.mkdirSync(dataDir, { recursive: true });
    const tmpFile = `${catalogFile}.${process.pid}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(state, null, 2) + '\n', 'utf8');
    fs.renameSync(tmpFile, catalogFile);
  }

  function load() {
    if (!fs.existsSync(catalogFile)) {
      state.updatedAt = new Date().toISOString();
      persist();
      return;
    }
    try {
      const raw = JSON.parse(fs.readFileSync(catalogFile, 'utf8'));
      if (raw && Array.isArray(raw.products) && raw.products.length > 0) {
        const sanitized = [];
        const seen = new Set();
        for (const item of raw.products) {
          const checked = validateProductPayload(item, { isNew: false, existingIds: seen, rootDir });
          if (checked.product && !seen.has(checked.product.id)) {
            seen.add(checked.product.id);
            sanitized.push(checked.product);
          }
        }
        if (sanitized.length > 0) {
          state = {
            version: 1,
            updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
            products: sanitized
          };
          return;
        }
      }
    } catch (err) {
      console.error('Failed to read catalog.json, seeding defaults:', err.message);
    }
    state = {
      version: 1,
      updatedAt: new Date().toISOString(),
      products: cloneProducts(DEFAULT_PRODUCTS)
    };
    persist();
  }

  load();

  function getAllProducts() {
    return cloneProducts(state.products);
  }

  function getUpdatedAt() {
    return state.updatedAt;
  }

  function getCheckoutItem(id) {
    const found = state.products.find((p) => p.id === id);
    if (!found || !found.visible || !found.inStock || found.priceType !== 'fixed' || found.priceINR <= 0) {
      return null;
    }
    return {
      id: found.id,
      name: found.name,
      category: found.section === 'games' ? 'Game' : (found.section === 'consoles' ? 'Console' : 'Accessory'),
      priceINR: found.priceINR
    };
  }

  function getPublicStorefront() {
    return {
      updatedAt: state.updatedAt,
      products: state.products
        .filter((p) => p.visible)
        .map((p) => ({
          ...p,
          isDefault: DEFAULT_PRODUCTS.some((d) => d.id === p.id)
        }))
    };
  }

  function formatINR(amount) {
    return '₹' + Number(amount).toLocaleString('en-IN');
  }

  function buildDynamicCatalogPrompt() {
    const visibleProducts = state.products.filter((p) => p.visible);
    const lines = visibleProducts.map((p) => {
      const stockTag = p.inStock ? 'In stock' : 'Currently Out of Stock';
      const priceLabel = p.priceType === 'quote' ? 'Price on Request via WhatsApp (+91 88998 22334)' : formatINR(p.priceINR);
      const mrpNote = p.mrpINR && p.priceType === 'fixed' ? ` (MRP ${formatINR(p.mrpINR)})` : '';
      return `- [${p.section}] ${p.name} (${p.brand}): ${priceLabel}${mrpNote} — ${stockTag}${p.specLine ? ` · ${p.specLine}` : ''}`;
    });
    return `\n\nLIVE STORE CATALOG SNAPSHOT (Authoritative current prices & stock as of ${state.updatedAt}):\n${lines.join('\n')}`;
  }

  function upsertProduct(payload) {
    const existingIdx = typeof payload?.id === 'string'
      ? state.products.findIndex((p) => p.id === payload.id.trim().toLowerCase())
      : -1;
    const isNew = existingIdx === -1;
    const existingIds = new Set(state.products.map((p) => p.id));

    if (!isNew) {
      const current = state.products[existingIdx];
      payload = { ...current, ...payload, id: current.id };
    }

    const res = validateProductPayload(payload, { isNew, existingIds, rootDir });
    if (res.error) return { error: res.error };

    if (isNew) {
      state.products.push(res.product);
    } else {
      state.products[existingIdx] = res.product;
    }
    state.updatedAt = new Date().toISOString();
    persist();
    return { product: res.product, created: isNew, updatedAt: state.updatedAt };
  }

  function deleteProduct(id) {
    const cleanId = stripCtrl(id).toLowerCase();
    const idx = state.products.findIndex((p) => p.id === cleanId);
    if (idx === -1) return { error: 'Product not found.' };
    if (state.products.length <= 1) return { error: 'Cannot delete the last remaining product.' };
    const [removed] = state.products.splice(idx, 1);
    state.updatedAt = new Date().toISOString();
    persist();
    return { deleted: removed.id, updatedAt: state.updatedAt };
  }

  function importProducts(list) {
    if (!Array.isArray(list) || list.length === 0 || list.length > 120) {
      return { error: 'Import payload must contain between 1 and 120 products.' };
    }
    const next = [];
    const seen = new Set();
    for (const item of list) {
      const checked = validateProductPayload(item, { isNew: true, existingIds: seen, rootDir });
      if (checked.error) {
        return { error: `Invalid item "${stripCtrl(item?.name) || 'unknown'}": ${checked.error}` };
      }
      seen.add(checked.product.id);
      next.push(checked.product);
    }
    state.products = next;
    state.updatedAt = new Date().toISOString();
    persist();
    return { count: next.length, updatedAt: state.updatedAt };
  }

  function resetToDefaults() {
    state = {
      version: 1,
      updatedAt: new Date().toISOString(),
      products: cloneProducts(DEFAULT_PRODUCTS)
    };
    persist();
    return { count: state.products.length, updatedAt: state.updatedAt };
  }

  function listAssetImages() {
    if (!fs.existsSync(assetsDir)) return [];
    return fs.readdirSync(assetsDir)
      .filter((name) => /^[a-zA-Z0-9_-]+\.(png|jpe?g|webp)$/i.test(name))
      .sort()
      .map((name) => `assets/${name}`);
  }

  function saveUploadedImage(filename, base64Data) {
    if (typeof base64Data !== 'string' || !base64Data.trim()) {
      return { error: 'Image file data is required.' };
    }

    const stripped = base64Data.replace(/^data:image\/[a-z0-9.+-]+;base64,/i, '').replace(/\s+/g, '');
    if (stripped.length > 2_800_000) {
      return { error: 'Image is too large (maximum 2 MB).' };
    }

    let buf;
    try {
      buf = Buffer.from(stripped, 'base64');
    } catch {
      return { error: 'Invalid base64 image encoding.' };
    }

    if (buf.length < 16 || buf.length > 2 * 1024 * 1024) {
      return { error: 'Image must be between 16 bytes and 2 MB.' };
    }

    let ext = null;
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47) {
      ext = 'png';
    } else if (buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF) {
      ext = 'jpg';
    } else if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
      ext = 'webp';
    }

    if (!ext) {
      return { error: 'Only valid PNG, JPG, or WebP images are supported.' };
    }

    const baseStem = slugifyProductId(String(filename || '').replace(/\.[^.]+$/, '')).slice(0, 24) || 'item';
    const safeName = `custom-${baseStem}-${crypto.randomBytes(4).toString('hex')}.${ext}`;
    fs.mkdirSync(assetsDir, { recursive: true });
    fs.writeFileSync(path.join(assetsDir, safeName), buf);
    return { path: `assets/${safeName}` };
  }

  return {
    getAllProducts,
    getUpdatedAt,
    getCheckoutItem,
    getPublicStorefront,
    buildDynamicCatalogPrompt,
    upsertProduct,
    deleteProduct,
    importProducts,
    resetToDefaults,
    listAssetImages,
    saveUploadedImage
  };
}

module.exports = {
  DEFAULT_PRODUCTS,
  createCatalogStore,
  validateProductPayload
};
