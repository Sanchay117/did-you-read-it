# Technical Design Document: Booking System

**Status:** Draft v1
**Author:** (email address taken out)
**Date:** 2026-12-30

> No requirements were given, so I assumed a **generic time-slot booking platform** (appointments, rentals, or classes) where providers publish resources and customers reserve them. Assumptions are in §2.3. Adjust them and the design should still mostly hold.

---

## 1. Overview

### 1.1 Problem
Customers need to find available time slots for a resource (a room, a stylist, a court, an instructor), reserve one, pay, and manage the booking. Providers need to define availability and see their schedule. The central correctness requirement is that **a resource is never double-booked**, even under heavy concurrency.

### 1.2 Goals
- Prevent double-booking with strong guarantees.
- Search availability with p95 < 300 ms.
- Complete bookings (hold, pay, confirm) reliably, with safe retries.
- Support multiple time zones, cancellations, and rescheduling.
- Handle 500 bookings/min sustained and 5,000/min peak (flash demand), and about 50 availability reads per booking.

### 1.3 Non-Goals (v1)
- Multi-resource bundles (e.g., room + equipment as one atomic booking)
- Dynamic or surge pricing
- Native mobile apps (the API is mobile-ready)
- Marketplace payouts and splits (a single payment account in v1)

---

## 2. Requirements

### 2.1 Functional
| ID | Requirement |
|----|-------------|
| F1 | Providers create resources with weekly schedules, exceptions (holidays), and slot rules (duration, buffer, capacity). |
| F2 | Customers search availability by resource, date range, and duration. |
| F3 | Customers place a temporary **hold** on a slot (default 10 min). |
| F4 | Customers convert a hold to a **confirmed booking** via payment. |
| F5 | Customers and providers can cancel; refunds follow a cancellation policy. |
| F6 | Customers can reschedule (atomic: new slot acquired, old released). |
| F7 | Email and push notifications for confirmation, reminders, and changes. |
| F8 | Providers view and manage their calendar; admins can override. |

### 2.2 Non-Functional
- **Correctness:** zero double-bookings, enforced at the database layer.
- **Availability:** 99.9% for booking APIs; reads degrade gracefully via cache.
- **Latency:** availability p95 < 300 ms; create hold p95 < 500 ms.
- **Durability:** no confirmed booking lost (RPO ≈ 0 for bookings).
- **Auditability:** immutable history of state changes.
- **Privacy:** PII encrypted at rest; GDPR delete/export supported.

### 2.3 Assumptions
- Single region at launch, with a path to multi-region reads.
- Slot capacity is usually 1; classes may have capacity N.
- Payments go through an external PSP (e.g., Stripe) with webhooks.
- All times are stored in UTC; each resource has an IANA time zone.

---

## 3. Architecture

### 3.1 High-Level Diagram

```
 Clients (Web / Mobile / Partner API)
              │
        ┌─────▼─────┐
        │ API Gateway│  authn, rate limit, routing
        └─────┬─────┘
   ┌──────────┼───────────────┬───────────────┐
   ▼          ▼               ▼               ▼
┌────────┐ ┌─────────┐  ┌───────────┐  ┌──────────────┐
│Catalog │ │Availab. │  │ Booking   │  │ Payment      │
│Service │ │Service  │  │ Service   │  │ Service      │
└───┬────┘ └───┬─────┘  └─────┬─────┘  └──────┬───────┘
    │          │ cache        │ │             │ webhooks
    │      ┌───▼───┐          │ │        ┌────▼────┐
    │      │ Redis │          │ │        │   PSP   │
    │      └───────┘          │ │        └─────────┘
    ▼                         ▼ ▼
┌──────────────────────────────────┐      ┌─────────────┐
│ PostgreSQL (primary + replicas)  │─────▶│ Outbox →    │
│ catalog, bookings, holds, outbox │      │ Message Bus │
└──────────────────────────────────┘      └──────┬──────┘
                                                 ▼
                              ┌──────────────────────────────┐
                              │ Workers: Notifications,      │
                              │ Hold Expiry, Reminders,      │
                              │ Search/Calendar projections  │
                              └──────────────────────────────┘
```

### 3.2 Components

