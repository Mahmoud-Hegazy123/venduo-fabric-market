# Venduo Fabric Market: handoff for Claude Code

## Latest domain correction: repeat supply, not stock quantities
Ahmed clarified that traders generally do not provide remaining inventory counts. Do not invent stock amounts, infer low stock, or promise a requested quantity is available. The known information is whether a fabric is regularly replenished, whether repeat supply is unconfirmed, or whether it is a one-off batch.

- `AVL` now uses Regularly restocked / Restock not confirmed / One-off batch, with Arabic equivalents. These describe repeat supply, not instantaneous stock.
- Removed all `stock` quantities from the fictional fabric fixtures and all inventory-based filtering, ranking, comparison rows, warnings, and quantity-dropping logic. Requested quantity remains useful for price estimation; the supplier confirms availability.
- Library uses the shared compact card, with one repeat-supply label. Removed the duplicate purchase/collection note and stock-status row; collection and purchase date are available inside Specifications. Reorder and bulk sample actions remain.
- Earlier references in this handoff to exact stock amounts, low-stock states, or filtering by stock are superseded by this correction.

Read this first. It carries everything decided in the original chat so you can continue without re-asking.

## Working with Ahmed (the user)
- He chats in Egyptian Arabic. Reply in Egyptian Arabic. The prototype UI now defaults to Arabic with an English toggle; show one UI language at a time. Keep docs in English unless requested otherwise.
- **Explain what you will do and wait for approval before changing anything.** He has stopped work several times when changes were made without asking, and once asked to revert a change he had not approved.
- Go one step at a time ("واحدة واحدة"). Do not bundle extra features he did not pick.
- He prefers short, direct answers after the first full picture, and corrects course fast.
- When he picks some options from a list, build only those.

## The project
Venduo (venduo.net) connects clothing brands and garment manufacturers in Egypt. This feature is a **fabric marketplace** for brands.

Links:
- Prototype (published artifact): https://claude.ai/artifact/6W5MYSDPQqf3hHB73kWpP8
- Discovery doc (English): https://claude.ai/artifact/8qTnPHLJJWCb8PrMdYNo5U
- Discovery doc (Arabic): https://claude.ai/artifact/DPYqk6jyp6qZgEyr3mipe5
- Earlier research board (Miro): https://miro.com/app/board/uXjVEQuiz28=/ (Ahmed asked not to use Miro any more; it costs too many tokens)

## Mentor feedback (Mohamed, Nov 9) that shaped everything
Choose, don't add. One board, one persona, defendable in 20 minutes. He asked for: problem boundary, chosen persona + rejected ones with reasons, customer profile (top 3 jobs, pains, gains, ranked), value map, problem statement, current alternatives, top 5 risky assumptions, target journey. Also: look at the supply side (why suppliers hide prices and stock), write needs not features, rank by frequency × cost, rename the old personas Ahmed and Karim.

## Decisions
- **Persona: Nour**, a working brand owner (6 months to 3 years old brand, buys repeatedly, knows fabric). Product-first and fabric-first are two *modes* of the same person, one journey: need → discover → save → check price and availability → sample → find again.
- **Rejected:** Sara (pre-launch: small budget, main problem is knowledge, not sourcing); large clothing brands (later phase, mill/volume problems); FOB garment factories (their problem is execution, fabric often nominated by the buyer; possible later if aggregated demand gives lower prices; untested).
- **Scope:** finding fabric, not ordering it. Payment, delivery, inspection, disputes, and "what to make from it" are out. Finding the same fabric again is in; placing the reorder is out.
- **Top 3 pains:** fabric runs out or the next batch differs (score 15, 9 of 13 research personas); can't find the right fabric (15, 8 of 13); price and stock are hidden (10, 6 of 13).
- **Suppliers for v1:** fabric mills and large traders that have a catalog. Ahmed's field note: mills such as Alroubaia Fourtex sell a single roll from ready stock; only custom production needs large quantities.
- **Why traders hide prices (hypotheses to test with 5 traders):** price per customer, the dollar, the neighbour undercutting, bargaining culture, lot costs differ, no system, reading the buyer, cash trade. Lesson from Amazon: sellers publish when the platform makes it pay. Levers: bring demand first, price ranges by quantity tier, prices visible to verified brands only, ranking boost, bulk % updates, request-a-quote fallback, start with mills and leftover holders.

