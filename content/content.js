// ===== LeadHunter Pro - Content Script =====
(function() {
  'use strict';

  if (window.__leadHunterInjected) return;
  window.__leadHunterInjected = true;

  let floatingBtn = null;
  let sidePanel = null;
  let isActive = false;
  let observer = null;
  let scrapeInterval = null;
  let collectedLeads = new Set(); // track by phone
  let config = null;
  let settings = { showFloating: true };

  // ===== Detect current site =====
  const SITE = detectSite();

  function detectSite() {
    const host = location.hostname;
    if (host.includes('google.com/maps') || location.href.includes('google.com/maps')) return 'google_maps';
    if (host.includes('bing.com')) return 'bing_maps';
    if (host.includes('indiamart.com')) return 'indiamart';
    if (host.includes('justdial.com')) return 'justdial';
    if (host.includes('linkedin.com')) return 'linkedin';
    return null;
  }

  // ===== Load settings and inject UI =====
  chrome.storage.local.get(['settings'], (data) => {
    if (data.settings) settings = { ...settings, ...data.settings };
    if (SITE && settings.showFloating) {
      injectFloatingButton();
    }
  });

  // ===== Message listener =====
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.action === 'START_SCRAPING') {
      config = msg.config;
      startScraping();
      sendResponse({ ok: true });
    }
    if (msg.action === 'STOP_SCRAPING') {
      stopScraping();
      sendResponse({ ok: true });
    }
    if (msg.action === 'UPDATE_SETTINGS') {
      settings = { ...settings, ...msg.settings };
      if (floatingBtn) {
        floatingBtn.style.display = settings.showFloating ? 'flex' : 'none';
      }
      sendResponse({ ok: true });
    }
    return true;
  });

  // ===== Floating Button =====
  function injectFloatingButton() {
    if (floatingBtn) return;
    floatingBtn = document.createElement('div');
    floatingBtn.id = 'lh-floating-btn';
    floatingBtn.innerHTML = `
      <div class="lh-btn-inner">
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
          <circle cx="7" cy="7" r="6" stroke="white" stroke-width="1.3"/>
          <path d="M4.5 7.5L6.5 9.5L9.5 5" stroke="white" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
        <span>LeadHunter</span>
      </div>
      <div class="lh-badge" id="lhBadge" style="display:none">0</div>
    `;

    floatingBtn.addEventListener('click', toggleSidePanel);
    document.body.appendChild(floatingBtn);
  }

  // ===== Side Panel =====
  function toggleSidePanel() {
    if (!sidePanel) {
      createSidePanel();
    } else {
      sidePanel.classList.toggle('lh-open');
    }
  }

  function createSidePanel() {
    sidePanel = document.createElement('div');
    sidePanel.id = 'lh-side-panel';
    sidePanel.innerHTML = `
      <div class="lh-panel-header">
        <div class="lh-panel-title">
          <div class="lh-logo-dot"></div>
          LeadHunter Pro
        </div>
        <div class="lh-panel-actions">
          <span class="lh-site-tag">${SITE || 'site'}</span>
          <button class="lh-close-btn" id="lhClose">×</button>
        </div>
      </div>

      <div class="lh-panel-body">
        <div class="lh-status" id="lhStatus">
          <div class="lh-status-dot idle"></div>
          <span>Ready to scrape</span>
        </div>

        <div class="lh-controls">
          <button class="lh-btn-start" id="lhStart">
            <svg width="11" height="11" viewBox="0 0 11 11" fill="none">
              <path d="M3 2l6 3.5L3 9V2z" fill="currentColor"/>
            </svg>
            Start Scraping
          </button>
          <button class="lh-btn-stop-sm" id="lhStop" style="display:none">
            <svg width="11" height="11" viewBox="0 0 11 11" fill="none">
              <rect x="2" y="2" width="7" height="7" rx="1" fill="currentColor"/>
            </svg>
            Stop
          </button>
        </div>

        <div class="lh-progress-outer" id="lhProgressOuter" style="display:none">
          <div class="lh-progress-inner" id="lhProgressInner" style="width:0%"></div>
        </div>

        <div class="lh-log" id="lhLog">
          <div class="lh-log-item info">Waiting for scrape start…</div>
        </div>

        <div class="lh-stats-row">
          <div class="lh-stat">
            <span id="lhFound">0</span>
            <label>Found</label>
          </div>
          <div class="lh-stat">
            <span id="lhSaved">0</span>
            <label>Saved</label>
          </div>
        </div>

        <div class="lh-panel-footer">
          <button class="lh-export-btn" id="lhExport">Export CSV</button>
          <button class="lh-wa-btn" id="lhWa">
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
              <path d="M10.5 7.5c-.5-.5-1.5-1-2-.5l-.5.5c-.5.5-1 .5-1.5 0L5 6c-.5-.5-.5-1 0-1.5l.5-.5C6 3.5 5.5 2.5 5 2A4.5 4.5 0 001.5 6c0 2.5 2 4.5 4.5 4.5S10.5 8.5 10.5 6z" stroke="currentColor" stroke-width="1.1"/>
            </svg>
          </button>
        </div>
      </div>
    `;

    document.body.appendChild(sidePanel);
    requestAnimationFrame(() => sidePanel.classList.add('lh-open'));

    document.getElementById('lhClose').addEventListener('click', () => sidePanel.classList.remove('lh-open'));
    document.getElementById('lhStart').addEventListener('click', startScraping);
    document.getElementById('lhStop').addEventListener('click', stopScraping);
    document.getElementById('lhExport').addEventListener('click', exportLeadsCSV);
    document.getElementById('lhWa').addEventListener('click', openFirstWhatsApp);
  }

  // ===== SCRAPING ENGINE =====
  function startScraping() {
    isActive = true;
    panelLog('Starting scraper on ' + SITE + '…', 'info');
    updateStatus('active');

    document.getElementById('lhStart')?.setAttribute('style', 'display:none');
    document.getElementById('lhStop')?.removeAttribute('style');
    document.getElementById('lhProgressOuter')?.removeAttribute('style');

    switch (SITE) {
      case 'google_maps': scrapeGoogleMaps(); break;
      case 'bing_maps': scrapeBingMaps(); break;
      case 'indiamart': scrapeIndiaMart(); break;
      case 'justdial': scrapeJustDial(); break;
      case 'linkedin': scrapeLinkedIn(); break;
      default: panelLog('Site not supported for auto-scrape', 'warn');
    }
  }

  function stopScraping() {
    isActive = false;
    if (observer) { observer.disconnect(); observer = null; }
    if (scrapeInterval) { clearInterval(scrapeInterval); scrapeInterval = null; }
    updateStatus('idle');
    panelLog('Scraping stopped.', 'warn');
    document.getElementById('lhStop')?.setAttribute('style', 'display:none');
    document.getElementById('lhStart')?.removeAttribute('style');
  }

  // ===== Google Maps Scraper =====
  function scrapeGoogleMaps() {
    panelLog('Scanning Google Maps results…', 'info');
    let attempt = 0;

    scrapeInterval = setInterval(() => {
      if (!isActive || attempt > 20) { stopScraping(); return; }
      attempt++;

      // Results feed
      const feed = document.querySelector('[role="feed"], .m6QErb.DxyBCb');
      if (feed) {
        // Scroll to load more
        feed.scrollTop += 400;
      }

      // Extract cards
      const cards = document.querySelectorAll('.Nv2PK, [data-result-index]');
      cards.forEach(card => {
        const name = card.querySelector('.qBF1Pd, .fontHeadlineSmall')?.textContent?.trim();
        const phone = extractPhoneFromCard(card);
        const addr = card.querySelector('.W4Efsd:not(.W4Efsd .W4Efsd)')?.textContent?.trim();
        const rating = card.querySelector('.MW4etd')?.textContent?.trim();

        if (name && !collectedLeads.has(name + phone)) {
          const lead = buildLead(name, phone, addr, 'google_maps', { rating });
          collectedLeads.add(name + phone);
          sendLead(lead);
        }
      });

      updateProgress(Math.min(95, attempt * 5));
    }, 800);
  }

  // ===== IndiaMart Scraper =====
  function scrapeIndiaMart() {
    panelLog('Scanning IndiaMart listings…', 'info');
    let attempt = 0;

    // Auto-scroll
    scrapeInterval = setInterval(() => {
      if (!isActive || attempt > 15) { stopScraping(); return; }
      attempt++;
      window.scrollBy(0, 600);

      const cards = document.querySelectorAll('.bsrp-content, .prod-box, .lead-content, [class*="supplier-info"]');
      cards.forEach(card => {
        const name = card.querySelector('h3, .lcname, .bsrp-supplier-name, .comp-name')?.textContent?.trim();
        const location = card.querySelector('.add-more, .location, [class*="location"]')?.textContent?.trim();
        let phone = card.querySelector('[class*="contact"], [class*="phone"], [class*="call"]')?.textContent?.trim();

        // Click "View Number" if available
        const viewBtn = card.querySelector('[class*="viewcon"], [class*="view-contact"]');
        if (viewBtn && !phone) {
          viewBtn.click();
          setTimeout(() => {
            phone = card.querySelector('[class*="phone"]')?.textContent?.trim();
          }, 500);
        }

        if (name && !collectedLeads.has(name)) {
          const lead = buildLead(name, phone || '', location || '', 'indiamart', {});
          collectedLeads.add(name);
          sendLead(lead);
        }
      });

      updateProgress(Math.min(95, attempt * 7));
    }, 1200);
  }

  // ===== JustDial Scraper =====
  function scrapeJustDial() {
    panelLog('Scanning JustDial results…', 'info');
    let attempt = 0;

    scrapeInterval = setInterval(() => {
      if (!isActive || attempt > 12) { stopScraping(); return; }
      attempt++;
      window.scrollBy(0, 500);

      const cards = document.querySelectorAll('.resultbox_info, .cntanr, [class*="result"]');
      cards.forEach(card => {
        const name = card.querySelector('h2, .resultbox_title, .store-name')?.textContent?.trim();
        const phone = card.querySelector('.contact-info, .mobilesv, [class*="phone"]')?.textContent?.trim();
        const addr = card.querySelector('.resultbox_address, .address')?.textContent?.trim();
        const rating = card.querySelector('.resultbox_totalrate, .rating')?.textContent?.trim();

        if (name && !collectedLeads.has(name)) {
          const lead = buildLead(name, phone || '', addr || '', 'justdial', { rating });
          collectedLeads.add(name);
          sendLead(lead);
        }
      });

      // Auto-click next page
      if (attempt % 5 === 0) {
        const nextBtn = document.querySelector('[class*="next"], .paginNext');
        if (nextBtn) { nextBtn.click(); panelLog('Moving to next page…', 'info'); }
      }

      updateProgress(Math.min(95, attempt * 8));
    }, 1000);
  }

  // ===== Bing Maps Scraper =====
  function scrapeBingMaps() {
    panelLog('Scanning Bing Maps…', 'info');
    let attempt = 0;
    scrapeInterval = setInterval(() => {
      if (!isActive || attempt > 10) { stopScraping(); return; }
      attempt++;
      const results = document.querySelectorAll('.listings-item, [class*="entity-card"], .b_listingItem');
      results.forEach(r => {
        const name = r.querySelector('h2, h3, [class*="title"]')?.textContent?.trim();
        const phone = r.querySelector('[class*="phone"]')?.textContent?.trim();
        const addr = r.querySelector('[class*="address"], [class*="location"]')?.textContent?.trim();
        if (name && !collectedLeads.has(name)) {
          collectedLeads.add(name);
          sendLead(buildLead(name, phone || '', addr || '', 'bing_maps', {}));
        }
      });
      updateProgress(Math.min(95, attempt * 10));
    }, 900);
  }

  // ===== LinkedIn Scraper =====
  function scrapeLinkedIn() {
    panelLog('Scanning LinkedIn…', 'info');
    let attempt = 0;
    scrapeInterval = setInterval(() => {
      if (!isActive || attempt > 10) { stopScraping(); return; }
      attempt++;
      window.scrollBy(0, 600);

      document.querySelectorAll('.jobs-search-results__list-item, .base-card').forEach(card => {
        const title = card.querySelector('.job-card-list__title, h3, .base-search-card__title')?.textContent?.trim();
        const company = card.querySelector('.job-card-container__company-name, h4')?.textContent?.trim();
        const location = card.querySelector('.job-card-container__metadata-item, .job-search-card__location')?.textContent?.trim();
        const key = (title || '') + (company || '');
        if (title && !collectedLeads.has(key)) {
          collectedLeads.add(key);
          sendLead({
            id: Date.now() + Math.random(),
            name: company ? `${company} — ${title}` : title,
            phone: '',
            source: 'linkedin_jobs',
            city: location || '',
            state: '',
            category: 'Job/Hiring',
            extractedAt: new Date().toISOString(),
          });
        }
      });
      updateProgress(Math.min(95, attempt * 10));
    }, 1000);
  }

  // ===== Helpers =====
  function extractPhoneFromCard(card) {
    const phoneEl = card.querySelector('[data-tooltip="Copy phone number"], button[data-item-id*="phone"]');
    if (phoneEl) return phoneEl.textContent.trim();
    const text = card.textContent;
    const match = text.match(/(\+91[\s\-]?)?[6-9]\d{9}/);
    return match ? match[0] : '';
  }

  function buildLead(name, phone, location, source, extra) {
    const cc = (config?.settings?.countryCode) || '+91';
    let cleanPhone = phone.replace(/[\s\-\(\)]/g, '');
    if (cleanPhone.length >= 10 && !cleanPhone.startsWith('+')) {
      if (cleanPhone.startsWith('0')) cleanPhone = cleanPhone.slice(1);
      cleanPhone = cc + cleanPhone;
    }
    return {
      id: Date.now() + Math.random(),
      name: name.substring(0, 80),
      phone: cleanPhone.length >= 12 ? cleanPhone : '',
      source,
      city: location?.substring(0, 60) || (config?.cities?.[0] || ''),
      state: config?.state || '',
      category: extra.category || '',
      rating: extra.rating || null,
      keyword: config?.keywords?.[0] || '',
      extractedAt: new Date().toISOString(),
    };
  }

  function sendLead(lead) {
    chrome.runtime.sendMessage({ action: 'LEAD_FROM_CONTENT', lead });
    const found = parseInt(document.getElementById('lhFound')?.textContent || '0') + 1;
    const saved = parseInt(document.getElementById('lhSaved')?.textContent || '0') + 1;
    if (document.getElementById('lhFound')) document.getElementById('lhFound').textContent = found;
    if (document.getElementById('lhSaved')) document.getElementById('lhSaved').textContent = saved;
    updateBadge(saved);
    panelLog(`✓ ${lead.name.substring(0, 30)}…`, 'success');
  }

  function panelLog(msg, type = 'info') {
    const log = document.getElementById('lhLog');
    if (!log) return;
    const item = document.createElement('div');
    item.className = `lh-log-item ${type}`;
    item.textContent = msg;
    log.insertBefore(item, log.firstChild);
    if (log.children.length > 20) log.removeChild(log.lastChild);
  }

  function updateStatus(state) {
    const dot = document.querySelector('.lh-status-dot');
    const text = document.querySelector('#lhStatus span');
    if (dot) { dot.className = `lh-status-dot ${state}`; }
    if (text) { text.textContent = state === 'active' ? 'Scraping…' : 'Ready'; }
  }

  function updateProgress(pct) {
    const bar = document.getElementById('lhProgressInner');
    if (bar) bar.style.width = pct + '%';
  }

  function updateBadge(count) {
    const badge = document.getElementById('lhBadge');
    if (badge) { badge.style.display = 'flex'; badge.textContent = count; }
  }

  // ===== Export from panel =====
  function exportLeadsCSV() {
    chrome.storage.local.get(['leads'], (data) => {
      const leads = data.leads || [];
      if (!leads.length) { panelLog('No leads to export', 'warn'); return; }
      const rows = ['Name,Phone,Source,City,Category'];
      leads.forEach(l => {
        rows.push(`"${l.name}","${l.phone}","${l.source}","${l.city}","${l.category || ''}"`);
      });
      const blob = new Blob([rows.join('\n')], { type: 'text/csv' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `leads_${new Date().toISOString().slice(0,10)}.csv`;
      a.click();
      panelLog(`Exported ${leads.length} leads`, 'success');
    });
  }

  function openFirstWhatsApp() {
    chrome.storage.local.get(['leads'], (data) => {
      const leads = data.leads || [];
      if (!leads.length) return;
      const lead = leads[leads.length - 1];
      const phone = lead.phone.replace('+', '');
      window.open(`https://wa.me/${phone}?text=Hi ${encodeURIComponent(lead.name)}, I found your business online. Let's connect!`);
    });
  }

})();
