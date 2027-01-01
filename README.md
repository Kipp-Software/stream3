# <picture><source media="(prefers-color-scheme: dark)" srcset="brand/ink/transparent/stream3-on-ink.svg"><img alt="stream3" src="brand/paper/transparent/stream3-on-paper.svg" width="200"></picture>

**Make it your stream.** stream3 is an open-source desktop studio for live streaming on macOS, Windows and Linux. Design overlays, automate scene changes and combine Twitch, YouTube and Kick chat in one workspace.

Stream and record with the built-in libobs engine, or use stream3 overlays as browser sources in OBS Studio.

## v0.0.1-beta1

- Edit overlays in Studio while Live serves the last published layout. Publish once to update every scene that uses it.
- Trigger alerts, switch scenes and control audio from chat commands or channel events.
- Multistream to Twitch, YouTube and Kick while recording locally. Live keeps running when you close Studio.

## Build from source

Use the pinned [Node.js](.node-version) and [pnpm](package.json) versions, Git, tar and CMake 3.28+. The first build caches OBS Studio sources and media dependencies in `.stream3/` (several GB).

| Target               | Native toolchain                                                              |
| -------------------- | ----------------------------------------------------------------------------- |
| macOS, Apple silicon | Xcode 26.5 or later, pkg-config and nasm                                      |
| Windows x64          | CMake 4.2 or later, Visual Studio 2026, MSVC v143 14.44 and Windows SDK 26100 |
| Ubuntu 24.04 x86-64  | [Native build dependencies](scripts/engine/ubuntu-dependencies.sh)            |

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm start
```

## Account connections

Set the variables for your providers before `pnpm start`, then sign in under **Connections**.

| Provider                                                                      | Desktop configuration                                                                      |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| [Twitch](https://dev.twitch.tv/docs/authentication/register-app/)             | `STREAM3_TWITCH_CLIENT_ID` (public client)                                                 |
| [YouTube](https://developers.google.com/identity/protocols/oauth2/native-app) | `STREAM3_YOUTUBE_CLIENT_ID` (desktop client) and `STREAM3_YOUTUBE_CLIENT_SECRET` if issued |
| [Kick](https://docs.kick.com/getting-started/kick-apps-setup)                 | `STREAM3_RELAY_URL` (gateway HTTPS origin) and `STREAM3_RELAY_KEY` (host token)            |

### Kick gateway

Run `node dist/gateway/main.mjs` behind an HTTPS proxy with WebSocket support. Set these variables on the gateway.

- `STREAM3_GATEWAY_CONFIG` points to a private [JSON configuration](apps/gateway/src/identity.ts) mapping the desktop host ID to its relay token.
- `STREAM3_GATEWAY_DATA` sets the persistent data directory.
- `STREAM3_PUBLIC_GATEWAY_URL` is the public origin for `/oauth/kick/callback` and `/webhooks/kick`.
- Keep `STREAM3_KICK_CLIENT_ID` and `STREAM3_KICK_CLIENT_SECRET` on the gateway.

## License

stream3 is licensed under [AGPL-3.0-or-later](LICENSE). See [third-party notices](THIRD_PARTY_NOTICES.md) for the capture engine, media tools and other bundled components.
