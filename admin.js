'use strict';

(function () {
  const CATEGORY_OPTIONS = {
    consoles: [
      ['current', 'Current Gen Console'],
      ['refurbished', 'Refurbished & Legacy'],
      ['handheld', 'PSP Handheld']
    ],
    accessories: [
      ['controllers', 'Controller / Gamepad'],
      ['retro', 'Retro & Collectible Gear'],
      ['parts', 'Battery / Part']
    ],
    games: [
      ['game', 'Game Title']
    ]
  };

  const authWrap = document.getElementById('authWrap');
  const adminShell = document.getElementById('adminShell');
  const loginForm = document.getElementById('loginForm');
  const adminPasswordInput = document.getElementById('adminPasswordInput');
  const loginBtn = document.getElementById('loginBtn');
  const loginAlert = document.getElementById('loginAlert');
  const logoutBtn = document.getElementById('logoutBtn');
  const globalAlert = document.getElementById('globalAlert');
  const lastSyncText = document.getElementById('lastSyncText');

  const statTotal = document.getElementById('statTotal');
  const statInStock = document.getElementById('statInStock');
  const statHidden = document.getElementById('statHidden');
  const adminProductList = document.getElementById('adminProductList');
  const searchInput = document.getElementById('searchInput');
  const filterTabs = document.querySelectorAll('[data-section-filter]');
  const addProductBtn = document.getElementById('addProductBtn');
  const exportCatalogBtn = document.getElementById('exportCatalogBtn');
  const importCatalogBtn = document.getElementById('importCatalogBtn');
  const importFileInput = document.getElementById('importFileInput');

  const modalBackdrop = document.getElementById('modalBackdrop');
  const productModal = document.getElementById('productModal');
  const modalTitle = document.getElementById('modalTitle');
  const modalCloseBtn = document.getElementById('modalCloseBtn');
  const modalCancelBtn = document.getElementById('modalCancelBtn');
  const modalSaveBtn = document.getElementById('modalSaveBtn');
  const modalAlert = document.getElementById('modalAlert');
  const productForm = document.getElementById('productForm');

  const fieldId = document.getElementById('fieldId');
  const fieldName = document.getElementById('fieldName');
  const fieldSection = document.getElementById('fieldSection');
  const fieldCategory = document.getElementById('fieldCategory');
  const fieldBrand = document.getElementById('fieldBrand');
  const fieldSpecLine = document.getElementById('fieldSpecLine');
  const fieldPriceType = document.getElementById('fieldPriceType');
  const fieldPrice = document.getElementById('fieldPrice');
  const fieldMrp = document.getElementById('fieldMrp');
  const fieldBadgeText = document.getElementById('fieldBadgeText');
  const fieldBadgeStyle = document.getElementById('fieldBadgeStyle');
  const fieldImageSelect = document.getElementById('fieldImageSelect');
  const fieldImagePreview = document.getElementById('fieldImagePreview');
  const fieldImagePlaceholder = document.getElementById('fieldImagePlaceholder');
  const uploadPhotoInput = document.getElementById('uploadPhotoInput');
  const uploadStatus = document.getElementById('uploadStatus');
  const fieldDarkBlend = document.getElementById('fieldDarkBlend');
  const fieldInStock = document.getElementById('fieldInStock');
  const fieldVisible = document.getElementById('fieldVisible');
  const fieldSpotlight = document.getElementById('fieldSpotlight');
  const fieldSpotlightDesc = document.getElementById('fieldSpotlightDesc');
  const spotlightCheckRow = document.getElementById('spotlightCheckRow');
  const spotlightFields = document.getElementById('spotlightFields');
  const fixedPriceGroup = document.getElementById('fixedPriceGroup');
  const mrpGroup = document.getElementById('mrpGroup');
  const adminToast = document.getElementById('adminToast');

  let products = [];
  let assetsList = [];
  let activeSection = 'all';
  let searchQuery = '';
  let toastTimer = null;

  function showToast(msg) {
    if (!adminToast) return;
    adminToast.textContent = msg;
    adminToast.classList.remove('is-hidden');
    if (toastTimer !== null) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => adminToast.classList.add('is-hidden'), 2600);
  }

  function showAlert(el, msg, isSuccess = false) {
    if (!el) return;
    if (!msg) {
      el.textContent = '';
      el.classList.add('is-hidden');
      el.classList.remove('is-success');
      return;
    }
    el.textContent = msg;
    el.classList.toggle('is-success', isSuccess);
    el.classList.remove('is-hidden');
  }

  function setLoggedIn(isAuthed) {
    authWrap.classList.toggle('is-hidden', isAuthed);
    adminShell.classList.toggle('is-hidden', !isAuthed);
  }

  async function apiJson(url, options = {}) {
    const res = await fetch(url, {
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {})
      },
      ...options
    });
    const data = await res.json().catch(() => null);
    if (res.status === 401) {
      setLoggedIn(false);
    }
    if (!res.ok) {
      throw new Error(data?.error || `Request failed (${res.status})`);
    }
    return data;
  }

  function syncCategorySelect(section, selectedVal = '') {
    const opts = CATEGORY_OPTIONS[section] || CATEGORY_OPTIONS.consoles;
    fieldCategory.replaceChildren();
    opts.forEach(([val, label]) => {
      const opt = document.createElement('option');
      opt.value = val;
      opt.textContent = label;
      fieldCategory.appendChild(opt);
    });
    if (opts.some(([v]) => v === selectedVal)) {
      fieldCategory.value = selectedVal;
    }
    spotlightCheckRow.classList.toggle('is-hidden', section !== 'consoles');
    syncSpotlightVisibility();
  }

  function syncPriceModeVisibility() {
    const isQuote = fieldPriceType.value === 'quote';
    fixedPriceGroup.classList.toggle('is-hidden', isQuote);
    mrpGroup.classList.toggle('is-hidden', isQuote);
  }

  function syncSpotlightVisibility() {
    const show = fieldSection.value === 'consoles' && fieldSpotlight.checked;
    spotlightFields.classList.toggle('is-hidden', !show);
  }

  function syncAssetDropdown(selectedImg = '') {
    fieldImageSelect.replaceChildren();
    const emptyOpt = document.createElement('option');
    emptyOpt.value = '';
    emptyOpt.textContent = 'No image (text card)';
    fieldImageSelect.appendChild(emptyOpt);

    assetsList.forEach((imgPath) => {
      const opt = document.createElement('option');
      opt.value = imgPath;
      opt.textContent = imgPath.replace(/^assets\//, '');
      fieldImageSelect.appendChild(opt);
    });

    fieldImageSelect.value = assetsList.includes(selectedImg) ? selectedImg : '';
    syncImagePreview();
  }

  function syncImagePreview() {
    const val = fieldImageSelect.value;
    if (val) {
      fieldImagePreview.src = '/' + val;
      fieldImagePreview.classList.remove('is-hidden');
      fieldImagePlaceholder.classList.add('is-hidden');
    } else {
      fieldImagePreview.removeAttribute('src');
      fieldImagePreview.classList.add('is-hidden');
      fieldImagePlaceholder.classList.remove('is-hidden');
    }
  }

  function renderStats() {
    statTotal.textContent = String(products.length);
    statInStock.textContent = String(products.filter((p) => p.inStock && p.visible).length);
    statHidden.textContent = String(products.filter((p) => !p.visible).length);
  }

  function renderProductList() {
    renderStats();
    const filtered = products.filter((p) => {
      if (activeSection !== 'all' && p.section !== activeSection) return false;
      if (!searchQuery) return true;
      const hay = `${p.name} ${p.brand} ${p.specLine} ${p.priceINR} ${p.badgeText}`.toLowerCase();
      return hay.includes(searchQuery);
    });

    adminProductList.replaceChildren();
    if (!filtered.length) {
      const empty = document.createElement('div');
      empty.className = 'summary-bar';
      empty.textContent = 'No products match this filter.';
      adminProductList.appendChild(empty);
      return;
    }

    filtered.forEach((p) => {
      const row = document.createElement('article');
      row.className = `admin-row${p.visible ? '' : ' is-hidden-item'}`;

      const thumb = document.createElement('div');
      thumb.className = 'row-thumb';
      if (p.image) {
        const img = document.createElement('img');
        img.src = '/' + p.image;
        img.alt = p.name;
        img.loading = 'lazy';
        thumb.appendChild(img);
      } else {
        thumb.textContent = p.minimalTag || p.section.slice(0, 3).toUpperCase();
      }

      const info = document.createElement('div');
      info.className = 'row-info';
      const sec = document.createElement('span');
      sec.className = 'row-section';
      sec.textContent = `${p.section} · ${p.brand}`;
      const title = document.createElement('h3');
      title.className = 'row-title';
      title.textContent = p.name;
      const sub = document.createElement('p');
      sub.className = 'row-sub';
      sub.textContent = p.specLine || 'Standard store listing';
      info.append(sec, title, sub);

      const quick = document.createElement('div');
      quick.className = 'row-quick';

      let priceInput = null;
      let mrpInput = null;
      if (p.priceType === 'quote') {
        const qp = document.createElement('div');
        qp.className = 'quote-pill';
        qp.textContent = 'WhatsApp Quote';
        quick.appendChild(qp);
      } else {
        const pf = document.createElement('div');
        pf.className = 'quick-field';
        const pl = document.createElement('label');
        pl.textContent = 'Price (₹)';
        priceInput = document.createElement('input');
        priceInput.type = 'number';
        priceInput.min = '1';
        priceInput.max = '500000';
        priceInput.className = 'text-input quick-input';
        priceInput.value = String(p.priceINR);
        pf.append(pl, priceInput);

        const mf = document.createElement('div');
        mf.className = 'quick-field';
        const ml = document.createElement('label');
        ml.textContent = 'MRP (₹)';
        mrpInput = document.createElement('input');
        mrpInput.type = 'number';
        mrpInput.min = '0';
        mrpInput.max = '600000';
        mrpInput.placeholder = '—';
        mrpInput.className = 'text-input quick-input';
        mrpInput.value = p.mrpINR ? String(p.mrpINR) : '';
        mf.append(ml, mrpInput);

        quick.append(pf, mf);
      }

      const bf = document.createElement('div');
      bf.className = 'quick-field quick-badge-field';
      const bl = document.createElement('label');
      bl.textContent = 'Badge';
      const badgeInput = document.createElement('input');
      badgeInput.type = 'text';
      badgeInput.maxLength = 32;
      badgeInput.placeholder = 'Popular / Save ₹...';
      badgeInput.className = 'text-input quick-input';
      badgeInput.value = p.badgeText || '';
      bf.append(bl, badgeInput);
      quick.appendChild(bf);

      const controls = document.createElement('div');
      controls.className = 'row-controls';

      const stockLbl = document.createElement('label');
      stockLbl.className = 'mini-toggle';
      const stockChk = document.createElement('input');
      stockChk.type = 'checkbox';
      stockChk.checked = Boolean(p.inStock);
      stockLbl.append(stockChk, document.createTextNode(' In Stock'));

      const visLbl = document.createElement('label');
      visLbl.className = 'mini-toggle';
      const visChk = document.createElement('input');
      visChk.type = 'checkbox';
      visChk.checked = Boolean(p.visible);
      visLbl.append(visChk, document.createTextNode(' Visible'));

      const saveBtn = document.createElement('button');
      saveBtn.type = 'button';
      saveBtn.className = 'btn btn-save';
      saveBtn.textContent = 'Save';
      saveBtn.addEventListener('click', async () => {
        saveBtn.disabled = true;
        saveBtn.textContent = 'Saving…';
        try {
          const payload = {
            id: p.id,
            inStock: stockChk.checked,
            visible: visChk.checked,
            badgeText: badgeInput.value.trim()
          };
          if (p.priceType !== 'quote' && priceInput && mrpInput) {
            payload.priceINR = Number.parseInt(priceInput.value, 10);
            payload.mrpINR = mrpInput.value.trim() ? Number.parseInt(mrpInput.value, 10) : null;
          }
          const updated = await apiJson('/api/admin/product', {
            method: 'POST',
            body: JSON.stringify(payload)
          });
          replaceLocalProduct(updated.product);
          lastSyncText.textContent = `Updated ${new Date(updated.updatedAt).toLocaleTimeString()}`;
          showAlert(globalAlert, '', false);
          showToast(`Saved "${updated.product.name}"`);
          renderProductList();
        } catch (err) {
          showAlert(globalAlert, err.message);
        } finally {
          saveBtn.disabled = false;
          saveBtn.textContent = 'Save';
        }
      });

      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'btn btn-ghost';
      editBtn.textContent = 'Edit';
      editBtn.addEventListener('click', () => openModal(p));

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn btn-ghost btn-danger-ghost';
      delBtn.textContent = 'Delete';
      let confirmArmed = false;
      delBtn.addEventListener('click', async () => {
        if (!confirmArmed) {
          confirmArmed = true;
          delBtn.textContent = 'Confirm?';
          setTimeout(() => {
            confirmArmed = false;
            delBtn.textContent = 'Delete';
          }, 3000);
          return;
        }
        delBtn.disabled = true;
        try {
          const res = await apiJson('/api/admin/product', {
            method: 'DELETE',
            body: JSON.stringify({ id: p.id })
          });
          products = products.filter((x) => x.id !== p.id);
          lastSyncText.textContent = `Updated ${new Date(res.updatedAt).toLocaleTimeString()}`;
          showToast(`Removed "${p.name}"`);
          renderProductList();
        } catch (err) {
          showAlert(globalAlert, err.message);
          delBtn.disabled = false;
        }
      });

      controls.append(stockLbl, visLbl, saveBtn, editBtn, delBtn);
      row.append(thumb, info, quick, controls);
      adminProductList.appendChild(row);
    });
  }

  function replaceLocalProduct(nextProd) {
    const idx = products.findIndex((x) => x.id === nextProd.id);
    if (idx === -1) {
      products.push(nextProd);
    } else {
      products[idx] = nextProd;
    }
  }

  function openModal(product = null) {
    showAlert(modalAlert, '');
    uploadStatus.textContent = 'PNG, JPG or WebP (max 2 MB)';

    if (product) {
      modalTitle.textContent = `Edit ${product.name}`;
      fieldId.value = product.id;
      fieldName.value = product.name;
      fieldSection.value = product.section;
      syncCategorySelect(product.section, product.category);
      fieldBrand.value = product.brand || '';
      fieldSpecLine.value = product.specLine || '';
      fieldPriceType.value = product.priceType || 'fixed';
      fieldPrice.value = product.priceINR ? String(product.priceINR) : '';
      fieldMrp.value = product.mrpINR ? String(product.mrpINR) : '';
      fieldBadgeText.value = product.badgeText || '';
      fieldBadgeStyle.value = product.badgeStyle || 'default';
      syncAssetDropdown(product.image || '');
      fieldDarkBlend.checked = Boolean(product.darkBlend);
      fieldInStock.checked = Boolean(product.inStock);
      fieldVisible.checked = Boolean(product.visible);
      fieldSpotlight.checked = Boolean(product.featuredSpotlight);
      fieldSpotlightDesc.value = product.spotlightDesc || '';
    } else {
      modalTitle.textContent = 'Add New Product';
      fieldId.value = '';
      fieldName.value = '';
      fieldSection.value = activeSection === 'all' ? 'accessories' : activeSection;
      syncCategorySelect(fieldSection.value);
      fieldBrand.value = '';
      fieldSpecLine.value = '';
      fieldPriceType.value = 'fixed';
      fieldPrice.value = '';
      fieldMrp.value = '';
      fieldBadgeText.value = 'New';
      fieldBadgeStyle.value = 'green';
      syncAssetDropdown('');
      fieldDarkBlend.checked = false;
      fieldInStock.checked = true;
      fieldVisible.checked = true;
      fieldSpotlight.checked = false;
      fieldSpotlightDesc.value = '';
    }

    syncPriceModeVisibility();
    syncSpotlightVisibility();
    modalBackdrop.classList.remove('is-hidden');
    productModal.classList.remove('is-hidden');
    modalBackdrop.setAttribute('aria-hidden', 'false');
    productModal.setAttribute('aria-hidden', 'false');
    fieldName.focus();
  }

  function closeModal() {
    modalBackdrop.classList.add('is-hidden');
    productModal.classList.add('is-hidden');
    modalBackdrop.setAttribute('aria-hidden', 'true');
    productModal.setAttribute('aria-hidden', 'true');
  }

  async function loadCatalog() {
    const data = await apiJson('/api/admin/catalog', { method: 'GET' });
    products = Array.isArray(data.products) ? data.products : [];
    assetsList = Array.isArray(data.assets) ? data.assets : [];
    if (data.updatedAt) {
      lastSyncText.textContent = `Updated ${new Date(data.updatedAt).toLocaleTimeString()}`;
    }
    renderProductList();
  }

  async function initSession() {
    try {
      const status = await apiJson('/api/admin/session', { method: 'GET' });
      if (!status.configured) {
        setLoggedIn(false);
        showAlert(loginAlert, 'Set ADMIN_PASSWORD in .env (local) or Render Environment Variables to enable Store Manager.');
        return;
      }
      if (status.authenticated) {
        setLoggedIn(true);
        await loadCatalog();
      } else {
        setLoggedIn(false);
      }
    } catch (err) {
      setLoggedIn(false);
      showAlert(loginAlert, err.message);
    }
  }

  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    showAlert(loginAlert, '');
    loginBtn.disabled = true;
    loginBtn.textContent = 'Checking…';
    try {
      await apiJson('/api/admin/login', {
        method: 'POST',
        body: JSON.stringify({ password: adminPasswordInput.value })
      });
      adminPasswordInput.value = '';
      setLoggedIn(true);
      await loadCatalog();
    } catch (err) {
      showAlert(loginAlert, err.message);
    } finally {
      loginBtn.disabled = false;
      loginBtn.textContent = 'Open Store Manager';
    }
  });

  logoutBtn.addEventListener('click', async () => {
    try {
      await apiJson('/api/admin/logout', { method: 'POST', body: '{}' });
    } catch {}
    setLoggedIn(false);
  });

  filterTabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      activeSection = tab.getAttribute('data-section-filter') || 'all';
      filterTabs.forEach((t) => t.classList.toggle('is-active', t === tab));
      renderProductList();
    });
  });

  searchInput.addEventListener('input', () => {
    searchQuery = searchInput.value.trim().toLowerCase();
    renderProductList();
  });

  addProductBtn.addEventListener('click', () => openModal(null));
  modalCloseBtn.addEventListener('click', closeModal);
  modalCancelBtn.addEventListener('click', closeModal);
  modalBackdrop.addEventListener('click', closeModal);
  fieldSection.addEventListener('change', () => syncCategorySelect(fieldSection.value));
  fieldPriceType.addEventListener('change', syncPriceModeVisibility);
  fieldSpotlight.addEventListener('change', syncSpotlightVisibility);
  fieldImageSelect.addEventListener('change', syncImagePreview);

  uploadPhotoInput.addEventListener('change', async () => {
    const file = uploadPhotoInput.files && uploadPhotoInput.files[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      uploadStatus.textContent = 'File exceeds 2 MB limit.';
      return;
    }
    uploadStatus.textContent = 'Uploading…';
    try {
      const base64Data = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Could not read file.'));
        reader.readAsDataURL(file);
      });
      const res = await apiJson('/api/admin/upload-image', {
        method: 'POST',
        body: JSON.stringify({ filename: file.name, data: base64Data })
      });
      if (res.path && !assetsList.includes(res.path)) {
        assetsList.push(res.path);
        assetsList.sort();
      }
      syncAssetDropdown(res.path);
      uploadStatus.textContent = `Uploaded: ${res.path.replace(/^assets\//, '')}`;
    } catch (err) {
      uploadStatus.textContent = err.message;
    } finally {
      uploadPhotoInput.value = '';
    }
  });

  productForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    showAlert(modalAlert, '');
    modalSaveBtn.disabled = true;
    modalSaveBtn.textContent = 'Saving…';

    try {
      const payload = {
        id: fieldId.value.trim() || undefined,
        name: fieldName.value.trim(),
        section: fieldSection.value,
        category: fieldCategory.value,
        brand: fieldBrand.value.trim(),
        specLine: fieldSpecLine.value.trim(),
        priceType: fieldPriceType.value,
        priceINR: fieldPriceType.value === 'fixed' ? Number.parseInt(fieldPrice.value, 10) : 0,
        mrpINR: fieldPriceType.value === 'fixed' && fieldMrp.value.trim() ? Number.parseInt(fieldMrp.value, 10) : null,
        badgeText: fieldBadgeText.value.trim(),
        badgeStyle: fieldBadgeStyle.value,
        image: fieldImageSelect.value,
        darkBlend: fieldDarkBlend.checked,
        inStock: fieldInStock.checked,
        visible: fieldVisible.checked,
        featuredSpotlight: fieldSection.value === 'consoles' && fieldSpotlight.checked,
        spotlightDesc: fieldSpotlightDesc.value.trim()
      };

      const saved = await apiJson('/api/admin/product', {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      replaceLocalProduct(saved.product);
      lastSyncText.textContent = `Updated ${new Date(saved.updatedAt).toLocaleTimeString()}`;
      closeModal();
      renderProductList();
      showToast(saved.created ? `Added "${saved.product.name}"` : `Updated "${saved.product.name}"`);
    } catch (err) {
      showAlert(modalAlert, err.message);
    } finally {
      modalSaveBtn.disabled = false;
      modalSaveBtn.textContent = 'Save Product';
    }
  });

  exportCatalogBtn.addEventListener('click', () => {
    const blob = new Blob([JSON.stringify({ products }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `adarsh-catalog-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('Catalog backup downloaded');
  });

  importCatalogBtn.addEventListener('click', () => importFileInput.click());
  importFileInput.addEventListener('change', async () => {
    const file = importFileInput.files && importFileInput.files[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      const list = Array.isArray(parsed) ? parsed : parsed?.products;
      if (!Array.isArray(list)) throw new Error('Invalid backup JSON file.');
      await apiJson('/api/admin/import', {
        method: 'POST',
        body: JSON.stringify({ products: list })
      });
      await loadCatalog();
      showToast(`Restored ${products.length} products from backup`);
    } catch (err) {
      showAlert(globalAlert, err.message);
    } finally {
      importFileInput.value = '';
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !productModal.classList.contains('is-hidden')) {
      closeModal();
    }
  });

  initSession();
})();
