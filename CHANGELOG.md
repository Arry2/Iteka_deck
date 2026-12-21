# Changelog

## 2.23.0 — 2026-12-21

### Added — devices: printers, cash drawer, barcode scanners, scales, card machines
- **Devices page** (Account → Devices). Each phone or computer sets up its own till; nothing to install.
- **Receipt printers**: print through the normal print dialog (any printer), or straight to a thermal receipt printer over **Bluetooth**, **USB** or **serial** (Chrome / Edge) without the dialog. 58 mm or 80 mm paper; "Print a test receipt"; optional **print automatically after each sale**. Direct receipts carry the shop name, address, phone, TIN, sale number, items (weighed items in grams), totals, how it was paid and the invoice note, and the printer cuts the paper.
- **Cash drawer** (plugged into the receipt printer): opens by itself after a cash sale if you turn it on, or with "Open the drawer now".
- **Barcode scanners**: USB and Bluetooth scanners need no setup. A **Scan** box in New sale adds the product (scan again = one more), and Android phones can scan with the camera. An unknown code says so. The product's SKU can be scanned or typed too.
- **Product barcodes**: a Barcode field in the product form, filled by scanning. One barcode per product in a shop (another shop can use the same one); it can be removed.
- **Weighing scales**: new product unit **g (weighed, price per gram)**. **⚖ Weigh** reads the grams from a connected scale, and the barcode labels that shop scales print (codes starting with 2) add the item with its weight when scanned.
- **Card machines and MoMo**: a new **Mobile money (MoMo)** payment method in sales. For card and MoMo sales paid now there is a box for the **approval code / MoMo transaction ID**, saved with the payment so you can match it later.

## 2.22.0 — 2026-12-21

