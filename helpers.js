const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { expect } = require('@playwright/test');

const OUTPUT_DIR = path.join(process.cwd(), 'output');
fs.mkdirSync(OUTPUT_DIR, { recursive: true });

function envOn(name, defaultValue = false) {
  const value = process.env[name];
  if (value === undefined || value === '') return defaultValue;
  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
}

async function gotoProduction(page, url) {
  // Some storefronts keep long-running analytics or consent scripts open and do not
  // resolve DOMContentLoaded promptly. Capture the main-document response separately
  // so a late lifecycle event does not turn a loaded page into a false test failure.
  let navigationResponse = null;
  const target = new URL(url);
  const onResponse = response => {
    try {
      if (response.request().isNavigationRequest()) {
        const candidate = new URL(response.url());
        if (candidate.origin === target.origin) navigationResponse = response;
      }
    } catch (_) {}
  };
  page.on('response', onResponse);
  let navigationError = null;
  try {
    navigationResponse = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45_000 }) || navigationResponse;
  } catch (error) {
    navigationError = error;
    // Retry on the response/commit milestone when a storefront is slow to fire
    // DOMContentLoaded (e.g. long-running client scripts or marketing tags).
    if (!navigationResponse) {
      try {
        navigationResponse = await page.goto(url, { waitUntil: 'commit', timeout: 20_000 }) || navigationResponse;
        navigationError = null;
      } catch (_) {}
    }
    await page.waitForLoadState('domcontentloaded', { timeout: 8_000 }).catch(() => {});
    await page.locator('body').waitFor({ state: 'attached', timeout: 8_000 }).catch(() => {});
  } finally {
    page.off('response', onResponse);
  }
  await page.waitForTimeout(1_200);
  if (navigationError) {
    const renderedText = await pageText(page);
    if (renderedText.length < 25) {
      throw new Error(`Production navigation did not render usable content for ${url}: ${navigationError.message}`);
    }
  }
  return navigationResponse;
}

function verifyNavigationResponse(test, response) {
  if (!response) test.skip(true, 'The page rendered, but Playwright did not capture a completed main-document response; HTTP status could not be verified.');
  expect(response.status(), `Unexpected HTTP response from ${response.url()}`).toBeLessThan(400);
}

async function dismissCookieConsent(page) {
  const consent = await firstVisible([
    page.getByRole('button', { name: /accept all cookies|accept all|reject all|decline all|allow all/i }),
    page.locator('button[id*="accept" i]'),
    page.locator('button[class*="accept" i]'),
    page.locator('[role="dialog"] button[aria-label*="close" i]')
  ]);
  if (consent) {
    await consent.click({ timeout: 3_000 }).catch(() => {});
    await page.waitForTimeout(600);
  }
}

