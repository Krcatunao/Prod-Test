# Production Consumer Smoke Test Runner

Playwright runner for the production smoke suite covering:

- Soccer.com
- World Soccer Shop (`worldsoccershop.com`)
- 431 Sports (`431sports.com`)
- SoccerPP — supplied NASA 07-08 SCCL Premier Buckhead URL
- 431PP — supplied AjaxVB 16 Black URL

It runs two browser projects:

- **Desktop:** Chromium at 1440 × 1000.
- **Mobile:** Playwright iPhone 13 device profile using WebKit. This is mobile browser emulation, not a physical iPhone.

## Run on macOS

1. Install **Node.js 22 or newer** from https://nodejs.org/. Choose the macOS installer that matches your Mac (Apple silicon or Intel).
2. Extract `Production_Consumer_Smoke_Runner_Patched_v2.zip` to a folder such as `~/Downloads/Production_Consumer_Smoke_Runner`.
3. Open the extracted folder in Finder.
4. Double-click `run-smoke.command` to install dependencies/browser engines and run both Desktop and Mobile projects.
5. If macOS says the script cannot be opened, open Terminal and run the following commands (adjust the folder path if you extracted it elsewhere):

   ```bash
   cd ~/Downloads/production-smoke-runner
   chmod +x ./*.command ./*.sh
   ./run-smoke.command
   ```

   The extracted folder may be named `production-smoke-runner` or `Production_Consumer_Smoke_Runner`; use the actual folder name shown in Finder.

Other macOS launchers:

- `run-headed.command` — visible browsers with slower actions; useful for watching the flow.
- `run-desktop.command` — Desktop Chromium only.
- `run-mobile.command` — Mobile WebKit emulation only.

You can also run from Terminal:

```bash
./run-macos.sh all       # Desktop + Mobile, headless
./run-macos.sh headed    # Desktop + Mobile, visible browsers
./run-macos.sh desktop   # Desktop only
./run-macos.sh mobile    # Mobile only
```

The first launch installs the npm dependencies and Playwright Chromium/WebKit browser engines. An internet connection is required for initial setup and for accessing the production sites.

## Run on Windows

1. Install Node.js 22+ from https://nodejs.org/.
2. Extract this folder to a local directory.
3. Double-click `run-smoke.bat`.
4. The script installs dependencies and browser engines, then runs Desktop and Mobile projects.
5. Open `output/html-report/index.html` or review `output/smoke-status.csv` and `output/smoke-summary.json`.

Run only one platform using `run-desktop.bat` or `run-mobile.bat`.

## Production-safety behavior

- Tests only use the production sites and production product references in `sites.js`.
- Cart tests add at most one item and then attempt to remove it using visible storefront controls. If cleanup cannot be confirmed, the test fails with a prominent cleanup warning. Check the cart manually before continuing.
- Checkout test stops at the Payment details step. It does not enter card details and does not click Review, Place Order, Submit Order, Pay, or any equivalent final action.
- If checkout requires a shipping address, the test is skipped unless explicit test shipping fields are supplied in `.env`.
- Promotion tests inspect the live promotions page only. No promo codes are guessed, entered, or applied.
- PlayerPass tests inspect page loading, navigation, visible controls, product tiles/carousels and mobile layout. They do not change player/roster data or perform dashboard actions.
- A bot challenge, unsupported selector, required login, unavailable product, or unexposed control is reported as Blocked/skipped, not passed.
- The runner does not force passing results. A real failure remains a failure.

## Account creation

Account creation is enabled by default in `.env.example` and uses unique `@yopmail.com` inboxes per storefront. The runner generates a random password and writes the generated credentials to:

`output/created-test-accounts.json`

That file contains passwords in plain text and is created locally with restrictive file permissions where supported. Keep it private and delete it when no longer needed. Existing account credentials are reused on subsequent runs to avoid creating duplicate accounts. If the site requires email verification, the test is marked Blocked and the inbox link is included in the credentials file so the verification can be completed manually. If you do not want production test accounts created, set `ENABLE_ACCOUNT_CREATION=0` in `.env`.

## Checkout shipping data (optional)

The Payment-step test is attempted only if `ENABLE_CHECKOUT_NAVIGATION=1`. If the storefront requires a shipping address before Payment, set the following in `.env` with approved test data:

- `TEST_SHIPPING_ADDRESS1`
- `TEST_SHIPPING_CITY`
- `TEST_SHIPPING_STATE`
- `TEST_SHIPPING_POSTAL_CODE`

Optionally configure first/last name, country and phone. Do not use a real person's personal data unless authorized. No card fields are filled.

## Production product references

- Soccer.com: `A1119137` — `https://www.soccer.com/shop/details/A1119137`
- World Soccer Shop: `A1128873` — `https://www.worldsoccershop.com/shop/details/women-s-replica-nike-usmnt-home-jersey-2026_A1128873`
- 431 Sports: `A1120712` — `https://www.431sports.com/shop/details/adidas-crazyflight-6-black_A1120712`

If an SKU is discontinued, unavailable, or its URL changes, edit `sites.js` with a currently available production item. The runner records the exact URL and SKU it attempted.

## Troubleshooting

- If a site shows a CAPTCHA or bot challenge, the test is marked Blocked. Do not try to bypass the challenge; use an approved browser/network or perform that test manually.
- If a selector changed, review the failed test screenshot/trace in `output/test-artifacts` and update `helpers.js` selectors.
- If cart cleanup fails, manually empty the cart before any further testing. The failure message now includes the current cart URL, visible cart text and likely cart controls to help tune the site-specific remove selector.
- Header search triggers on these stores may be readonly. The runner now clicks the readonly trigger and waits for the editable search overlay before typing.
- PlayerPass may render as a hash-routed single-page app with an empty document title. The runner now checks the portal URL/hash and rendered page content instead of requiring a non-empty `<title>`.
- Promotion callouts may be image-only; if no searchable promotion copy or accessible banner label is exposed, the promotion check is marked Skipped rather than failing on a text-only assumption.
- A Request a Quote destination without an exposed form is marked Skipped after confirming the destination content loaded; no form is submitted.
- The Mobile project is iPhone-like WebKit emulation. Validate critical iOS Safari behavior on a physical iPhone before sign-off.
- If macOS blocks a `.command` file, run `chmod +x ./*.command ./*.sh` in Terminal from the extracted project folder, then launch it again.

## Reference suite manifest

`suite-manifest.json` contains the scenario names and step descriptions extracted from the workbook tabs `Soccer`, `WSS`, `431`, `SoccerPP` and `431PP`. The automated flows exercise common page, search, PDP, account, cart, offer, quote and PlayerPass behaviors. Some highly site-specific controls remain conditional: if the UI does not expose the relevant feature or the production session is blocked, the test is reported Blocked rather than falsely marked Pass.

## Latest failure fixes

See `FAILURE_REVIEW.md` for the analysis of the 27 failures from the first supplied run and the code corrections included in this patched package. Syntax validation passed for the updated test files; rerun on the Mac is still required to verify the fixes against live production.

## Reports

- `output/html-report/` — interactive Playwright report.
- `output/playwright-results.json` — detailed machine-readable report.
- `output/smoke-status.csv` — one row per test and execution status.
- `output/smoke-summary.json` — totals and production-safety flags.
- `output/test-artifacts/` — screenshots, traces and videos on failure.