| Component | Responsibility |
|-----------|----------------|
| **API Gateway** | JWT validation, rate limiting, request IDs, routing. |
| **Catalog Service** | Resources, providers, schedules, policies. |
| **Availability Service** | Computes open slots from schedule rules minus bookings and holds. Read-heavy and cached. |
| **Booking Service** | Owns the booking state machine, holds, cancellations, reschedules. The only writer to booking tables. |
| **Payment Service** | PSP integration, idempotent charges and refunds, webhook ingestion. |
| **Workers** | Async jobs: hold expiry, notifications, reminders, read-model projections. |

**Deployment choice:** start as a **modular monolith** with these as internal modules and separate worker processes. Split into services only when team size or scaling demands it. The module boundaries above are the future seams.

### 3.3 Technology Choices
| Concern | Choice | Rationale |
|---------|--------|-----------|
| Primary DB | PostgreSQL 16 | Exclusion constraints, range types, transactional outbox. |
| Cache | Redis | Availability cache, rate limits, short-lived locks (an optimization, not the source of truth). |
| Queue/Bus | SQS/SNS or Kafka | Decouple side effects; at-least-once delivery. |
| API | REST + JSON (OpenAPI) | Broad client support. |
| Auth | OIDC / JWT | Standard; roles: customer, provider, admin. |

---

## 4. Data Model

### 4.1 Core Tables (PostgreSQL)

```sql
CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE resources (
  id            UUID PRIMARY KEY,
  provider_id   UUID NOT NULL,
  name          TEXT NOT NULL,
  timezone      TEXT NOT NULL,              -- IANA, e.g. 'America/New_York'
  capacity      INT  NOT NULL DEFAULT 1,
  slot_minutes  INT  NOT NULL,
  buffer_minutes INT NOT NULL DEFAULT 0,
  cancel_policy JSONB NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE availability_rules (          -- recurring weekly windows
  id          UUID PRIMARY KEY,
  resource_id UUID NOT NULL REFERENCES resources(id),
  weekday     SMALLINT NOT NULL,           -- 0-6
  start_local TIME NOT NULL,
  end_local   TIME NOT NULL
);

CREATE TABLE availability_exceptions (     -- holidays, blocked time, extra hours
  id          UUID PRIMARY KEY,
  resource_id UUID NOT NULL REFERENCES resources(id),
  during      TSTZRANGE NOT NULL,
  is_available BOOLEAN NOT NULL
);

CREATE TABLE bookings (
  id              UUID PRIMARY KEY,
  resource_id     UUID NOT NULL REFERENCES resources(id),
  customer_id     UUID NOT NULL,
  during          TSTZRANGE NOT NULL,      -- [start, end)
  status          TEXT NOT NULL CHECK (status IN
                    ('HELD','CONFIRMED','CANCELLED','EXPIRED','COMPLETED','NO_SHOW')),
  hold_expires_at TIMESTAMPTZ,
  price_cents     BIGINT NOT NULL,
  currency        CHAR(3) NOT NULL,
  idempotency_key TEXT NOT NULL,
  version         INT NOT NULL DEFAULT 0,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (customer_id, idempotency_key),

  -- THE double-booking guard (capacity = 1 resources):
  EXCLUDE USING gist (
    resource_id WITH =,
    during      WITH &&
  ) WHERE (status IN ('HELD','CONFIRMED'))
);

CREATE TABLE payments (
  id            UUID PRIMARY KEY,
  booking_id    UUID NOT NULL REFERENCES bookings(id),
  psp_ref       TEXT UNIQUE,
  amount_cents  BIGINT NOT NULL,
  status        TEXT NOT NULL,             -- PENDING, SUCCEEDED, FAILED, REFUNDED, PARTIAL_REFUND
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE booking_events (               -- append-only audit log
  id          BIGSERIAL PRIMARY KEY,
  booking_id  UUID NOT NULL,
  type        TEXT NOT NULL,
  payload     JSONB NOT NULL,
  actor       TEXT NOT NULL,
  at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE outbox (
  id          BIGSERIAL PRIMARY KEY,
  topic       TEXT NOT NULL,
  payload     JSONB NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_at TIMESTAMPTZ
);

CREATE INDEX ON bookings (customer_id, created_at DESC);
CREATE INDEX ON bookings (status, hold_expires_at) WHERE status = 'HELD';
```

### 4.2 Capacity > 1 (classes)
The exclusion constraint only works for capacity 1. For multi-seat resources, use a `slots` table (one row per concrete occurrence) with `seats_total` and `seats_taken`, updated atomically:

