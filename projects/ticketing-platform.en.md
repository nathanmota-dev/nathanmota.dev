---
gallery:
  - src: /projects/ticketing-platform/home-1920.jpg
    alt: "Ticketer home page with a featured event, search and upcoming events"
    caption: "Event discovery: highlights, search by name, city and date, and a category filter."
  - src: /projects/ticketing-platform/seat-map-1920.jpg
    alt: "Seat map with available, taken, selected and not-on-sale seats"
    caption: "Live seat map: seats change on screen over SSE when someone reserves or releases a ticket. Row C belongs to the next batch and is not on sale yet."
  - src: /projects/ticketing-platform/checkout-1920.jpg
    alt: "Checkout with a countdown, the ticket list and the Stripe payment form"
    caption: "Checkout: seats are held for 10 minutes while the buyer pays by card or Pix. Shown here with Stripe's test card."
  - src: /projects/ticketing-platform/booking-confirmed-1920.jpg
    alt: "Confirmed booking with the order details and the ticket"
    caption: "Confirmed booking: the page waits for the Stripe webhook and updates by itself once the payment is approved."
  - src: /projects/ticketing-platform/organizer-venue-1920.jpg
    alt: "New venue form with seated and general admission sections"
    caption: "Organizer, venue setup: sections with rows of numbered seats, or general admission by capacity."
  - src: /projects/ticketing-platform/organizer-event-1920.jpg
    alt: "New event form with flyer, category, venue, date and preview"
    caption: "Organizer, event creation: the flyer goes straight to Cloudflare R2, next to the event details and a preview of the listing."
  - src: /projects/ticketing-platform/organizer-batches-1920.jpg
    alt: "Tickets page with batches and prices by section"
    caption: "Organizer, batches and prices: each section is split into batches, and the next one opens only when the current one sells out."
  - src: /projects/ticketing-platform/organizer-publish-1920.jpg
    alt: "Event review with a checklist and a publish button"
    caption: "Organizer, review and publish: the event stays a draft until it passes the checklist and is published."
  - src: /projects/ticketing-platform/admin-users-1920.jpg
    alt: "Admin page with the list of users and their roles"
    caption: "Administration: accounts and the admin, organizer and customer roles."
---

## Context

When tickets for a big show go on sale, two things happen at once: tens of thousands of people open the same page, and thousands of them compete for the same seats. The first is a read problem, solved with caching and more instances. The second is a write problem concentrated on the same database rows, and adding machines alone does not solve it.

Ticketer is a ticketing platform built around that spike. Customers find an event, go through the virtual queue when it is full, pick a seat on a live map, and pay by card or Pix. Organizers manage venues, sections, events and batches, and admins manage accounts. One simple rule guided the project: **the same seat can never be sold twice**, even with part of the infrastructure down.

