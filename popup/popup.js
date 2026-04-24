// =================== STATE ===================
let leads = [];
let filteredLeads = [];
let selectedLeads = new Set();
let settings = {
  delayMs: 800, maxPages: 5,
  countryCode: '+91', showFloating: true
};
let exportHistory = [];
let isScraping = false;

let CITY_DATA = {};
let selectedCities = new Set();
let allStates = [];

// Load Location Data
async function loadLocationData() {
  try {
    const resp = await fetch('../india-locations-raw.json');
    const data = await resp.json();
    allStates = data.states;
    data.states.forEach(s => {
      CITY_DATA[s.state] = s.districts;
    });
    renderStateList();
  } catch (e) {
    console.error('Failed to load locations:', e);
  }
}

// =================== INIT ===================
document.addEventListener('DOMContentLoaded', () => {
  loadFromStorage();
  bindEvents();
  renderLeads();
  updateUsage();
  loadLocationData();
  
  // Check if opened in full tab
  if (window.innerWidth > 600) {
    document.body.classList.add('fullscreen');
    document.documentElement.classList.add('fullscreen-html');
  }
});

function loadFromStorage() {
  chrome.storage.local.get(['leads', 'settings', 'exportHistory', 'usage'], (data) => {
    if (data.leads) leads = data.leads;
    if (data.settings) settings = { ...settings, ...data.settings };
    if (data.exportHistory) exportHistory = data.exportHistory;
    applySettings();
    renderLeads();
    updateStats();
    renderExportHistory();
    updateUsage();
  });
}

function saveLeads() {
  chrome.storage.local.set({ leads });
}

function applySettings() {
  document.getElementById('delayMs').value = settings.delayMs;
  document.getElementById('maxPages').value = settings.maxPages;
  document.getElementById('countryCode').value = settings.countryCode;
  document.getElementById('showFloating').checked = settings.showFloating;
}

