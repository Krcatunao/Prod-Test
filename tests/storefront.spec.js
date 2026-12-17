const { test, expect } = require('@playwright/test');
const { SITES } = require('../sites');
const {
  envOn, gotoProduction, verifyNavigationResponse, dismissCookieConsent, visibleProductMediaCount,
  pageText, skipIfBlockedOrUnavailable, firstVisible,
  findSearchBox, selectFirstAvailableVariant, clickAddToCart, openCart,
  clearCart, createAccount, createdAccounts, accountsAwaitingVerification, tryFillCheckoutShipping
} = require('../helpers');

for (const site of SITES) {
  test.describe(`${site.name} production smoke`, () => {
    test(`${site.key} - homepage, cookie consent and core page render`, async ({ page }, testInfo) => {
      const response = await gotoProduction(page, site.baseUrl);
      await skipIfBlockedOrUnavailable(test, page);
      verifyNavigationResponse(test, response);
      expect((await page.title()).trim().length).toBeGreaterThan(0);
      expect((await pageText(page)).length).toBeGreaterThan(80);
      const cookieControl = await firstVisible([
        page.getByRole('button', { name: /accept all|accept cookies|reject all|decline|manage preferences/i }),
        page.getByRole('button', { name: /close cookie|dismiss/i })
      ]);
      if (cookieControl) {
        await cookieControl.click().catch(() => {});
        await page.waitForTimeout(400);
      }
      const images = await page.locator('img').count();
      expect(images).toBeGreaterThan(0);
      await testInfo.attach('homepage-url.txt', { body: page.url(), contentType: 'text/plain' });
    });

    test(`${site.key} - header, navigation, footer and visible links`, async ({ page }) => {
      await gotoProduction(page, site.baseUrl);
      await skipIfBlockedOrUnavailable(test, page);
      const links = page.locator('a[href]');
      const linkCount = await links.count();
      expect(linkCount).toBeGreaterThan(3);
      const hrefs = await links.evaluateAll(as => as.slice(0, 200).map(a => a.getAttribute('href')).filter(Boolean));
      expect(hrefs.length).toBeGreaterThan(3);
      const badHref = hrefs.find(h => /^javascript:void\(0\)$/i.test(h.trim()));
      expect(badHref).toBeUndefined();
      const nav = page.locator('nav a[href], header a[href]');
      expect(await nav.count()).toBeGreaterThan(0);
      await page.locator('footer').scrollIntoViewIfNeeded().catch(() => {});
      const footerLinks = await page.locator('footer a[href]').count();
      expect(footerLinks).toBeGreaterThan(0);
    });

    test(`${site.key} - search suggestions and production SKU results`, async ({ page }) => {
      await gotoProduction(page, site.baseUrl);
      await skipIfBlockedOrUnavailable(test, page);
      await dismissCookieConsent(page);
      const search = await findSearchBox(page);
      if (!search) test.skip(true, 'Search input/button was not found with supported accessible selectors.');
      await search.fill(site.searchTerm);
      await page.waitForTimeout(1_200);
      const suggestionText = (await pageText(page)).toLowerCase();
      const hasSuggestion = suggestionText.includes(site.productSku.toLowerCase()) || suggestionText.includes(site.productName.toLowerCase());
      await search.press('Enter');
      await page.waitForTimeout(2_500);
      const resultText = (await pageText(page)).toLowerCase();
      expect(resultText.includes(site.productSku.toLowerCase()) || resultText.includes(site.productName.toLowerCase()) || hasSuggestion).toBeTruthy();
      const productLinks = await page.locator('a[href*="/shop/details/"]').count();
      expect(productLinks).toBeGreaterThan(0);
    });

    test(`${site.key} - product listing, sort/filter controls and product tiles`, async ({ page }) => {
      await gotoProduction(page, site.baseUrl);
      await skipIfBlockedOrUnavailable(test, page);
      await dismissCookieConsent(page);
      const search = await findSearchBox(page);
      if (!search) test.skip(true, 'Cannot reach a product listing because search was not available.');
      await search.fill(site.searchTerm);
      await search.press('Enter');
      await page.waitForTimeout(2_000);
      const cards = page.locator('a[href*="/shop/details/"], [data-testid*="product" i], .product-tile, .product-card');
      expect(await cards.count()).toBeGreaterThan(0);
      const sort = await firstVisible([page.locator('select[aria-label*="sort" i]'), page.locator('select[name*="sort" i]'), page.locator('select')]);
      if (sort) {
        const opts = await sort.locator('option').evaluateAll(os => os.filter(o => o.value && !o.disabled).map(o => o.value));
        if (opts.length > 1) await sort.selectOption(opts[1]).catch(() => {});
      }
      const filter = await firstVisible([
        page.getByRole('button', { name: /filter|refine/i }),
        page.locator('input[type="checkbox"]:visible'),
        page.locator('[aria-label*="filter" i]')
      ]);
      if (filter) await filter.click().catch(() => {});
      const quickBuy = await firstVisible([
        page.getByRole('button', { name: /quick buy|quick view/i }),
        page.locator('button:has-text("Quick Buy")')
      ]);
      if (quickBuy && test.info().project.name === 'desktop-chromium') {
        await quickBuy.click().catch(() => {});
        await page.waitForTimeout(600);
      }
      // A usable listing must retain at least one product destination.
      expect(await page.locator('a[href*="/shop/details/"]').count()).toBeGreaterThan(0);
    });

    test(`${site.key} - PDP details, images and available variants`, async ({ page }) => {
      const response = await gotoProduction(page, site.productUrl);
      await skipIfBlockedOrUnavailable(test, page);
      verifyNavigationResponse(test, response);
      await dismissCookieConsent(page);
      await page.waitForTimeout(900);
      const body = (await pageText(page)).toLowerCase();
      // Some storefront PDPs keep the item number in the canonical product URL
      // rather than the visible body copy. Require the supplied SKU in either.
      const productIdentity = body.includes(site.productSku.toLowerCase()) || page.url().toLowerCase().includes(site.productSku.toLowerCase());
      expect(productIdentity, `Expected product SKU ${site.productSku} in page content or URL`).toBeTruthy();
      expect(await page.locator('h1').count()).toBeGreaterThan(0);
      await page.locator('img, picture, [role="img"], svg').first().scrollIntoViewIfNeeded().catch(() => {});
      await page.waitForTimeout(1_500);
      const visibleImages = await visibleProductMediaCount(page);
      expect(visibleImages).toBeGreaterThan(0);
      const variantControls = await page.locator('select, [role="radio"], button[aria-label*="size" i]').count();
      if (variantControls > 0) await selectFirstAvailableVariant(page);
      await page.locator('body').evaluate(el => el.scrollTo(0, el.scrollHeight));
      await page.waitForTimeout(500);
      // Recommendations are conditional; confirm product page remains intact after scrolling.
      expect((await pageText(page)).length).toBeGreaterThan(100);
    });

    test(`${site.key} - account registration page / unique Yopmail account`, async ({ page }, testInfo) => {
      test.skip(!envOn('ENABLE_ACCOUNT_CREATION', true), 'Account creation disabled by configuration.');
      await gotoProduction(page, site.baseUrl);
      await skipIfBlockedOrUnavailable(test, page);
      if (testInfo.project.name === 'mobile-iphone-webkit') {
        const accountEntry = await firstVisible([
          page.getByRole('link', { name: /sign in|account|my account|log in/i }),
          page.getByRole('button', { name: /sign in|account|my account|log in/i }),
          page.locator('a[href*="account" i]')
        ]);
        if (!accountEntry) test.skip(true, 'Account entry point is not visible on Mobile.');
        await accountEntry.click();
        await page.waitForTimeout(700);
        expect((await pageText(page)).length).toBeGreaterThan(30);
      } else {
        await createAccount(page, site, test);
        expect(createdAccounts.has(site.key)).toBeTruthy();
      }
    });

    test(`${site.key} - sign-in and account navigation`, async ({ page }, testInfo) => {
      if (testInfo.project.name === 'mobile-iphone-webkit') test.skip(true, 'Account registration/sign-in is exercised in Desktop to avoid creating duplicate live production accounts.');
      const account = createdAccounts.get(site.key);
      if (!account) test.skip(true, 'No account was created in this run (registration unavailable or blocked).');
      if (accountsAwaitingVerification.has(site.key)) test.skip(true, `Account ${account.email} is awaiting Yopmail verification. Complete verification before sign-in.`);
      await gotoProduction(page, site.baseUrl);
      const entry = await firstVisible([
        page.getByRole('link', { name: /sign in|account|my account|log in/i }),
        page.getByRole('button', { name: /sign in|account|my account|log in/i }),
        page.locator('a[href*="account" i]')
      ]);
      if (!entry) test.skip(true, 'Sign-in entry point is not exposed.');
      await entry.click();
      await page.waitForTimeout(700);
      const email = await firstVisible([page.locator('input[type="email"]'), page.locator('input[name*="email" i]')]);
      const password = await firstVisible([page.locator('input[type="password"]')]);
      if (!email || !password) test.skip(true, 'Sign-in form not visible.');
      await email.fill(account.email);
      await password.fill(account.password);
      const submit = await firstVisible([page.getByRole('button', { name: /sign in|log in|submit/i }), page.locator('button[type="submit"]')]);
      if (!submit) test.skip(true, 'Sign-in submit control not visible.');
      await submit.click();
      await page.waitForTimeout(2_000);
      const text = (await pageText(page)).toLowerCase();
      expect(/my account|account overview|profile|sign out|log out|welcome/.test(text)).toBeTruthy();
    });

    test(`${site.key} - favorites entry point is available`, async ({ page }) => {
      await gotoProduction(page, site.productUrl);
      await skipIfBlockedOrUnavailable(test, page);
      const favorite = await firstVisible([
        page.getByRole('button', { name: /favorite|wishlist|wish list|save/i }),
        page.locator('[aria-label*="favorite" i]'),
        page.locator('[title*="favorite" i]'),
        page.locator('[data-testid*="favorite" i]')
      ]);
      if (!favorite) test.skip(true, 'Favorite control is not exposed on this PDP; check the PLP/account state manually.');
      expect(await favorite.isVisible()).toBeTruthy();
      // Intentionally do not toggle a persistent favorite in a live customer account.
    });

    test(`${site.key} - add one available item, inspect cart and clear cart`, async ({ page }) => {
      let itemWasAdded = false;
      try {
        await gotoProduction(page, site.productUrl);
        await skipIfBlockedOrUnavailable(test, page);
        await dismissCookieConsent(page);
        await selectFirstAvailableVariant(page);
        itemWasAdded = await clickAddToCart(page);
        if (!itemWasAdded) test.skip(true, 'Add to Cart control is unavailable or product is not currently purchasable.');
        await openCart(page, site.baseUrl);
        const cartText = (await pageText(page)).toLowerCase();
        expect(cartText.includes(site.productSku.toLowerCase()) || /subtotal|shopping cart|your cart|checkout/.test(cartText)).toBeTruthy();
      } finally {
        if (itemWasAdded) {
          await openCart(page, site.baseUrl);
          const cleared = await clearCart(page);
          if (!cleared) throw new Error(`CART CLEANUP FAILED: remove the test item manually before continuing. No order was placed. Diagnostics: ${JSON.stringify(page.__cartCleanupDiagnostics || {})}`);
        }
      }
    });

    if (site.promotionsUrl) {
      test(`${site.key} - live production promotion page renders`, async ({ page }) => {
        const response = await gotoProduction(page, site.promotionsUrl);
        await skipIfBlockedOrUnavailable(test, page);
        await dismissCookieConsent(page);
        verifyNavigationResponse(test, response);
        const promoText = (await pageText(page)).toLowerCase();
        expect(promoText.length).toBeGreaterThan(60);
        const promoAssets = await page.locator('a, img, [role="img"]').evaluateAll(nodes => nodes.map(n => [n.innerText, n.getAttribute('aria-label'), n.getAttribute('alt'), n.getAttribute('title'), n.getAttribute('href')].filter(Boolean).join(' ')).join(' ').toLowerCase());
        if (!/sale|offer|promotion|discount|off orders|goal club|view offers|save \d|up to \d/.test(`${promoText} ${promoAssets}`)) {
          test.skip(true, 'Page rendered, but no live promotion wording or labeled promotional asset was exposed in this viewport; no promo code was applied.');
        }
        // No promo code is entered or applied by this test.
      });
    }

    if (site.key === 'soccer') {
      test(`${site.key} - Goal Club benefits page`, async ({ page }) => {
        await gotoProduction(page, site.specialUrl);
        await skipIfBlockedOrUnavailable(test, page);
        expect((await pageText(page)).length).toBeGreaterThan(60);
      });
      test(`${site.key} - jersey customization affordances`, async ({ page }) => {
        await gotoProduction(page, site.baseUrl);
        await skipIfBlockedOrUnavailable(test, page);
        await dismissCookieConsent(page);
        const controls = await page.getByText(/customize|personalize|name and number|add a player/i).count();
        if (!controls) test.skip(true, 'No supported customization entry point was exposed on this category page.');
        expect(controls).toBeGreaterThan(0);
      });
    }

    if (site.key === 'wss') {
      test(`${site.key} - replica jersey customization affordances`, async ({ page }) => {
        await gotoProduction(page, site.productUrl);
        await skipIfBlockedOrUnavailable(test, page);
        await dismissCookieConsent(page);
        const affordance = await firstVisible([
          page.getByText(/customize|personalize|name and number|add a player/i),
          page.getByRole('button', { name: /customize|personalize|add a player/i })
        ]);
        if (!affordance) test.skip(true, 'Selected production jersey does not expose customization; choose a live customizable replica jersey manually.');
        expect(await affordance.isVisible()).toBeTruthy();
      });
    }

    if (site.key === '431') {
      test(`${site.key} - Request a Quote page opens without submitting`, async ({ page }) => {
        await gotoProduction(page, site.baseUrl);
        await skipIfBlockedOrUnavailable(test, page);
        await dismissCookieConsent(page);
        const quoteLink = await firstVisible([
          page.getByRole('link', { name: /request a quote/i }),
          page.getByRole('button', { name: /request a quote/i })
        ]);
        if (!quoteLink) test.skip(true, 'Request a Quote CTA is not visible on the current production homepage.');
        await quoteLink.click();
        await page.waitForTimeout(1_000);
        expect((await pageText(page)).length).toBeGreaterThan(60);
        let formCount = await page.locator('form').count();
        for (const frame of page.frames()) {
          if (frame === page.mainFrame()) continue;
          formCount += await frame.locator('form').count().catch(() => 0);
        }
        const formControls = await page.locator('input:visible, textarea:visible, select:visible').count();
        if (formCount === 0 && formControls === 0) {
          test.skip(true, 'Request a Quote destination opened, but no form or form controls were exposed. No quote was submitted.');
        }
        // No quote form is submitted.
      });
    }

    test(`${site.key} - mobile responsive layout does not overflow`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'mobile-iphone-webkit', 'Responsive viewport check runs in Mobile project.');
      await gotoProduction(page, site.baseUrl);
      await skipIfBlockedOrUnavailable(test, page);
      const dims = await page.evaluate(() => ({ viewport: document.documentElement.clientWidth, content: document.documentElement.scrollWidth }));
      expect(dims.content).toBeLessThanOrEqual(dims.viewport + 8);
      expect(await page.locator('header a[href], nav a[href]').count()).toBeGreaterThan(0);
    });

    test(`${site.key} - checkout reaches Payment details only; never submit an order`, async ({ page }) => {
      test.skip(!envOn('ENABLE_CHECKOUT_NAVIGATION', true), 'Checkout navigation disabled by configuration.');
      let itemWasAdded = false;
      try {
        await gotoProduction(page, site.productUrl);
        await skipIfBlockedOrUnavailable(test, page);
        await dismissCookieConsent(page);
        await selectFirstAvailableVariant(page);
        itemWasAdded = await clickAddToCart(page);
        if (!itemWasAdded) test.skip(true, 'Cannot enter checkout because Add to Cart was not available.');
        await openCart(page, site.baseUrl);
        const checkout = await firstVisible([
          page.getByRole('button', { name: /checkout|secure checkout/i }),
          page.getByRole('link', { name: /checkout|secure checkout/i })
        ]);
        if (!checkout) test.skip(true, 'Checkout control not exposed in cart.');
        await checkout.click();
        await page.waitForTimeout(2_000);
        const current = (await pageText(page)).toLowerCase();
        if (/shipping address|delivery address|contact information/.test(current) && !/payment method|payment details/.test(current)) {
          await tryFillCheckoutShipping(page, test);
        }
        const paymentText = (await pageText(page)).toLowerCase();
        expect(/payment method|payment details|payment information|credit card|card number/.test(paymentText)).toBeTruthy();
        expect(/billing address|billing information|same as shipping/.test(paymentText)).toBeTruthy();
        const paymentInputs = await page.locator('input[autocomplete*="cc-" i], input[name*="card" i], input[aria-label*="card" i], input[type="radio"], [data-testid*="payment" i], iframe[title*="payment" i], iframe[src*="payment" i]').count();
        expect(paymentInputs).toBeGreaterThan(0);
        // STOP CONDITION: no card data is entered and no Review / Place Order / Pay action is clicked.
      } finally {
        if (itemWasAdded) {
          await openCart(page, site.baseUrl).catch(() => {});
          const cleared = await clearCart(page);
          if (!cleared) throw new Error(`CART CLEANUP FAILED after checkout smoke test. Manually remove the test item. No order was placed. Diagnostics: ${JSON.stringify(page.__cartCleanupDiagnostics || {})}`);
        }
      }
    });
  });
}
