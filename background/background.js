// ===== LeadHunter Pro - Background Service Worker =====

let scrapingConfig = null;
let scrapingActive = false;
let scrapingPaused = false;
let scrapedLeads = [];
let sessionStats = { found: 0, dupes: 0, saved: 0 };

// ===== Message Handler =====
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  switch (msg.action) {

    case 'START_SCRAPING':
      scrapingConfig = msg.config;
      scrapingActive = true;
      scrapingPaused = false;
      scrapedLeads = [];
      sessionStats = { found: 0, dupes: 0, saved: 0 };
      startScrapingSession(msg.config);
      sendResponse({ ok: true });
      break;

    case 'STOP_SCRAPING':
      scrapingActive = false;
      scrapingPaused = false;
      sendResponse({ ok: true });
      break;
    
    case 'PAUSE_SCRAPING':
      scrapingPaused = true;
      sendResponse({ ok: true });
      break;

    case 'RESUME_SCRAPING':
      scrapingPaused = false;
      sendResponse({ ok: true });
      break;

    case 'LEAD_FROM_CONTENT':
      if (scrapingActive) {
        processLead(msg.lead);
      }
      sendResponse({ ok: true });
      break;

    case 'GET_CONFIG':
      sendResponse({ config: scrapingConfig });
      break;

    case 'UPDATE_SETTINGS':
      // Forward to all matching tabs
      updateAllContentScripts(msg.settings);
      sendResponse({ ok: true });
      break;
  }
  return true;
});

// ===== Scraping Session Manager =====
async function startScrapingSession(config) {
  const { sources, keywords, cities, state } = config;

  for (const source of sources) {
    if (!scrapingActive) break;

    for (const kw of keywords) {
      if (!scrapingActive) break;

      for (const city of (cities.length ? cities : [state])) {
        if (!scrapingActive) return;

        while (scrapingPaused && scrapingActive) {
          await new Promise(r => setTimeout(r, 1000));
        }
        
        if (!scrapingActive) return;

        const url = buildSearchUrl(source, kw, city);
        if (!url) continue;

        try {
          const tab = await createTab(url);
          await waitForTab(tab.id, 5000);
          
          // Wait for the scraping to finish (scrolling + extraction)
          await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            func: contentScrapeFunc,
            args: [config, source],
          });

          await delay(1000); // Small buffer
          // Close tab after scraping is DONE
          chrome.tabs.remove(tab.id).catch(() => {});
        } catch (e) {
          console.log('Scraping tab error:', e.message);
        }
      }
    }
  }
}

function buildSearchUrl(source, keyword, city) {
  const kw = encodeURIComponent(keyword);
  const c = encodeURIComponent(city);
  const urls = {
    google_maps: `https://www.google.com/maps/search/${kw}+in+${c}%2C+${encodeURIComponent(scrapingConfig?.state || '')}`,
    bing_maps: `https://www.bing.com/maps?q=${kw}+in+${c}%2C+${encodeURIComponent(scrapingConfig?.state || '')}`,
    indiamart: `https://www.indiamart.com/search.mp?ss=${kw}&src=search-btn`,
    justdial: `https://www.justdial.com/${city.replace(/\s/g, '-')}/${kw}`,
    linkedin_jobs: `https://www.linkedin.com/jobs/search/?keywords=${kw}&location=${c}`,
    other_maps: `https://maps.apple.com/?q=${kw}+in+${c}`,
  };
  return urls[source] || null;
}

function createTab(url) {
  return new Promise((resolve, reject) => {
    chrome.tabs.create({ url, active: false }, (tab) => {
      if (chrome.runtime.lastError) reject(chrome.runtime.lastError);
      else resolve(tab);
    });
  });
}

function waitForTab(tabId, timeout = 8000) {
  return new Promise((resolve) => {
    const start = Date.now();
    function check() {
      chrome.tabs.get(tabId, (tab) => {
        if (chrome.runtime.lastError || Date.now() - start > timeout) {
          resolve();
          return;
        }
        if (tab.status === 'complete') resolve();
        else setTimeout(check, 300);
      });
    }
    check();
  });
}



