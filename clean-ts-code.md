---
trigger: always_on
severity: critical
---

# Clean TypeScript Code  & One Error Path Rule

> ⚠️ **CRITICAL** — Follow these error-flow, control-flow, decomposition, and
> boolean clarity rules across all TypeScript code (NestJS and Next.js
> backends) in the repository.

## Core Principles

### 1. One Error Path per Workflow (No Per-Step Error Handling Scatter)

TS/JS errors are exceptions, not return values. Do not emulate Go's `err`
reuse (`let error: unknown; error = await ...catch(e => e)`); that is
non-idiomatic here. The principle is: **one coherent error path per workflow**,
with no step-named error variables (`findError`, `acceptError`, `updateError`,
`createError`, `queryError`, etc.).

- **Let errors propagate.** Prefer one `try/catch` at the boundary (a NestJS
  exception filter, a Next.js route handler) over a catch per `await`.
- **Always `await` or `return` promises** so rejections reach the boundary
  (`@typescript-eslint/no-floating-promises`). Never leave a floating promise.
- **Never convert rejections to values with `.catch(e => e)`** just to inspect
  them later. A caught error must be handled immediately — rethrow as a typed
  exception, map to an HTTP response, or recover explicitly.
- **Never swallow errors** with an empty `catch`; rethrow or map them.
- **Per-step `try/catch` is justified only when each step needs different
  handling** (different HTTP status, different recovery) or must add context via
  `{ cause: error }`. Keep it to a few lines that throw or delegate to a shared mapper.
- **Prefer exceptions by default.** If a pure domain function genuinely needs
  explicit failure branching, use a discriminated union `Result<T, E>` (or a
  library like `neverthrow`) instead of `unknown`; don't adopt Result merely to
  imitate Go.

**❌ Anti-pattern — `.catch(e => e)` round-trips and step-named error variables:**

```ts
const findError = await this.repo.findByPurchaseId(purchaseId).catch((e) => e)
if (findError instanceof Error) {
  throw new InternalServerErrorException(`find purchase defect: ${findError.message}`)
}

const acceptError = await this.buckyDrop.acceptDefect(defect.orderCode, reissueAccessories).catch((e) => e)
if (acceptError instanceof Error) {
  throw new BadGatewayException(`accept defect on BuckyDrop: ${acceptError.message}`)
}

const updateError = await this.repo.updateStatus(defect.id, updates).catch((e) => e)
if (updateError instanceof Error) {
  throw new InternalServerErrorException(`update defect status: ${updateError.message}`)
}
```

**✅ Correct — let errors propagate; map them once at the boundary:**

```ts
async acceptDefect(purchaseId: string) {
  const defect = await this.repo.findByPurchaseId(purchaseId)
  if (defect == null) {
    throw new NotFoundException(`purchase defect not found (purchaseId=${purchaseId})`)
  }

  await this.buckyDrop.acceptDefect(defect.orderCode, reissueAccessories)
  await this.repo.updateStatus(defect.id, updates)
}
```

When only one step needs distinct handling, catch that step narrowly and
rethrow a typed exception immediately:

```ts
try {
  await this.buckyDrop.acceptDefect(defect.orderCode, reissueAccessories)
} catch (error) {
  const message = error instanceof Error ? error.message : String(error)
  throw new BadGatewayException(`accept defect on BuckyDrop: ${message}`, { cause: error })
}
```

---

### 2. Prioritize Early Returns & Flat Control Flow (No Unnecessary `else`)

- Always handle errors, guard clauses, and edge cases immediately with early
  `return`, `throw`, `continue`, or `break`.
- Do not write `else` / `else if` after a branch that already returns, throws,
  `continue`s, or `break`s (ESLint: `no-else-return`).
- For three or more mutually exclusive cases, prefer `switch` (especially on a
  discriminated union) or a lookup map over an `if / else if` chain.
- Avoid deep nesting: keep the main happy path at the top indentation level and
  extract helpers when nesting grows (ESLint: `max-depth`).
- In Next.js route handlers, return `NextResponse.json(...)` / `new Response(...)`
  from the guard clause instead of nesting the outcome.

---

### 3. Small, Single-Purpose Functions (No Long Monolithic Functions)

- Decompose complex workflows into small functions with one responsibility
  (validation, DB/repository query, external API call, state transition, audit
  logging). Treat ~15–30 lines as a guideline, not a hard limit: extract when a
  function has multiple responsibilities, deep nesting, or mixed abstraction
  levels — do not split a cohesive function into trivial one-use helpers.
