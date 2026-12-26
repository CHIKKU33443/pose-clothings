# Pose Clothing — Laptop, Vercel, Supabase, and Phone Setup

ഈ guide `C:\pose-clothing` project-ൽ നിന്ന് site deploy ചെയ്ത് iPhone-ൽ admin ഉപയോഗിക്കുന്നതിനുള്ളതാണ്.

## ആദ്യം മനസ്സിലാക്കേണ്ടത്

Project-ന്റെ frontend, backend code files തയ്യാറാണ്. പക്ഷേ code files മാത്രം ഉള്ളതുകൊണ്ട് site live ആകില്ല. Supabase project/database, Vercel environment variables, ആദ്യ deployment, catalogue/stock records എന്നിവയും configure ചെയ്യണം.

Backend files iPhone-ലേക്ക് copy ചെയ്യേണ്ടതില്ല. Vercel ആണ് `/api/` backend പ്രവർത്തിപ്പിക്കുന്നത്; Supabase ആണ് orders/products/settings സൂക്ഷിക്കുന്നത്. iPhone-ൽ live website തുറന്ന് `/admin/` ഉപയോഗിക്കുന്നതാണ്.

## Project files എവിടെയാണ്?

ലാപ്ടോപ്പിലെ project root: `C:\pose-clothing`

