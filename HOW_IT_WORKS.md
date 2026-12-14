# How Doot works

Imagine Asha wants to message Ravi. Doot checks who each person is and helps their browsers find one another. Once the browsers agree on a connection, the text, file bytes, microphone audio and video go directly between them.

```mermaid
flowchart LR
  A[Asha's browser] -->|HTTPS account actions| H[Node account function]
  B[Ravi's browser] -->|HTTPS account actions| H
  H -->|accounts and counters| D[(MongoDB replica set)]
  A <-->|WSS setup| S1[Node instance 1]
  B <-->|WSS setup| S2[Node instance 2]
  S1 <-->|short-lived events| D
  S2 <-->|short-lived events| D
  A <-->|WebRTC content| B
```

## 1. One app with two server entry points

**Decision.** React keeps the existing terminal layout, responsive Tailwind rules, terms screen, home card, session panel and call overlay. The account screens change to collect the new credentials. React Router keeps `/`, `/app` and `/chat`. The Vercel rewrites and local server both return the same HTML on a direct visit to the latter two paths.

**Reason.** A single origin allows relative URLs, browser cookies and WebSockets without exposing a second host or maintaining a cross-origin allowlist. The server exports separate HTTP and WebSocket entry points so ordinary account requests never need a live socket or change stream. The local Node process attaches both to one listener.

**Build.** The root npm lockfile fixes dependency versions. Vite transforms TSX and runs Tailwind through PostCSS. The browser uses TypeScript's Bundler resolution. Node uses NodeNext, so server imports name their runtime `.js` path even though all project source is TypeScript. The server runs through tsx locally and Vercel's Node builder in deployment. Both checks run before a client build. Zod validates untrusted JSON at runtime because TypeScript annotations disappear after compilation.

## 2. Signup and uniqueness

The browser sends a username, password and confirmation. The server trims and lowercases usernames and accepts 3–32 ASCII letters, digits or underscores. Passwords are 12–128 characters and remain case sensitive, including spaces. Both browser and server check confirmation. Only the server decides whether to create the account.

MongoDB's built-in unique primary key is the canonical username. If two requests claim the same spelling at once, one insert succeeds and the second returns 409. There is no gap between an availability check and the insert. This makes renaming a user expensive. Doot has no rename flow.

The server hashes passwords with asynchronous Argon2id, a new 16-byte salt and a 32-byte result. The encoded record includes the version and parameters. The current profile uses 19 MiB, two passes and one lane, following the [OWASP password storage recommendations](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html). Password checks perform the same derivation for missing usernames and compare equal-length hashes in constant time. The asynchronous API keeps the event loop available while the worker pool processes hashes. CPU and memory still limit simultaneous logins.

## 3. Recovery without email

The fixture's example command `openssl rand -hex 32` means **32 random bytes**, or 256 bits rendered as 64 hexadecimal characters. Doot uses Node's cryptographic random byte generator. A 32-bit value would have far fewer possibilities. Each successful signup returns the original Whisp Recovery Key once with caching disabled. The UI holds it in component state until the user acknowledges saving it.

Doot indexes the SHA-256 digest of this uniformly random key. That enables a lookup with no username or email. User-chosen passwords are easier to guess and require the separate slow Argon2id path.

1. The server checks the WRK digest and issues a five-minute cookie limited to password reset. It cannot authenticate a chat or confirm a login.
2. The browser submits the new password and confirmation. The server hashes it and generates a replacement WRK.
3. A single database update checks the original account version, saves both new hashes and increments the version. When two resets race, only one matches.
4. The caller receives the new WRK. The old key, previous reset grants and earlier session cookies no longer work. The user logs in with the new password.

Only the completed update consumes the old key. If the response is lost after that write, the new password still works but the replacement key cannot be retrieved. A person who obtains the WRK can take over the account. Never log a request body, cookie, recovery response or full signaling description.

## 4. Sessions, revocation and throttling

Login issues a signed JWT in an HTTP-only, SameSite Strict cookie scoped to `/api`. HTTPS deployments set Secure. The server signs with HS256 and verifies the algorithm, issuer, audience, subject, expiry and account version. The session lifetime is eight hours. React confirms it with a second request, and repeats that check on page load. Browser storage remembers only the terms decision. The user cannot restore access by editing local UI state.

Logout increments the account version, signing out all devices. A short-lived revocation event closes sockets for the old version. Every 30 seconds, each server checks account versions in one batched query and pings local sockets. This covers missed revocations. Browser cleanup closes peer connections and stops media tracks. Since WebRTC is direct, the server cannot forcibly stop two modified clients that keep their own peer connection alive.

The API checks the browser origin, requires JSON for writes and limits bodies to 4 KiB. WebSocket upgrades check origin and a valid session. A sender cannot choose a `from` field. The server inserts the authenticated username. Oversized frames, invalid shapes, excessive queued work and slow recipients trigger disconnection.

| One-minute bucket | Limit | Purpose |
| --- | ---: | --- |
| Account POSTs per IP | 300 | Allow shared LAN signups and logins while bounding work |
| Per canonical username per signup or login action | 8 | Slow repeated attempts against one account |
| Recovery key checks per IP | 10 | Limit credential checks without a username |
| Session checks with cookies per IP | 600 | Allow reloads and reconnects |
| WebSocket upgrades per IP | 600 | Absorb reconnects on a shared network |
| Signaling frames per username | 90 | Bound invitation and setup traffic across devices |