The challenge in this project is the back end, and that is what this page covers: the [.NET API](https://github.com/nathanmota-dev/ticketing-platform). The [Angular interface](https://github.com/nathanmota-dev/ticketing-platform-ui) consumes that API, with separate areas for customers, organizers and admins.

## Architecture

![Ticketer back-end architecture diagram](/projects/ticketing-platform/architecture.png)

*Back-end architecture.*

The architecture starts from how traffic behaves when sales open, and treats reads and writes differently:

- **Reads grow by adding pieces.** The CDN and the Redis cache absorb the most visited events, which are the same data for everyone. The API keeps no business state in memory and gains instances behind the load balancer.
- **Writes have a ceiling.** The virtual queue limits how many people buy at the same time, the Redis lock stops the race for the same seat, and PostgreSQL has the final word.

| Component | Role |
|---|---|
| CDN and load balancer | TLS, caching of public reads, per-IP request limits and distribution across instances |
| .NET API | Authentication, events, bookings, payments and uploads, in N identical instances |
| PostgreSQL | Source of truth for events, tickets, bookings and sessions |
| Redis | Ticket lock, virtual queue, event cache and per-user rate limiting |
| RabbitMQ | Seat changes across instances and hold expiry |
| Stripe | Card and Pix, confirmed by webhook |
| Cloudflare R2 | Event flyers, uploaded directly by the client |
| OpenTelemetry and Grafana | Traces, metrics and logs |

The API is a **modular monolith**, not a set of microservices. Microservices help several teams deploy separately, while here scale comes from running identical instances of the same API. Search also stays in PostgreSQL, with a trigram index, because filtering by name, city, category and date does not justify keeping Elasticsearch in sync.

The event cache, RabbitMQ and the virtual queue are controlled by feature flags. The same code can run the full architecture or a lean, inexpensive profile, which is the one designed for the published demo: a single instance with all three flags off.

## Technical decisions

### No seat sold twice

A reservation goes through two layers, each with its own role:

- **Ticket lock in Redis, the gatekeeper:** whoever loses the race gets a `409` before spending a database transaction and connection. The lock lasts as long as the hold, and only its owner can release it, through a Lua script.
- **PostgreSQL, the decision maker:** a conditional update with `FOR UPDATE SKIP LOCKED` reserves all the requested tickets or none. A request that finds a locked row gives up immediately instead of waiting while holding a connection.

Redis is fail-open: if it goes down, reservations continue on the database alone, which still prevents double selling. Releasing an expired hold does not depend on a job either, because an expired hold already counts as free in the next query.

### Ticket batches

Organizers do not create tickets one by one. They split each section into batches with their own price, and the API generates the tickets in bulk, with SQL, in the same transaction as the batch. Only the lowest-numbered batch with free tickets is on sale, and the reservation itself enforces that rule. If a hold expires and returns a ticket from an earlier batch, that batch goes back on sale.

### Virtual waiting queue

The database has a connection limit, so the queue lets at most N people buy at the same time. It is global rather than per event, because the limit it protects belongs to the single database.

- **It only shows up when full:** if there is room, the buyer is admitted in the same request and goes straight to the map.
- **Atomic admission:** a Lua script clears expired passes, counts the free slots and admits the next buyers. Two instances never admit two people to the same slot.
- **No background process:** the queue moves when someone joins or checks their position, and whoever closes the page loses their place through inactivity.

### Real-time seats

After a reservation commits, the API publishes the change to a **RabbitMQ** fanout exchange. Each instance has its own queue and forwards the change over **SSE** to everyone with that map open.

The main concern was keeping the map from going stale. The browser loads the seats only after the `ready` event, once it is already subscribed to the stream, so it does not miss changes made in between. If a client falls behind or the broker reconnects, a `resync` event tells it to load the map again. If a message is lost, the worst case is a `409` when reserving.

RabbitMQ also handles the end of a hold: a message with a TTL goes to the dead-letter exchange when time runs out, and a consumer expires the booking and announces that the seats are free again.

### Payments confirmed by webhook

Card data never goes through the API: the browser pays **Stripe** directly with Stripe.js. The purchase is confirmed by the signed webhook, not by the checkout response, because a Pix payment can happen minutes later in the buyer's banking app.

That creates a delicate case: a payment that arrives after the booking has lost its seats. The API then refunds it automatically. Creation and refunds use idempotency keys, so a retry never charges or refunds twice.

### Layered security

- **Row-level security** in PostgreSQL for bookings and payments: a query that forgets to filter by user does not return someone else's data.
- **Per-user rate limiting** on reservations and queue entry, counted in Redis so it holds across all instances.
- **Direct uploads to Cloudflare R2** with a presigned URL. The API never receives the file, but checks its owner, type and size before attaching it to the event.

## Load testing

I measured the architecture with **k6**, using nginx as the CDN and load balancer in front of 3 API replicas.

| Reads, 200 users with no pause | Req/s | Event page p95 |
|---|---:|---:|
| With the edge cache | 40,630 | 12.5 ms |
| With the Redis cache only | 4,658 | 139 ms |
| No cache, straight to PostgreSQL | 693 | 544 ms |

In the on-sale simulation, **1,000 people competed for 500 seats**. The event sold out in 9.6 seconds, with 3,827 conflicts answered with `409`, no errors and **no seat sold twice**, as verified in the database.

Everything ran on a single machine that shared its CPU with k6, so the ratios between scenarios matter more than the absolute numbers.

The test also found two bugs, both now fixed: the combined connection pools of the 3 replicas exceeded PostgreSQL's limit, and a Redis timeout became a `500` instead of falling back to the database. It also revealed the next bottleneck, the seat map: everyone who loses a race reloads the whole map.

## Quality and delivery

- More than 450 API tests with **xUnit**. The concurrency tests run against real PostgreSQL and Redis with **Testcontainers**.
- Traces, metrics and logs with **OpenTelemetry**, viewed in Grafana.
- **GitHub Actions** for the API with build, formatting, tests and Terraform validation. On `main`, the pipeline applies migrations and deploys to Heroku.
- Cloudflare edge infrastructure described in **Terraform** and covered by tests.