## User stories (buyer, Nour)
MVP, all built in the prototype: US-01 browse by look/feel, US-02 search by specs, US-03 filter by supplier type and availability, US-04 fabric page, US-06 save to library, US-07 collections, US-10 price range by quantity, US-11 minimum order, US-12 availability label + amount left, US-13 last updated, US-14 ask for price, US-15 request samples (several at once, one request per supplier), US-16 track samples, US-18 ask to buy, US-19 find again / order the same again.
Also built: US-05 similar fabrics, US-08 compare fabrics.
Not built: US-09 notes, US-17 sample verdict, US-20 low-stock/back-in-stock alerts, US-21 close-match suggestions, US-22 reserve the rest of a lot. Supplier side (US-23 to 31) and admin (US-32, 33) not started.

## The prototype (index.html)
One self-contained HTML file, no build step. Venduo design system applied.

**Screens:** Discover (home) · Results (category, product, supplier, search, finder) · Fabric page · Library · My requests · Compare.

**Home sections, in order:** search (with Arabic example hints) · "Not sure which fabric?" guided finder · Categories · New this week · Shop by supplier (Mills / Large traders tabs) · Shop by product · Browse by feel · Always available from mills · From your library. Ahmed removed the "I'm making … and need …" quick-start form; don't bring it back. He rejected a home redesign that replaced these sections with big product tiles.

