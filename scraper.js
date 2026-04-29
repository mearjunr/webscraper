const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const NICHE = process.argv[2] || 'bridal boutique';
const LOCATION = process.argv[3] || 'Mumbai';
const SCROLL_PAUSE_MS = 1500;
const MAX_RESULTS = 50;

const SOCIAL_PATTERNS = [
  { platform: 'facebook', pattern: /facebook\.com\/([^/?&#"'\s]+)/ },
  { platform: 'instagram', pattern: /instagram\.com\/([^/?&#"'\s]+)/ },
  { platform: 'twitter', pattern: /twitter\.com\/([^/?&#"'\s]+)/ },
  { platform: 'youtube', pattern: /youtube\.com\/(channel|user|c)\/([^/?&#"'\s]+)/ },
  { platform: 'linkedin', pattern: /linkedin\.com\/(company|in)\/([^/?&#"'\s]+)/ },
];

const outBase = `results_${NICHE.replace(/\s+/g, '_')}_${LOCATION.replace(/\s+/g, '_')}`;
const jsonPath = path.join(__dirname, `${outBase}.json`);
const csvPath = path.join(__dirname, `${outBase}.csv`);

function extractSocialHandles(text) {
  const handles = {};
  for (const { platform, pattern } of SOCIAL_PATTERNS) {
    const match = text.match(pattern);
    if (match) handles[platform] = match[0];
  }
  return handles;
}

function toCsv(rows) {
  if (!rows.length) return '';
  const headers = ['name', 'phone', 'address', 'rating', 'reviews', 'facebook', 'instagram', 'twitter', 'youtube', 'linkedin'];
  const lines = [headers.join(',')];
  for (const r of rows) {
    const row = [
      `"${(r.name || '').replace(/"/g, '""')}"`,
      `"${(r.phone || '').replace(/"/g, '""')}"`,
      `"${(r.address || '').replace(/"/g, '""')}"`,
      `"${(r.rating || '').replace(/"/g, '""')}"`,
      `"${(r.reviews || '').replace(/"/g, '""')}"`,
      `"${(r.social?.facebook || '').replace(/"/g, '""')}"`,
      `"${(r.social?.instagram || '').replace(/"/g, '""')}"`,
      `"${(r.social?.twitter || '').replace(/"/g, '""')}"`,
      `"${(r.social?.youtube || '').replace(/"/g, '""')}"`,
      `"${(r.social?.linkedin || '').replace(/"/g, '""')}"`,
    ];
    lines.push(row.join(','));
  }
  return lines.join('\n');
}

function saveResults(results) {
  fs.writeFileSync(jsonPath, JSON.stringify(results, null, 2), 'utf-8');
  try {
    fs.writeFileSync(csvPath, toCsv(results), 'utf-8');
  } catch (err) {
    if (err.code === 'EBUSY') {
      console.warn('  [warn] CSV is open in another program — close Excel to update it. JSON is saved.');
    } else {
      throw err;
    }
  }
}

function loadExistingResults() {
  if (!fs.existsSync(jsonPath)) return [];
  try {
    return JSON.parse(fs.readFileSync(jsonPath, 'utf-8'));
  } catch {
    return [];
  }
}

async function autoScroll(page, containerSelector) {
  let stableCount = 0;
  let prevCount = 0;
  while (stableCount < 3) {
    await page.evaluate((sel) => {
      const el = document.querySelector(sel);
      if (el) el.scrollTop += 1000;
    }, containerSelector);
    await page.waitForTimeout(SCROLL_PAUSE_MS);
    const count = await page.$$eval(
      `${containerSelector} a[href*="/maps/place/"]`,
      (els) => els.length
    );
    if (count === prevCount) {
      stableCount++;
    } else {
      stableCount = 0;
      prevCount = count;
    }
  }
}

async function scrapePlace(page, url) {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(1500);

  const hasWebsite = await page.locator('a[data-item-id="authority"]').count();
  if (hasWebsite > 0) return null;

  const name = await page.locator('h1').first().textContent().catch(() => '');
  const phone = await page.locator('[data-item-id^="phone"]').first().textContent().catch(() => '');
  const address = await page.locator('[data-item-id="address"]').first().textContent().catch(() => '');
  const rating = await page.locator('div[jsaction*="pane.rating"] span[aria-hidden="true"]').first().textContent().catch(() => '');
  const reviewsAttr = await page.locator('span[aria-label*="review"]').first().getAttribute('aria-label').catch(() => '');
  const social = extractSocialHandles(await page.content());

  return {
    name: name.trim(),
    phone: phone.trim(),
    address: address.trim(),
    rating: rating.trim(),
    reviews: reviewsAttr ? reviewsAttr.trim() : '',
    social,
    url,
  };
}

(async () => {
  const query = `${NICHE} in ${LOCATION}`;

  const existing = loadExistingResults();
  const seenUrls = new Set(existing.map((r) => r.url).filter(Boolean));
  const seenNames = new Set(existing.map((r) => r.name?.trim().toLowerCase()).filter(Boolean));
  const results = [...existing];

  console.log(`\nSearching Google Maps for: "${query}"`);
  console.log(`Resuming from ${existing.length} previously saved results.`);
  console.log(`Max total: ${MAX_RESULTS}\n`);

  const browser = await chromium.launch({ headless: false, slowMo: 30 });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'en-US' });
  const page = await context.newPage();

  try {
    await page.goto(`https://www.google.com/maps/search/${encodeURIComponent(query)}`, {
      waitUntil: 'domcontentloaded',
      timeout: 60000,
    });
    await page.waitForTimeout(2000);

    const consentBtn = page.locator('button:has-text("Accept all"), button:has-text("Reject all")').first();
    if (await consentBtn.isVisible().catch(() => false)) {
      await consentBtn.click();
      await page.waitForTimeout(1000);
    }

    const resultsPane = 'div[role="feed"]';
    await page.waitForSelector(resultsPane, { timeout: 15000 });

    console.log('Scrolling to load all listings...');
    await autoScroll(page, resultsPane);

    // Collect all unique place URLs — avoids stale ElementHandle issues
    const placeUrls = await page.$$eval(
      `${resultsPane} a[href*="/maps/place/"]`,
      (els) => [...new Set(els.map((el) => el.href))]
    );

    console.log(`Found ${placeUrls.length} unique listings.\n`);

    let processed = 0;
    for (const url of placeUrls) {
      if (results.length >= MAX_RESULTS) break;

      if (seenUrls.has(url)) {
        process.stdout.write(`[skip-url] `);
        console.log(url.split('/').slice(-1)[0]);
        continue;
      }
      seenUrls.add(url);

      processed++;
      process.stdout.write(`[${processed}/${placeUrls.length}] Checking ... `);

      let data = null;
      try {
        data = await scrapePlace(page, url);
      } catch (err) {
        console.log(`error: ${err.message}`);
        continue;
      }

      if (data) {
        const nameKey = data.name.trim().toLowerCase();
        if (seenNames.has(nameKey)) {
          console.log(`✗ ${data.name} — duplicate name, skipped`);
        } else {
          seenNames.add(nameKey);
          console.log(`✓ ${data.name} — captured`);
          results.push(data);
          saveResults(results);
        }
      } else {
        console.log(`✗ has website — skipped`);
      }
    }
  } catch (err) {
    console.error(`\nFatal error: ${err.message}`);
  } finally {
    await browser.close();
  }

  console.log(`\n--- Done ---`);
  console.log(`Total no-website businesses: ${results.length}`);
  console.log(`  JSON → ${jsonPath}`);
  console.log(`  CSV  → ${csvPath}`);
})();