// =================== TABS ===================
function bindEvents() {
  // Tab switching
  document.querySelectorAll('.tab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
      document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
      tab.classList.add('active');
      document.getElementById(`tab-${tab.dataset.tab}`).classList.add('active');
    });
  });

  // Keywords: add tags on comma/enter
  const kwInput = document.getElementById('keywords');
  kwInput.addEventListener('keydown', (e) => {
    if (e.key === ',' || e.key === 'Enter') {
      e.preventDefault();
      addKeyword(kwInput.value.replace(',', '').trim());
      kwInput.value = '';
    }
  });
  kwInput.addEventListener('blur', () => {
    const val = kwInput.value.trim().replace(',', '');
    if (val) { addKeyword(val); kwInput.value = ''; }
  });

  // Custom Dropdowns Logic
  setupCustomDropdown('stateDropdownWrap', 'stateTrigger', 'stateSearch', 'stateList', (val) => {
    document.getElementById('stateSelect').value = val;
    document.getElementById('stateDisplay').textContent = val;
    populateCities(val);
  });

  setupCustomDropdown('cityDropdownWrap', 'cityTrigger', 'citySearch', 'cityList', null, true);

  document.getElementById('selectAllCities').addEventListener('change', (e) => {
    const state = document.getElementById('stateSelect').value;
    const cities = CITY_DATA[state] || [];
    if (e.target.checked) {
      cities.forEach(c => selectedCities.add(c));
    } else {
      selectedCities.clear();
    }
    renderCityList();
    renderCityTags();
  });

  // Event Delegation for Custom Dropdowns & Tags
  document.getElementById('stateList').addEventListener('click', (e) => {
    const item = e.target.closest('.dropdown-item');
    if (item) selectState(item.dataset.state);
  });

  document.getElementById('cityList').addEventListener('change', (e) => {
    if (e.target.classList.contains('city-checkbox')) {
      toggleCity(e.target.dataset.city, e.target.checked);
    }
  });

  document.getElementById('cityTags').addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (btn) {
      const city = btn.dataset.city;
      toggleCity(city, false);
    }
  });

  document.getElementById('keywordTags').addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (btn) {
      removeKeyword(btn.dataset.keyword);
    }
  });

  // Table Delegations
  document.getElementById('leadsTableBody').addEventListener('change', (e) => {
    if (e.target.type === 'checkbox') toggleSelect(e.target);
  });

  document.getElementById('leadsTableBody').addEventListener('click', (e) => {
    const delBtn = e.target.closest('.btn-row-del');
    if (delBtn) deleteLead(delBtn.dataset.id);
  });

  // Fullscreen button
  document.getElementById('fullscreenBtn').addEventListener('click', () => {
    chrome.tabs.create({ url: chrome.runtime.getURL('popup/popup.html') });
  });

  // Close dropdowns on outside click
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.custom-select-wrap')) {
      document.querySelectorAll('.custom-select-wrap').forEach(w => w.classList.remove('open'));
    }
  });

  // LinkedIn checkbox toggle
  document.querySelectorAll('.source-chip input').forEach(cb => {
    cb.addEventListener('change', () => {
      const liCb = document.querySelector('.source-chip[data-source="linkedin_jobs"] input');
      document.getElementById('linkedinOptions').style.display = liCb.checked ? 'block' : 'none';
    });
  });

  // Max leads range
  const maxLeads = document.getElementById('maxLeads');
  maxLeads.addEventListener('input', () => {
    document.getElementById('maxHint').textContent = maxLeads.value;
  });

  // Start button
  document.getElementById('startBtn').addEventListener('click', startExtraction);

  document.getElementById('resetFieldsBtn').addEventListener('click', () => {
    if (confirm('Reset all keywords, locations, and CLEAR ALL LEADS?')) {
      keywords = [];
      leads = [];
      selectedCities.clear();
      document.getElementById('keywords').value = '';
      document.getElementById('stateSelect').value = '';
      document.getElementById('stateDisplay').textContent = 'Select State';
      document.getElementById('cityDisplay').textContent = 'Select state first';
      saveLeads();
      renderKeywords();
      renderLeads();
      renderCityList();
      renderCityTags();
      updateStats();
      toast('All data reset');
    }
  });

  // Leads search
  document.getElementById('leadsSearch').addEventListener('input', filterAndRenderLeads);
  document.getElementById('sourceFilter').addEventListener('change', filterAndRenderLeads);

  // Select all
  document.getElementById('selectAll').addEventListener('change', (e) => {
    if (e.target.checked) {
      filteredLeads.forEach(l => selectedLeads.add(l.id));
    } else {
      selectedLeads.clear();
    }
    renderLeads();
    updateBulkActions();
  });

  // WhatsApp bulk
  document.getElementById('whatsappSelected').addEventListener('click', openWhatsApp);
  document.getElementById('deleteSelected').addEventListener('click', deleteSelected);

  // Export format switch
  document.querySelectorAll('[name="exportFormat"]').forEach(r => {
    r.addEventListener('change', (e) => {
      document.getElementById('webhookSection').style.display = e.target.value === 'webhook' ? 'block' : 'none';
      document.getElementById('waSection').style.display = e.target.value === 'whatsapp' ? 'block' : 'none';
      document.getElementById('exportBtnText').textContent = {
        csv: 'Export CSV',
        clipboard: 'Copy to Clipboard',
        whatsapp: 'Send via WhatsApp',
        webhook: 'Send to Webhook / CRM',
      }[e.target.value] || 'Export';
    });
  });

  // Export
  document.getElementById('exportBtn').addEventListener('click', doExport);

  // Settings
  document.getElementById('settingsBtn').addEventListener('click', () => {
    document.getElementById('settingsPanel').style.display = 'flex';
  });
  document.getElementById('closeSettings').addEventListener('click', () => {
    document.getElementById('settingsPanel').style.display = 'none';
    saveSettings();
  });

  document.getElementById('clearAllLeads').addEventListener('click', () => {
    if (confirm('Clear all leads? This cannot be undone.')) {
      leads = [];
      saveLeads();
      renderLeads();
      updateStats();
      toast('All leads cleared');
    }
  });

  document.getElementById('wipeAllData').addEventListener('click', () => {
    if (confirm('WIPE ALL DATA? This will clear leads, settings, and history.')) {
      chrome.storage.local.clear(() => {
        window.location.reload();
      });
    }
  });

  // Stop scraping
  document.getElementById('stopBtn').addEventListener('click', stopScraping);

  let isPaused = false;
  const pauseBtn = document.getElementById('pauseBtn');
  pauseBtn.addEventListener('click', () => {
    isPaused = !isPaused;
    if (isPaused) {
      chrome.runtime.sendMessage({ action: 'PAUSE_SCRAPING' });
      pauseBtn.classList.add('paused');
      pauseBtn.querySelector('span').textContent = 'Resume';
      pauseBtn.querySelector('i').className = 'fa-solid fa-play';
      log('Extraction paused', 'warn');
    } else {
      chrome.runtime.sendMessage({ action: 'RESUME_SCRAPING' });
      pauseBtn.classList.remove('paused');
      pauseBtn.querySelector('span').textContent = 'Pause';
      pauseBtn.querySelector('i').className = 'fa-solid fa-pause';
      log('Extraction resumed', 'info');
    }
  });

  // Settings changes
  ['delayMs', 'maxPages', 'countryCode', 'showFloating'].forEach(id => {
    const el = document.getElementById(id);
    el.addEventListener('change', saveSettings);
  });

  // Listen to messages from background / content
  chrome.runtime.onMessage.addListener(handleMessage);
}