**Key features:**
- Category pages with general filters (quantity you need, can I buy it again, price, minimum order, weight in GSM/oz with ready bands, shrinkage, colour, composition, width, sample available) plus category-specific filters for all 10 categories (`CATSPEC`), and fleece-specific ones (back of fabric, wash & fade, print, matching rib, yarn, finish, anti-pilling, PFD, elastane).
- Filter groups are collapsible `<details>`; `OPEN` holds the ones open by default.
- Scope bar above results: Search (supplier pages), Making (product), Category, Supplier rows; supplier strip when one supplier is picked; "Compare suppliers" table.
- Product pages group results into body fabric + matching rib (`PARTS`).
- Smart search (`parseQuery`, `runSearch`): Arabic and market names (`SYN`), numbers (gsm/جرام, oz, cm, price under, kg/متر quantity), typo correction, "Searching for" chips, reasons on cards, progressive loosening with an honest message, autocomplete (`attachAC`).
- Guided finder (`WIZ`, `Q`, `wzFinish`): product → fabric → 2–4 questions → optional quantity → results with filters preset; drops the fewest answers if nothing matches and says which.
- Plain-language labels: Always available / Limited stock / Last stock, won't repeat; Minimum order; Get a sample; Ask to buy. Trade terms have (i) tooltips (`GLOSS`).
- Mobile: bottom tab bar, sticky results toolbar, filter sheet with "Show N fabrics", sticky action bar on the fabric page, 44px touch targets.
- Navigation uses `go(view)` with `history.pushState`, not `hashchange` (the mobile app viewer didn't fire hashchange).

**Data:** 66 fictional fabrics (`F`), 6 fictional suppliers (`SUP`: 3 mills, 3 traders). State (saved fabrics, requests, comparison) is in memory and resets on refresh.

**Design system (Venduo):** Geist 400–700; title 24/600, section 16/600, body 14/400, meta 13/400, nothing under 12px. Colours: primary-strong #3B5DE8 (buttons, links, active nav), primary #5475FA (focus ring, selected border; never under white text), text #14181B (body, selected filter pill), secondary #57636C, tertiary #95A1AC, bg #F1F4F8, surface #FFFFFF, border #E0E3E7, warning #F9CF58 (text #7A6100, "waiting on you", MOQ notices), success #249689 (text #1B7167, done), error #C9313B (field errors only; red never marks a status). Radius: chips 6, buttons/inputs 8, panels/dialogs 16, pills full. No shadow on the page except menus, dialogs, toasts. Hover tints the background; nothing moves. Light theme only.

**How changes were checked:** `node --check` on the extracted script; jsdom runs that click through flows; Playwright + Chrome screenshots at 390×844 for mobile.

## Open items waiting on Ahmed
- Split "Suiting & gabardine" into Gabardine (جبردين: poly-viscose, cotton gabardine) and Suiting & wool (صوف)? Proposed, no answer yet.
- Browse by feel and home section order: he said he doesn't know yet.
- First-visit tips: offered, not chosen. Arabic (RTL) and English switching were approved and implemented on Nov 21, 2026.
- Keep saved fabrics and requests across refreshes, if testing runs over several sessions.
- Test on a real phone.
- Update the discovery docs with the user stories and prototype decisions.

## Next step he chose
He will run these 10 scenarios himself and report what feels hard or long; then fix those one by one, with approval.
1. Hoodie via the finder: winter, heavy, DTF, 200 kg → save to a new collection "Winter 27" (under 2 min).
2. Arabic search: "جينز اسود استرتش 12 أونصة" → can you buy it again? (under 1 min)
3. Denim under EGP 150/m, minimum order ≤ 50 m, shrinkage ≤ 2%, filters only (under 2 min).
4. From Sadat Knit Co.: black fleece and matching rib (under 1.5 min).
5. Compare two fleeces at 300 kg: cheaper, more stock (under 2 min).
6. Samples for two saved fabrics at once → Requests → move forward (Demo) → mark received (under 2 min).
7. Order the January denim again, 400 m (under 1 min).
8. A fabric with "Ask for price": request 600 m → after the reply, Ask to buy (under 2 min).
9. What do Sanforized and French terry mean, without leaving the site (under 30 s).
10. Repeat 1 and 6 on a phone.

## Approved UI simplification and language update (Nov 21, 2026)
- Home now starts with search, followed by the fabric finder, fabric types, suppliers, new fabrics, and saved fabrics. Browse-by-feel choices are in a collapsed disclosure.
- Arabic is the default UI language. The header button switches to English, and the preference is saved in `localStorage` under `venduo-language`. Arabic uses RTL, English uses LTR.
- Show only one localized category name and one search example for the active language; do not reintroduce bilingual labels. Search continues to accept both Arabic and English.
- Localization lives in a second inline script in `index.html`: `I18N_AR`, `translateText`, and `localizePage`. It observes rendered presentation text, retains original English strings for switching back, and preserves catalog keys, dataset attributes, form option values, and active application state. Add translations for new UI copy.
- Language switching preserves quantities, filters, finder progress, open forms, and user-entered addresses. User-entered form values are not translated.
- Verified with JavaScript syntax checks and jsdom flows across all categories, suppliers, 66 fabric pages, finder steps, library, comparison, requests, and saved language. Browser visual QA remains unavailable because local file URLs were blocked by browser policy.

## Latest home presentation
- Home begins with search only; the hero title, description, and search examples were removed.
- Sections: Category, suppliers, Popular, then fabric finder. Home saved-library section was removed; the separate Library view remains.
- Popular uses clearly marked illustrative purchase counts (`POPULAR_DEMO_SALES`), not save counts or real transactions.
- Supplier tiles show only an initials placeholder and name beneath it, with no surrounding card.
- Categories use neutral grey, photorealistic AI-generated close-ups, with the name beneath each image. The ten optimized WebP assets are in `assets/fabrics/`; `generation.json` records their prompts and provenance. These are illustrative category images, not supplier product photos. Keep the `assets` directory with `index.html`.
- Desktop uses five category columns, mobile two; home section spacing is 36px on desktop and 28px on mobile.

## Results simplification approved after home
- Results headers now show a category photo/name or supplier logo/name/location, followed by one contextual search field. Supplier header stats were removed.
- Category/supplier searches retain their scope and use the Arabic/English query parser. Global home search remains available.
- Price and colour are the first expanded filter groups; quantity stays above results. Availability, samples, and detailed fabric specs are under the initially collapsed More filters disclosure.
- The extra-filters disclosure and individual groups preserve their open state during filtering, with active selections reflected in removable chips. The outer disclosure resets on a different results scope.
- Results cards have also been simplified: large square illustrative category photos; clear fabric name, price and minimum order; compact composition/weight; save and compare controls; colour swatches; limited/last-stock notices. Full specification tables remain in fabric detail and Library views.
- Supplier/category selector chips no longer show counts/type metadata. Supplier product selection is under a disclosure. Supplier comparison remains available on demand; the repeated most-saved row and supplier stats strip were removed from results.
- Results images reuse the generated category photos as illustrations, not item-specific supplier photographs. Header, filter, card, save, comparison, navigation and Arabic/English flows were checked with jsdom.

## Shared fabric cards
- The approved compact card is now shared across Results, Library, Popular, and related/matching fabrics. `card` delegates to `resultCard`; maintain one card template and shared `.result-*` styles.
- Price/currency/unit stay grouped. MOQ sits beside price; weight aligns with price, and roll width aligns with MOQ. Denim shows oz and GSM.
- Specifications open on mouse hover and keyboard focus, with tap support; Compare is a visible bordered button. These handlers are delegated on document for all views.
- Library cards preserve collection/purchase notes, stock status, sample requests, and reorder actions. Supplier names remain visible there even after navigating from a supplier results page.
- Quantity needed was replaced by quick MOQ and weight selects; detailed filters stay synchronized, and quantity pricing still works from search, finder, and fabric details.

## Mobile pass
- Responsive adjustments cover home rails, compact result headers, MOQ/weight selects, shared cards, Library tabs, modals, fabric action bars, comparison selection and tables. Small screens keep price numbers/units together and separate denim oz/GSM into readable lines.
- Specifications are hover popovers on desktop and fixed-width-screen touch panels on phones, with an explicit close button and outside-tap dismissal.
- Mobile/tablet filters have a backdrop, scroll locking, Escape/backdrop dismissal, dialog semantics and keyboard focus containment. They close cleanly on navigation or desktop resize.
- Comparison instructions remain visible above bottom navigation; selecting the second card opens comparison. Comparison tables scroll horizontally with sticky spec headings.
- Tested DOM interaction and explicitly evaluated responsive CSS rules at 320, 390, 430 and 768px in Arabic and English. These are jsdom checks, not visual browser/device rendering. Browser inventory had no open preview, and local-file browser navigation was previously blocked; actual mobile visual QA remains outstanding.

## Standalone sharing export
- `share/Venduo-Fabric-Market.html` is a single offline HTML containing all ten fabric photos, six concept logos, and the Geist variable font plus its license. It has no external font/image dependency.
- Regenerate the sharing snapshot after editing the prototype with `python3 scripts/export-standalone.py`. The editable source stays `index.html` with local `assets/`.
- Verified by copying only the HTML to an isolated temporary directory and exercising the file-origin app with jsdom, including embedded assets, supplier/Library/fabric views, search, comparison and language switching. No visual browser verification is implied.

## Guided finder update: T-shirts and hoodies
- Ahmed approved starting with these two products. Each now asks three plain-language questions, without a fabric-name selection or quantity step. Other product paths are unchanged.
- T-shirts: light/everyday/heavy feel → extra stretch (added elastane versus natural knit give) → print/embroidery/plain.
- Hoodies: light warmth/extra warmth → everyday/heavier fabric → print/embroidery/plain.
- Every question has Not sure. Selecting or skipping the third question opens results.
- Weight thresholds stay internal; stretch uses fixture composition data. Generic printing matches any recorded printing method, rather than assuming screen print or DTF. Embroidery requires recorded supplier compatibility; missing matches use the existing explicit dropped-answer notice.
- Added `S.decoration` with matching, removable active chip and clear/reset support. Arabic and English copy updated.
- Regenerated the offline share HTML. Validation: inline script syntax; 48 T-shirt and 36 hoodie answer combinations including skips; results retain the selected product; existing shirt fabric/quantity flow retained. These are logic checks, not visual browser tests.