```sql
UPDATE slots
   SET seats_taken = seats_taken + :n
 WHERE id = :slot_id AND seats_taken + :n <= seats_total;
-- 0 rows affected → sold out
```

### 4.3 Time Handling
- Store UTC `TSTZRANGE`; convert using the resource's time zone at the edges.
- Generate slots from local-time rules **per date**, so DST transitions produce correct UTC instants (e.g., 9:00 local is a different UTC offset across the DST boundary).
- Use half-open ranges `[start, end)` so back-to-back bookings don't overlap.

---

## 5. Booking Lifecycle

### 5.1 State Machine

```
          create hold             pay success
  (none) ───────────▶ HELD ─────────────────────▶ CONFIRMED ──▶ COMPLETED
                       │  │                          │   │
          timeout/     │  └─ payment failed ─┐       │   └──▶ NO_SHOW
          abandon      ▼                     ▼       │
                    EXPIRED              (stays HELD  └─ cancel ─▶ CANCELLED
                                          until expiry)
```

Transitions are enforced in code with compare-and-set on `version` (or `WHERE status = :expected`). Each transition writes a `booking_events` row and an `outbox` row **in the same transaction**.

### 5.2 Happy Path
1. **Search:** the client calls `GET /resources/{id}/availability`, which is served from cache or computed.
2. **Hold:** `POST /bookings` with `Idempotency-Key`. The service inserts a `HELD` row. If the exclusion constraint fires (SQLSTATE `23P01`), return `409 Conflict` (slot taken).
3. **Pay:** the client confirms payment with the PSP using a PaymentIntent tied to the booking.
4. **Confirm:** the PSP webhook `payment_succeeded` arrives, and the Booking Service sets `CONFIRMED` if the status is `HELD` and the hold is unexpired (see 5.3).
5. **Notify:** an outbox event triggers confirmation emails and the provider calendar update.

### 5.3 Edge Case: Payment Succeeds After Hold Expiry
Hold expiry and payment completion can race. Resolution:
- The expiry worker only expires holds that have **no PENDING/SUCCEEDED payment** and uses `UPDATE … WHERE status='HELD' AND hold_expires_at < now()`.
- If the webhook arrives for an `EXPIRED` booking, try to re-acquire the slot (insert fresh). If that fails, **automatically refund** and notify the customer.
- Add a small grace period (e.g., 60 s) on holds with in-flight payments.

### 5.4 Cancellation
- Policy evaluation uses `cancel_policy` (e.g., full refund > 24 h before start, 50% > 2 h, none after).
- Within one transaction: status becomes `CANCELLED` (the slot is freed immediately because the exclusion constraint only covers HELD/CONFIRMED), and a refund request is queued via outbox.
- The Payment Service executes the refund idempotently, keyed by `booking_id + refund_seq`.

### 5.5 Rescheduling
A single transaction: insert the new `CONFIRMED` booking linked to the old one, and cancel the old one. If the new slot conflicts, nothing changes. Price differences become an additional charge or a partial refund.

---

## 6. Concurrency & Consistency

| Risk | Mitigation |
|------|------------|
| Two users grab the same slot | DB exclusion constraint; the loser gets `409`. Never rely on app-level checks or Redis locks for correctness. |
| Client retries / double-click | `Idempotency-Key` with `UNIQUE(customer_id, key)`; the replay returns the original response. |
| Duplicate webhooks | Dedupe on `psp_ref` / event ID; handlers are idempotent. |
| Lost events after commit | Transactional **outbox**; a relay publishes with at-least-once semantics. Consumers dedupe by event ID. |
| Stale availability display | Cache is advisory. The final authority is the insert; the UI handles `409` by refreshing. |
| Concurrent updates to one booking | Optimistic concurrency via `version`. |
| Hot resources (flash demand) | Constraint contention is localized to one resource's index range; add a queue/waiting-room in front if needed (§10). |

**Isolation level:** `READ COMMITTED` is sufficient since correctness comes from the constraint. Use `SELECT … FOR UPDATE` only for multi-row operations such as reschedule or seat-count changes.

---

## 7. Availability Computation

1. Load the rules and exceptions for the resource over the requested window.
2. Expand rules into candidate slots in the resource's time zone, converted to UTC.
3. Subtract `HELD`/`CONFIRMED` booking ranges (plus buffer).
4. Return the remaining slots, with seats left for capacity > 1.