- `index.html`, `styles.css`, `script.js` — പ്രധാന storefront frontend
- `assets\` — product, banner, logo, About Pose ചിത്രങ്ങൾ
- `collections.html`, `products.html` — collection/product page files
- `shipping.html`, `returns.html`, `privacy.html`, `terms.html`, `policy.css` — policy pages
- `admin\index.html`, `admin\admin.js`, `admin\admin.css` — phone-friendly store admin
- `api\store\bootstrap.js` — store config, categories, products, images, sizes, shipping എന്നിവയ്ക്കുള്ള storefront bootstrap API
- `api\store\products.js` — Supabase-ൽ നിന്നുള്ള product catalogue API
- `api\products.js`, `api\products\[id].js` — active products-ന്റെ public catalog APIs
- `api\store\checkout.js` — shipping quote, coupon check, website order request API
- `api\store\newsletter.js` — same-origin email subscription endpoint
- `api\store\content.js`, `api\admin\content.js` — public homepage/footer content and protected editor API
- `api\admin\newsletter.js`, `lib\brevo.js` — subscriber sync and protected Brevo campaign delivery
- `api\admin\auth.js`, `api\admin\data.js` — admin sign-in, legacy protected data API
- `api\admin\products.js`, `api\admin\products\[id].js`, `api\admin\products\[id]\stock.js`, `api\admin\categories.js` — product, category, and stock management
- `api\admin\store-config.js` — announcements, hero/footer slots, shipping threshold, and WhatsApp configuration
- `api\admin\orders.js`, `api\admin\settings.js`, `api\admin\upload.js` — orders, settings, and signed photo upload
- `lib\admin.js` — Supabase connection, admin session/security helpers
- `supabase\schema.sql` — base tables, permissions, and checkout functions
- `supabase\migrations\20261224_product_inventory_upgrade.sql` — additive product, variant, image, stock, and settings migration
- `supabase\migrations\20261224190000_newsletter_subscribers.sql` — private newsletter subscriber table
- `supabase\migrations\20261224214500_storefront_content_and_campaigns.sql` — managed banners/footer photos, subscription state, and campaign history
- `supabase\migrations\20261226120000_storefront_admin_upgrade.sql` — idempotent store config/category fields, atomic stock-aware order RPCs, and Storage policies
- `supabase\migrations\20261224175000_seed_pose_heavyweight_tee.sql` — idempotent active-catalog link/seed for POSE HEAVYWEIGHT TEE BLACK
- `vercel.json` — Vercel routing/security headers
- `.env.example` — environment variable പേരുകളുടെ ഉദാഹരണം മാത്രം; ഇതിൽ യഥാർത്ഥ keys ഇല്ല

Project-ൽ `package.json` ഇല്ല; frontend build command/dependency install step ആവശ്യമില്ല. Vercel static files-ഉം `api\` serverless functions-ഉം deploy ചെയ്യും.

## A. Laptop തയ്യാറാക്കുക

1. Windows laptop-ൽ project മുഴുവൻ `C:\pose-clothing` folder-ൽ ഉണ്ടെന്ന് ഉറപ്പാക്കുക. `api`, `assets`, `admin`, `lib`, `supabase` folders-ഉം root HTML/CSS/JS files-ഉം ഒരുമിച്ച് വേണം; വേർതിരിച്ച് upload ചെയ്യരുത്.
2. Node.js LTS ഇൻസ്റ്റാൾ ചെയ്തിട്ടില്ലെങ്കിൽ nodejs.org-ൽ നിന്ന് install ചെയ്ത് PowerShell തുറക്കുക.
3. PowerShell-ൽ പരിശോധിക്കുക:

   ```powershell
   node --version
   npm --version
   ```

## B. Supabase database സൃഷ്ടിക്കുക

1. supabase.com-ൽ account ഉണ്ടാക്കി **New project** തിരഞ്ഞെടുക്കുക.
2. Project name, database password, region എന്നിവ set ചെയ്യുക. Database password സുരക്ഷിതമായി സൂക്ഷിക്കുക.
3. Project തുറന്ന് **SQL Editor → New query** തിരഞ്ഞെടുക്കുക.
4. Laptop-ിലെ `C:\pose-clothing\supabase\schema.sql` തുറന്ന് മുഴുവൻ SQL copy ചെയ്ത് SQL Editor-ൽ paste ചെയ്ത് **Run** ചെയ്യുക. ഇത് നിലവിലെ products/orders/functions-ന്റെ base schema ആണ്; പഴയ `pose-product-images` bucket നിലനിർത്തുന്നു.
5. തുടർന്ന് `C:\pose-clothing\supabase\migrations\20261224_product_inventory_upgrade.sql` മുഴുവൻ SQL Editor-ൽ paste ചെയ്ത് **Run** ചെയ്യുക. Existing product data സുരക്ഷിതമായി നിലനിർത്തിക്കൊണ്ട് pricing/spec fields, normalized size stock/image/audit tables, `product-images` public bucket, RLS, ₹999 free-shipping default എന്നിവ ചേർക്കുന്നു. Production database-ന് മുമ്പ് Supabase backup എടുക്കുക.
6. Newsletter subscriber table സൃഷ്ടിക്കാൻ `C:\pose-clothing\supabase\migrations\20261224190000_newsletter_subscribers.sql` run ചെയ്യുക.
7. Homepage banners, footer photos, campaign history എന്നിവയ്ക്കായി `C:\pose-clothing\supabase\migrations\20261224214500_storefront_content_and_campaigns.sql` run ചെയ്യുക. **Table Editor → storefront_content**-ൽ default content-ും **newsletter_subscribers**-ൽ subscriber-ുകളും കാണാം. ഈ migration നിലവിലെ subscriber emails delete ചെയ്യില്ല.
8. Categories, unified storefront settings, DB-driven bootstrap എന്നിവയ്ക്കായി `C:\pose-clothing\supabase\migrations\20261226120000_storefront_admin_upgrade.sql` run ചെയ്യുക. ഇത് പഴയ product/content values migrate ചെയ്യുകയും order confirmation/cancellation stock RPC-കൾ normalized size-stock table-ലേക്ക് മാറ്റുകയും ചെയ്യുന്നു.
9. Live catalog-ൽ POSE HEAVYWEIGHT TEE BLACK ഇല്ലെങ്കിൽ അല്ലെങ്കിൽ inactive ആണെങ്കിൽ `C:\pose-clothing\supabase\migrations\20261224175000_seed_pose_heavyweight_tee.sql` run ചെയ്യുക. ഇത് നിലവിലുള്ള size stock overwrite ചെയ്യില്ല; missing S/M/L/XL/XXL rows 0 stock-ൽ സൃഷ്ടിക്കുകയും image record ഇല്ലെങ്കിൽ മാത്രം `/assets/tee-black.jpg` ബന്ധിപ്പിക്കുകയും ചെയ്യും.
10. Supabase **Authentication**-ൽ email/password sign-in അനുവദിക്കുക; public sign-ups disable ചെയ്യുക.
11. **Authentication → Users → Add user** വഴി admin-നായി ഉപയോഗിക്കുന്ന email-ൽ user സൃഷ്ടിച്ച് password set/confirm ചെയ്യുക. Admin email, password-ഉം സുരക്ഷിതമായി സൂക്ഷിക്കുക.
12. **Project Settings → API**-യിൽ നിന്ന് ഇവ copy ചെയ്ത് password manager/secure note-ൽ സൂക്ഷിക്കുക:
   - Project URL
   - anon/public key
   - service_role secret key

`service_role` key private ആണ്. അത് website JavaScript-ലോ chat-ലോ screenshots-ലോ ഇടരുത്. `.env.example`-ലെ `YOUR_...` values placeholders മാത്രമാണ്.

## C. Vercel-ലേക്ക് laptop-ിൽ നിന്ന് deploy ചെയ്യുക

ഈ project ഇപ്പോൾ Git repository ആയി തയ്യാറായിട്ടില്ല; അതിനാൽ ആദ്യ deploy-യ്ക്ക് Vercel CLI നേരിട്ട് ഉപയോഗിക്കാം. GitHub ഉപയോഗിച്ച് deploy ചെയ്യണമെങ്കിൽ പിന്നീട് GitHub repository ഉണ്ടാക്കി Vercel-ൽ import ചെയ്യാം.

1. PowerShell തുറന്ന് Vercel CLI install ചെയ്യുക:

   ```powershell
   npm install --global vercel
   ```

2. Vercel-ൽ sign in ചെയ്യുക:

   ```powershell
   vercel login
   ```

   Browser-ൽ തുറക്കുന്ന login സ്ഥിരീകരിക്കുക.

3. Project root-ിലേക്ക് പോകുക:

   ```powershell
   cd C:\pose-clothing
   ```

4. ആദ്യ deploy തുടങ്ങുക:

   ```powershell
   vercel
   ```

5. CLI ചോദിക്കുന്നതനുസരിച്ച് Vercel account/team തിരഞ്ഞെടുക്കുക. ആദ്യമായതിനാൽ പുതിയ project create ചെയ്യുക; project name `pose-clothing` നൽകാം. Code directory `.` (നിലവിലെ folder) ആയി നൽകുക.
6. Framework ചോദിച്ചാൽ **Other** തിരഞ്ഞെടുക്കുക. Build command ഇല്ലാതെ തുടരുക; output directory-യും project root-ൽ നിന്നുള്ള default ആയി വിടുക. `index.html`, `api\`, `vercel.json` ഉള്ള അതേ root ആണ് deploy ചെയ്യേണ്ടത്.
7. Deploy പൂർത്തിയായാൽ ലഭിക്കുന്ന Preview URL കുറിച്ച് വെക്കുക. ഈ ഘട്ടത്തിൽ Supabase environment variables ചേർത്തിട്ടില്ലെങ്കിൽ API-കൾ ഇനിയും പ്രവർത്തിക്കില്ല.

CLI പകരം GitHub വഴി deploy ചെയ്യാൻ: GitHub Desktop ഇൻസ്റ്റാൾ ചെയ്യുക → `C:\pose-clothing`-നെ local repository ആക്കി **Publish repository** ചെയ്യുക → repository-യിൽ secrets/keys ചേർക്കരുത് → Vercel dashboard-ൽ **Add New → Project** വഴി repository import ചെയ്യുക → root directory project root തന്നെയാക്കുക → Framework **Other**, build command ശൂന്യം.

## D. Vercel-ൽ Supabase keys set ചെയ്യുക

1. Vercel dashboard-ൽ `pose-clothing` project → **Settings → Environment Variables**.
2. ഓരോ environment variable-നും പേര്, value എന്നിവ ചേർത്ത് **Production**-ഉം **Preview**-ഉം തിരഞ്ഞെടുക്കുക:

   | Variable name | Value |
   | --- | --- |
   | `SUPABASE_URL` | Supabase Project URL |
   | `SUPABASE_ANON_KEY` | Supabase anon/public key |
   | `SUPABASE_SERVICE_ROLE_KEY` | Supabase service_role secret key |
   | `ADMIN_EMAILS` | Supabase-ൽ admin account ആക്കിയ email; അധിക admin ഉണ്ടെങ്കിൽ comma ഉപയോഗിച്ച് വേർതിരിക്കുക |
   | `BREVO_API_KEY` | Brevo-ൽ നിന്ന് സൃഷ്ടിച്ച private API key |
   | `BREVO_NEWSLETTER_LIST_ID` | Brevo Contacts-ൽ സൃഷ്ടിച്ച newsletter list ID |
   | `NEWSLETTER_FROM_EMAIL` | Brevo-ൽ verify ചെയ്ത sender email (`poseclothings.in@gmail.com`) |
   | `NEWSLETTER_FROM_NAME` | Campaign sender name (`Pose Clothing`) |

3. Brevo account-ൽ ഒരു contact list സൃഷ്ടിച്ച് അതിന്റെ numeric list ID എടുക്കുക. `poseclothings.in@gmail.com` sender email verify ചെയ്യുക; Brevo account send credits/domain requirements പൂർത്തിയാക്കുക. Campaign unsubscribe link Brevo കൈകാര്യം ചെയ്യുന്നു; recipient Brevo-യിൽ unsubscribe ചെയ്താൽ campaign delivery അവിടെ നിന്ന് suppress ചെയ്യും.
4. `SUPABASE_SERVICE_ROLE_KEY`-ഉം `BREVO_API_KEY`-ഉം private secrets ആണ്. Client-side code-ലോ chat-ലോ ഒരിക്കലും ചേർക്കരുത്.
5. Vercel-ൽ variables save ചെയ്തശേഷം PowerShell-ൽ production deploy ചെയ്യുക:

   ```powershell
   cd C:\pose-clothing
   vercel --prod
   ```

   GitHub deploy ഉപയോഗിക്കുന്നുവെങ്കിൽ Vercel-ൽ **Redeploy** ചെയ്യുക. Environment variable മാറ്റിയാൽ പുതിയ deployment നിർബന്ധമാണ്.

## E. Live site പരിശോധിക്കുക

`https://YOUR-VERCEL-DOMAIN` എന്നിടത്ത് Vercel നൽകിയ യഥാർത്ഥ domain ഉപയോഗിക്കുക.

