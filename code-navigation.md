# Doot code navigation

Start with [setup](README.md) and the [architecture walkthrough](HOW_IT_WORKS.md). The repository root owns the scripts, dependency lock and environment. Application code lives in four directories.

| Area | Role |
| --- | --- |
| [client](client/src) | React views, browser state, peer connections and file handling |
| [shared](shared/protocol.ts) | Wire formats, input constraints and TypeScript types |
| [server](server) | Credential checks, persistence, throttling and event routing |
| [api](api) | Thin Vercel entry points for the same server code used locally |

## Follow one login

1. [main.tsx](client/src/main.tsx) mounts React. [App.tsx](client/src/App.tsx) checks for an existing server session and decides which view to show.
2. [TermsModal.tsx](client/src/components/TermsModal.tsx) records the terms decision. [AuthView.tsx](client/src/components/auth/AuthView.tsx) shows the form and the one-time key screen.
3. [api.ts](client/src/services/api.ts) sends requests to the current origin. [protocol.ts](shared/protocol.ts) is the first place to look when a field is rejected.
4. [api/auth.ts](api/auth.ts) exports the Express app built in [server/auth.ts](server/auth.ts). Find the `login` case. Follow `matches`, `cookie` and `identify` in [credentials.ts](server/credentials.ts).
5. [database.ts](server/database.ts) creates the collections and indexes and reuses the database pool. [limits.ts](server/limits.ts) counts requests. A 429 comes from these checks.
6. The UI confirms login, writes the username to the [store](client/src/store/index.ts) and navigates to [MainView.tsx](client/src/components/main/MainView.tsx). App starts the authenticated connection.

## HTTP reference

Use the same origin, JSON request bodies and the browser cookie jar. Action names are lower case. Error responses contain an `error` message.

| Request to `/api/auth` | Input fields besides action | Expected result |
| --- | --- | --- |
| GET | None | Username or null |
| POST `signup` | `username`, `password`, `confirm_password` | 201, canonical username and one-time `recoveryKey` |
| POST `login` | `username`, `password` | Username and session cookie |
| POST `recover` | `recoveryKey` | Username and reset-only cookie |
| POST `reset` | `password`, `confirm_password` and reset cookie | New key, old credentials revoked |
| POST `logout` | Session cookie | Cookies cleared and signed-in sessions revoked |

## Follow a chat or call

1. [ChatView.tsx](client/src/components/chat/ChatView.tsx) handles the session form, message composer, typing indicator and download buttons. The query parameter `mode` chooses call or conference setup.
2. [webrtc.ts](client/src/services/webrtc.ts) starts a room. Find `request`, `start`, `Room.invite` and `Room.connect`. A room tracks pending invitations, accepted peers and media cleanup.
3. [socket.ts](client/src/services/socket.ts) sends connection setup frames over `/api/live`. [api/live.ts](api/live.ts) creates a Node HTTP server. [server/live.ts](server/live.ts) validates the upgrade, adds the authenticated sender and forwards events through MongoDB.
4. [CallView.tsx](client/src/components/CallView.tsx) renders incoming chat and call requests, active calls, controls and group layouts. The host can invite more people by username.
5. [chat-key.ts](client/src/services/chat-key.ts) protects chat connection descriptions. [channel.ts](client/src/services/channel.ts) handles text, receipts, typing and file chunks after connection. [The store](client/src/store/index.ts) bounds chat history.
6. For styling, start with [index.css](client/src/index.css) and [tailwind.config.ts](client/tailwind.config.ts). [Toast.tsx](client/src/components/ui/Toast.tsx) and [LoadingScreen.tsx](client/src/components/ui/LoadingScreen.tsx) provide shared feedback. Static pages live under [public](client/public).

## Run and change the system

| Task | Files to read | Check |
| --- | --- | --- |
| Change local port, HTTPS or serving | [.env.example](.env.example), [start.ts](server/start.ts), [dev-database.ts](server/dev-database.ts), [local.ts](server/local.ts), [vite.config.ts](client/vite.config.ts) | `npm run dev` and [watcher test](tests/dev.test.ts) |
| Change signup, login, recovery or rate limits | [protocol](shared/protocol.ts), [auth](server/auth.ts), [account tests](tests/accounts.test.ts) | `npm run test:coverage` |
| Change encryption or files | [key tests](tests/chat.test.ts), [browser scenarios](tests/browser.spec.ts) | `npm test`, then build and run browser tests |
| Investigate dropped setup events | [harness](tests/harness.ts), [load runner](tests/load.ts), [Mongo fixture](tests/mongo.ts) | `npm run test:load` |
| Change browser interactions | [Playwright config](playwright.config.ts), [HTTPS test server](tests/browser-server.ts), [browser scenarios](tests/browser.spec.ts) | `npm run build` then `npm run test:browser` |
| Change release checks | [package scripts](package.json), [Vitest config](vitest.config.ts), [CI](.github/workflows/checks.yml), [deployment checks](.github/workflows/deployment.yml), [Vercel](vercel.json) | `npm run check` |

When adding a new signal, update the shared schema first. Decide who may send it and which current room can receive it. Add a test with the sender and receiver on different servers. For new account fields, explicitly choose what is safe to return to the browser. Never return the complete MongoDB account document.