- Applies equally to NestJS providers/controllers and Next.js route handlers
  (`route.ts`), server actions, and data-access helpers.
- Idiomatic placement:
  - **NestJS:** controllers stay thin and delegate to injectable services;
    keep business logic in providers, not controllers.
  - **Next.js:** `route.ts` handlers and server actions stay thin and delegate
    to `lib/` / `services/` helpers; keep pure helpers at module scope.
- Prefer pure module-level functions for stateless logic; use private methods
  when the helper needs injected dependencies (`this`).

---

### 4. Descriptive Variables for Non-Obvious or Domain-Meaningful Booleans

- Extract **compound or non-obvious** boolean conditions into self-documenting
  variables before checking them. Name booleans positively (`is`, `has`, `can`,
  `should`) — avoid negative names that force `!` at every call site:
  ```ts
  const isDefectOperable = defect.hasDefectFlow && defect.defectsFlowStatus === 0
  if (!isDefectOperable) {
    throw new ConflictException(
      `defect is not in pending operable state (status=${defect.defectsFlowStatus})`,
    )
  }
  ```
- A named boolean is also fine for a single **domain-meaningful** comparison
  (`const isExpired = session.expiresAt < now`); it is not limited to compound
  expressions.
- **Do NOT** create boolean variables for trivial mechanical checks such as
  `error != null`, `repo == null`, `items.length === 0`, or `order == null`.
  Write those directly in the `if` statement.
- `== null` is the accepted shorthand for "`null` or `undefined`" on optional
  values; configure ESLint `eqeqeq` with `{ "null": "ignore" }` rather than
  writing `x === null || x === undefined` everywhere.

## TypeScript Baseline Idioms

These are the minimum TS/JS conventions every rule above assumes.

- **Use `const` by default; use `let` only when reassigned. Never use `var`.**
  Enable `prefer-const` / `no-var` (ESLint).
- **Use strict equality (`===` / `!==`).** The only exception is `== null` /
  `!= null` to check both `null` and `undefined` on optional values (configure
  `eqeqeq` with `{ "null": "ignore" }`).
- **No `any`.** Use `unknown` and narrow it (`typeof`, `instanceof`, `in`,
  type guards) or a proper type. Enable `strict` and `noImplicitAny` in
  `tsconfig.json`, and `@typescript-eslint/no-explicit-any`.
- **Avoid non-null assertions (`!`) and `as` casts** for control flow. Narrow
  with a guard or a type predicate instead; reserve `!` for initialization the
  compiler cannot see (e.g. injected DI fields in tests).
- **Use optional chaining (`?.`) and nullish coalescing (`??`)** instead of
  hand-written null/undefined checks, but only where `null`/`undefined` are the
  real condition — do not replace falsy checks that intentionally include
  `0`, `''`, or `false`.
- **Use `async`/`await` consistently.** Avoid `.then()` chains and never mix
  callback-style APIs with `await` without promisifying. Await or return every
  promise (see §1).
- **Throw `Error` instances, never strings or plain objects.** Use a NestJS
  `HttpException` subclass at the HTTP boundary or a custom `Error` subclass for
  domain failures; pass `{ cause: error }` when wrapping.
- **Use `import type { ... }` for type-only imports** and enable
  `verbatimModuleSyntax` / `@typescript-eslint/consistent-type-imports` so types
  are erased cleanly (important for NestJS DI metadata and Next.js bundles).
- **Prefer string-literal unions or `as const` objects over enums** for new
  code; they narrow better and work naturally with discriminated unions, and
  string-literal unions emit no runtime code.

## Checklist

- [ ] One error path per workflow: errors propagate to a boundary handler;
      all promises are awaited or returned; no `.catch(e => e)` round-trips,
      empty catches, or step-named error variables (`findError`, `updateError`, ...)
- [ ] Per-step `try/catch` only where handling genuinely differs (or to add
      `cause`), and it rethrows a typed exception or delegates immediately
- [ ] Early returns prioritized; no `else`/`else if` after a returning/throwing
      branch; `switch` or lookup map for 3+ mutually exclusive cases; shallow nesting
- [ ] Functions are small and single-purpose; controllers/route handlers stay
      thin and delegate to services or module-level helpers
- [ ] Compound/non-obvious or domain-meaningful booleans assigned to positively
      named variables; trivial checks (`error != null`, `items.length === 0`)
      written directly
- [ ] TypeScript baseline honored: `const` (no `var`), strict equality
      (`== null` excepted), no `any`, no routine `!`/`as`, `import type` for
      types, `async`/`await` only, and thrown errors are `Error` instances