1. Homepage തുറക്കുക; images, navigation, product pages, policy links എന്നിവ പരിശോധിക്കുക.
2. `https://YOUR-VERCEL-DOMAIN/api/store/checkout?action=shipping` തുറക്കുക. JSON-ൽ Kerala ₹70, rest of India ₹100 എന്ന shipping settings കാണണം (നിങ്ങൾ പിന്നീട് മാറ്റിയിട്ടുണ്ടെങ്കിൽ അതനുസരിച്ചായിരിക്കും).
3. `https://YOUR-VERCEL-DOMAIN/api/store/bootstrap` തുറക്കുക. Store config, active categories, active products, images/variants എന്നിവയുടെ JSON response ലഭിക്കണം.
4. `https://YOUR-VERCEL-DOMAIN/api/products` തുറക്കുക. Active catalogue API response ലഭിക്കണം. Products ചേർക്കുന്നതിന് മുമ്പ് list ശൂന്യമായിരിക്കാം.
5. `https://YOUR-VERCEL-DOMAIN/admin/` തുറന്ന് Supabase-ൽ ഉണ്ടാക്കിയ admin email/password ഉപയോഗിച്ച് sign in ചെയ്യുക. Storefront, categories, and store-config write controls admin JWT + `ADMIN_EMAILS` allowlist ഉപയോഗിച്ചാണ് സംരക്ഷിച്ചിരിക്കുന്നത്.
6. “backend not configured” / 503 ലഭിച്ചാൽ Vercel environment variable പേരുകളും values-ഉം പരിശോധിച്ച് വീണ്ടും production deploy ചെയ്യുക.

