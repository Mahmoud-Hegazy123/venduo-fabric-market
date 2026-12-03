# Venduo fabric marketplace

Next.js (App Router) + PostgreSQL. Brands browse fabrics, save them, and send sample, price and purchase
requests. Requests go to the Venduo team, which deals with the supplier; the supplier ships straight to the
brand. The Venduo team also runs supplier catalogs until suppliers take over their own accounts.

## Run it

```bash
# once: create the database user and database (needs sudo)
sudo -u postgres psql -c "CREATE ROLE venduo LOGIN PASSWORD 'venduo' CREATEDB;"
sudo -u postgres createdb -O venduo venduo_fabrics

npm install
cp .env.example .env        # DATABASE_URL
npm run db:setup            # create tables, load demo data (66 fabrics, 6 suppliers)
npm run dev                 # http://localhost:3000
```

`npm run db:seed` resets all data to the demo set. After changing `src/db/schema.ts`, run
`npm run db:generate` to create a migration, then `npm run db:migrate`.

The first page asks whether to act as the brand or the Venduo team. There is no sign-in: users and brands
come from the main Venduo platform later, and only `src/server/current-user.ts` needs to change then.

## Deploy (Vercel)

The Vercel project uses `web` as its root directory and a Neon Postgres database connected from
Vercel's Storage tab (it sets `DATABASE_URL`). Each deploy runs `vercel-build`: it applies migrations,
loads the demo data only when the database is empty, then builds.

## Layout

| Path | What it holds |
| --- | --- |
| `src/db/schema.ts` | Tables. No users/brands tables: rows keep the platform's `brand_external_id`. |
| `src/db/seed/` | Demo data taken from the prototype (`catalog.json`) and the seed script. |
| `src/server/services/` | All business logic, one small function per job. Pages and API routes call these. |
| `src/app/api/` | JSON API. Thin handlers: check the role, validate input, call a service. |
| `src/app/brand/`, `src/app/venduo/` | Brand screens and Venduo team screens. |
| `src/lib/` | Code shared by server and browser: filters, request statuses, input schemas, translations. |

## Key rules

- **Request statuses.** The Venduo team works with internal statuses (new → contacting supplier → ordered →
  shipped → delivered, or answered for price requests). The brand sees a simpler status derived from them
  (`src/lib/request-status.ts`), so the supplier hand-off stays out of view. Team notes are internal unless
  marked "show to the brand".
- **One request per supplier.** Asking for samples of fabrics from two suppliers creates two requests.
- **Repeat supply, not stock.** Fabrics say whether they are regularly restocked, not how much is left.
- **Prices are the supplier's own**, by quantity tier. An empty tier price means "ask for price".
- **Supplier accounts** have `managed_by` (`venduo` or `supplier`). Catalog functions check access in
  `assertCanManage`, which is where supplier staff access goes later.

## Public fabric API (for the development center)

Other systems send the fabric a product needs and get back matching fabrics, then compare them:
`POST /api/v1/fabrics/match`, `POST /api/v1/fabrics/compare`, `GET /api/v1/fabrics/:id`, `GET /api/v1/reference`.
They authenticate with an API key (`Authorization: Bearer …`) that the Venduo team creates at `/venduo/api-keys`.
Test keys read a fixed demo catalog (`src/db/seed/catalog.json`); live keys read the database.
Docs: `/developers`; OpenAPI: `/api/v1/openapi.json`. Logic lives in `src/server/services/fabric-matching.ts`.

## API overview

| Method and path | Purpose |
| --- | --- |
| `POST /api/session` `{role}` | Demo: act as `brand` or `venduo` |
| `GET /api/fabrics?q=&section=&type=&supplier=&color=&pmax=…` | Search and filter (params in `src/lib/filters.ts`) |
| `GET /api/fabrics/:id` | Fabric with similar fabrics and matching rib |
| `GET /api/sections`, `/api/sections/:key`, `/api/suppliers`, `/api/suppliers/:slug`, `/api/reference` | Catalog reference data |
| `GET /api/brand/library` | Saved fabrics, collections, past purchases |
| `POST /api/brand/saved`, `DELETE /api/brand/saved/:fabricId` | Save / unsave |
| `GET, POST /api/brand/collections`, `PATCH, DELETE /api/brand/collections/:id` | Collections |
| `GET, POST /api/brand/requests` | List or create requests |
| `GET /api/brand/requests/:id`, `POST …/messages`, `POST …/cancel` | One request, as the brand sees it |
| `GET /api/venduo/requests?status=&type=&open=1` | All requests for the team |
| `GET, PATCH /api/venduo/requests/:id`, `POST …/messages` | Status, price, tracking, notes |
| `GET, POST /api/venduo/suppliers`, `GET, PATCH /api/venduo/suppliers/:id` | Suppliers |
| `GET, POST /api/venduo/suppliers/:id/fabrics`, `GET, PUT, PATCH /api/venduo/fabrics/:id` | Catalog |
| `GET /api/venduo/import-template`, `POST /api/venduo/suppliers/:id/import[?commit=1]` | Excel upload |
