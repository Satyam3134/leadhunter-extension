# LeadHunter Pro - Chrome Extension

> Extract clean, ready-to-use business leads in 1 click. Export to CSV or send to CRM/WhatsApp.

## 🚀 Installation

### Method 1: Load as Unpacked Extension (Developer Mode)

1. Download and extract this folder
2. Open Chrome → go to `chrome://extensions/`
3. Toggle **Developer Mode** ON (top right)
4. Click **"Load unpacked"**
5. Select the `leadhunter-extension` folder
6. The extension icon appears in your toolbar ✅

### Method 2: Pin the Extension
- Click the puzzle piece icon in Chrome toolbar
- Pin "LeadHunter Pro" for quick access

---

## 📖 How to Use

### From the Popup (Main Method)
1. Click the LeadHunter Pro icon in toolbar
2. **Extract Tab:**
   - Type keywords (e.g., `steel supplier, hardware, chemicals`) and press Enter/comma
   - Select State → pick one or more cities (Ctrl+click for multi)
   - Check which sources to scrape
   - Set max leads per source
   - Click **Start Extraction**
3. **Leads Tab:** View, search, filter, delete leads
4. **Export Tab:** Download CSV, copy to clipboard, send via WhatsApp, or push to webhook/CRM

### From the Floating Button (While Browsing)
- A floating "LeadHunter" button appears on supported sites
- Click it to open a side panel
- Hit "Start Scraping" to extract from the current page
- Export directly from the panel

---

## 🌐 Supported Sources

| Source | What's Extracted |
|--------|-----------------|
| Google Maps | Business name, phone, address, rating |
| Bing Maps | Business name, phone, address |
| IndiaMart | Supplier name, phone, location, category |
| JustDial | Name, phone, address, rating |
| LinkedIn | Job title, company, location (Jobs/Hiring mode) |
| Other Maps | Business name, phone |

---

## 📤 Export Options

- **CSV** — Download as spreadsheet-ready file
- **Clipboard** — Copy CSV to paste anywhere
- **WhatsApp** — Opens WhatsApp Web with pre-filled messages
- **Webhook / CRM** — POST JSON payload to any URL

---

## ⚙️ Settings

Access via the gear icon in the popup:
- **Delay between requests** — Lower = faster, higher = safer (300–3000ms)
- **Max pages per source** — How deep to paginate
- **Country code** — Default `+91` for India
- **Show floating button** — Toggle on/off

---

## 📊 Data Format

```csv
Name,Phone,Source,Location,Category
ABC Traders,+919876543210,IndiaMart,"Delhi, Delhi",Trading
XYZ Pvt Ltd,+919812345678,JustDial,"Mumbai, Maharashtra",Manufacturing
```

---

## 🔒 Privacy

- All data stored **locally** in Chrome storage
- No data sent to any server (unless you configure a webhook)
- Free plan: 50 leads/day limit (tracked locally)

---

## 💸 Plans

| Feature | Free | Pro |
|---------|------|-----|
| Leads/day | 50 | Unlimited |
| Sources | All | All |
| Export | CSV, Clipboard | CSV, WhatsApp, Webhook |
| Speed | Normal | Faster |

---

## 📁 File Structure

```
leadhunter-extension/
├── manifest.json          # Extension config
├── popup/
│   ├── popup.html         # Main popup UI
│   ├── popup.css          # Premium styles
│   └── popup.js           # All popup logic
├── background/
│   └── background.js      # Service worker (scraping orchestration)
├── content/
│   └── content.js         # Injected into web pages
├── styles/
│   └── content.css        # Styles for floating button & panel
└── assets/
    ├── icon16.png
    ├── icon48.png
    └── icon128.png
```

---

## ⚠️ Notes

- Some sites (IndiaMart, JustDial) mask phone numbers — the extension tries to auto-click "View Number"
- Google Maps DOM changes frequently — selectors may need updates
- Scrape responsibly — use delays to avoid being blocked
- LinkedIn scraping is for publicly visible job postings only

---

Built with ❤️ | LeadHunter Pro v1.0