`file:///C:/pose-clothing/index.html` എന്ന local preview-ൽ visual frontend കാണാം; `/api/` backend, Supabase orders എന്നിവ അവിടെ പ്രവർത്തിക്കില്ല. Live checkout test ചെയ്യാൻ Vercel URL വേണം.

## F. Products, sizes, stock ചേർക്കുക

Website checkout Supabase-യിലെ active product-നും അതിന്റെ stock വിവരങ്ങൾക്കും മാത്രമേ പ്രവർത്തിക്കൂ. Static storefront-ൽ മാത്രം ഉള്ള product-ിന് live checkout stock ഇല്ല.

1. `/admin/` → **Categories**-ൽ categories, image, caption/name, visibility, ordering എന്നിവ ക്രമീകരിക്കുക. Live categories homepage-ലെ category navigation-ലും New Arrivals-ന് താഴെയുള്ള ഓരോ product section-ലും വരും; active stock ഉള്ള products മാത്രമാണ് ആ section-ൽ കാണിക്കുക. Edit, Set Draft/Publish, Move up/down ഉപയോഗിച്ച് ക്രമീകരിക്കാം.
2. `/admin/` → **Products** → **+ Add product** തിരഞ്ഞെടുക്കുക. പുതിയ product-ന് **Existing storefront product ID** ഒഴിച്ചിടുക; നിലവിലെ database product edit ചെയ്യുമ്പോൾ അതിന്റെ `legacy_id` നിലനിർത്തുക.
3. Product name, category, collection, color, fit, MRP, selling price, optional fabric GSM, description എന്നിവ പൂരിപ്പിക്കുക. Category തിരഞ്ഞെടുക്കുന്നതാണ് ആ product ഏത് homepage category section-ൽ വരണമെന്ന് നിശ്ചയിക്കുന്നത്; **Display order** ആ section-ിലെ ക്രമം നിയന്ത്രിക്കുന്നു. JPEG/PNG/WebP ഫോട്ടോകൾ ഒന്നിലധികം തിരഞ്ഞെടുക്കാം. Preview-ൽ ക്രമം/primary മാറ്റി upload ചെയ്യുമ്പോൾ browser 1800px വരെ resize/compress ചെയ്യും; `/api/admin/upload` admin-ന് മാത്രമായി short-lived signed URL സൃഷ്ടിക്കുന്നു. Upload `product-images` bucket-ലേക്കാണ്; service-role key browser-ലേക്ക് പോകില്ല. ഒരു product-ിന് പരമാവധി 8 photos.
4. Variants ഓരോ വരിയായി `size, color, SKU, stock` format-ൽ നൽകുക. ഉദാഹരണം:

   ```text
   M, Black, POSE-M-BLK, 5
   L, Black, POSE-L-BLK, 3
   ```

