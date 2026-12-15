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

const DEFAULT_SHIPPING_INR = {
  'ps4-1tb': 220,
  'psp-3000': 220,
  'psp-2000': 150,
  'psp-street': 190,
  'xbox-wireless-ctrl': 90,
  'xbox360-wireless-ctrl': 90,
  'mario-light': 99,
  'ps-icon-light': 99,
  '8bit-retro': 90,
  'xbox360-wired-ctrl': 90,
  'psp-battery': 49,
  'ps2-wireless-ctrl': 99
};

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

function withDefaultProductMetadata(item, index = 0, nowIso = new Date().toISOString()) {
  const shippingINR = Number.isInteger(item.shippingINR)
    ? item.shippingINR
    : (DEFAULT_SHIPPING_INR[item.id] || 0);
  return {
    ...item,
    shippingINR,
    imagePublicId: typeof item.imagePublicId === 'string' && item.imagePublicId ? item.imagePublicId : null,
    sortOrder: Number.isInteger(item.sortOrder) ? item.sortOrder : index,
    createdAt: typeof item.createdAt === 'string' && item.createdAt ? item.createdAt : nowIso,
    updatedAt: typeof item.updatedAt === 'string' && item.updatedAt ? item.updatedAt : nowIso
  };
}

function validateProductPayload(
  input,
  { isNew = false, existingIds = new Set(), rootDir = __dirname, trustedImageValidator = null, existingRecord = null } = {}
) {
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

  let shippingINR = 0;
  if (input.shippingINR !== undefined && input.shippingINR !== null && input.shippingINR !== '') {
    const parsedShip = Number(input.shippingINR);
    if (!Number.isInteger(parsedShip) || parsedShip < 0 || parsedShip > 50000) {
      return { error: 'Shipping charge must be a whole rupee amount between ₹0 and ₹50,000.' };
    }
    shippingINR = priceType === 'fixed' ? parsedShip : 0;
  } else if (existingRecord && Number.isInteger(existingRecord.shippingINR)) {
    shippingINR = priceType === 'fixed' ? existingRecord.shippingINR : 0;
  } else if (Object.prototype.hasOwnProperty.call(DEFAULT_SHIPPING_INR, id) && priceType === 'fixed') {
    shippingINR = DEFAULT_SHIPPING_INR[id];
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

  const image = stripCtrl(input.image);
  let imagePublicId = null;
  if (image) {
    const isLocalAsset =
      ALLOWED_IMAGE_RE.test(image) &&
      !image.includes('..') &&
      fs.existsSync(path.join(rootDir, image));
    const isTrustedCloud = typeof trustedImageValidator === 'function' && trustedImageValidator(image);

    if (!isLocalAsset && !isTrustedCloud) {
      return { error: 'Selected image must be an existing bundled asset or an uploaded store Cloudinary photo.' };
    }
    if (isTrustedCloud && typeof input.imagePublicId === 'string') {
      const cleanPub = stripCtrl(input.imagePublicId).slice(0, 160);
      if (/^[a-zA-Z0-9_\/-]+$/.test(cleanPub)) {
        imagePublicId = cleanPub;
      }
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

  const nowIso = new Date().toISOString();
  const sortOrder = Number.isInteger(input.sortOrder)
    ? input.sortOrder
    : (existingRecord && Number.isInteger(existingRecord.sortOrder) ? existingRecord.sortOrder : 999);
  const createdAt = existingRecord?.createdAt || (typeof input.createdAt === 'string' && input.createdAt ? input.createdAt : nowIso);
  const updatedAt = nowIso;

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
      shippingINR,
      mrpINR,
      badgeText,
      badgeStyle,
      image,
      imagePublicId,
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
      spotlightSpecs,
      sortOrder,
      createdAt,
      updatedAt
    }
  };
}

function listLocalAssetImages(assetsDir) {
  if (!fs.existsSync(assetsDir)) return [];
  return fs.readdirSync(assetsDir)
    .filter((name) => /^[a-zA-Z0-9_-]+\.(png|jpe?g|webp)$/i.test(name))
    .sort()
    .map((name) => `assets/${name}`);
}

function formatINR(amount) {
  return '₹' + Number(amount).toLocaleString('en-IN');
}

function buildCatalogPromptFromProducts(products, updatedAt) {
  const visibleProducts = products.filter((p) => p.visible);
  const lines = visibleProducts.map((p) => {
    const stockTag = p.inStock ? 'In stock' : 'Currently Out of Stock';
    const priceLabel = p.priceType === 'quote' ? 'Price on Request via WhatsApp (+91 88998 22334)' : formatINR(p.priceINR);
    const mrpNote = p.mrpINR && p.priceType === 'fixed' ? ` (MRP ${formatINR(p.mrpINR)})` : '';
    const shipNote = p.priceType === 'fixed' && p.shippingINR > 0 ? ` (+${formatINR(p.shippingINR)} delivery shipping; ₹0 store pickup)` : '';
    return `- [${p.section}] ${p.name} (${p.brand}): ${priceLabel}${mrpNote}${shipNote} — ${stockTag}${p.specLine ? ` · ${p.specLine}` : ''}`;
  });
  return `\n\nLIVE STORE CATALOG SNAPSHOT (Authoritative current prices & stock as of ${updatedAt}):\n${lines.join('\n')}`;
}

function toPublicStorefrontPayload(products, updatedAt) {
  const defaultIds = new Set(DEFAULT_PRODUCTS.map((d) => d.id));
  return {
    updatedAt,
    products: products
      .filter((p) => p.visible)
      .map((p) => ({
        ...p,
        shippingINR: Number.isInteger(p.shippingINR) ? p.shippingINR : 0,
        isDefault: defaultIds.has(p.id)
      }))
  };
}

function toCheckoutItem(found) {
  if (!found || !found.visible || !found.inStock || found.priceType !== 'fixed' || found.priceINR <= 0) {
    return null;
  }
  return {
    id: found.id,
    name: found.name,
    brand: found.brand || '',
    category: found.section === 'games' ? 'Game' : (found.section === 'consoles' ? 'Console' : 'Accessory'),
    priceINR: found.priceINR,
    shippingINR: Number.isInteger(found.shippingINR) ? found.shippingINR : 0
  };
}

/**
 * MongoDB-backed product catalogue store.
 * Never overwrites existing records on startup and never silently falls back to local JSON.
 */
function createMongoCatalogStore({ getDb, rootDir = __dirname, trustedImageValidator = null } = {}) {
  const assetsDir = path.join(rootDir, 'assets');

  function stripMongoId(doc) {
    if (!doc) return null;
    const { _id, ...rest } = doc;
    return rest;
  }

  async function fetchSortedProducts() {
    const db = await getDb();
    const docs = await db.collection('products')
      .find({})
      .sort({ sortOrder: 1, createdAt: 1, id: 1 })
      .toArray();
    return docs.map(stripMongoId);
  }

  function latestUpdatedAt(products) {
    let latest = '';
    for (const p of products) {
      if (typeof p.updatedAt === 'string' && p.updatedAt > latest) latest = p.updatedAt;
    }
    return latest || new Date().toISOString();
  }

  async function getAllProducts() {
    return fetchSortedProducts();
  }

  async function getUpdatedAt() {
    const products = await fetchSortedProducts();
    return latestUpdatedAt(products);
  }

  async function getCheckoutItem(id) {
    const cleanId = stripCtrl(id).toLowerCase();
    if (!cleanId) return null;
    const db = await getDb();
    const found = await db.collection('products').findOne({ id: cleanId });
    return toCheckoutItem(stripMongoId(found));
  }

  async function getPublicStorefront() {
    const products = await fetchSortedProducts();
    return toPublicStorefrontPayload(products, latestUpdatedAt(products));
  }

  async function buildDynamicCatalogPrompt() {
    const products = await fetchSortedProducts();
    return buildCatalogPromptFromProducts(products, latestUpdatedAt(products));
  }

  async function upsertProduct(payload) {
    const db = await getDb();
    const col = db.collection('products');
    const requestedId = typeof payload?.id === 'string' ? stripCtrl(payload.id).toLowerCase() : '';
    const existing = requestedId ? stripMongoId(await col.findOne({ id: requestedId })) : null;
    const isNew = !existing;

    const allDocs = await col.find({}, { projection: { id: 1, sortOrder: 1 } }).toArray();
    const existingIds = new Set(allDocs.map((d) => d.id));
    const maxSort = allDocs.reduce((m, d) => (Number.isInteger(d.sortOrder) && d.sortOrder > m ? d.sortOrder : m), -1);

    const mergedPayload = isNew
      ? { ...payload, sortOrder: Number.isInteger(payload?.sortOrder) ? payload.sortOrder : maxSort + 1 }
      : { ...existing, ...payload, id: existing.id, sortOrder: existing.sortOrder };

    const checked = validateProductPayload(mergedPayload, {
      isNew,
      existingIds,
      rootDir,
      trustedImageValidator,
      existingRecord: existing
    });
    if (checked.error) return { error: checked.error };

    await col.replaceOne({ id: checked.product.id }, checked.product, { upsert: true });
    return { product: checked.product, created: isNew, updatedAt: checked.product.updatedAt };
  }

  async function deleteProduct(id) {
    const cleanId = stripCtrl(id).toLowerCase();
    if (!cleanId) return { error: 'Invalid product ID.' };
    const db = await getDb();
    const col = db.collection('products');
    const count = await col.countDocuments();
    if (count <= 1) return { error: 'Cannot delete the last remaining product.' };
    const deleted = await col.findOneAndDelete({ id: cleanId });
    const removed = deleted?.value || deleted;
    if (!removed || !removed.id) return { error: 'Product not found.' };
    return { deleted: removed.id, updatedAt: new Date().toISOString() };
  }

  async function importProducts(list) {
    if (!Array.isArray(list) || list.length === 0 || list.length > 120) {
      return { error: 'Import payload must contain between 1 and 120 products.' };
    }
    const next = [];
    const seen = new Set();
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      const checked = validateProductPayload(
        { ...item, sortOrder: Number.isInteger(item?.sortOrder) ? item.sortOrder : i },
        { isNew: true, existingIds: seen, rootDir, trustedImageValidator }
      );
      if (checked.error) {
        return { error: `Invalid item "${stripCtrl(item?.name) || 'unknown'}": ${checked.error}` };
      }
      seen.add(checked.product.id);
      next.push(checked.product);
    }

    const db = await getDb();
    const col = db.collection('products');
    const ids = next.map((p) => p.id);
    const ops = next.map((product) => ({
      replaceOne: {
        filter: { id: product.id },
        replacement: product,
        upsert: true
      }
    }));
    await col.bulkWrite(ops, { ordered: true });
    await col.deleteMany({ id: { $nin: ids } });
    return { count: next.length, updatedAt: new Date().toISOString() };
  }

  async function resetToDefaults() {
    const nowIso = new Date().toISOString();
    const defaults = DEFAULT_PRODUCTS.map((item, idx) => withDefaultProductMetadata(item, idx, nowIso));
    const db = await getDb();
    const col = db.collection('products');
    const ids = defaults.map((p) => p.id);
    const ops = defaults.map((product) => ({
      replaceOne: {
        filter: { id: product.id },
        replacement: product,
        upsert: true
      }
    }));
    await col.bulkWrite(ops, { ordered: true });
    await col.deleteMany({ id: { $nin: ids } });
    return { count: defaults.length, updatedAt: nowIso };
  }

  async function listAssetImages() {
    const localAssets = listLocalAssetImages(assetsDir);
    try {
      const products = await fetchSortedProducts();
      const cloudImages = products
        .map((p) => p.image)
        .filter((img) => typeof img === 'string' && img.startsWith('https://'));
      return Array.from(new Set([...localAssets, ...cloudImages]));
    } catch {
      return localAssets;
    }
  }

  return {
    mode: 'mongodb',
    getAllProducts,
    getUpdatedAt,
    getCheckoutItem,
    getPublicStorefront,
    buildDynamicCatalogPrompt,
    upsertProduct,
    deleteProduct,
    importProducts,
    resetToDefaults,
    listAssetImages
  };
}