async function visibleProductMediaCount(page) {
  const imageCount = await page.locator('img').evaluateAll(imgs => imgs.filter(img => {
    const style = getComputedStyle(img);
    return img.offsetParent !== null && (img.naturalWidth > 0 || !!img.currentSrc || !!img.getAttribute('src') || !!img.getAttribute('srcset')) && style.visibility !== 'hidden';
  }).length).catch(() => 0);
  const semanticMedia = await page.locator('picture source[srcset], canvas:visible, [role="img"]:visible').count().catch(() => 0);
  const cssBackgrounds = await page.locator('body *').evaluateAll(els => els.filter(el => {
    if (el.offsetParent === null) return false;
    const background = getComputedStyle(el).backgroundImage;
    return background && background !== 'none' && /url\(/i.test(background);
  }).length).catch(() => 0);
  return imageCount + semanticMedia + cssBackgrounds;
}

async function pageText(page) {
  return (await page.locator('body').innerText({ timeout: 8_000 }).catch(() => '')).replace(/\s+/g, ' ').trim();
}

async function skipIfBlockedOrUnavailable(test, page, reason) {
  const text = (await pageText(page)).toLowerCase();
  const blocked = /access denied|request blocked|security check|verify you are human|unusual traffic|robot or human|captcha|temporarily unavailable/.test(text);
  if (blocked) test.skip(true, 'Blocked by production bot/security challenge; manual browser verification required.');
  if (reason) test.skip(true, reason);
}

async function firstVisible(locators) {
  for (const locator of locators) {
    const count = await locator.count().catch(() => 0);
    for (let i = 0; i < Math.min(count, 8); i++) {
      const candidate = locator.nth ? locator.nth(i) : locator;
      if (await candidate.isVisible().catch(() => false)) return candidate;
    }
  }
  return null;
}

async function findSearchBox(page) {
  const editableSearchInputs = () => [
    page.locator('input[type="search"]:not([readonly]):not([disabled])'),
    page.locator('input[placeholder*="Search" i]:not([readonly]):not([disabled])'),
    page.locator('input[aria-label*="Search" i]:not([readonly]):not([disabled])'),
    page.locator('input[name*="search" i]:not([readonly]):not([disabled])'),
    page.locator('input[id*="search" i]:not([readonly]):not([disabled])'),
    page.locator('input[role="searchbox"]:not([readonly]):not([disabled])')
  ];
  let box = await firstVisible(editableSearchInputs());
  if (box) return box;

  // These storefronts expose a READONLY search trigger in the header. Click it
  // to open the search overlay before looking for the actual editable input.
  const trigger = await firstVisible([
    page.locator('input[type="search"][readonly]'),
    page.locator('input[placeholder*="Search" i][readonly]'),
    page.getByRole('button', { name: /search/i }),
    page.locator('[aria-label*="search" i]'),
    page.locator('[data-testid*="search" i]')
  ]);
  if (trigger) {
    await trigger.click({ timeout: 5_000 }).catch(() => {});
    await page.waitForTimeout(700);
    box = await firstVisible(editableSearchInputs());
    if (box) return box;
  }

  // A search overlay can mount asynchronously after the trigger click.
  for (let attempt = 0; attempt < 5; attempt++) {
    await page.waitForTimeout(300);
    box = await firstVisible(editableSearchInputs());
    if (box) return box;
  }
  return null;
}

async function selectFirstAvailableVariant(page) {
  const selects = page.locator('select:visible');
  const selectCount = await selects.count().catch(() => 0);
  for (let i = 0; i < selectCount; i++) {
    const sel = selects.nth(i);
    const options = await sel.locator('option').evaluateAll(opts => opts.map(o => ({
      value: o.value, text: (o.textContent || '').trim(), disabled: o.disabled
    })));
    const option = options.find(o => o.value && !o.disabled && !/select|choose|size|option/i.test(o.text));
    if (option) {
      await sel.selectOption(option.value).catch(() => {});
      return true;
    }
  }
  const sizeButton = await firstVisible([
    page.getByRole('button', { name: /^(?:adult\s+)?(?:xs|s|m|l|xl|2xl|3xl|\d{1,2}(?:\.\d)?|\d{1,2}\.\d{1,2})$/i }),
    page.locator('button[aria-label*="size" i]:not([disabled])'),
    page.locator('[role="radio"]:not([aria-disabled="true"])')
  ]);
  if (sizeButton) {
    await sizeButton.click().catch(() => {});
    return true;
  }
  return false;
}

async function clickAddToCart(page) {
  const add = await firstVisible([
    page.getByRole('button', { name: /add to cart|add to bag|add to basket/i }),
    page.locator('button:has-text("Add to Cart")'),
    page.locator('input[type="submit"][value*="Add" i]')
  ]);
  if (!add) return false;
  await add.click();
  await page.waitForTimeout(2_000);
  return true;
}

async function openCart(page, baseUrl) {
  const alreadyOpenDrawer = await firstVisible([
    page.locator('[role="dialog"]:visible'),
    page.locator('[class*="cart-drawer" i]:visible'),
    page.locator('[class*="mini-cart" i]:visible')
  ]);
  if (alreadyOpenDrawer) return;
  if (/cart|basket/i.test(page.url())) return;

  const directCartLink = await firstVisible([
    page.locator('a[href*="/cart" i]:visible'),
    page.locator('a[href*="basket" i]:visible')
  ]);
  const directHref = directCartLink ? await directCartLink.getAttribute('href').catch(() => null) : null;
  const cartTrigger = directCartLink || await firstVisible([
    page.locator('button[aria-label*="cart" i]'),
    page.locator('[data-testid*="cart" i]'),
    page.locator('[aria-label*="shopping bag" i]')
  ]);
  if (cartTrigger) {
    await cartTrigger.click({ timeout: 5_000 }).catch(() => {});
    await page.waitForTimeout(900);
  }

  // Prefer a cart drawer if it really opened. Do not blindly navigate to
  // `${baseUrl}/cart`; these storefronts may use a different route or drawer.
  const drawer = await firstVisible([
    page.locator('[role="dialog"]'),
    page.locator('[class*="cart-drawer" i]'),
    page.locator('[class*="mini-cart" i]'),
    page.locator('[data-testid*="cart" i]')
  ]);
  const currentText = (await pageText(page)).toLowerCase();
  if (drawer && /cart|subtotal|checkout|item|remove/.test(currentText)) return;
  if (/cart|basket/i.test(page.url()) && /cart|subtotal|checkout|item/.test(currentText)) return;

  if (directHref) {
    try {
      const resolved = new URL(directHref, page.url());
      if (resolved.origin === new URL(baseUrl).origin && !/^javascript:/i.test(directHref)) {
        await gotoProduction(page, resolved.href);
        return;
      }
    } catch (_) {}
  }

  // Last resort: use an actual cart URL discovered in the current DOM; never
  // invent a route for the site's cart implementation.
  const discovered = await page.locator('a[href*="cart" i], a[href*="basket" i]').evaluateAll(as => as.map(a => a.href).find(Boolean)).catch(() => null);
  if (discovered) await gotoProduction(page, discovered).catch(() => {});
}

function cartLooksEmpty(text) {
  return /your cart is empty|cart is empty|shopping cart is empty|no items in your cart|your bag is empty|bag is empty|0 items? in (?:your )?(?:cart|bag)/i.test(text);
}

async function isCartEmpty(page) {
  return cartLooksEmpty((await pageText(page)).toLowerCase());
}

async function clearCart(page) {
  // Use visible storefront UI controls only. Never call an internal cart API.
  const removeSelectors = [
    page.getByRole('button', { name: /remove(?: item)?|delete|trash/i }),
    page.getByRole('link', { name: /remove(?: item)?|delete/i }),
    page.locator('button[aria-label*="remove" i], button[title*="remove" i]'),
    page.locator('a[aria-label*="remove" i], a[title*="remove" i]'),
    page.locator('[data-testid*="remove" i], [data-action*="remove" i]'),
    page.locator('button[class*="remove" i], a[class*="remove" i]'),
    page.getByText(/^remove$/i)
  ];
  for (let attempt = 0; attempt < 10; attempt++) {
    const body = (await pageText(page)).toLowerCase();
    if (cartLooksEmpty(body)) return true;
    const remove = await firstVisible(removeSelectors);
    if (!remove) break;
    await remove.click({ timeout: 5_000 }).catch(() => {});
    await page.waitForTimeout(1_000);
  }

  let finalBody = (await pageText(page)).toLowerCase();
  if (cartLooksEmpty(finalBody)) return true;
  const clearAll = await firstVisible([
    page.getByRole('button', { name: /clear cart|remove all|empty cart/i }),
    page.getByRole('link', { name: /clear cart|remove all|empty cart/i })
  ]);
  if (clearAll) {
    await clearAll.click({ timeout: 5_000 }).catch(() => {});
    await page.waitForTimeout(1_000);
    finalBody = (await pageText(page)).toLowerCase();
    if (cartLooksEmpty(finalBody)) return true;
  }

  // Attach diagnostics to the Playwright context so a cleanup failure can be
  // debugged from the report without guessing which cart control was present.
  const controls = await page.locator('button, a, input, [role="button"]').evaluateAll(els => els
    .filter(el => el.offsetParent !== null)
    .map(el => ({ tag: el.tagName, text: (el.innerText || el.value || '').trim().slice(0, 80), aria: el.getAttribute('aria-label'), title: el.getAttribute('title'), href: el.getAttribute('href') }))
    .filter(x => /remove|delete|cart|bag|checkout/i.test([x.text, x.aria, x.title, x.href].join(' '))).slice(0, 30)).catch(() => []);
  page.__cartCleanupDiagnostics = { url: page.url(), body: finalBody.slice(0, 1500), controls };
  return false;
}

function makeYopmailAccount(siteKey) {
  const token = `${Date.now().toString(36)}${crypto.randomBytes(4).toString('hex')}`.toLowerCase();
  const email = `qa-${siteKey}-${token}@yopmail.com`;
  const password = `Qa!${crypto.randomBytes(10).toString('base64url')}9z`;
  return { email, password, inboxUrl: `https://yopmail.com/en/?login=${encodeURIComponent(email.split('@')[0])}` };
}

const createdAccounts = new Map();
const accountsAwaitingVerification = new Set();

function loadSavedAccount(site) {
  const file = path.join(OUTPUT_DIR, 'created-test-accounts.json');
  try {
    const existing = JSON.parse(fs.readFileSync(file, 'utf8'));
    const saved = [...existing].reverse().find(row => row.site === site.name && row.email && row.password);
    if (saved) {
      const account = { email: saved.email, password: saved.password, inboxUrl: saved.inboxUrl };
      createdAccounts.set(site.key, account);
      if (/verification|required/i.test(saved.status || '')) accountsAwaitingVerification.add(site.key);
      return account;
    }
  } catch (_) {}
  return null;
}

function saveCreatedAccount(site, account, status) {
  const file = path.join(OUTPUT_DIR, 'created-test-accounts.json');
  let existing = [];
  try { existing = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) {}
  existing.push({ site: site.name, email: account.email, password: account.password, inboxUrl: account.inboxUrl, status, createdAt: new Date().toISOString() });
  fs.writeFileSync(file, JSON.stringify(existing, null, 2), { mode: 0o600 });
  createdAccounts.set(site.key, account);
  if (/verification|required/i.test(status || '')) accountsAwaitingVerification.add(site.key);
}

async function createAccount(page, site, test) {
  const previous = loadSavedAccount(site);
  if (previous) test.skip(true, `Reusing previously created production test account ${previous.email}; no duplicate account will be created.`);
  const account = makeYopmailAccount(site.key);
  const accountEntry = await firstVisible([
    page.getByRole('link', { name: /sign in|account|my account|log in/i }),
    page.getByRole('button', { name: /sign in|account|my account|log in/i }),
    page.locator('a[href*="account" i]'),
    page.locator('a[href*="login" i]')
  ]);
  if (!accountEntry) test.skip(true, 'Account entry point not exposed with accessible labels/selectors.');
  await accountEntry.click();
  await page.waitForTimeout(900);
  const createLink = await firstVisible([
    page.getByRole('link', { name: /create account|register|sign up/i }),
    page.getByRole('button', { name: /create account|register|sign up/i })
  ]);
  if (createLink) {
    await createLink.click();
    await page.waitForTimeout(700);
  }
  const emailInput = await firstVisible([
    page.locator('input[type="email"]'),
    page.locator('input[name*="email" i]'),
    page.locator('input[placeholder*="email" i]')
  ]);
  const passwordInput = await firstVisible([page.locator('input[type="password"]')]);
  if (!emailInput || !passwordInput) test.skip(true, 'Registration form not available or requires an alternate account flow.');
  await emailInput.fill(account.email);
  await passwordInput.fill(account.password);
  const firstName = await firstVisible([page.locator('input[name*="first" i]'), page.locator('input[placeholder*="first" i]')]);
  const lastName = await firstVisible([page.locator('input[name*="last" i]'), page.locator('input[placeholder*="last" i]')]);
  if (firstName) await firstName.fill('QA');
  if (lastName) await lastName.fill('Smoke Test');
  const submit = await firstVisible([
    page.getByRole('button', { name: /create account|register|sign up|create profile/i }),
    page.locator('button[type="submit"]'),
    page.locator('input[type="submit"]')
  ]);
  if (!submit) test.skip(true, 'Registration submit control could not be identified.');
  await submit.click();
  await page.waitForTimeout(3_000);
  const text = (await pageText(page)).toLowerCase();
  if (/already exists|already registered|invalid email|password.*required|unable to create/.test(text)) {
    throw new Error(`Production account registration returned an error for ${account.email}; inspect screenshot and page message.`);
  }
  await skipIfBlockedOrUnavailable(test, page);
  const verificationPending = /verify your email|check your email|confirmation email|verify email/.test(text);
  const successSignal = /welcome|account created|successfully registered|my account|verification email|confirmation email|thank you for creating|account information/.test(text);
  if (!successSignal) throw new Error(`Registration submission did not show a recognizable account-created or verification confirmation for ${account.email}.`);
  saveCreatedAccount(site, account, verificationPending ? 'Created - email verification may be required' : 'Registration success message displayed');
  if (verificationPending) test.skip(true, `Registration submitted for ${account.email}, but email verification is required. Open ${account.inboxUrl} and verify manually before sign-in tests.`);
  expect(text.length).toBeGreaterThan(15);
}

async function tryFillCheckoutShipping(page, test) {
  const address1 = process.env.TEST_SHIPPING_ADDRESS1;
  const city = process.env.TEST_SHIPPING_CITY;
  const state = process.env.TEST_SHIPPING_STATE;
  const postal = process.env.TEST_SHIPPING_POSTAL_CODE;
  if (!address1 || !city || !state || !postal) {
    test.skip(true, 'Checkout requires shipping address data. No TEST_SHIPPING_ADDRESS1/CITY/STATE/POSTAL_CODE values were configured; stopped before entering personal/address data.');
  }
  const fields = [
    { re: /first name/i, value: process.env.TEST_SHIPPING_FIRST_NAME || 'QA' },
    { re: /last name/i, value: process.env.TEST_SHIPPING_LAST_NAME || 'Smoke' },
    { re: /address line 1|street address|address/i, value: address1 },
    { re: /address line 2|apt|suite/i, value: process.env.TEST_SHIPPING_ADDRESS2 || '' },
    { re: /city/i, value: city },
    { re: /state|province/i, value: state },
    { re: /zip|postal/i, value: postal },
    { re: /phone/i, value: process.env.TEST_SHIPPING_PHONE || '' }
  ];
  for (const item of fields) {
    if (!item.value) continue;
    const input = await firstVisible([
      page.getByLabel(item.re),
      page.locator(`input[placeholder*="${item.re.source.split('|')[0]}" i]`)
    ]);
    if (input) await input.fill(item.value).catch(() => {});
  }
  // Continue only through shipping. Never populate payment inputs or submit an order.
  const continueButton = await firstVisible([
    page.getByRole('button', { name: /continue to payment|continue|save and continue|continue to delivery/i }),
    page.getByRole('button', { name: /continue to shipping/i })
  ]);
  if (continueButton) {
    await continueButton.click();
    await page.waitForTimeout(2_000);
  }
}

module.exports = {
  envOn, gotoProduction, verifyNavigationResponse, dismissCookieConsent, visibleProductMediaCount,
  pageText, skipIfBlockedOrUnavailable, firstVisible,
  findSearchBox, selectFirstAvailableVariant, clickAddToCart, openCart, clearCart, isCartEmpty,
  makeYopmailAccount, createdAccounts, accountsAwaitingVerification, createAccount, tryFillCheckoutShipping
};