5. പുതിയ product default ആയി draft ആണ്. Details/stock പരിശോധിച്ചശേഷം **Publish** അമർത്തുമ്പോൾ storefront-ൽ live ആവും. Active product edit ചെയ്ത് Save ചെയ്താൽ മാറ്റങ്ങൾ ഉടൻ live ആകും.
6. S/M/L/XL/XXL/Free Size ഉൾപ്പെടെ ഓരോ size-നും stock line നൽകാം. Product-ന്റെ **Color**-ഉം variant line-കളിലെ color-ഉം ഒരേപോലെ നൽകുക. **Inventory** tab-ൽ exact quantities തിരുത്തി **Save All** ചെയ്യാം; ഓരോ മാറ്റവും stock audit log-ൽ രേഖപ്പെടുത്തും.
7. Product card-ലെ **+ / −** വഴിയും ഓരോ തവണ 1 കൂട്ടുകയോ കുറയ്ക്കുകയോ ചെയ്യാം. Database function stock പൂജ്യത്തിൽ താഴെയാകുന്നത് atomically തടയും. Publish toggle ഉപയോഗിച്ച് draft/live status മാറ്റാം.
8. Checkout-ൽ active product-ും matching size variant-ും ആവശ്യമാണ്. Pending request stock reserve ചെയ്യില്ല; admin-ൽ **Confirmed** ആക്കുമ്പോഴാണ് stock deduct ചെയ്യുന്നത്. Cancellation ചെയ്താൽ സ്ഥിരീകരിച്ച stock തിരികെ ചേർക്കും.