Counters use MongoDB atomic increments and a keyed digest of the minute and bucket. Every instance sees the same count. The minute in the key resets the window even if cleanup lags. Fixed windows allow bursts near a minute boundary. Shared IPs can hit a common ceiling. Vercel requests use platform forwarding headers and the local listener uses the TCP address. The local configuration assumes direct clients. Revisit address handling before introducing another proxy.

## 5. Why MongoDB is also the signaling transport

An instance can address only the sockets it owns. Asha and Ravi may be on different instances. Sending an invitation writes a small event to MongoDB. Each active instance keeps one change stream, a subscription to new records, and forwards a matching event to locally connected recipients. One pool per warm runtime has up to ten database connections. A shared initialization promise avoids opening a pool per request. A failed connection can retry. The final socket leaving closes the subscription.

| Collection | Persistent shape and indexes | Lifecycle |
| --- | --- | --- |
| `doot_accounts` | Username as primary key, password hash, uniquely indexed recovery digest and version | Persistent |
| `doot_limits` | Window digest as primary key, hit count, expiry index | Expires after the following minute |
| `doot_signals` | Addressed setup data or session revocation, expiry index | Expires after 60 seconds |

MongoDB TTL indexes clean up asynchronously. Delivery discards expired events. This design requires a replica set and trades database writes and fan-out for avoiding an additional broker. It has no offline queue. If a peer is away or misses a setup frame during reconnection, the invitation times out and can be retried. More instances mean more subscribers seeing each event.

[Vercel WebSockets](https://vercel.com/docs/functions/websockets) close at the function duration limit. The client checks its cookie and retries with increasing delay and jitter. An established peer connection can continue during a signaling reconnect. A rejected session clears the local user.

## 6. Private chat and calls

The recipient must accept a named invitation. Each room uses a fresh random identifier. Setup exchanges an offer and answer describing how to reach the other browser. Collecting network candidates for up to three seconds per description reduces database writes, at the cost of some connection delay.

- **Chat.** Both peers derive an AES-256-GCM key with PBKDF2-SHA256, 600,000 iterations and the unique room ID as salt. Each setup description gets a random 12-byte IV. The sender name is authenticated alongside the description. Wrong codes fail decryption. Weak shared codes can be guessed offline from captured descriptions. Pick a long random code. Doot never sends the shared code or derived key.
- **Content.** The ordered WebRTC data channel carries text, typing, receipts and file chunks. File contents travel in 16 KiB frames. The sender waits when the browser's send buffer grows. The receiver validates message shape and remaining file size. Each transfer is limited to 10 MiB. The client keeps up to 200 messages and 32 MiB of completed files in memory. Oldest messages drop first. A receipt acknowledges delivery to the browser.
- **Calls.** WebRTC encrypts media. Call setup relies on authenticated server signaling and does not have independent fingerprint verification. The server can see call descriptions. Participants may learn each other's network addresses. Google STUN assists address discovery. Without a TURN relay some pairs cannot connect through restrictive firewalls.
- **Conferences.** The host shares a roster of accepted participants. Each pair connects directly. Lexical username order decides who initiates each additional connection. With six people there are 15 connections and each sends to five peers. The six-person cap limits browser upload and CPU demand. A 100-person video room would need a different media architecture.

## 7. Capacity and evidence

The 100-user goal applies to connected users across the app. On a local run, 100 fresh users signed up, logged in and opened WebSockets split across two Node servers sharing an isolated MongoDB replica. Five rounds of 100 simultaneous invitations crossed between servers. All 500 reached the expected recipient. The measured 95th percentile was 89 ms in the final local run. Signup, login and connection for the 100 accounts took 2.307 seconds combined. Repeat with `npm run test:load`. The test fails on missing signals, wrong sender, wrong recipient, wrong ID or dropped clients.

The test measures burst handling on loopback and excludes Internet latency, long soak periods, hosted database throttling and media bandwidth. Separate HTTPS browser tests exercise real WebRTC with simulated devices. They check text, a 500,000-byte file byte for byte, a three-person video call, audio-only calling and mute controls. The configured test database never uses production credentials.

[Atlas Free](https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/) limits throughput to 100 operations per second. Each setup message normally requires a counter update and an insert. A simultaneous burst can queue. Direct content transfer keeps steady-state chat traffic off that database. [Vercel Hobby](https://vercel.com/docs/plans/hobby) also limits monthly work. Watch database operations, connection counts, data transfer, function time, reconnects and failed invitations. Confirm latency and quota use in a representative deployment before promising a service level.

## 8. Verification and release

Vitest runs real HTTP requests, password hashing, a database replica and WebSockets. The V8 gate covers the account, database, limits, signaling and shared protocol modules. Minimums are 75% lines, functions and statements and 60% branches. Playwright runs through the production UI on HTTPS and exercises browser permissions with simulated media devices. Its disposable certificate is accepted only in test contexts.

The checks workflow runs without production secrets. The Vercel build repeats static checks. A separate post-deployment check reads only the public SPA and anonymous account route when configured. If a release breaks setup, compare against the previous deployment using the same database schema. Reverting application code does not reverse password changes or recovery key rotation.
