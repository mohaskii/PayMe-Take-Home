# PayMe — Merchant Checkout & Payment API

A REST API built with **Deno**, **`@01edu/api`**, and **PostgreSQL** that lets a merchant manage products, create orders, generate checkout links (QR-code style), and process simulated asynchronous customer payments.

---

## Tech Stack & Why I Chose It

- **Deno**: Gives you an all-in-one toolchain out of the box (`deno check`, `deno lint`, `deno fmt`, `deno test`) without installing or configuring ESLint, Prettier, Jest, or ts-node. It also has a clean standard library (`@std/*`) and explicit runtime permissions (`--allow-net`, `--allow-env`, `--allow-read`), making it cleaner and more secure by default than a typical Node setup.
- **`@01edu/api`** ([github.com/01-edu/framework](https://github.com/01-edu/framework)): An open-source (MIT) backend toolkit that handles routing, input/output validation, logging, auth hooks, and auto-generated `/api/doc`, with strong TypeScript definitions that work great with LSPs (end-to-end autocomplete and type inference). We used it at 01 Edu, I participated in its development, and I use it daily in my projects.
- **PostgreSQL**: Chosen for ACID transactions, row-level locking (`FOR UPDATE`), `CHECK` constraints, and partial `UNIQUE` indexes—all essential when dealing with money, inventory, and payment states.

---

## Setup From Scratch (Fresh Machine)

If your computer does not have Deno or Docker installed yet, follow steps 1–2 first. Otherwise, jump to step 3.

### 1. Install Deno
- **Linux / macOS**:
  ```bash
  curl -fsSL https://deno.land/install.sh | sh
  ```
- **Windows (PowerShell)**:
  ```powershell
  irm https://deno.land/install.ps1 | iex
  ```
Verify installation:
```bash
deno --version
```

### 2. Install Docker & Docker Compose
Install [Docker Desktop](https://www.docker.com/products/docker-desktop/) (macOS/Windows) or Docker Engine + Compose plugin (Linux), then verify:
```bash
docker --version
docker compose version
```

### 3. Clone the Repository
```bash
git clone https://github.com/mohaskii/PayMe-Take-Home.git
cd PayMe-Take-Home
```
*(No manual `.env` setup needed—the tasks load `.env.example` directly for local development and `.env.test` for tests.)*

### 4. Start PostgreSQL
Starts two isolated Postgres 16 containers:
- `db` on port `5434` (dev database `payme`, persisted on disk)
- `db-test` on port `5435` (test database `payme_test`, runs in RAM via `tmpfs` so tests are fast and never touch dev data)

```bash
docker compose up -d
```

### 5. Run Migrations & Start the Server
```bash
deno task migrate
deno task dev
```

The API is now running at `http://localhost:8000` (with built-in health check at `GET /api/health` and auto-generated API docs at `GET /api/doc`).

### 6. Run Tests, Type-Check & Lint
```bash
deno task test
deno task check
deno task lint
```

---

## API Endpoints & Quick Walkthrough

| Method | Path | Description |
|---|---|---|
| `POST` | `/api/products` | Create a product (`name`, `priceCents`, optional `stockQuantity`) |
| `GET` | `/api/products` | List all products |
| `POST` | `/api/orders` | Create an order with items & quantities (validates stock, computes total) |
| `GET` | `/api/orders?orderId=...` | Get order details, items, and status |
| `POST` | `/api/checkout` | Generate a checkout link & token for an order |
| `GET` | `/api/checkout?token=...` | View checkout page details (order, expiry status, latest payment) |
| `POST` | `/api/checkout/pay` | Start async payment (`202 Accepted` with `status: "pending"`) |
| `GET` | `/api/payments?paymentId=...` | Check payment status (`pending`, `paid`, or `failed`) |

### Example Flow (`curl`)

```bash
# 1. Create a product ($3.50, stock of 10)
curl -X POST http://localhost:8000/api/products \
  -H "content-type: application/json" \
  -d '{"name":"Coffee","priceCents":350,"stockQuantity":10}'

# 2. Create an order (replace <PRODUCT_ID>)
curl -X POST http://localhost:8000/api/orders \
  -H "content-type: application/json" \
  -d '{"items":[{"productId":"<PRODUCT_ID>","quantity":2}]}'

# 3. Generate a checkout link (replace <ORDER_ID>)
curl -X POST http://localhost:8000/api/checkout \
  -H "content-type: application/json" \
  -d '{"orderId":"<ORDER_ID>"}'

# 4. Customer opens the checkout link (replace <TOKEN>)
curl "http://localhost:8000/api/checkout?token=<TOKEN>"

# 5. Customer pays asynchronously (returns 202 with status: "pending")
curl -X POST http://localhost:8000/api/checkout/pay \
  -H "content-type: application/json" \
  -d '{"token":"<TOKEN>","idempotencyKey":"pay-001"}'

# 6. Poll payment status after ~2 seconds (replace <PAYMENT_ID>)
curl "http://localhost:8000/api/payments?paymentId=<PAYMENT_ID>"
```

*(Tip: `POST /api/checkout/pay` also accepts an optional `"simulateOutcome": "paid" | "failed"` field for deterministic testing; if omitted, it simulates an 80% success rate after `PAYMENT_SIMULATION_DELAY_MS`, default `1500`ms.)*

---

## Architecture & Key Design Decisions

### Project Structure (Modular Monolith)
```text
src/
├── server.ts                  # HTTP server entry point
├── routes.ts                  # Composes route handlers into @01edu/api router
├── env.ts                     # Centralized environment variables (@01edu/api/env)
├── db/
│   ├── client.ts              # Postgres pool + withTransaction helper
│   ├── migrate.ts             # Transactional SQL migration runner
│   └── migrations/001_init.sql
├── models/                    # Domain types (Product, Order, Payment)
├── dto/                       # Request/response validation schemas (@01edu/api/validator)
├── repositories/              # Pure SQL queries + colocated DB tests (*.repo.test.ts)
├── services/                  # Business rules, transactions, async payment simulation
├── handlers/                  # Thin HTTP route definitions
├── utils/                     # Shared validation helpers (UUID, 32-bit integer bounds)
└── api.test.ts                # End-to-end API & concurrency tests
```

### Key Decisions
1. **Modular Monolith**: Clear separation between `handlers`, `services`, `repositories`, `dto`, and `models`. Easy to read, run, and test as one service.
2. **Relational Database (PostgreSQL) for ACID**: Multi-step operations (locking & decrementing stock + creating an order, or finalizing a payment + updating order status) run inside transactions so partial failures roll back cleanly.
3. **Money in Integer Cents**: All prices and totals are stored as integer cents (`price_cents`, `total_cents`, `amount_cents`) to avoid floating-point rounding errors.
4. **Unit Price Snapshots**: `order_items.unit_price_cents` saves the product price at order time, so later price changes never alter historical orders.


---

## Assumptions & Tradeoffs

- **Monolith vs. Microservices**: In a monolith, heavy traffic on one module can affect the whole app. I chose a modular monolith for simplicity and faster development because splitting services is unnecessary at this stage. Because each domain (`products`, `orders`, `payments`) is cleanly separated, any bottleneck module can be detached into its own service later if needed.
- **Consistency over Availability**: Order creation uses row-level locking (`SELECT ... FOR UPDATE`) on products. Under high contention on the same product, concurrent requests wait briefly, but we guarantee stock is never oversold.
- **Single-Merchant Scope (No Auth)**: User accounts and authentication are out of scope for this exercise so reviewers can test the core checkout flow directly. Extending to multi-merchant would mean adding a `users`/`merchants` table, `merchant_id` foreign keys on `products` and `orders`, and wiring `@01edu/api`'s built-in `authorize` hook on routes.
- **In-Process Async Simulation**: Payment processing uses `setTimeout` in-process to simulate gateway latency. In production, this would be backed by a durable job queue and payment-provider webhooks so pending jobs survive server restarts.
- **Stock Reserved on Order Creation**: Stock is decremented when the order is created and stays reserved if a payment fails so the customer can retry. In production, a background job would release reserved stock once a checkout link expires.

---

## How Edge Cases Are Handled

| Edge Case | How It's Handled |
|---|---|
| **Invalid product ID / missing product** | UUID format checked up front (`400 Bad Request`); missing products in DB return `404 Not Found`. |
| **Invalid prices, stock, or quantities** | Validated in DTO schemas + service guards (32-bit integer bounds: `priceCents > 0`, `quantity > 0`, `stockQuantity >= 0`, and order total overflow checks) → `400 Bad Request`. |
| **Duplicate products in one order** | Product UUIDs are normalized to lowercase and quantities for the same `productId` are merged before checking stock and computing totals. |
| **Insufficient stock & concurrent orders** | Products are locked in deterministic UUID order (`ORDER BY id FOR UPDATE`) inside a transaction to prevent both overselling and deadlocks, backed by an atomic `WHERE stock_quantity >= quantity` update → `409 Conflict`. |
| **Unlimited stock products** | `stockQuantity` is optional (`NULL` in DB); stock checks and decrements are skipped for unlimited items. |
| **Double payment / duplicate pay requests** | Order rows are locked (`FOR UPDATE`) inside the transaction before inserting a payment (`409 Conflict`), backed by a partial unique index `WHERE status IN ('pending', 'paid')` so a `pending` payment can never coexist with an already `paid` payment. |
| **Safe network retries (Idempotency)** | Passing `idempotencyKey` on `POST /api/checkout/pay` returns the existing payment instead of creating a duplicate. Reusing the same key on a different order returns `409 Conflict`. |
| **Failed payments & retries** | Failed payments atomically set both `payments.status` and `orders.status` to `failed` with a `failureReason`, and the customer can retry via the same checkout link. |
| **Expired checkout links** | `GET /api/checkout` returns `expired: true`; `POST /api/checkout/pay` rejects with `410 Gone`. |
| **State transition consistency** | `finalizePendingPayment` only updates rows `WHERE status = 'pending'`, and `updateOrderStatus` runs in the same transaction with `AND status <> 'paid'` so a paid order can never be downgraded. |

---

## Use of AI Tools

I used **Antigravity** as an AI coding assistant during this exercise.

- **Where AI helped**:
  - Scaffolding the project structure (`deno.json`, `docker-compose.yml`, migration runner)
  - Writing repository tests and end-to-end API tests
  - Automating repetitive setup tasks (like configuring the RAM-backed `db-test` Postgres container)
  - Reviewing for edge cases and vulnerabilities (race conditions on stock, deadlocks, floating promises in async payment processing, input validation)
- **Example Prompts & Rules Used**:
  - Guided code quality with a custom TypeScript rule file (`clean-ts-code.md`) enforcing one error path per workflow, early returns, small single-purpose functions, positively named booleans, and strict typing.
  - Worked step-by-step by entity (`products` → `orders` → `payments`) and asked for plain user-story walkthroughs to verify every design decision.
- **How Outputs Were Validated & Modified**:
  - Verified everything against real PostgreSQL using `deno task check`, `deno task lint`, and `deno task test` (all 21 test steps passing).
  - Manually reviewed every AI-generated diff before keeping it, checking SQL queries, transaction boundaries, error paths, and validation logic rather than accepting the changes as-is.