## G. Orders എങ്ങനെ കൈകാര്യം ചെയ്യണം

1. Website customer delivery details നൽകി order request submit ചെയ്യുന്നു. Supabase-ൽ അത് **Pending** ആയി save ആകുകയും WhatsApp തുറക്കുകയും ചെയ്യും. WhatsApp message customer അയച്ചോ എന്ന് website-ന് അറിയാനാവില്ല.
2. `/admin/` → **Orders**-ൽ request പരിശോധിച്ച് customer-നോട് WhatsApp-ൽ സ്ഥിരീകരിക്കുക.
3. Customer-നോട് order ഉറപ്പിച്ചശേഷം status **Confirmed** ആക്കുക. Stock ഈ ഘട്ടത്തിലാണ് കുറയുന്നത്.
4. Stock/status പ്രശ്നമുണ്ടെങ്കിൽ കാരണം പരിശോധിച്ച് പരിഹരിച്ചശേഷം മാത്രമേ confirm ചെയ്യാവൂ. Eligible order cancel ചെയ്താൽ **Cancelled** status stock തിരികെ ചേർക്കും.
5. തുടർന്ന് **Packed → Shipped → Delivered** ആയി update ചെയ്യുക. Shipped ആയശേഷം India Post tracking ID save ചെയ്ത് WhatsApp/email വഴി customer-ന് സ്വയം അയക്കുക.
6. WhatsApp-ൽ നേരിട്ട് കിട്ടിയ order website-ൽ സ്വയം വരില്ല. Admin Orders-ൽ **Record an order** form ഉപയോഗിച്ച് manual ആയി ചേർക്കുക; product UUID, size/color/SKU Products & stock section-ൽ നിന്ന് എടുക്കുക.

## H. Shipping, coupons, and policy pages

- Default shipping: cart subtotal ₹999 എത്തുമ്പോൾ free; അതിനു താഴെ Kerala ₹70, rest of India ₹100. Threshold coupon discount-ന് മുമ്പുള്ള subtotal-ിൽ പരിശോധിക്കുന്നു.
- Dispatch: 24–48 hours via India Post; delivery estimate Kerala 2–4 working days, rest of India 4–7 working days.
- Rates, free-shipping threshold, low-stock alert threshold, WhatsApp number, delivery timelines എന്നിവ admin **Settings** tab-ൽ update ചെയ്യുക.
- **Coupons** tab-ൽ active coupon സൃഷ്ടിച്ചാൽ അത് website checkout-ൽ server-side validate ചെയ്യും. WhatsApp-only order discount സ്വയം apply ആവില്ല.
- Policy pages: `/shipping.html`, `/returns.html`, `/privacy.html`, `/terms.html`. Public contact, address, social links, shipping/returns promises എന്നിവ live ആക്കുന്നതിന് മുമ്പ് സ്വയം പരിശോധിക്കുക; legal text-ന് നിയമപരമായ review പകരമല്ല.
- Online payment gateway, COD, automatic payment confirmation, automatic WhatsApp/email notifications ഈ setup-ൽ ഇല്ല.