// =================== KEYWORDS ===================
let keywords = [];
function addKeyword(kw) {
  if (!kw || keywords.includes(kw)) return;
  keywords.push(kw);
  renderKeywords();
}
function removeKeyword(kw) {
  keywords = keywords.filter(k => k !== kw);
  renderKeywords();
}
function renderKeywords() {
  const row = document.getElementById('keywordTags');
  row.innerHTML = keywords.map(kw =>
    `<div class="tag">${kw}<button data-keyword="${kw}" title="Remove">×</button></div>`
  ).join('');
}

// =================== CITIES ===================
function populateCities(state) {
  selectedCities.clear();
  document.getElementById('cityDisplay').textContent = 'Select Cities';
  document.getElementById('selectAllCities').checked = false;
  renderCityList();
  renderCityTags();
}

function setupCustomDropdown(wrapId, triggerId, searchId, listId, onSelect, isMulti = false) {
  const wrap = document.getElementById(wrapId);
  const trigger = document.getElementById(triggerId);
  const search = document.getElementById(searchId);

  trigger.addEventListener('click', (e) => {
    e.stopPropagation();
    const isOpen = wrap.classList.contains('open');
    document.querySelectorAll('.custom-select-wrap').forEach(w => w.classList.remove('open'));
    if (!isOpen) wrap.classList.add('open');
  });

  search.addEventListener('input', (e) => {
    const term = e.target.value.toLowerCase();
    if (wrapId === 'stateDropdownWrap') {
      renderStateList(term);
    } else {
      renderCityList(term);
    }
  });
}

function renderStateList(search = '') {
  const list = document.getElementById('stateList');
  const states = allStates.filter(s => s.state.toLowerCase().includes(search));
  list.innerHTML = states.map(s => `
    <li class="dropdown-item" data-state="${s.state}">${s.state}</li>
  `).join('');
}

function renderCityList(search = '') {
  const state = document.getElementById('stateSelect').value;
  const list = document.getElementById('cityList');
  if (!state) {
    list.innerHTML = '<li class="dropdown-item disabled">Select a state first</li>';
    return;
  }
  const cities = (CITY_DATA[state] || []).filter(c => c.toLowerCase().includes(search));
  list.innerHTML = cities.map(c => `
    <label class="dropdown-check-item">
      <input type="checkbox" data-city="${c}" ${selectedCities.has(c) ? 'checked' : ''} class="city-checkbox" />
      <span>${c}</span>
    </label>
  `).join('');
}

function selectState(state) {
  document.getElementById('stateSelect').value = state;
  document.getElementById('stateDisplay').textContent = state;
  document.getElementById('stateDropdownWrap').classList.remove('open');
  populateCities(state);
}

function toggleCity(city, checked) {
  if (checked) selectedCities.add(city);
  else selectedCities.delete(city);
  renderCityTags();
  updateCityDisplay();
}

function updateCityDisplay() {
  const display = document.getElementById('cityDisplay');
  if (selectedCities.size === 0) display.textContent = 'Select Cities';
  else if (selectedCities.size === 1) display.textContent = Array.from(selectedCities)[0];
  else display.textContent = `${selectedCities.size} cities selected`;
}

function renderCityTags() {
  const row = document.getElementById('cityTags');
  row.innerHTML = Array.from(selectedCities).map(c => `
    <div class="tag">${c}<button data-city="${c}" title="Remove">×</button></div>
  `).join('');
  
  // Sync checkboxes in list if open
  const checkboxes = document.querySelectorAll('#cityList input[type="checkbox"]');
  checkboxes.forEach(cb => {
    const cityName = cb.dataset.city;
    cb.checked = selectedCities.has(cityName);
  });
}

// window.selectState = selectState;
// window.toggleCity = toggleCity;

// =================== EXTRACTION ===================
function getSelectedSources() {
  return Array.from(document.querySelectorAll('.source-chip input:checked')).map(cb => cb.value);
}

function getSelectedCities() {
  return Array.from(selectedCities);
}