**Caching:**
- Key: `avail:{resource_id}:{date}`, TTL 30–60 s.
- Invalidate on booking events (consumed from the bus) and schedule edits.
- Cache stampede protection: single-flight per key, with jittered TTL.
- At scale, maintain a precomputed `open_slots` projection updated by events.

---

## 8. API Design

All endpoints are versioned (`/v1`), authenticated, and return RFC 7807 problem details on error.

| Method & Path | Purpose |
|---|---|
| `GET /v1/resources/{id}/availability?from=&to=&duration=` | List open slots |
| `POST /v1/bookings` | Create hold (requires `Idempotency-Key`) |
| `GET /v1/bookings/{id}` | Fetch booking |
| `POST /v1/bookings/{id}/confirm` | Attach payment and confirm (if not webhook-driven) |
| `POST /v1/bookings/{id}/cancel` | Cancel |
| `POST /v1/bookings/{id}/reschedule` | Atomic move |
| `GET /v1/me/bookings?status=&cursor=` | Customer list (cursor pagination) |
| `GET /v1/providers/{id}/calendar?from=&to=` | Provider calendar |
| `POST /v1/webhooks/psp` | PSP events (signature verified) |

**Example: create hold**
```http
POST /v1/bookings
Idempotency-Key: 7c1f…
Content-Type: application/json

{ "resourceId": "r_123", "start": "2027-01-15T15:00:00Z", "durationMinutes": 60 }
```
```http
201 Created
{ "id": "b_789", "status": "HELD", "holdExpiresAt": "2027-01-15T14:10:00Z",
  "priceCents": 5000, "currency": "USD" }
```
Errors: `409 slot_unavailable`, `422 invalid_window`, `429 rate_limited`, `402 payment_required`.

---

## 9. Security & Privacy

- **AuthZ:** customers access only their bookings; providers only their resources; admin actions are audited.
- **Input validation:** bound the search window (e.g., ≤ 31 days), duration limits, and booking horizon (e.g., ≤ 12 months ahead).
- **Abuse prevention:** per-user and per-IP rate limits, a max concurrent holds per user (e.g., 3), and bot protection on hold creation to stop slot-hoarding.
- **Payments:** no card data touches our servers (PSP-hosted fields, so PCI scope is SAQ-A). Verify webhook signatures.
- **Data protection:** TLS everywhere; encryption at rest; PII column-level encryption for contact details; secrets in a managed vault.
- **Compliance:** data export and deletion workflows. Anonymize PII on deletion while retaining financial records as legally required.

---

## 10. Scalability & Performance

- **Reads** dominate: scale with Redis plus read replicas. Availability reads tolerate slightly stale data.
- **Writes** are naturally partitioned by resource. The exclusion index is per-resource, so contention is local.
- **Partitioning:** range-partition `bookings` by `lower(during)` (monthly) once the table is large. Archive old partitions.
- **Flash demand:** if a single resource gets a thundering herd, add a virtual waiting room or a per-resource request queue that serializes attempts and gives fast, fair rejections.
- **Capacity estimate:** 5,000 bookings/min is about 83 writes/s, with 3–4 writes per booking (booking, event, outbox, payment), so roughly 350 row writes/s. This is easily handled by a single well-provisioned Postgres primary. Availability reads at about 4,000 req/s are absorbed by the cache.

---

## 11. Reliability & Operations

### 11.1 Background Jobs
| Job | Behavior |
|-----|----------|
| Hold expiry | Every 15–30 s: expire due `HELD` rows in batches (`FOR UPDATE SKIP LOCKED`). |
| Outbox relay | Poll or CDC; publish; mark `published_at`. |
| Reminders | Scheduled 24 h / 1 h before start. |
| Reconciliation | Nightly: compare PSP charges vs. `payments`; flag mismatches. |
| Completion | Mark past `CONFIRMED` bookings `COMPLETED`. |

### 11.2 Failure Modes
| Failure | Behavior |
|---------|----------|
| Redis down | Fall back to computing availability from the DB (rate-limited); bookings unaffected. |
| PSP outage | Holds stay valid; extend them within limits; show a retry UX; queue webhooks for replay. |
| Message bus down | The outbox accumulates; events are delivered after recovery. |
| DB primary failover | Multi-AZ automatic failover; clients retry idempotently. |

