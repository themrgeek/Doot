# Doot

Doot is a React and TypeScript app for private two-person chats, file transfers, audio, video and small group calls. Node handles accounts and connection setup. Once connected, browsers exchange content directly using WebRTC.

- [Start reading the code](code-navigation.md)
- [Understand the design and tradeoffs](HOW_IT_WORKS.md)
- [Read the original requirements](fixtures.md)

## Before upgrading

Use the repository root for all commands. The client and server share one package manifest and lockfile. Node 24.12+ and npm are required. Use the Node 24 LTS line for parity with CI. The server uses [Node's asynchronous Argon2 API](https://nodejs.org/api/crypto.html#cryptoargon2algorithm-parameters-callback).

**This is a new account system.** Doot uses new collections. It never imports or deletes legacy accounts. Old email verification and generated credentials cannot issue Doot sessions. Existing users need to sign up again. Old names are not reserved. If those identities matter, plan an ownership check before opening registration. Keep the old deployment and its database backup available for rollback.

## Run locally

1. Run `npm ci` at the root.
2. Create a root `.env` using [.env.example](.env.example) as a reference. Keep an existing file and update only the settings you need. Set `JWT_SECRET` to a fresh value from `openssl rand -hex 32`. Keep it stable across restarts. Never put server secrets in a `VITE_` variable.
3. For development on this computer, leave `MONGODB_URI` empty or supply your own MongoDB replica set URI. Run `npm run dev` and visit [the local app](http://127.0.0.1:3000). Refresh after client changes.

On loopback only, `npm run dev` starts a local MongoDB replica if the URI is unset or still contains the literal Atlas placeholder `<db_password>`. The first run may download MongoDB. The database listens on 127.0.0.1 port 27028 and saves development accounts in `.doot-data/` across restarts. Use test credentials on a trusted computer. Other local processes can access this development database. Changing the URI switches databases without copying accounts.

For the built app, LAN or Vercel, set `MONGODB_URI` to a working replica set URI including the database name. For Atlas, replace the placeholder with the URL-encoded database user's password. A standalone MongoDB process lacks change streams. Run `npm run build` followed by `npm start` to serve the built app locally. Restart the command after editing `.env`.

For a new isolated local database with MongoDB Community and mongosh installed, run the first two commands in one terminal. Run the third in another terminal once the server is listening. Initialize only once for this new data directory.

```sh
mkdir -p "$HOME/.doot/mongo"
mongod --dbpath "$HOME/.doot/mongo" --replSet rs0 --bind_ip 127.0.0.1 --port 27017
mongosh 'mongodb://127.0.0.1:27017' --eval 'rs.initiate({_id:"rs0",members:[{_id:0,host:"localhost:27017"}]})'
```

Use `mongodb://localhost:27017/doot?replicaSet=rs0` for this setup. Keep the database on loopback. Only the Doot server needs database access.

## Run on a trusted LAN

The browser requires a [secure context for camera and microphone access](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia). The chat key also uses Web Crypto. Doot requires TLS when listening beyond loopback. Serve the built app to other devices.

1. Get a certificate trusted by the other devices that covers your machine's LAN address. For example, with mkcert installed and its local CA trusted, replace the sample IP below with your actual IP.

   ```sh
   mkdir -p .certs
   mkcert -cert-file .certs/lan.pem -key-file .certs/lan-key.pem 192.168.1.23 localhost 127.0.0.1
   ```

2. Set these values in the root `.env`.

   ```dotenv
   HOST=0.0.0.0
   PORT=3000
   TLS_CERT=.certs/lan.pem
   TLS_KEY=.certs/lan-key.pem
   ```

3. Run `npm run build` and `npm start`. Allow the app port on your private network. Visit `https://192.168.1.23:3000` on each device using the actual IP. Resolve any certificate warning before signing in. Share only the public CA certificate with trusted devices if needed. Keep all private keys on the host.

## Try a conversation

- Sign up in two different browser profiles. Use different usernames. Each person saves their own Whisp Recovery Key (WRK) before logging in. A WRK is sufficient to take control of the account.
- Wait for **Connected**. Choose **Chat**, enter the other username and a long, random shared code agreed outside Doot. The other person enters that same code when accepting. Use a different code for each new session. Keep account passwords and recovery keys out of chat setup.
- Send text or a nonempty file up to 10 MiB. A double check means the peer's browser acknowledged receipt. Chat history is temporary. End a session from the chat menu.
- Choose **Call** or **Conference** to start with a username. Uncheck video for audio only. Once connected, the host can add participants by username, up to six people total. Each participant needs microphone access and video calls require camera access.
- From **Login**, choose **Forgot password?** and enter just the WRK. Choose and confirm a new password within five minutes. Save the replacement WRK. If you lose both the password and key, there is no email fallback.

## Vercel and the zero-cost target

Use one personal Vercel Hobby project for the SPA and both Node functions, plus a MongoDB Atlas Free cluster for persistence. No paid relay is configured. Check [Hobby eligibility and quotas](https://vercel.com/docs/plans/hobby) and [Atlas Free limits](https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/) before launch. Staying on the free tiers can mean throttling or downtime when usage exceeds a quota. Sustained 100-user service has no free-tier guarantee.

1. Set the Vercel project root to this directory. Use Node 24 and Fluid compute. The [deployment config](vercel.json) supplies the install, build, output directory and SPA rewrites. Leave the two function paths under `/api` intact.
2. Create a database user scoped to the Doot database with read/write, index creation and collection change stream access. Configure Atlas network access for your deployment's egress. Vercel egress can vary. Review access rules before exposing the database. For a private-only setup, use the LAN option.
3. Set only `JWT_SECRET` and `MONGODB_URI` as server environment variables. Use separate secrets and databases for previews. Do not configure LAN certificates or hosts on Vercel. The platform terminates TLS. Choose a function region near the database.
4. After a deployment, confirm that refreshing `/chat` loads the app and `GET /api/auth` with no cookies returns `{"username":null}`. Test two logins, a chat and a call. Leave a chat open across a function reconnect and verify that invitations work again. [Vercel WebSocket connections](https://vercel.com/docs/functions/websockets) have a finite lifetime.

## Checks and delivery

| Command | What it exercises |
| --- | --- |
| `npm run typecheck` | Strict TypeScript for server, client, tests and tooling |
| `npm run build` | Type checks and optimized React output in `client/dist` |
| `npm test` | Vitest integration tests and chat key tests |
| `npm run test:coverage` | V8 coverage gate on core backend and shared protocol |
| `npm run test:load` | 100 clients, two Node servers and 500 routed signals |
| `npm run check` | Build, coverage and load test |
| `npm run test:browser` | Built app in Playwright with HTTPS, fake media and isolated profiles |

Tests create a disposable MongoDB replica set and never use your app's database. The first run downloads a MongoDB binary. Local browser tests use installed Chrome and OpenSSL. CI installs Chromium. Run browser checks after building. Use `DOOT_DEV_TEST=1 npm run test:browser` to exercise Vite development middleware instead.

[CI](.github/workflows/checks.yml) runs on pushes, pull requests and manual dispatch. It includes a production dependency audit. Configure the verify job as a required check before merging if desired. Vercel's project integration handles deployment after you connect the project. Its build fails on type errors. The optional [deployment smoke test](.github/workflows/deployment.yml) runs after successful Production deployment status events when the repository variable `DOOT_PRODUCTION_URL` contains the public HTTPS origin without a trailing slash. It checks public routes without credentials. It reports failures and does not roll back releases.

## Troubleshooting

- **Account service unavailable** — Check the two required server settings, database name, access list, database permissions and connectivity. Doot refuses to invent temporary accounts during an outage.
- **Connecting stays visible** — Check that MongoDB supports change streams and that the proxy preserves the request host, origin and WebSocket upgrade for `/api/live`.
- **Peers cannot connect** — Confirm both users are signed in and the shared code matches. WebRTC direct connectivity can fail on restricted networks. Doot uses STUN for address discovery without a TURN relay. Try another network or a LAN that allows peer traffic.
- **Forgotten password** — The WRK is shown only on creation and successful reset. A reset or logout revokes previous signed-in sessions on all devices.