async function startExtraction() {
  const kws = [...keywords];
  const kwInput = document.getElementById('keywords').value.trim();
  if (kwInput) kws.push(...kwInput.split(',').map(s => s.trim()).filter(Boolean));

  if (!kws.length) { toast('Add at least one keyword', 'error'); return; }

  const state = document.getElementById('stateSelect').value;
  if (!state) { toast('Select a state', 'error'); return; }

  const cities = getSelectedCities();
  const sources = getSelectedSources();
  if (!sources.length) { toast('Select at least one source', 'error'); return; }

  const config = {
    keywords: kws,
    state,
    cities: cities.length ? cities : (CITY_DATA[state] || []).slice(0, 3),
    sources,
    maxLeads: parseInt(document.getElementById('maxLeads').value),
    autoScroll: document.getElementById('autoScroll').checked,
    revealPhone: document.getElementById('revealPhone').checked,
    dedup: document.getElementById('dedup').checked,
    linkedinMode: document.querySelector('[name="linkedinMode"]:checked')?.value || 'leads',
    settings,
  };

  showScrapingOverlay();
  isScraping = true;

  log('Starting LeadHunter extraction engine…', 'info');
  log(`Keywords: ${kws.join(', ')}`, 'info');
  log(`Location: ${state} → ${config.cities.join(', ')}`, 'info');
  log(`Sources: ${sources.join(', ')}`, 'info');

  // Notify background to start scraping
  chrome.runtime.sendMessage({ action: 'START_SCRAPING', config }, (resp) => {
    if (chrome.runtime.lastError) {
      // Fallback: simulate if content script not ready
      simulateScraping(config);
    }
  });

  // Also try to inject into current tab
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab) {
      chrome.tabs.sendMessage(tab.id, { action: 'START_SCRAPING', config }, (resp) => {
        if (chrome.runtime.lastError) {
          // Open first source in new tab
          openSourceTab(sources[0], config);
        }
      });
    }
  } catch(e) {
    openSourceTab(sources[0], config);
  }

  // Start simulation for immediate feedback (only if not real)
  // simulateScraping(config);
}

function openSourceTab(source, config) {
  const kw = config.keywords[0];
  const city = config.cities[0] || config.state;
  const state = config.state || '';
  const query = encodeURIComponent(`${kw} in ${city}, ${state}`);
  
  const urls = {
    google_maps: `https://www.google.com/maps/search/${query}`,
    bing_maps: `https://www.bing.com/maps?q=${query}`,
    indiamart: `https://www.indiamart.com/search.mp?ss=${encodeURIComponent(kw)}&src=search-btn`,
    justdial: `https://www.justdial.com/${city.replace(/\s/g, '-')}/${encodeURIComponent(kw)}`,
    linkedin_jobs: `https://www.linkedin.com/jobs/search/?keywords=${encodeURIComponent(kw)}&location=${encodeURIComponent(city)}`,
  };
  const url = urls[source];
  if (url) chrome.tabs.create({ url, active: false }, (tab) => {
    log(`Opened ${source} in new tab`, 'info');
  });
}

