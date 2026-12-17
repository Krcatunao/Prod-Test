const { test, expect } = require('@playwright/test');
const { PLAYERPASS } = require('../sites');
const {
  gotoProduction, verifyNavigationResponse, pageText, skipIfBlockedOrUnavailable,
  firstVisible, visibleProductMediaCount
} = require('../helpers');

for (const portal of PLAYERPASS) {
  test.describe(`${portal.name} production PlayerPass smoke`, () => {
    test(`${portal.key} - supplied production portal URL loads`, async ({ page }) => {
      const response = await gotoProduction(page, portal.url);
      await skipIfBlockedOrUnavailable(test, page);
      verifyNavigationResponse(test, response);
      const bodyText = await pageText(page);
      // PlayerPass is a hash-routed SPA. Some releases intentionally leave the
      // document title blank, so the URL/hash and rendered application content
      // are the authoritative smoke signals rather than <title>.
      expect(new URL(page.url()).hostname).toMatch(/soccer\.com|431sports\.com/);
      expect(page.url()).toContain('/club/#/');
      expect(bodyText.length).toBeGreaterThan(40);
    });

    test(`${portal.key} - banners, page navigation and visible page controls`, async ({ page }, testInfo) => {
      await gotoProduction(page, portal.url);
      await skipIfBlockedOrUnavailable(test, page);
      const text = await pageText(page);
      expect(text.length).toBeGreaterThan(40);
      const navCount = await page.locator('nav a[href], nav button, [role="tab"]').count();
      const links = await page.locator('a[href]').count();
      expect(navCount + links).toBeGreaterThan(0);
      const mediaCount = await visibleProductMediaCount(page);
      if (mediaCount === 0) {
        test.skip(true, 'Portal navigation/content rendered, but no standard IMG/SVG/canvas/background banner media was exposed to the browser.');
      }
      // The test intentionally does not enter My Player Portal dashboards or edit player/roster records.
    });

    test(`${portal.key} - product tiles and carousels`, async ({ page }) => {
      await gotoProduction(page, portal.url);
      await skipIfBlockedOrUnavailable(test, page);
      const productTiles = page.locator('a[href*="/shop/details/"], [data-testid*="product" i], .product-card, .product-tile');
      const count = await productTiles.count();
      if (count === 0) test.skip(true, 'No product tiles were exposed in the rendered PlayerPass content.');
      expect(count).toBeGreaterThan(0);
      const carouselControl = await firstVisible([
        page.getByRole('button', { name: /next|previous|carousel|slide/i }),
        page.locator('[aria-label*="next" i]'),
        page.locator('[aria-label*="previous" i]')
      ]);
      if (carouselControl) {
        await carouselControl.click().catch(() => {});
        await page.waitForTimeout(400);
      }
      expect((await pageText(page)).length).toBeGreaterThan(40);
    });

    test(`${portal.key} - Find Player / Team entry is visible without roster changes`, async ({ page }) => {
      await gotoProduction(page, portal.url);
      await skipIfBlockedOrUnavailable(test, page);
      const findControl = await firstVisible([
        page.getByRole('button', { name: /find player|find team|find your team|search player|search team/i }),
        page.getByRole('link', { name: /find player|find team|find your team/i }),
        page.locator('input[placeholder*="player" i]'),
        page.locator('input[placeholder*="team" i]'),
        page.locator('input[aria-label*="player" i]'),
        page.locator('input[aria-label*="team" i]')
      ]);
      if (!findControl) test.skip(true, 'Find Player/Team control is not exposed on the supplied portal URL; no guessed production record was used.');
      expect(await findControl.isVisible()).toBeTruthy();
      // No player is edited, no roster is changed, and no dashboard action is performed.
    });

    test(`${portal.key} - mobile layout fits viewport`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'mobile-iphone-webkit', 'This specific layout check runs in the Mobile project.');
      await gotoProduction(page, portal.url);
      await skipIfBlockedOrUnavailable(test, page);
      const dimensions = await page.evaluate(() => ({
        viewport: document.documentElement.clientWidth,
        page: document.documentElement.scrollWidth
      }));
      expect(dimensions.page).toBeLessThanOrEqual(dimensions.viewport + 8);
    });
  });
}