### Added — customer credit (ideni)
- **Customer credit page** (People → Customer credit): everyone who owes you, biggest first — how much, how many unpaid sales or hires, the oldest date and how many days, and what's owed 0–30, 31–90 and over 90 days. Filters: over 30 days, over 90 days, over their limit.
- **Receive a payment from a customer**: one amount, by cash / mobile money / bank / card, with a reference. It pays off their **oldest** debts first (each sale marked paid as it's cleared) and counts as money received in today's Z report. Cashiers can take payments.
- **Credit limits** (owners and admins, in the customer form): empty = no limit, 0 = no credit at all, or any amount. Recording an unpaid sale — or adding items to one — that would go over the limit is refused with what they already owe. Owners and admins can allow it on purpose; staff can't.
- **Customer statement** (printable A4): every sale, vehicle hire, payment and refund with a running balance, the balance due, and how long it's been owed. "Send on WhatsApp" writes a polite reminder with the balance.
- **Remind on WhatsApp** from the debtors list, and "owes …" under each customer in Customers.

## 2.21.0 — 2026-12-21

### Added — expenses and real profit
- **Expenses page** (Sell → Expenses; Logistics → Expenses for hire companies): record money spent — rent, salaries, transport, fuel, electricity & water, phone & internet, repairs, supplies, marketing, taxes & fees, bank & MoMo charges, food, other — with the amount, details, who it was paid to, how it was paid (cash, mobile money, bank, card, other) and an optional receipt photo taken with the phone camera. Dated when recorded.
- **Who can record**: owners, admins, cashiers (staff) and dispatchers. **Only owners and admins can void** an expense, with a reason; voided expenses stay in the history, crossed out, and stop counting.
- **Filters**: dates, category, payment method, search, and "show voided only", with totals per category.
- **Day closing**: cash expenses come out of the cash expected in the drawer; the X and Z reports list expenses paid. An expense in a closed day can't be voided.
- **Profit and loss** in the month / quarter / year reports: sales without tax, cost of goods sold (from product cost prices, less refunded goods), gross profit, expenses and profit — plus expenses by category, and Expenses / Profit columns per day or month. Included in the Excel download and the printed report.

## 2.20.0 — 2026-12-21

### Added — day closing and reports (Sales → "Day closing & reports")
- **Close the day (Z report).** Count the cash in the drawer; Itekadeck compares it with the cash taken (plus the opening float, minus cash refunds) and saves a numbered Z report (Z-0001, Z-0002…) showing **short / over / correct**. Two people pressing "Close" at once can't create two reports.
- **Closed days are locked.** Sales in a closed day can't be edited or deleted — only refunded, paid off, or given a note. Refunds and late payments count on the day they happen, so a Z report never changes.
- **X report**: live numbers since the last close, printable any time without closing.
- **Print** Z and X reports on 80 mm, 58 mm or A4.
- **Month, quarter (VAT) and year reports**: a row per day (or month), net sales vs the previous period, money received by cash / MoMo / card / bank, money still owed, tax by rate, cash shortages, and days with sales but no Z report. Download for Excel or print on A4. Owners and admins only.
- **Sales search**: pick dates (today, 7 days, 30 days, all time or any range), filter by **Paid / Waiting / Part-paid / Refunded** with counts and totals, by how it was paid, search by sale number or customer, and sort newest, oldest, biggest or smallest. Sales in closed days show a 🔒.

### Added — pay for plans by MoMo code (*182#), approved by the platform owner
- **Owner**: Platform admin → "Pay by MoMo code" — set your MoMo Pay merchant code and/or MoMo number, the name payers see, the RWF rate, and the dial codes (default `*182*8*1*{code}#` and `*182*1*1*{phone}#`).
- **Companies**: on Plan & billing, a third way to pay — "MoMo code". It shows the exact RWF amount and tap-to-dial codes; they then enter the number they paid from and the transaction ID from the MoMo SMS. The payment waits; the plan is not switched on yet.
- **Owner review**: "Plan payments" lists every plan payment with filters for **Waiting / Approved / Rejected / Refunded**, dates, payment method, search (company, transaction ID, phone) and sort. **Approve** switches the plan on and emails a receipt; **Reject** needs a reason; **Refund** (after you send the money back) returns the company to Starter. A transaction ID can't be used twice (unless it was rejected).

### Fixed
- Demo data now records the payments for its paid sales, so reports add up.

## 2.19.2 — 2026-12-20

### Fixed — printing in every page size
- **Totals never split across pages.** On a long A4 or A5 invoice, Subtotal, Tax, Total and "Paid in full" stay together with the last rows. Rows, notes and the footer are never cut in half either; if they don't fit, they move to the next page whole, and the column headings repeat on each page.
- **Shorter footer when printing**, so more invoices fit on one page.
- **Receipts print as one strip.** The 80 mm receipt measures itself right up to the moment of printing, so it is never cut off at the end — also from the Android app and "Save as PDF".
- **Tax receipts print on receipt paper.** They used an invalid page size and fell back to A4/Letter; they now print at the receipt's real width and length.

### Added
- **58 mm receipts** for the small thermal printers common in Rwanda: "58 mm receipt" on the sale page, and 80 mm / 58 mm on the tax receipt. Long product names wrap instead of running off the paper.

## 2.19.1 — 2026-12-18

### Changed — sales and purchases are always dated today
- **No more picking a date.** The Sale date and Order date boxes are gone. A new sale or purchase is stamped with the moment it's recorded, using the server's clock, so dates can't get mixed up or be moved to an earlier day.
- **Editing keeps the original date.** You can still fix a sale's or purchase's lines, status or notes, but its date stays the day it was made.
- **Enforced on the server.** A request that sends any other day is refused ("The sale date is always today…"), so changing it in the browser doesn't help.
- Online shop orders were already dated automatically; nothing changes there.

## 2.19.0 — 2026-12-18

### Added — the buyer's TIN and phone on tax receipts
- **Customers have a TIN.** Add a customer's 9-digit Rwanda TIN once on their profile (Customers → edit). Spaces and dashes are ignored; anything that isn't 9 digits is refused.
- **Buyer TIN on New sale.** When tax receipts are on, the till shows a **Buyer TIN** box. Choosing a customer fills in their saved TIN; for a walk-in, type it. The receipt is issued with it straight away.
- **TIN at online checkout.** Business buyers can type their TIN (optional) when they order on your website. It stays on the order and goes on its tax receipt.
- **What goes to the VSDC:** the buyer's TIN, name and mobile number (from the customer, or the details typed at the till/checkout).
- The printed receipt shows **Client TIN**, **Client** and **Client phone**.

### Added — correcting a signed receipt
- New **Correct buyer details** on the sale page. A signed receipt can't be edited, so Itekadeck does it the way RRA requires: the signed receipt is cancelled with a refund receipt, then a new receipt is issued with the right TIN/phone. The page tells you which receipt to give the customer.
- Refund receipts now tell the VSDC which receipt they cancel (`orgInvcNo`), and print "Cancels receipt N"; a corrected receipt prints "Replaces receipt N".
- A receipt the VSDC hasn't accepted yet is simply updated and sent again.

### Fixed
- **Issue tax receipt** and **Retry** on the sale page failed with "Invalid sale id" (the page sends the sale's public id). Both work now.

Schema version 15 (added automatically): `customers.tin`, `sales.buyer_tin`, and on `tax_receipts` `revision`, `customer_phone`, `original_number`. Tests: 82 checks in `npm run test:selling`.

## 2.18.1 — 2026-12-17

### Fixed — no more accidental sales
- **New sale** no longer arrives pre-filled. Customer, product, status and payment method all start as "Choose…", so a sale can't be recorded with one stray click.
- "Walk-in customer (no name)" is now a choice you make on purpose.
- Pressing **Record sale** with anything missing saves nothing: the empty fields are outlined in red with one message saying what to choose. The warning clears as soon as everything is chosen.
- New lines added with **+ Add line** start empty too, instead of picking the next product for you.
- The button shows the amount ("Record sale · RWF 63,160"), so you see what you're recording before you press it.
- Kinyarwanda added for the new labels.

## 2.18.0 — 2026-12-16

### Added — tax receipts, WhatsApp ordering, QR codes and exchange rates

**Tax receipts (RRA EBM)** — Settings → Tax receipts
- Three modes: **Off**, **Training** and **Live**. Training receipts carry a TRAINING mark and say "this is not a tax receipt", so you can try everything safely.
- **Live** sends each paid sale to your RRA-certified VSDC and prints what it signs: SDC ID, receipt numbers, internal data, signature, MRC and a QR code. You need your business and device registered with RRA, and the VSDC address from your certified EBM provider. **Test connection** checks it.
- Each product has a **tax band**: A exempt, B standard VAT, C zero-rated, D not subject to VAT. Only band B items are taxed now, on the POS, the website and when a sale is edited. Existing products are band B, so nothing changes until you set another band.
- Receipts are issued automatically when a sale is paid (at the counter, when a payment completes it, or when it is marked paid). A **refund receipt** follows a refund. If the VSDC doesn't answer, the sale still goes through and the receipt shows "Not signed yet", with **Retry tax receipt** on the sale. Receipts are numbered in order per company, and issuing twice returns the same receipt.
- Printable 80 mm receipt at `/receipt/{id}`, with a buyer's TIN when given.

**WhatsApp** — Settings → WhatsApp, QR code and currencies
- **Order on WhatsApp** on your website: the order is saved in Itekadeck first (stock, order number, tracking), then WhatsApp opens with the items, total, delivery details and tracking link ready to send. Staff see it marked "WhatsApp order".
- A WhatsApp chat button on your website and tracking page, and **WhatsApp customer** on each sale (sends the receipt link).
- Uses free WhatsApp chat links: no WhatsApp Business API account or per-message charges.

**QR codes**
- Your website QR code in Settings: download PNG or SVG, or print a poster.
- Printed invoices and receipts carry a QR code that opens the online copy, where the customer can see it and pay a balance. Customer invoices on the website have one too.
- Tax receipts carry the RRA verification QR code.

**Exchange rates** — new page under Account
- Today's rates for USD, EUR, GBP, KES, UGX and TZS (or your own list), updated every day from open.er-api.com, with a converter. Type in your bank's or BNR's rate and it is kept until you switch back.
- **Paid in** another currency on the POS: enter what the customer handed over and see the change due. The sale keeps the currency, amount and rate, and the receipt shows them. Short payments are refused.
- Approximate prices on your website in the currencies you choose (≈ RWF 29,754 · ≈ €18.65). Customers still pay in your currency.

New: `GET/PATCH /api/settings/features`, `GET/POST /api/exchange-rates`, `POST /api/sales/{id}/tax-receipt`, tables `tax_receipts` and `exchange_rates` (schema version 14, added automatically), optional `FX_FEED_URL`. Tests: `npm run test:selling` with `scripts/mock-vsdc.mjs`. Kinyarwanda added for the new screens.

## 2.17.1 — 2026-12-16

### Fixed — customers without an account now get their invoice

- **The tracking page shows the invoice.** Once an order is delivered and paid (or a hired vehicle is returned), a customer who ordered without an account can press **Confirm and get my invoice** on their private tracking link. When the invoice exists, **View invoice** opens it: printable and savable as a PDF, with paid and balance due. Before, the page only showed an "Invoice issued" step with nothing to open, and the invoice page worked only for signed-in accounts.
- **Invoices that staff issue for guests** show on the same tracking page.
- **The invoice email to a guest** now links straight to their invoice instead of "View in my account" (which needed an account they don't have).
- Safety: the invoice opens only with the signed tracking token for that exact order or booking, on that company's own site. Confirming twice returns the same invoice; nothing can be confirmed before it is delivered and paid.
- New: `POST /api/shop/{slug}/track/confirm`, page `/shop/{slug}/track/invoice?ref=…&t=…`, shared `InvoiceDocument` component (also used by the account invoice page). Kinyarwanda added for the new text.

## 2.17.0 — 2026-12-13

### Added — Kinyarwanda

- **English / Kinyarwanda switch** in the settings (gear) menu, Settings → Appearance, the sign-in and sign-up pages, the home page and the header of every company website. The choice is saved on the device for a year (`itk-lang` cookie).
- The whole dashboard and the public websites (shop, hire page, order tracking, customer accounts, home and "Why Itekadeck" pages) show in Kinyarwanda, including buttons, forms, messages, errors from the server, dates (Ku cyumweru, 13 Ukuboza 2026) and the page title.
- How it works: the screens stay written in English; `src/components/translator.tsx` swaps each piece of interface text for its Kinyarwanda version from `src/lib/i18n/rw.ts` (about 2,300 entries) once React has drawn it. Names, products, amounts, anything a person typed, and a company's own headline, tagline, about text and product descriptions are never changed. Mark an element `translate="no"` to keep it as written.
- To correct a word, edit the right-hand side in `src/lib/i18n/rw.ts`.

### Not translated yet

- Emails, printed/PDF invoices and Excel/PDF downloads are still in English, as are the platform-owner admin screens' technical notes and the Terms and Privacy pages.

## 2.16.0 — 2026-12-12

### Changed — a calmer, more professional dashboard

- **New typeface**: Instrument Sans (self-hosted, works offline), with figures that line up in tables and totals.
- **Solid surfaces instead of glass**: white panels with a hairline border on a soft grey-green background; no drifting colour blobs, blur or shine effects. Dialogs and menus are plain white with a clear shadow.
- **Deep evergreen sidebar** with quieter section names and a simple marker for the current page.
- **Headings without labels above them**, sentence-case labels everywhere (no more small ALL-CAPS text), medium and semibold weights instead of black.
- **Figures**: the KPI rows (Overview, Sales, Products, Stock control, Purchases, Invoices, Bookings, Fleet, Payouts) are one panel split by thin lines instead of separate floating cards. The Overview chart shows each month's revenue split into cost and profit.
- **Buttons and fields**: one solid teal main button, white secondary buttons, calmer focus rings.
- **Line icons instead of emoji** (empty lists, notifications, payment methods, the AI assistant, the appearance switch).
- **Less motion**: no entrance animations or bouncing; respects "reduce motion".
- Works in light and dark mode. Company websites keep their own look.

## 2.15.1 — 2026-12-12

### Added

- **Groq as a free AI option.** Set `GROQ_API_KEY` (console.groq.com, free plan, no card) instead of, or as well as, `ANTHROPIC_API_KEY`. All four AI features work the same way. The default Groq model is `qwen/qwen3.8-27b`, which can read receipt and product photos. Requests are kept small for the free plan's per-minute limit, a short wait is retried once, and when the limit is reached people get a clear message. `AI_PROVIDER` chooses when both keys are set. The platform admin card shows which provider is on.

### Changed

- `AI_FAKE` (test answers) is ignored on the live site, so it can't switch on canned answers in production by mistake.

## 2.15.0 — 2026-12-12

### Added — AI features (Pro and Business plans)

- **AI assistant** (sidebar → AI assistant). Ask about the business in plain words, in English, Kinyarwanda, French or Swahili: sales totals for any period, best sellers, low stock, who owes money, customer history, which vehicles are free, pick-ups, returns and overdue hires, payments waiting to be checked. The AI can only call read-only lookups on the signed-in company's data, chosen by role: dispatchers get no sales figures, and only owners and admins see cost prices and profit. The chat is kept in the browser tab and cleared on sign-out.
- **Receipt checks** (Payment checks → open a proof → **Check with AI**). Reads the receipt photo or pasted MoMo/bank message, then the app compares the amount, the transaction ID, who was paid (against "How customers pay you ahead") and whether the transaction ID was already used for another payment. The result is a verdict (Looks right / Check carefully / Doesn't match) with the reasons; it's saved, so looking again is free. Staff still decide.
- **Write with AI** under product and vehicle descriptions: writes 2–4 sentences for customers from the name, details and (once saved) the first photo, in English, Kinyarwanda, French or Swahili.
- **Vehicle descriptions**: vehicles now have a description shown on the booking website (separate from the private notes).
- **Website chat helper**: an "Ask us" button on company websites. Answers about products, prices, stock, vehicles, dates and prices for a hire, contact and payment details, and the visitor's own order or hire (needs the reference and the phone number used, with the same limits as the Track page). It only sees what the website shows. Owners and admins can switch it off in **Settings → AI features**.
- **Allowance**: 500 AI answers a month on Pro, 3,000 on Business, shown in Settings → AI features. Every use is logged with its token count (`ai_usage` table); the platform admin sees this month's use and an estimated cost.
- Set up with `ANTHROPIC_API_KEY` (see DEPLOY-VERCEL.md → "AI features"). Without a key, AI stays hidden. Schema v13. New test suite: `npm run test:ai`.

## 2.14.1 — 2026-12-10

### Changed

- **New logo**: an "i" whose body is a fanned deck of three cards (Sales, Logistics and Shop) under a round dot, combining the "The Deck" and "Stacked i" designs. It replaces the old "ID" badge everywhere: the app icon (browser tab, home screen, installed app), sign-in and sign-up pages, the sidebar, loading screens, the public pages, the offline pages, the email header (now a small picture, `public/icons/email-logo.png`), the Android app and the Windows/Linux programs. The mark lives in `src/components/logo.tsx` and `src/app/icon.svg`.

## 2.14.0 — 2026-12-10

### Changed

- **New brand colour: teal instead of purple**, everywhere: dashboard, buttons, charts, company websites (default colour), sign-in pages, emails, Excel and PDF downloads, the app icon, the installed app's title bar, the Android app and the Windows/Linux programs. Company websites that were still on the old default purple move to teal automatically (schema v12); a colour a company chose itself is kept, and purple is still one of the swatches.

### Added

- **Dark mode.** Settings → **Appearance** (and the gear menu) has **Light**, **Dark** and **Match device**. It is saved on the device in a cookie, so pages open in the right colours with no flash. Printing (invoices, receipts) always uses the light look.

### Fixed

- The Download menu now opens on top of the page (like the gear menu), so nothing on the page can cover or clip it.

## 2.13.1 — 2026-12-10

### Fixed

- **On phones, the Settings (gear) menu, the Notifications panel and the Download menu were cut off at the edge of the screen.** They now always open fully on screen (checked at 320, 360 and 390 px wide and on desktop), never taller than the space available (the rest scrolls inside), and close or follow the button when the page scrolls.

## 2.13.0 — 2026-12-10

### Added

- **Download as Excel or PDF**, not only CSV. Every list with a **Download** button (Sales, Products, Customers, Purchases and now Vehicle bookings) offers:
  - **Excel (.xlsx)**: every column, amounts stored as numbers, dates as real dates, a frozen header with filters, live totals under the money columns, and an "About" sheet (company, export time, currency).
  - **PDF**: an A4 landscape report with the company name, zebra rows, totals, page numbers and "Page x of y".
  - **CSV**: for other software, as before.

  Typed formulas can't run in any of the three.
- **Android app (.apk)**: a 42 KB app for Android 7 and newer that opens Itekadeck full screen and works offline like the installed web app. Downloads go to the phone's Downloads folder, photo uploads use the camera or gallery, Print uses Android printing, and phone, WhatsApp and email links open their own apps. Source and build script are in `android/`.
- **Linux program (.AppImage)** next to the Windows .exe (`desktop/`).
- Print buttons and offline receipts work inside the Android app, and "Install the app" is hidden when already inside one of the apps.

### Fixed

- **Demo sales marked "Paid" showed the full amount as still due** (lists, downloads, balance totals). The demo data now records them as paid in full, and databases created that way are repaired on upgrade.

## 2.12.0 — 2026-12-09

### Added

- **Install Itekadeck as an app** on Android, iPhone/iPad, Windows, Mac and Linux. Use the browser's install option, or **Settings → Install the app** in the dashboard. It opens in its own window with the Itekadeck icon, and shortcuts for "New sale" and "Products".
- **Works offline.**
  - Every dashboard page you have opened, and the main pages saved ahead every 3 hours, opens with no internet. This includes Platform admin for the platform owner.
  - **Counter sales**, **new products** and **product edits** made offline are kept on the device and sync by themselves when the connection returns.
  - An offline sale can print an 80 mm receipt straight away; its invoice number is given when it syncs.
  - A bar at the bottom shows "Offline", how many changes are waiting, or which ones the server refused (for example, stock ran out) with **Try again** and **Discard**.
  - Anything else gives a clear "You're offline" message instead of an error.
  - A change sent twice (the reply was lost, then it synced again) is saved only once.
  - Signing out, switching company or opening the sign-in page removes saved pages from the device. Signing out warns if offline changes haven't synced yet.
- **Windows program (.exe)** in `desktop/`: a portable `Itekadeck-Portable-2.12.0.exe` that opens the live app in its own window and works offline the same way.
- **New pages:**
  - **Why Itekadeck** (`/why`)
  - **Terms of Service** (`/terms`)
  - **Privacy Policy** (`/privacy`), written for Rwanda's Law Nº 058/2021 on personal data and privacy

  They are linked from the home page, the sign-up form, the dashboard footer and company websites. The operator name, address and registration numbers are placeholders in `src/lib/legal.ts`.

### Upgrade

Database version 11 adds `client_ref` to sales and products. It is applied automatically on first start.

## 2.11.1 — 2026-12-08

### Fixed

- **Hire requests and orders refused with "Request could not be sent." / "Order could not be placed."** Some phone keyboards, autofill and password managers fill every text box, even an invisible one, so the hidden robot-trap field kept blocking real customers. The hidden field is gone. Spam is still held back by the per-connection and per-company hourly limits, and by the staff confirmation call before anything is handed over.

## 2.11.0 — 2026-12-08

### Added

- **Track an order or booking without an account.**
  - Every website order and hire request now ends with a private "Track your order / booking" link, on the confirmation screen and in the confirmation email. The email also shows the order or booking number and when it was placed.
  - The tracking page on the company website (/shop/company/track) shows:
    - the status with progress steps (order: received, delivered, invoice issued; hire: requested, confirmed, on hire, returned);
    - what was ordered or hired, with the dates for a hire;
    - total, paid, balance due and a progress bar;
    - the state of the latest proof of payment, and a button to send one.
  - A customer without the link can type the order or booking number and the phone number they used, in any format (+250 785…, 0785…).
  - Payment, rejected-proof and balance-reminder emails to guests carry the same tracking link.
  - Only the customer's first name is shown: no phone, email or other customers' details. A wrong number, a wrong phone and a reference that doesn't exist all get the same answer, and lookups are rate-limited (10 per 15 minutes per connection, 8 per order).
  - "Track an order or booking" links are in the website footer and on the account sign-in page.
- **Who placed it, for staff.** Online orders (Sales) and website hire requests (Bookings) show:
  - **Guest · new**, **Account**, or **✓ Account, email confirmed**;
  - how many earlier orders the same customer has, or how many finished hires on the same phone number.

  This tells staff on the confirmation call how well they know the customer.

### Fixed

- The notify test assumed a demo vehicle was free tomorrow; at some times of day none is. It now adds its own vehicle when needed.

## 2.10.0 — 2026-12-08

### Fixed

- **"Request could not be sent." when hiring a car.** The website's hidden anti-robot field was called `website`, and phone and Chrome autofill filled it in, so real customers were treated as robots. Every retry also counted towards the hourly limit, which is why it then locked for about 50 minutes. The field now has a name autofill ignores, and the limit is 10 requests an hour per connection (was 6).
- **Past and far-future dates.**
  - Website hires and quotes: the pick-up can't be in the past (1 hour's leeway) or more than a year ahead.
  - Staff bookings: a booking still to happen can start at most 24 hours back. A hire that is already on the road or finished can be written up late (up to 90 days back), and an "on hire" booking can't start in the future.
  - Sales and purchases can't be dated in the future.
  - Discount codes: the end date must be in the future and counts to the end of that day.
  - Every date picker now limits what you can choose.
- Website visitors no longer see another customer's booking reference when a vehicle is taken.
- **Long lists stayed blank.** A table much taller than the screen (for example Sales with about 200 rows) never appeared, because its scroll-in animation waited for 6 % of it to be visible. Any part in view now shows it, and very tall blocks skip the animation.

### Added

- **Proof of payment.** After ordering or booking, and later from *My account*, a customer can send a receipt photo, paste the MoMo/bank message, or enter the transaction ID. Guests can do this from their confirmation screen through a signed link.
- **Payment checks page** (sidebar, with a count of what's waiting). Staff see the receipt, the message and the order's total, paid and balance, then:
  - **approve**, with an editable amount, which adds the money to the order or hire;
  - or **reject** with a reason.
  
  The customer is told either way, in their account and by email.
- **Part payments that add up.** Orders and hires keep track of what has been paid, with a payment history. *Pay* / *Record payment* takes any amount up to the balance.
  - Lists, invoices, receipts and the customer's account show **Paid** and **Balance due**.
  - A walk-in sale becomes *Paid* when the balance reaches zero.
  - An online order keeps its delivery status: being paid doesn't mark it delivered.
- **Balance reminders.** Customers who have paid part, or who have returned a vehicle with money still owed, get a reminder by email and in their account every 3 days until it's paid.
- **"How customers pay you ahead"** in Online shop / Booking website settings. This is your MoMo number or bank details, shown when a customer sends a proof.
- **Company website: separate Shop and Vehicle hire tabs.** Each tab shows only its own items. The menu, buttons and `#hire` / `#equipment` links switch tabs.
- **Sliding ad of everything you offer.** It shows products and vehicles in turn, 2 seconds each. It pauses when you hover over it, stays still for people who turn off motion, and clicking a slide opens that item.
- **Identical vehicles listed once, with counts.**
  - A listing shows how many are free, for example "3 of 5 available now".
  - When all are out, it says **Hired** and when the next one is free, and offers "Book for later" starting from then.
  - A booking takes whichever unit is free.
- Products show how many are in stock and **Sold out**.
- `npm run test:payments` (47 checks).

### Upgrade

Database version 10: on first start the app adds the `order_payments` and `payment_proofs` tables and columns for amounts paid and reminders, so there is nothing to run by hand. Sales already marked paid are recorded as paid in full. Then fill in *How customers pay you ahead* in your website settings.

## 2.9.0 — 2026-12-07

### Added

- **Itekadeck contact everywhere.** Support phone **0785193454** and email **itekadeck@gmail.com** on the home page, in every dashboard (settings menu and page footer), in every email, and in `/.well-known/security.txt`. The demo companies use the same contact (existing databases are switched over once, automatically). The platform owner can change the support contact in the admin console.
- **"Powered by Itekadeck 2026"** on every company website, customer account page, printed invoice and receipt, and every email. Companies can't change or hide it.
- **Company contact from sign-up.** Sign-up now asks for a phone number; the phone and email used to sign up become the company's contact details (website, invoices). Owners and admins change them any time in Settings → *Company contact details*. Each company only ever sees and edits its own.
- **Dashboard greeting and clock.** "Good morning / afternoon / evening, Name 👋" with today's date, and a live clock (company time zone) on every dashboard page.
- **Settings button with Exit.** A ⚙️ button next to the clock opens Settings & profile, Plan & billing (owners/admins), Platform admin (platform owner), the Itekadeck support contact, and **Exit** (sign out).
- **Platform owner controls** (admin console, platform owner only — company owners can't do any of this):
  - **Plan prices**: set Pro and Business monthly/yearly prices. The home page, billing pages and payments use them at once. Starter stays free.
  - **Discounts**: give a company 1–90 % off every paid plan, optionally until a date, with a note. The company sees the old price crossed out and pays the discounted amount. Its owner and admins are notified.
  - **Pro gifts**: gift Pro (or Business) for 1–24 months to a company on Starter. Gifting again extends it; the owner can end it early. When it ends, the company goes back to Starter automatically (checked hourly and at sign-in) and is notified.
  - **Ban / Unban** accounts (signed out everywhere at once) and **Delete** accounts. Deleting first shows what happens: a company where they're the only member is deleted with them; a company with other members is handed to its next owner/admin. Platform owners and your own account can't be deleted.
  - **Delete a company** with all its data (type its name to confirm).
- `npm run test` suite `scripts/owner-test.mjs` (53 checks).

### Changed — what strangers can see

- **Invoice links no longer show record numbers.** `/invoice/12` is now `/invoice/s_Xk3v…` and a customer's `/account/invoice/7` is `/account/invoice/i_Pq9…`: an unguessable code encrypted with your `AUTH_SECRET`. It hides how many sales or invoices a company has and stops anyone counting through them; changing one character opens nothing. (The pages still check the viewer is allowed — another company can't open it even with the code.) Customer invoice pages only accept the code.
- **Browser code**: production builds ship no source maps and strip `console` logging, so *View page source* and *Inspect* show only minified code. Server code, database queries and secrets never reach the browser (checked: no `AUTH_SECRET`, `DATABASE_URL`, SQL or encryption code in the browser files).
- The red "Delete" confirmation buttons showed blank (white on white); they're solid red again.

### Upgrade

Database version 9: on first start the app adds the `platform_settings` table and three discount columns to `organizations` — nothing to run by hand. Keep the same `AUTH_SECRET`: invoice link codes are made from it.

## 2.8.4 — 2026-12-06

Full error check of the whole app (type check, lint, production build, dependency audit, all five test suites on PostgreSQL and MySQL, and every page opened in a browser as each demo account and the demo customer) — no errors found. Fixes and safeguards from the review:

### Added

- **`npm run remove-non-demo`** — deletes everything that isn't demo data: accounts people signed up with, the companies they created (with all their data) and website customer accounts. Shows a preview by default; deletes only with `--confirm`, in one transaction. Always keeps the demo accounts and companies, the demo customer and every platform owner. `--keep email` keeps more accounts (and their companies); `--keep-customers` keeps website customers.

### Changed

- **"Vehicle returned" can't be pressed by accident.** It now asks first ("Mark the Land Cruiser Prado as returned? …") and is no longer a one-click button on the booking list: on-hire rows show **Manage**, which opens the booking. Ending a hire is never a single tap.
- **Undo start** — a dispatcher who started a hire by mistake (vehicle hasn't left) can put it back to Confirmed. The customer is told in their account.
- **Re-open hire** — owners and admins can re-open a hire whose return was recorded by mistake, with the same dates and price, as long as no invoice has been issued yet (once invoiced, refund the invoice instead). It's refused if the vehicle has been booked for those days since. The customer is told in their account and can no longer confirm until the real return. Dispatchers can't re-open.
- The activity log marks these as "start undone" and "re-opened: return recorded by mistake".

### Fixed

- **Friendly "not found" pages.** A mistyped company website address, a website that isn't switched on, or an invoice that isn't the customer's used to show a bare grey "404". They now explain what happened and offer a way back ("My invoices", "Back to the website", "Go to Itekadeck"). Search engines are still told not to list these pages.
- **Sale prices ended early.** A sale set to end on, say, 10 January stopped at 02:00 that morning (midnight UTC) while the shop still said "Sale ends 10 Jan". A sale end date now means the end of that day in the company's time zone. Sales saved before 2.8.4 keep their old end time until edited.
- The sale, purchase and sale-end date fields defaulted to — and, when editing, showed — the UTC date, so between midnight and 02:00 in Kigali they showed yesterday. They now use the company's date.
- "Vehicle already booked" messages showed UTC dates; they now show the company's dates.
- An invoice can no longer be issued at the same instant a manager re-opens the hire or refunds the order (the order or booking is locked and re-checked while the invoice is written).

## 2.8.3 — 2026-12-05

### Fixed

- **Demo logins that didn't exist.** Demo data is only created on an empty database, so a demo database first set up before 2.6 never got Iteka Logistics — `moses@saledeck.io` and `eric@saledeck.io` failed with "Incorrect email or password" even though the sign-in page offered them. On start, a demo database (one that has Northwind's demo owner) now gets Iteka Logistics with its fleet, bookings, Moses and Eric if they're missing; real databases are never touched.
- The sign-in and landing pages now offer only demo accounts that exist in the database.
- `npm run reset-passwords` names any demo accounts missing from the database and says how to add them.

## 2.8.2 — 2026-12-05

### Added

- **`npm run reset-passwords`** — resets passwords straight in the database (Postgres or MySQL, local or hosted with TLS). With no options it puts every demo account (staff and the demo website customer) back to `password123`. `--email` and `--all --confirm` reset real accounts, but only to a strong password you give (12+ characters). Each reset also turns off two-factor sign-in (unless `--keep-2fa`), signs the account out everywhere and clears sign-in lockouts. `--dry-run` previews.

## 2.8.1 — 2026-12-05

### Fixed

- **Hydration warnings** ("A tree hydrated but some attributes of the server rendered HTML didn't match"):
  - The scroll-reveal animation, which lives in the root layout, could add its `reveal-pending` class to page content before React had hydrated it (pages stream in behind a loading boundary). It now waits for the first page load to settle, only touches elements React has already claimed, and rescans as the rest hydrates. Animations behave exactly as before.
  - The booking calendar's "now" line used a separate clock reading on the server and in the browser; the server now sends its time with the page.
- **Dates and times are shown in one business time zone everywhere** (`NEXT_PUBLIC_APP_TIME_ZONE`, default Africa/Kigali). Before, they were formatted in whatever zone the machine used, so a UTC server (e.g. Vercel) and a browser in Kigali could show different times — and the booking calendar could draw different days. Booking times typed in the dashboard or on the booking website now mean the company's local time even if the visitor's phone is set to another zone (daylight-saving aware).
- Numbers such as stock units use a fixed format (`1,234`) instead of the browser's locale.

### Changed

- The optional reminder time-zone setting is now `NEXT_PUBLIC_APP_TIME_ZONE` (was `APP_TIME_ZONE`), because browsers need it too.

## 2.8.0 — 2026-12-05

### Added — notifications, reminders and invoices

- **Notifications inside the platform.** A bell in every workspace (with unread count) and a Notifications tab in every customer account. Staff hear about new online orders and hire requests, customer cancellations, confirmations, refund requests and fleet deadlines — each person only for their own job (a dispatcher gets bookings, a shop manager gets orders, refunds go to owners/admins).
- **Status updates on the platform only.** When staff confirm, start, complete or cancel a booking, or mark an order delivered or refunded, the customer sees it in their account (no email).
- **Cancellations on the platform.** A customer cancelling a booking request notifies the company's staff in-app; staff cancelling notifies the customer in-app. A booking confirmed a moment earlier can no longer be cancelled online (atomic check).
- **Fleet deadline reminders — email and in-app.** Pick-up within 36 h, return due within 36 h, and overdue vehicles: the renter is emailed and notified in their account; staff get in-app alerts, plus an email for overdue vehicles. Runs every hour on a normal server, once a day on Vercel (`/api/cron/reminders`, protected by `CRON_SECRET`). Each reminder is claimed before sending, so overlapping runs never send one twice.
- **Customer email confirmation.** New website accounts get a branded confirmation link (48 h, single use, only valid on that company's site). Confirming links earlier guest bookings and orders made with the same email — safe now that ownership is proven. A password-reset link also counts as confirmation.
- **Invoices on the customer's final confirmation.** When an order is delivered & paid or a vehicle is returned, the customer clicks *I received my order* / *Confirm the hire is complete* and gets the invoice in their account and by email, with a printable page. Staff can issue it themselves (needed for guests) from **Invoices → Ready to invoice**. Confirming twice — even at the same moment — always returns the same invoice.
- **Refunds decline the invoice.** Customers can request a refund with a reason; owners/admins refund (full or partial) or turn the request down. A refund marks the invoice *Refunded · declined* (stamped on the printable copy), marks the order refunded and returns a fully refunded order's items to stock, and tells the customer in-app and by email.
- New **Invoices** page for staff with totals, filters and refund handling.
- `scripts/notify-test.mjs` — 77 checks.

### Security

- **Next.js 16.2.6 → 16.5.0**, fixing published critical advisories (including a proxy bypass that could skip the CSRF guard, and several RCE/DoS issues). Production dependencies now audit clean; PostCSS and drizzle-kit updated.
- API writes must be `application/json` (415 otherwise) — blocks HTML-form and `text/plain` CSRF even in browsers that don't send `Origin`.
- JSON bodies are capped while streaming (64 KB; 2.2 MB for photo uploads) → 413, so oversized requests can't exhaust memory.
- All API responses are `Cache-Control: no-store`; new `Cross-Origin-Resource-Policy`, `X-Permitted-Cross-Domain-Policies`, `Origin-Agent-Cluster` and a 2-year HSTS.
- Client IP is taken from Vercel's own header on Vercel (can't be forged there).
- Email subjects/names are stripped of line breaks (header-injection guard); all customer emails are built from escaped parts.
- Single-use tokens (reset, confirmation) are consumed with a conditional update, so two simultaneous clicks can't both succeed; reset and confirmation tokens can't be swapped.
- Optional `/.well-known/security.txt` (`SECURITY_CONTACT`).
- `security-test.mjs` grew to 32 checks.

### Fixed

- The background reminder loop now creates the schema first if the server hasn't served a request yet.

### Upgrade

Automatic (schema v8: `notifications`, `invoices`; reminder columns on `bookings`; `email_verified_at` on website accounts). Existing website accounts start unconfirmed and see a "Confirm your email" banner. On Vercel, add `CRON_SECRET`.

## 2.7.0 — 2026-12-05

### Added — your platform, your brand, your customers

- **Choose what you use.** Registering a company now starts with "What will you use Itekadeck for?" — **Sales** (invoices, stock, purchases), **Logistics** (fleet, bookings, hire website) and/or **Shop** (online store). The workspace shows only what was chosen: menus, home page, roles and APIs follow the choice. The owner can add or remove products later under **Settings → Your platform**.
- **Roles for each job.** Besides owner/admin and Sales staff: **Dispatcher** (bookings, pick-ups and returns — can't change rates or the fleet) and **Shop manager** (products, photos, sale prices, discount codes and shop settings — no billing, team or branding). Permissions are checked on the server for every write; roles that don't fit the company's products can't be assigned.
- **Photos.** Up to 6 photos per product and per vehicle, plus a company logo. Images are shrunk in the browser to WebP, checked by their real file bytes (an HTML file renamed .png is refused), stored in the database and served from signed, cacheable URLs. First photo is the cover; reorder by "make cover".
- **Sale prices and discount codes.** Optional online sale price/rate with an end date, shown with the regular price struck through and a "Deals" strip. Discount codes (percent or fixed, shop/hire/both, minimum order, start/end dates, usage limit) — a limited code can't be over-used even by simultaneous orders.
- **Branded websites.** Each company sets its colour, logo, headline, "About us" and its web address (`/shop/<address>`). The storefront, customer area and the company's own workspace sidebar use the company's name, logo and colour — e.g. a KFL Logistics booking site and an Ikaze e-shop, side by side on one platform.
- **Customer accounts per company.** Shoppers and renters create an account on a company's site to track orders and bookings, cancel a booking request, keep their delivery details and reset a forgotten password. Accounts are separate per company (signing in at one shop doesn't sign you in at another), separate from staff logins, and give no access to the business workspace. Checkout and hire forms fill in automatically when signed in.
- Product detail view with photo gallery; discount code box in the cart and in the hire form.
- Demo: `nadia@saledeck.io` (shop manager), `eric@saledeck.io` (dispatcher) and the website customer `amani@example.com` on both demo sites; Northwind runs Sales + Shop, Kigali Electronics Sales only, Iteka Logistics Logistics only.
- `scripts/platform-test.mjs` — 86 checks (product gating, roles, photo security, sale prices, the code-usage race, customer isolation, password reset, branding, web addresses).

### Fixed

- Editing a product through the API without sending the stock quantity (e.g. only setting a sale price) reset its stock to 0. Fields that aren't sent are now kept.

### Upgrade

Automatic (schema v7: `media`, `discount_codes`, `shop_customers`, `shop_sessions`, `shop_tokens`; product/vehicle sale columns; branding columns). **Existing companies keep all three products**, so nothing disappears; owners can trim them under Settings → Your platform. New sign-ups get only what they pick.

## 2.6.0 — 2026-12-04

### Added

- **Fleet & bookings (car, truck, van, bus, motorbike, equipment hire).** Fleet board with vehicle illustrations tinted to each vehicle's colour, live status (available / on hire / maintenance), 30-day utilisation and monthly hire revenue. Bookings page with a 21-day availability calendar (click an empty day to book, click a bar to manage), live quote and clash check while typing, drivers, discounts, deposits, payment tracking and a request → confirmed → on hire → completed flow with enforced transitions. The vehicle row is locked while booking, so simultaneous requests can never double-book. Plan limits: Starter 3 vehicles, Pro 40, Business unlimited.
- **Online shop.** Public storefront at `/shop/<company>` (Pro and Business): equipment catalogue with categories, search, cart and checkout (delivery or pick-up, pay on delivery or mobile money), plus a vehicle hire page with live price and availability. Orders become pending online sales that reserve stock; hire requests land in Bookings; owners/admins and the customer are emailed. Server-side pricing (tampering ignored), no cost prices or exact stock exposed, per-IP and per-shop rate limits, honeypot spam trap, CSRF protection. Managed from the new **Online shop** page (switches, tagline, link, which products and vehicles are listed). Products get a "Show in my online shop" switch; Sales shows 🌐 online orders with delivery address.
- **Scroll animations everywhere** — content rises into view as you scroll on every page (landing, sign-in, registration, dashboard, shop), tables reveal row by row; respects reduced motion. Landing page restyled in liquid glass with the new modules.
- Grouped sidebar (Workspace · Sell · Stock · Hire · Account · Platform).
- `scripts/fleet-shop-test.mjs` — 53 checks (double-booking race, transitions, isolation, plan limits, public shop security).

### Fixed

- **Demo accounts saw each other's data.** The demo seed made the platform owner and Lena members of Northwind, so every demo login showed Northwind's sales. Now each demo account belongs only to its own company, and the platform owner sees only the admin console. Existing databases are cleaned up automatically on start.
- Landing page chart bars never rendered (zero height).

### Upgrade

Automatic (schema v6: `vehicles`, `bookings`, shop columns). Existing products start unlisted and the shop starts switched off — turn it on under **Online shop**.

## 2.5.0 — 2026-12-04

### Added — liquid glass & motion

- **Liquid-glass surfaces:** translucent cards with edge highlights and sheen over a slowly drifting colour background; frosted (live-blur) dialogs, notifications and mobile top bar; dark glass sidebar with a glowing pill for the active page.
- **Loading:** liquid "metaball" loader, logo badge that fills with liquid, glassy shimmer skeletons, gradient ring spinners, and a glowing progress bar that starts the moment a link is clicked.
- **Motion:** page sections rise in one after another, dashboard figures count up, cards lift on hover, buttons get a light sweep and a springy press, dialogs and notifications spring in, the mobile menu slides in.
- Turned off automatically when the device asks for reduced motion; plain white surfaces when printing.
- Built for low-end phones: no animation libraries, live blur only where content sits behind it, animated background uses soft gradients rather than blur filters.

## 2.4.1 — 2026-12-01

### Changed

- **Renamed SaleDeck → Itekadeck** everywhere users see it: app, logo badge (ID), emails, invoices, MoMo payment notes, authenticator-app label, downloads and docs. Internal identifiers (cookies, the `saledeck_meta` table) are unchanged, so upgrading signs nobody out and needs no database changes. Existing 2FA codes keep working.
- Server install script now uses the `itekadeck` service, user and folder (`/opt/itekadeck`).

## 2.4.0 — 2026-12-01

### Added — Vercel + Supabase support (see DEPLOY-VERCEL.md)

- Works through **transaction-mode poolers** (Supabase port 6543, PgBouncer): the startup lock is skipped there and otherwise held on one dedicated connection (it could previously leak across pooled connections).
- **Supabase TLS**: `DATABASE_SSL_CA` accepts the certificate text itself (no files needed on Vercel). URL `sslmode=` parameters no longer override `DATABASE_SSL` — node-postgres turned `sslmode=require` into verification against system CAs, which fails for Supabase. Supabase without a CA connects encrypted (`require`) and the admin checklist asks for the CA.
- Smaller connection pools on serverless (`DATABASE_POOL_MAX`, default 3 on Vercel).
- Account-lockout alert emails use `after()`, so serverless functions don't stop before the email is sent.
- `vercel.json` daily health check (keeps a free Supabase project active).
- Tested: smoke (100) + security (25) suites through PgBouncer in transaction mode with a private CA, plus a wrong-CA rejection test.

## 2.3.1 — 2026-12-01

### Fixed

- First page load after upgrading could fail with `Failed query … sessions.last_seen_at` (Unknown column): the page looked up the session while the automatic schema upgrade was still running. Session lookups now wait for the upgrade.
- The Next.js dev badge ("Compiling…") is hidden during `npm run dev`.

## 2.3.0 — 2026-12-01

### Added — security layers (see SECURITY.md)

- **Two-factor required** for the platform owner and organisation owners/admins in production (`REQUIRE_2FA=admins`; `all` for everyone; `off`). Until it's set up the user only sees a setup page — pages, invoices and API return no business data — and required 2FA can't be turned off.
- **Account lockout across IPs:** 10 wrong passwords for one account from anywhere pause password sign-in for 15 minutes, and the account owner is emailed.
- **Persistent rate limits** in a new `rate_limits` table (hashed keys, no emails/IPs stored): limits survive restarts and are shared by every server instance. 429 responses include `Retry-After`.
- **Session hardening:** idle timeout (2 h, `SESSION_IDLE_MINUTES`), 7-day maximum (`SESSION_MAX_DAYS`, was 30), `__Host-` cookie prefix in production.
- **CSRF guard:** writes to `/api` coming from another website are refused (Origin / Sec-Fetch-Site).
- **Database TLS:** encrypted, certificate-verified connections to any non-local database by default (`DATABASE_SSL`, `DATABASE_SSL_CA`).
- **Trusted client IP:** `CLIENT_IP_HEADER` / `TRUSTED_PROXY_HOPS` so forged `X-Forwarded-For` can't dodge IP limits.
- **Brevo HTTPS email API** (`BREVO_API_KEY` + `MAIL_FROM`) for hosts that block SMTP ports.
- **Free hosting kit:** `DEPLOY-FREE.md`, `render.yaml` (Render + Neon), `deploy/oracle/` (one-command Oracle Cloud Always Free install with Caddy HTTPS, firewall, automatic security updates, local-only Postgres, nightly backups).
- Admin security checklist now flags non-HTTPS URLs, 2FA off, and unencrypted database connections.
- `scripts/security-test.mjs`: 25 checks for the above.

### Fixed

- MySQL: column defaults like `created_at` were written in the server's local time zone but read as UTC (3 hours off in Uganda). Connections now use UTC.
- `/api/health` shows only `ok` and `schemaVersion` in production.

### Upgrade

Automatic (schema v5). Everyone is signed out once (new cookie name). In production, owners and admins are asked to set up 2FA at their next sign-in — have an authenticator app ready, or set `REQUIRE_2FA=off` temporarily.

## 2.2.0 — 2026-11-30

### Added — printable invoices and receipts

- **Invoice for every sale** at `/invoice/<id>`: business name, address, phone, email and TIN; customer ("Bill to"), payment method, who served; numbered lines; subtotal, discount, tax with rate, total; *Paid in full* / *Amount due*; a REFUNDED stamp for refunds; notes and your invoice footer.
- **Three formats:** A4 and A5 invoices, and an **80 mm thermal receipt** whose paper length fits the content. Each prints as exactly one page; use *Save as PDF* in the print dialog for a PDF.
- **Sales screen:** an *Invoice* button on every sale, and a *Print invoice* / *Print receipt* prompt right after recording a sale.
- **Settings → "Shown on invoices & receipts":** business phone, email, tax ID (TIN/VAT), address and invoice footer (payment instructions, return policy, thank-you note).
- Invoices are tenant-scoped like everything else: another company's invoice shows "not found".
- Smoke test: 100 checks (adds invoice rendering, receipt format and cross-company isolation).

### Database

- Schema v4 adds the five business-detail columns to `settings`. Upgrades automatically on first start.

## 2.1.1 — 2026-11-30

### Fixed — mobile money

- **Wrong amount sent to MTN.** Plan prices are in USD, but the USD number was sent with the local currency code — with `MTN_MOMO_CURRENCY=UGX` a $29 plan would have asked for UGX 29. Prices are now converted with `MTN_MOMO_USD_RATE` (rounded up; whole units for RWF/UGX/XOF/XAF/GNF). Owner payouts use the same conversion. Without a rate, live MoMo is disabled instead of under-charging.
- **Country list.** Removed Kenya, Nigeria and Sierra Leone (not MTN MoMo API markets) and added Rwanda, Zambia, Cameroon, Côte d'Ivoire, Benin, Congo-Brazzaville, Guinea, Eswatini and South Sudan.
- **One country in live mode.** MTN issues production keys per country, so the checkout now offers only the country of `MTN_MOMO_TARGET_ENV`, and the server rejects numbers from other countries.
- The checkout shows the exact amount the customer will approve in their wallet currency (with the USD equivalent), and a leading 0 typed in the phone number is ignored.
- Payouts → Integration status shows the MoMo country and currency, or why MoMo is disabled.

## 2.1.0 — 2026-11-29

Security upgrade. The database upgrades itself (schema v3); **everyone is signed out once** because session ids are now stored hashed. Set `AUTH_SECRET` before deploying — see DEPLOYMENT.md.

### Fixed — "login goes nowhere"

- **Opening the app through the computer's network address (`http://192.168.x.x:3000`) in development left the login page dead.** Next.js 16 blocks its development connection for any host except `localhost`, so the page never became interactive and *Sign in* only reloaded the page. The app now allows this computer's own network addresses (and private LAN ranges) in development only.
- If the page's script hasn't loaded, the sign-in form now does nothing visible instead of reloading the page with the form contents in the address bar.

### Added

- **Two-factor authentication** with any authenticator app (Google/Microsoft Authenticator, 1Password, Authy…): QR-code setup, 10 single-use recovery codes (downloadable), regenerate and turn-off flows (password + code). Codes can't be replayed; secrets are encrypted with AES-256-GCM using `AUTH_SECRET`.
- Sign-in becomes two steps for 2FA accounts: a correct password returns a 10-minute single-use challenge, not a session. Wrong codes are limited to 5 per attempt and 10 per account per 15 minutes. A password-reset link no longer signs a 2FA account in.
- **Stronger new passwords:** at least 10 characters, not a common password, not containing your email, and not found in known data breaches (Have I Been Pwned range API with k-anonymity; fails open if unreachable; `PASSWORD_BREACH_CHECK=false` disables it). Existing passwords keep working for sign-in. A rejected password no longer uses up a reset/invite link.
- **Hashed session ids** — the database stores only SHA-256 digests of session cookies.
- **Sign-in log** of every attempt (success, wrong password, unknown email, wrong 2FA code, blocked, rate-limited), kept 180 days.
- **Settings → security:** two-factor status, active sessions with device and IP, "sign out other devices", and recent sign-in activity.
- **Security alert emails** for sign-ins from a new device/network, password changes, 2FA on/off and recovery-code use.
- **Content-Security-Policy** with a fresh nonce per request (`strict-dynamic`; inline/injected scripts blocked, `frame-ancestors 'none'`, `object-src 'none'`), and **HSTS** in production.
- Reminder banner asking organisation owners and the platform owner to turn on 2FA; platform admin shows a 2FA badge per account and checklist items for `AUTH_SECRET` and owner 2FA.
- Smoke test grows from 70 to 95 checks (2FA, replay, recovery codes, password policy, sessions, CSP); passing on MariaDB 10.11 and PostgreSQL 16.

## 2.0.0 — 2026-11-26

A hardening and completion release. Existing databases upgrade automatically on first start — **read "Upgrading an existing 1.x deployment" in DEPLOYMENT.md first.**

### Security fixes (critical)

- **Cross-tenant access.** Any signed-in user could read, edit or delete another company's products, customers, sales, purchases and stock adjustments by changing the id in the URL. Every route is now scoped to the caller's organisation, and foreign records return 404.
- **Writes landing in the wrong company.** Purchases and stock adjustments were saved without an organisation and silently defaulted to organisation 1. Tenant columns no longer have a default and are foreign keys.
- **Data leaking between companies.** The dashboard activity feed, the sales chart, low-stock counts and plan-usage counters were computed across all companies.
- **Public demo logins in production.** Every deployment seeded a platform-owner account and three others with the password `password123`. Demo data is now off in production; the platform owner comes from `PLATFORM_OWNER_EMAIL` / `PLATFORM_OWNER_PASSWORD`, and the admin console warns if your password is still the demo one.
- **Free paid plans.** Without payment keys, any card number passing a Luhn check activated a paid plan, also in production. Sandbox payments are now off in production unless `ALLOW_SANDBOX_PAYMENTS=true`, and live Stripe keys are refused (the integration only ever used a test token).
- **MoMo plan tampering and double settlement.** Confirming a mobile-money payment used the plan from the confirm request (pay for Pro monthly, confirm as Business yearly) and could settle twice. Confirmation now uses the stored payment, is scoped to the organisation and settles at most once.
- **Staff could change billing.** Any member could upgrade, downgrade or cancel the organisation's plan. Billing, settings, team management and deletions now require an owner or admin.
- **Password hash returned to the browser** by the profile update endpoint.
- **Email injection.** User-supplied names were inserted into email HTML unescaped, and the recipient display name could add extra recipients.

### Security hardening

- Emailed tokens are stored as SHA-256 digests, are single-use (atomic claim) and have purpose-specific lifetimes.
- Changing or resetting a password signs out other sessions; suspending an account signs it out everywhere.
- Rate limiting on login (failed attempts per IP+email), registration, password reset, verification resend and billing.
- Constant-time login for unknown emails; generic health-check errors in production.
- Security headers (`X-Frame-Options`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, COOP); `X-Powered-By` removed.
- CSV export neutralises spreadsheet formulas.
- Suspended organisations become read-only for their members.
- Payout destinations are scoped to the platform owner.

### Data integrity

- Sales, purchases, stock adjustments and product stock edits run in database transactions.
- Stock can no longer go negative or be oversold: decrements are conditional and fail with a clear message ("Not enough stock for X: 3 available, 5 needed") instead of being silently clamped to zero.
- SKUs and invoice/PO references are unique per organisation instead of platform-wide.
- Sales validate that the customer belongs to the organisation; archived products can't be sold.
- Editing a sale keeps each line's historical cost; editing a purchase keeps real product names.
- "Recount" adjustments now subtract stock, matching the Stock control screen.
- Editing a product's stock quantity records a recount adjustment so stock history stays complete.
- Input limits on quantities, prices, line counts and dates to prevent integer overflow and junk data.

### Bug fixes

- **Settings: the tax rate was never saved** (wrong field name). Currency and company name now also update the organisation.
- **Changing your password always failed** ("Name is required").
- **Overview page buttons rendered unstyled** (a client-only style object imported into a server component).
- **Redirect loop** between `/login` and `/dashboard` when the session cookie had expired.
- Email-verification links could fail in development because React ran the verification twice.
- Signing up before any other page had been opened failed on a brand-new database (registration didn't bootstrap it).
- The one-click demo button for the owner pointed at an account that didn't exist.
- Organisation backups only showed counts — they now download the JSON file.
- Plan copy promised "Unlimited monthly sales" and "3 team seats" on Pro while enforcing 2,000 and 5.
- The `middleware.ts` file convention (deprecated in Next.js 16) is replaced by `proxy.ts`.
- Lint error in the verify-email page; missing favicon (404).

### New features

- **Team management** for organisation owners and admins: invite by email with a role, resend invitations, change roles, remove members, seat limits per plan. New people set their own password from the invite link.
- **Forgot / reset password** flow.
- **CSV export** of sales, products, customers and purchases (Pro and Business — previously advertised but missing).
- **Per-organisation currency** across the app (RWF, UGX, KES, TZS, NGN, GHS, ZAR, XOF, USD, EUR, GBP and more; zero-decimal currencies shown without cents).
- **Platform admin:** account directory with suspend/reactivate, security checklist, real backup downloads.
- Company name on sign-up; resend-verification button; organisation name shown in the sidebar; role-aware navigation (staff no longer see delete buttons or billing actions).
- Banners for users without an organisation and for suspended organisations.

### Database

- Versioned schema (`saledeck_meta`) with automatic, tolerant upgrades from 1.x on both MySQL/MariaDB and PostgreSQL. See DATABASE.md.
- `schema.pg.ts` is the single source of truth; the MySQL schema and the DDL are generated (`npm run db:ddl`). The generated MySQL DDL no longer uses `CREATE INDEX IF NOT EXISTS`, which MySQL 8 does not support.

### Developer experience

- `npm run check`, `npm run db:ddl`, `npm run test:smoke` (70 end-to-end checks, passing on MariaDB 10.11 and PostgreSQL 16).
- `.gitignore` added; `.env` files, build output and `tsconfig.tsbuildinfo` are no longer part of the project.
- README, DEPLOYMENT and DATABASE docs rewritten for 2.0.