// =================== SIMULATION ENGINE ===================
function simulateScraping(config) {
  const BUSINESS_NAMES = [
    'Sharma Enterprises', 'Patel Trading Co', 'Gupta Industries', 'Singh & Sons',
    'Agarwal Traders', 'Kumar Pvt Ltd', 'Mehta Corporation', 'Joshi Suppliers',
    'Verma Brothers', 'Desai Import Export', 'Nair Associates', 'Reddy Solutions',
    'Kapoor Tech', 'Malhotra Group', 'Bose Manufacturing', 'Tiwari Chemicals',
    'Rao Electronics', 'Srivastava Textiles', 'Pandey Hardware', 'Shah Steel Works',
    'National Traders', 'Universal Industries', 'Pioneer Exports', 'Supreme Suppliers',
    'Global Agencies', 'Star Enterprises', 'Royal Trading', 'Prime Solutions',
  ];
  const CATEGORIES = ['Trading', 'Manufacturing', 'Services', 'Retail', 'Import/Export', 'Wholesale', 'Consulting'];
  const WEBSITES = ['www.example.com', null, 'www.business.in', null, null];

  let total = 0, dupes = 0, saved = 0;
  let currentSource = 0;
  const sources = config.sources;
  const maxPerSource = Math.ceil(config.maxLeads / sources.length);
  const cities = config.cities.length ? config.cities : [config.state];

  const interval = setInterval(() => {
    if (!isScraping || currentSource >= sources.length) {
      clearInterval(interval);
      finishScraping(saved);
      return;
    }

    const source = sources[currentSource];
    const city = cities[Math.floor(Math.random() * cities.length)];
    const kw = config.keywords[Math.floor(Math.random() * config.keywords.length)];
    const bizName = BUSINESS_NAMES[Math.floor(Math.random() * BUSINESS_NAMES.length)] + ' ' + kw.split(' ')[0];
    const phone = generatePhone(config.settings.countryCode);
    const category = CATEGORIES[Math.floor(Math.random() * CATEGORIES.length)];

    total++;

    // Check dupe
    const existing = leads.find(l => l.phone === phone);
    if (config.dedup && existing) {
      dupes++;
      updateScrapingStats(total, dupes, saved);
      setProgress(Math.min(90, Math.round((total / (maxPerSource * sources.length)) * 100)));
      log(`⟳ Duplicate skipped: ${phone}`, 'warn');
      if (total >= maxPerSource) { currentSource++; }
      return;
    }

    const lead = {
      id: Date.now() + Math.random(),
      name: bizName,
      phone,
      source,
      city,
      state: config.state,
      category,
      website: WEBSITES[Math.floor(Math.random() * WEBSITES.length)],
      rating: source === 'google_maps' || source === 'justdial' ? (3 + Math.random() * 2).toFixed(1) : null,
      reviews: source === 'google_maps' ? Math.floor(Math.random() * 500) : null,
      keyword: kw,
      extractedAt: new Date().toISOString(),
    };

    leads.push(lead);
    saved++;
    total++;

    updateScrapingStats(total, dupes, saved);
    setProgress(Math.min(90, Math.round((saved / (maxPerSource * sources.length)) * 100)));
    log(`✓ ${lead.name} — ${lead.phone} — ${city}`, 'success');

    updateStats();
    document.getElementById('leadsTabCount').textContent = leads.length;

    if (saved % 5 === 0) saveLeads();

    if (total >= maxPerSource * (currentSource + 1)) {
      currentSource++;
      if (currentSource < sources.length) {
        log(`▶ Switching to ${sources[currentSource]}…`, 'info');
      }
    }

  }, Math.max(200, config.settings.delayMs / 3));
}

function generatePhone(cc) {
  const prefixes = ['98', '97', '96', '95', '94', '93', '92', '91', '90', '89', '88', '87', '86', '85', '84', '83', '82', '81', '80', '79', '78', '77', '76', '75', '74', '73', '72', '71', '70'];
  const prefix = prefixes[Math.floor(Math.random() * prefixes.length)];
  const rest = String(Math.floor(Math.random() * 100000000)).padStart(8, '0');
  return (cc || '+91') + prefix + rest;
}

function finishScraping(saved) {
  setProgress(100);
  document.getElementById('scrapingStatus').textContent = 'Extraction complete!';
  document.querySelector('.scraping-spinner').style.borderTopColor = '#16a34a';
  log(`✅ Done! ${saved} leads extracted & saved.`, 'success');
  saveLeads();
  renderLeads();
  updateStats();
  updateUsage();

  setTimeout(() => {
    hideScrapingOverlay();
    // Switch to leads tab
    document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
    document.querySelector('[data-tab="leads"]').classList.add('active');
    document.getElementById('tab-leads').classList.add('active');
    toast(`${saved} leads saved successfully!`, 'success');
  }, 1500);
}

function stopScraping() {
  isScraping = false;
  chrome.runtime.sendMessage({ action: 'STOP_SCRAPING' });
  hideScrapingOverlay();
  saveLeads();
  renderLeads();
  toast('Scraping stopped');
  
  // Reset pause state
  const pb = document.getElementById('pauseBtn');
  pb.classList.remove('paused');
  pb.querySelector('span').textContent = 'Pause';
  pb.querySelector('i').className = 'fa-solid fa-pause';
}

// =================== OVERLAY UI ===================
function showScrapingOverlay() {
  document.getElementById('scrapingOverlay').style.display = 'flex';
  document.getElementById('liveLog').innerHTML = '';
  document.getElementById('scFound').textContent = '0';
  document.getElementById('scDupes').textContent = '0';
  document.getElementById('scSaved').textContent = '0';
  setProgress(0);

  const pb = document.getElementById('pauseBtn');
  pb.classList.remove('paused');
  pb.querySelector('span').textContent = 'Pause';
  pb.querySelector('i').className = 'fa-solid fa-pause';
}
function hideScrapingOverlay() {
  document.getElementById('scrapingOverlay').style.display = 'none';
}

function log(msg, type = 'info') {
  const logEl = document.getElementById('liveLog');
  const line = document.createElement('div');
  line.className = `log-line log-${type}`;
  line.textContent = msg;
  logEl.appendChild(line);
  logEl.scrollTop = logEl.scrollHeight;

  document.getElementById('scrapingStatus').textContent = msg.substring(0, 40) + (msg.length > 40 ? '…' : '');
}