/**
 * Local JSON catalog store for explicit offline development/testing only.
 * Must never be used as a silent fallback in production.
 */
function createCatalogStore(rootDir = __dirname, { trustedImageValidator = null } = {}) {
  const dataDir = process.env.DATA_DIR
    ? path.resolve(process.env.DATA_DIR)
    : path.join(rootDir, 'data');
  const catalogFile = path.join(dataDir, 'catalog.json');
  const assetsDir = path.join(rootDir, 'assets');

  let state = {
    version: 1,
    updatedAt: new Date().toISOString(),
    products: DEFAULT_PRODUCTS.map((p, idx) => withDefaultProductMetadata(p, idx))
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
        for (let i = 0; i < raw.products.length; i++) {
          const item = raw.products[i];
          const checked = validateProductPayload(
            { ...item, sortOrder: Number.isInteger(item?.sortOrder) ? item.sortOrder : i },
            { isNew: false, existingIds: seen, rootDir, trustedImageValidator }
          );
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
      products: DEFAULT_PRODUCTS.map((p, idx) => withDefaultProductMetadata(p, idx))
    };
    persist();
  }

  load();

  async function getAllProducts() {
    return cloneProducts(state.products);
  }

  async function getUpdatedAt() {
    return state.updatedAt;
  }

  async function getCheckoutItem(id) {
    const cleanId = stripCtrl(id).toLowerCase();
    const found = state.products.find((p) => p.id === cleanId);
    return toCheckoutItem(found);
  }

  async function getPublicStorefront() {
    return toPublicStorefrontPayload(state.products, state.updatedAt);
  }

  async function buildDynamicCatalogPrompt() {
    return buildCatalogPromptFromProducts(state.products, state.updatedAt);
  }

  async function upsertProduct(payload) {
    const existingIdx = typeof payload?.id === 'string'
      ? state.products.findIndex((p) => p.id === payload.id.trim().toLowerCase())
      : -1;
    const isNew = existingIdx === -1;
    const existingIds = new Set(state.products.map((p) => p.id));
    const existing = isNew ? null : state.products[existingIdx];

    const mergedPayload = isNew
      ? { ...payload, sortOrder: state.products.length }
      : { ...existing, ...payload, id: existing.id, sortOrder: existing.sortOrder };

    const res = validateProductPayload(mergedPayload, {
      isNew,
      existingIds,
      rootDir,
      trustedImageValidator,
      existingRecord: existing
    });
    if (res.error) return { error: res.error };

    if (isNew) {
      state.products.push(res.product);
    } else {
      state.products[existingIdx] = res.product;
    }
    state.updatedAt = res.product.updatedAt;
    persist();
    return { product: res.product, created: isNew, updatedAt: state.updatedAt };
  }

  async function deleteProduct(id) {
    const cleanId = stripCtrl(id).toLowerCase();
    const idx = state.products.findIndex((p) => p.id === cleanId);
    if (idx === -1) return { error: 'Product not found.' };
    if (state.products.length <= 1) return { error: 'Cannot delete the last remaining product.' };
    const [removed] = state.products.splice(idx, 1);
    state.updatedAt = new Date().toISOString();
    persist();
    return { deleted: removed.id, updatedAt: state.updatedAt };
  }

  async function importProducts(list) {
    if (!Array.isArray(list) || list.length === 0 || list.length > 120) {
      return { error: 'Import payload must contain between 1 and 120 products.' };
    }
    const next = [];
    const seen = new Set();
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      const checked = validateProductPayload(
        { ...item, sortOrder: i },
        { isNew: true, existingIds: seen, rootDir, trustedImageValidator }
      );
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

  async function resetToDefaults() {
    const nowIso = new Date().toISOString();
    state = {
      version: 1,
      updatedAt: nowIso,
      products: DEFAULT_PRODUCTS.map((p, idx) => withDefaultProductMetadata(p, idx, nowIso))
    };
    persist();
    return { count: state.products.length, updatedAt: state.updatedAt };
  }

  async function listAssetImages() {
    const localAssets = listLocalAssetImages(assetsDir);
    const cloudImages = state.products
      .map((p) => p.image)
      .filter((img) => typeof img === 'string' && img.startsWith('https://'));
    return Array.from(new Set([...localAssets, ...cloudImages]));
  }

  return {
    mode: 'local_file',
    getAllProducts,
    getUpdatedAt,
    getCheckoutItem,
    getPublicStorefront,
    buildDynamicCatalogPrompt,
    upsertProduct,
    deleteProduct,
    importProducts,
    resetToDefaults,
    listAssetImages
  };
}

module.exports = {
  DEFAULT_PRODUCTS,
  DEFAULT_SHIPPING_INR,
  createCatalogStore,
  createMongoCatalogStore,
  validateProductPayload,
  withDefaultProductMetadata
};