### 11.3 Observability
- **Metrics:** booking success rate, `409` rate, hold→confirm conversion, hold expiry rate, availability latency, outbox lag, webhook failure rate, refund backlog.
- **Tracing:** propagate request IDs across API, DB, queue, and PSP calls.
- **Logging:** structured, with PII redacted.
- **Alerts:** outbox lag > 60 s, payment/booking mismatch > 0, error rate > 1%, p95 latency SLO burn.
- **SLOs:** 99.9% booking API availability; 99% of confirmations notified within 30 s.

---

## 12. Testing Strategy

- **Unit:** slot generation (DST, month boundaries, buffers), the cancellation policy engine, state-machine transitions.
- **Property-based:** random sequences of create/cancel/reschedule never yield overlapping active bookings.
- **Concurrency:** N parallel requests for one slot yield exactly one success.
- **Integration:** PSP sandbox, webhook replay and duplicates, expiry-vs-payment race.
- **Load:** simulate 5,000 bookings/min plus a hot-resource scenario.
- **Chaos:** kill workers mid-outbox publish, drop Redis, delay webhooks.

---

## 13. Rollout Plan

1. **M1 – Core:** catalog, availability, hold/confirm/cancel, Postgres constraints, idempotency.
2. **M2 – Payments & notifications:** PSP integration, webhooks, outbox, email.
3. **M3 – Ops hardening:** reschedule, reminders, reconciliation, dashboards, load testing.
4. **M4 – Beta:** a limited provider cohort behind a feature flag; monitor the SLOs.
5. **M5 – GA**, then iterate on multi-seat classes, waitlists, and calendar sync (Google/iCal).

Schema changes use expand/contract migrations. The booking write path is deployed behind flags with a rollback path.

---

## 14. Risks & Open Questions

| # | Item | Notes |
|---|------|-------|
| 1 | Slot hoarding via holds | Mitigate with short TTLs, per-user hold caps, and deposits for high-demand resources. |
| 2 | DST and time zone bugs | Heavy test coverage; always compute from local rules. |
| 3 | Payment/booking inconsistency | Reconciliation job plus auto-refund on conflict. |
| 4 | Do we need multi-resource atomic bookings? | Would require a multi-range transaction and ordered locking; out of scope for v1. |
| 5 | Waitlists / auto-rebooking on cancel | Candidate v2 feature, driven by `booking.cancelled` events. |
| 6 | Multi-region requirement | Would likely mean region-pinned resources (single-writer per resource) rather than multi-master. |
| 7 | Overbooking tolerance (e.g., airlines/hotels) | Currently zero; would change the capacity model. |

**Questions for stakeholders:**
- What are the booking types: appointments, rentals, events, or all?
- Are payments required up front, deposit-only, or pay-at-venue?
- What's the expected peak load and the largest single-resource demand?
- Which regions and regulatory regimes apply?
- Are third-party calendar sync and partner APIs needed at launch?

---

## Appendix A: Booking Creation Pseudocode

```python
def create_hold(customer_id, resource_id, start, duration, idem_key):
    with db.transaction():
        existing = find_by_idempotency(customer_id, idem_key)
        if existing:
            return existing                                 # safe replay

        resource = get_resource(resource_id)
        window = tstzrange(start, start + duration + resource.buffer)
        validate_within_availability(resource, window)      # rules + exceptions
        enforce_user_hold_limit(customer_id)

        try:
            booking = insert_booking(status="HELD", during=window,
                                     hold_expires_at=now() + HOLD_TTL,
                                     idempotency_key=idem_key, ...)
        except ExclusionViolation:                          # SQLSTATE 23P01
            raise SlotUnavailable()                         # → HTTP 409

        insert_event(booking.id, "HOLD_CREATED")
        insert_outbox("booking.held", booking)
        return booking
```

## Appendix B: Event Catalog

`booking.held`, `booking.confirmed`, `booking.cancelled`, `booking.expired`, `booking.rescheduled`, `booking.completed`, `payment.succeeded`, `payment.failed`, `payment.refunded`, `availability.changed`.

---

If you share the actual domain (e.g., salon appointments vs. hotel rooms vs. event tickets), scale, and stack constraints, I can tailor this, add sequence diagrams, or save it as a Markdown file in your project.