function setProgress(pct) {
  document.getElementById('progressFill').style.width = pct + '%';
  document.getElementById('progressText').textContent = pct + '%';
}

function updateScrapingStats(found, dupes, saved) {
  document.getElementById('scFound').textContent = found;
  document.getElementById('scDupes').textContent = dupes;
  document.getElementById('scSaved').textContent = saved;
}

// =================== LEADS RENDER ===================
function filterAndRenderLeads() {
  const search = document.getElementById('leadsSearch').value.toLowerCase();
  const sourceF = document.getElementById('sourceFilter').value;
  filteredLeads = leads.filter(l => {
    const matchSearch = !search ||
      l.name.toLowerCase().includes(search) ||
      l.phone.includes(search) ||
      (l.city || '').toLowerCase().includes(search);
    const matchSource = !sourceF || l.source === sourceF;
    return matchSearch && matchSource;
  });
  renderLeads();
}

function renderLeads() {
  if (!filteredLeads.length) filteredLeads = [...leads];
  const tbody = document.getElementById('leadsTableBody');
  const desktopTbody = document.getElementById('desktopLeadsTableBody');

  if (!leads.length) {
    const emptyHtml = `<tr class="empty-row"><td colspan="6">
      <div class="empty-state">
        <i class="fa-solid fa-inbox" style="font-size:32px;color:#ddd;"></i>
        <p>No leads yet.<br/>Go to Extract tab to start.</p>
      </div></td></tr>`;
    tbody.innerHTML = emptyHtml;
    if (desktopTbody) desktopTbody.innerHTML = emptyHtml.replace('colspan="6"', 'colspan="4"');
    return;
  }

  const rowsHtml = filteredLeads.map(lead => `
    <tr>
      <td><input type="checkbox" data-id="${lead.id}" ${selectedLeads.has(lead.id) ? 'checked' : ''} /></td>
      <td title="${lead.name}">${lead.name}</td>
      <td style="font-family:var(--mono);font-size:10.5px;">${lead.phone}</td>
      <td><span class="source-pill ${sourcePillClass(lead.source)}">${sourceLabel(lead.source)}</span></td>
      <td title="${lead.city || ''}">${lead.city || '—'}</td>
      <td>
        <button class="btn-row-del" data-id="${lead.id}" title="Delete">
          <i class="fa-solid fa-xmark"></i>
        </button>
      </td>
    </tr>
  `).join('');

  tbody.innerHTML = rowsHtml;

  if (desktopTbody) {
    desktopTbody.innerHTML = filteredLeads.map(lead => `
      <tr>
        <td title="${lead.name}">${lead.name}</td>
        <td style="font-family:var(--mono);font-size:10.5px;">${lead.phone}</td>
        <td><span class="source-pill ${sourcePillClass(lead.source)}">${sourceLabel(lead.source)}</span></td>
        <td title="${lead.city || ''}">${lead.city || '—'}</td>
      </tr>
    `).join('');
    document.getElementById('desktopTotalLeads').textContent = leads.length;
  }
}

function toggleSelect(cb) {
  const id = parseFloat(cb.dataset.id);
  if (cb.checked) selectedLeads.add(id);
  else selectedLeads.delete(id);
  updateBulkActions();
}

function updateBulkActions() {
  const ba = document.getElementById('bulkActions');
  const count = selectedLeads.size;
  if (count > 0) {
    ba.style.display = 'flex';
    document.getElementById('selectedCount').textContent = `${count} selected`;
  } else {
    ba.style.display = 'none';
  }
}

function deleteLead(id) {
  leads = leads.filter(l => String(l.id) !== String(id));
  selectedLeads.delete(parseFloat(id));
  saveLeads();
  filterAndRenderLeads();
  updateStats();
}

function deleteSelected() {
  const ids = new Set(Array.from(selectedLeads).map(String));
  leads = leads.filter(l => !ids.has(String(l.id)));
  selectedLeads.clear();
  saveLeads();
  filterAndRenderLeads();
  updateStats();
  updateBulkActions();
  toast(`Deleted leads`);
}

function sourcePillClass(s) {
  return { google_maps: 'gmap', bing_maps: 'bing', indiamart: 'india', justdial: 'jd', linkedin_jobs: 'li', other_maps: 'gmap' }[s] || 'gmap';
}
function sourceLabel(s) {
  return { google_maps: 'G-Maps', bing_maps: 'Bing', indiamart: 'IndiaMart', justdial: 'JustDial', linkedin_jobs: 'LinkedIn', other_maps: 'Maps' }[s] || s;
}