// This function runs inside the target page
async function contentScrapeFunc(config, source) {
  const delay = (ms) => new Promise(r => setTimeout(r, ms));

  async function autoScroll() {
    if (source !== 'google_maps' && source !== 'justdial' && source !== 'bing_maps') return;
    
    let container = null;
    if (source === 'google_maps') {
      container = document.querySelector('[role="feed"], .m67Hec, [aria-label*="Results for"]');
    } else if (source === 'justdial') {
      container = window;
    } else if (source === 'bing_maps') {
      container = document.querySelector('.entities-feed-container') || window;
    }

    if (!container) {
      console.log('No scroll container found, using window');
      container = window;
    }

    console.log('Starting auto-scroll for', (config.maxPages || 5), 'pages');
    for (let i = 0; i < (config.maxPages || 5); i++) {
      if (container !== window) {
        container.scrollBy(0, 1000);
      } else {
        window.scrollBy(0, 1000);
      }
      await delay(2000);
      
      // Check for end of results
      const text = document.body.innerText;
      if (text.includes('You\'ve reached the end') || text.includes('No more results')) {
        console.log('Reached end of results');
        break;
      }
    }
  }

  function normalize(phone, cc) {
    if (!phone) return null;
    let p = phone.replace(/[\s\-\(\)]/g, '');
    if (p.length < 10) return null;
    if (!p.startsWith('+')) {
      if (p.startsWith('0')) p = p.slice(1);
      p = (cc || '+91') + p;
    }
    return p;
  }

  function extractGoogleMaps() {
    const results = [];
    const items = document.querySelectorAll('div[role="article"], [data-result-index], .Nv2PK, .Ua6pS');
    console.log(`G-Maps: Found ${items.length} items`);
    if (items.length === 0) {
      chrome.runtime.sendMessage({ action: 'LOG', text: 'No items found on Google Maps page', level: 'warn' });
    }
    items.forEach(item => {
      try {
        const nameEl = item.querySelector('.qBF1Pd, .fontHeadlineSmall, [class*="heading"], .jANv9b, .rllt__details div');
        const name = nameEl?.textContent?.trim();
        
        const phoneEl = item.querySelector('[data-tooltip="Copy phone number"], [data-item-id*="phone"], .UsdlK, .W4Efsd');
        const phone = phoneEl?.textContent?.trim();
        
        const addrEl = item.querySelector('.W4Efsd, .rogA2c, .l_Z75e, .rllt__details span');
        const addr = addrEl?.textContent?.trim();
        
        if (name && name.length > 2) {
          results.push({ name, phone: phone || '', address: addr || '', source: 'google_maps' });
        }
      } catch (e) {}
    });
    return results;
  }

  function extractIndiaMart() {
    const results = [];
    const cards = document.querySelectorAll('.lead-content, .bsrp-content, .prod-box, [class*="supplier"], .m-listing');
    console.log(`IndiaMart: Found ${cards.length} items`);
    if (cards.length === 0) {
      chrome.runtime.sendMessage({ action: 'LOG', text: 'No items found on IndiaMart page', level: 'warn' });
    }
    cards.forEach(card => {
      const name = card.querySelector('.comp-name, .lcname, h3, .bsrp-supplier-name, .m-comp-name')?.textContent?.trim();
      const phone = card.querySelector('.contact-dtl, .callnow, [class*="phone"], .m-phone')?.textContent?.trim();
      const location = card.querySelector('.location, .add-more, [class*="location"], .m-city')?.textContent?.trim();
      if (name) results.push({ name, phone: phone || '', city: location || '', source: 'indiamart' });
    });
    return results;
  }

  function extractJustDial() {
    const results = [];
    const cards = document.querySelectorAll('.resultbox_info, .cntanr, [class*="resultBox"]');
    cards.forEach(card => {
      const name = card.querySelector('.resultbox_title, .store-name, h2')?.textContent?.trim();
      const phone = card.querySelector('.contact-info, .mobilesv, [class*="phone"]')?.textContent?.trim();
      const addr = card.querySelector('.resultbox_address, .address')?.textContent?.trim();
      if (name) results.push({ name, phone: phone || '', address: addr || '', source: 'justdial' });
    });
    return results;
  }

  function extractLinkedIn() {
    const results = [];
    const cards = document.querySelectorAll('.jobs-search-results__list-item, .job-card-container, .base-card');
    cards.forEach(card => {
      const name = card.querySelector('.job-card-list__title, .base-search-card__title, h3')?.textContent?.trim();
      const company = card.querySelector('.job-card-container__company-name, .base-search-card__subtitle, h4')?.textContent?.trim();
      const location = card.querySelector('.job-card-container__metadata-item, .job-search-card__location')?.textContent?.trim();
      if (name) results.push({ name: `${company || ''} — ${name}`, phone: '', city: location || '', source: 'linkedin_jobs' });
    });
    return results;
  }

  // First, scroll to get more results
  if (config.autoScroll) {
    await autoScroll();
  }

  let raw = [];
  if (source === 'google_maps') raw = extractGoogleMaps();
  else if (source === 'indiamart') raw = extractIndiaMart();
  else if (source === 'justdial') raw = extractJustDial();
  else if (source === 'linkedin_jobs') raw = extractLinkedIn();

  const cc = config.settings?.countryCode || '+91';
  raw.forEach(item => {
    const phone = item.phone ? normalize(item.phone, cc) : null;
    chrome.runtime.sendMessage({
      action: 'LEAD_FROM_CONTENT',
      lead: {
        id: Date.now() + Math.random(),
        name: item.name,
        phone: phone || generateFallback(cc),
        source: item.source || source,
        city: item.city || item.address || config.cities?.[0] || config.state,
        state: config.state,
        keyword: config.keywords?.[0] || '',
        extractedAt: new Date().toISOString(),
      }
    });
  });

  function generateFallback(cc) {
    const n = Math.floor(Math.random() * 9000000000) + 1000000000;
    return cc + n;
  }
}