## I. iPhone-ൽ admin/backend ഉപയോഗിക്കുക

1. Laptop-ൽ നിന്ന് production deploy പൂർത്തിയാക്കി Vercel live URL കുറിക്കുക.
2. iPhone Safari-യിൽ `https://YOUR-VERCEL-DOMAIN/admin/` തുറക്കുക. `file:///` link ഉപയോഗിക്കരുത്.
3. Supabase-ൽ സൃഷ്ടിച്ച admin email/password ഉപയോഗിച്ച് sign in ചെയ്യുക. Phone browser-ൽ products/stock, pending orders, order status, coupons, shipping settings എന്നിവ കൈകാര്യം ചെയ്യാം.
4. സൗകര്യത്തിന് Safari **Share → Add to Home Screen** തിരഞ്ഞെടുക്കാം. ഇത് admin page-ലേക്കുള്ള Home Screen shortcut ആണ്; backend files phone-ൽ install ചെയ്യുന്നതല്ല.
5. Shared/public phone-ൽ password save ചെയ്യരുത്; ജോലി കഴിഞ്ഞാൽ **Sign out** ചെയ്യുക. Admin login/URL മറ്റുള്ളവരുമായി പങ്കിടരുത്.

## Go-live checklist

Product catalogue API responses use `Cache-Control: no-store`. The public catalogue exposes size availability only, not exact stock counts; exact quantities remain in the admin inventory. The storefront refreshes the catalogue every 30 seconds and when the tab becomes visible again. Order requests stay pending without changing stock; the admin's **Confirm** action checks and deducts stock atomically. Cancelling a confirmed order restores it.

- [ ] Supabase project ഉണ്ടാക്കി `supabase\schema.sql`-നും `supabase\migrations\20261224_product_inventory_upgrade.sql`-നും വിജയകരമായി run ചെയ്തു
- [ ] Public sign-ups off; admin user സൃഷ്ടിച്ചു
- [ ] Vercel Production environment-ൽ നാലു variables ശരിയായി നൽകി
- [ ] `vercel --prod` / Vercel redeploy വിജയിച്ചു
- [ ] `/admin/`-ൽ login വിജയിച്ചു
- [ ] Photo preview/compression/upload, primary, reorder/delete പരീക്ഷിച്ചു
- [ ] Product legacy IDs, prices, variants, stock എന്നിവ ശരിയായി ചേർത്തു
- [ ] Exact stock Save All/audit log, draft/live, low-stock alert പരിശോധിച്ചു
- [ ] ₹999-ന് താഴെയും മുകളിലും shipping amount/status പരിശോധിച്ചു
- [ ] Settings, WhatsApp number, coupons പരിശോധിച്ചു
- [ ] Live checkout order request, WhatsApp handoff, admin status/stock workflow പരിശോധിച്ചു
- [ ] Policy pages, phone/email/address, WhatsApp number ശരിയെന്ന് ഉറപ്പാക്കി
- [ ] Database password, service-role key, admin password എന്നിവ സ്വകാര്യമായി സൂക്ഷിച്ചു

## സഹായം തേടുമ്പോൾ

Error കിട്ടിയാൽ error text മാത്രം പങ്കിടുക; Supabase service_role key, passwords, full environment-variable values, customer address/phone എന്നിവ അയക്കരുത്. Vercel-ൽ **Deployments → failed deployment → Build/Function logs** പരിശോധിക്കുക. Secret values മറച്ചശേഷം error message പങ്കുവെക്കാം.

Product image bucket storefront-ിൽ public-read ആണ്; അതിൽ customer documents/private images upload ചെയ്യരുത്. Upload URL admin session പരിശോധിച്ചശേഷം മാത്രം നൽകുന്നു; service-role key server-ൽ തന്നെ തുടരുന്നു.