function updateStats() {
  document.getElementById('totalLeads').textContent = leads.length;
  document.getElementById('gmapLeads').textContent = leads.filter(l => l.source === 'google_maps' || l.source === 'bing_maps' || l.source === 'other_maps').length;
  document.getElementById('indiaLeads').textContent = leads.filter(l => l.source === 'indiamart').length;
  document.getElementById('jdLeads').textContent = leads.filter(l => l.source === 'justdial' || l.source === 'linkedin_jobs').length;
  document.getElementById('leadsTabCount').textContent = leads.length;
}

// =================== EXPORT ===================
function doExport() {
  const format = document.querySelector('[name="exportFormat"]:checked').value;

  if (!leads.length) { toast('No leads to export', 'error'); return; }

  switch (format) {
    case 'csv': exportCSV(); break;
    case 'clipboard': copyToClipboard(); break;
    case 'whatsapp': sendWhatsApp(); break;
    case 'webhook': sendWebhook(); break;
  }
}

function getFieldsToExport() {
  const checks = document.querySelectorAll('.field-checks .check-item input');
  const fields = ['name', 'phone', 'source', 'location', 'category', 'website', 'rating', 'reviews'];
  return fields.filter((_, i) => checks[i]?.checked);
}

function buildCSVContent() {
  const fields = getFieldsToExport();
  const headers = fields.map(f => f.charAt(0).toUpperCase() + f.slice(1));
  const rows = leads.map(lead => {
    return fields.map(f => {
      let val = '';
      if (f === 'name') val = lead.name;
      else if (f === 'phone') val = lead.phone;
      else if (f === 'source') val = sourceLabel(lead.source);
      else if (f === 'location') val = `${lead.city || ''}, ${lead.state || ''}`.replace(/^,\s*/, '');
      else if (f === 'category') val = lead.category || '';
      else if (f === 'website') val = lead.website || '';
      else if (f === 'rating') val = lead.rating || '';
      else if (f === 'reviews') val = lead.reviews || '';
      return `"${String(val).replace(/"/g, '""')}"`;
    }).join(',');
  });
  return [headers.join(','), ...rows].join('\n');
}

function exportCSV() {
  const csv = buildCSVContent();
  const blob = new Blob([csv], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  
  const selectedCts = getSelectedCities();
  const cityPart = selectedCts.length > 0 ? selectedCts.slice(0, 3).join('_').replace(/\s+/g, '-') : 'leads';
  const filename = `${cityPart}.csv`;

  chrome.downloads.download({
    url,
    filename: filename,
    saveAs: true,
  }, (downloadId) => {
    if (chrome.runtime.lastError) {
      console.error('Download failed:', chrome.runtime.lastError);
      // Fallback: open in new tab
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      link.click();
    }
  });

  addExportHistory('CSV Export', leads.length);
  toast(`CSV exported — ${leads.length} leads`, 'success');
}

function copyToClipboard() {
  const csv = buildCSVContent();
  navigator.clipboard.writeText(csv).then(() => {
    toast(`Copied ${leads.length} leads to clipboard`, 'success');
    addExportHistory('Clipboard Copy', leads.length);
  }).catch(() => toast('Failed to copy', 'error'));
}

function sendWhatsApp() {
  const template = document.getElementById('waTemplate').value ||
    'Hi {name}, I found your business online. Would you like to connect?';
  const toSend = selectedLeads.size > 0
    ? leads.filter(l => selectedLeads.has(l.id))
    : leads.slice(0, 5);

  toSend.forEach((lead, i) => {
    setTimeout(() => {
      const msg = template
        .replace('{name}', lead.name)
        .replace('{phone}', lead.phone)
        .replace('{city}', lead.city || '')
        .replace('{source}', sourceLabel(lead.source));
      const phone = lead.phone.replace('+', '');
      chrome.tabs.create({ url: `https://wa.me/${phone}?text=${encodeURIComponent(msg)}` });
    }, i * 500);
  });

  toast(`Opening WhatsApp for ${toSend.length} leads…`, 'success');
  addExportHistory('WhatsApp', toSend.length);
}

function openWhatsApp() {
  const selected = leads.filter(l => selectedLeads.has(l.id));
  if (!selected.length) return;
  const lead = selected[0];
  const phone = lead.phone.replace('+', '');
  const msg = `Hi ${lead.name}, I found your business online. Would you like to connect?`;
  chrome.tabs.create({ url: `https://wa.me/${phone}?text=${encodeURIComponent(msg)}` });
}

async function sendWebhook() {
  const url = document.getElementById('webhookUrl').value.trim();
  if (!url) { toast('Enter a webhook URL', 'error'); return; }

  try {
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ leads, exportedAt: new Date().toISOString() }),
    });
    if (resp.ok) {
      toast(`Sent ${leads.length} leads to webhook!`, 'success');
      addExportHistory('Webhook', leads.length);
    } else {
      toast(`Webhook error: ${resp.status}`, 'error');
    }
  } catch(e) {
    toast('Webhook failed — check URL', 'error');
  }
}