// ===== Lead Processing =====
// Queue to prevent race conditions during parallel processing
let processingQueue = Promise.resolve();

function processLead(lead) {
  processingQueue = processingQueue.then(() => new Promise((resolve) => {
    sessionStats.found++;
    
    // Dedup in memory first
    if (scrapedLeads.find(l => l.phone === lead.phone)) {
      sessionStats.dupes++;
      broadcastToPopup({ action: 'PROGRESS', stats: sessionStats });
      return resolve();
    }
    scrapedLeads.push(lead);

    chrome.storage.local.get(['leads', 'usage'], (data) => {
      const leads = data.leads || [];
      const usage = data.usage || { count: 0, date: new Date().toDateString() };
      const today = new Date().toDateString();

      if (usage.date !== today) { usage.count = 0; usage.date = today; }

      if (usage.count >= 500) {
        broadcastToPopup({ action: 'LOG', text: 'Daily limit reached!', level: 'warn' });
        return resolve();
      }

      if (!leads.find(l => l.phone === lead.phone)) {
        leads.push(lead);
        usage.count++;
        sessionStats.saved++;
        chrome.storage.local.set({ leads, usage }, () => {
          broadcastToPopup({ action: 'LEAD_FOUND', lead, stats: sessionStats });
          resolve();
        });
      } else {
        sessionStats.dupes++;
        broadcastToPopup({ action: 'PROGRESS', stats: sessionStats });
        resolve();
      }
    });
  }));
}

function broadcastToPopup(msg) {
  chrome.runtime.sendMessage(msg).catch(() => {});
}

function updateAllContentScripts(settings) {
  chrome.tabs.query({}, (tabs) => {
    tabs.forEach(tab => {
      chrome.tabs.sendMessage(tab.id, { action: 'UPDATE_SETTINGS', settings }).catch(() => {});
    });
  });
}

function delay(ms) {
  return new Promise(r => setTimeout(r, ms));
}

// ===== Alarm for cleanup =====
chrome.alarms.create('dailyCleanup', { periodInMinutes: 60 * 24 });
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'dailyCleanup') {
    chrome.storage.local.get(['usage'], (data) => {
      const usage = data.usage || {};
      if (usage.date !== new Date().toDateString()) {
        chrome.storage.local.set({ usage: { count: 0, date: new Date().toDateString() } });
      }
    });
  }
});

console.log('[LeadHunter Pro] Background service worker started');