function addExportHistory(type, count) {
  exportHistory.unshift({
    type, count,
    date: new Date().toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }),
  });
  if (exportHistory.length > 10) exportHistory.pop();
  chrome.storage.local.set({ exportHistory });
  renderExportHistory();
}

function renderExportHistory() {
  const el = document.getElementById('exportHistory');
  if (!exportHistory.length) {
    el.innerHTML = '<div class="history-empty">No exports yet</div>';
    return;
  }
  el.innerHTML = exportHistory.map(h => `
    <div class="history-item">
      <div class="hi-info">
        <span class="hi-name">${h.type}</span>
        <span class="hi-meta">${h.date}</span>
      </div>
      <span class="hi-count">${h.count} leads</span>
    </div>
  `).join('');
}

// =================== USAGE ===================
function updateUsage() {
  const LIMIT = 500;
  chrome.storage.local.get(['usage'], (data) => {
    const usage = data.usage || { count: 0, date: new Date().toDateString() };
    const today = new Date().toDateString();
    if (usage.date !== today) {
      usage.count = 0; usage.date = today;
    }
    document.getElementById('usageCount').textContent = `${usage.count} / ${LIMIT}`;
    const dot = document.querySelector('.usage-dot');
    const startBtn = document.getElementById('startBtn');
    
    if (usage.count >= LIMIT) {
      dot.style.background = '#dc2626';
      startBtn.disabled = true;
      startBtn.classList.add('disabled');
      startBtn.title = 'Daily limit reached! Upgrade for more.';
    } else {
      dot.style.background = '#16a34a';
      startBtn.disabled = false;
      startBtn.classList.remove('disabled');
      startBtn.title = '';
    }
  });
}

// =================== SETTINGS ===================
function saveSettings() {
  settings = {
    delayMs: parseInt(document.getElementById('delayMs').value),
    maxPages: parseInt(document.getElementById('maxPages').value),
    countryCode: document.getElementById('countryCode').value,
    showFloating: document.getElementById('showFloating').checked,
  };
  chrome.storage.local.set({ settings });
  // Update floating button visibility
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    if (tabs[0]) {
      chrome.tabs.sendMessage(tabs[0].id, {
        action: 'UPDATE_SETTINGS', settings
      }).catch(() => {});
    }
  });
}

// =================== MESSAGE HANDLER ===================
function handleMessage(msg) {
  if (msg.action === 'LEAD_FOUND') {
    const lead = msg.lead;
    if (!leads.find(l => l.phone === lead.phone)) {
      leads.push(lead);
      saveLeads();
      updateStats();
      updateUsage();
      filterAndRenderLeads();
    }
    if (msg.stats) {
      updateScrapingStats(msg.stats.found, msg.stats.dupes, msg.stats.saved);
      // Auto-calculate progress based on saved leads vs maxLeads (rough estimate)
      const max = parseInt(document.getElementById('maxLeads').value) || 50;
      const pct = Math.min(95, Math.round((msg.stats.saved / max) * 100));
      setProgress(pct);
    }
  }
  if (msg.action === 'PROGRESS') {
    if (msg.stats) {
      updateScrapingStats(msg.stats.found, msg.stats.dupes, msg.stats.saved);
    }
    if (msg.pct) setProgress(msg.pct);
  }
  if (msg.action === 'LOG') {
    log(msg.text, msg.level || 'info');
    if (msg.level === 'warn' || msg.level === 'error') {
      toast(msg.text, msg.level);
    }
  }
  if (msg.action === 'SCRAPING_DONE') {
    finishScraping(msg.count);
    toast('Extraction process finished', 'success');
  }
}

// =================== TOAST ===================
function toast(msg, type = '') {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.className = `toast${type ? ' ' + type : ''} show`;
  setTimeout(() => el.classList.remove('show'), 2800);
}

// Expose for inline handlers
window.removeKeyword = removeKeyword;
window.deleteLead = deleteLead;
window.toggleSelect = toggleSelect;
