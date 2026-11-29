# Juice J FM broadcasts

The booth publishes an immutable snapshot of a station. Anyone with its unlisted listener link can stream the finished tracks and voice breaks. The public API has no station directory.

## Run and deploy

From this directory run `node --test test/worker.test.mjs` with Node 22 or newer. Deploy `worker/index.js` as a Sites Worker with an R2 binding named `BUCKET` and a runtime secret named `OWNER_EMAIL` set to the station owner's ChatGPT email. The authorization page depends on the Sites gateway validating identity headers. On a different host, replace that check with verified owner authentication before enabling publishing.

## Publishing

The booth generates 32 random bytes as a 64-character lowercase hex secret, then SHA-256 hashes that UTF-8 string. An owner opens `/authorize?pair=<hash>`, signs in with ChatGPT and confirms. The bearer secret stays in the booth. Approval lasts seven days. Authenticated `GET /session` checks it. The following writes require `Authorization: Bearer <secret>`.

1. `POST /stations` with JSON `{title,items}` to create a private draft. Each ordered item contains `kind` (`music` or `break`), `title`, `type`, `size` in bytes, and optional `startAt` and `trimEnd` in seconds. The response contains its `id`.
2. `PUT /stations/:id/audio/:index` with the original audio bytes and matching `Content-Type`. Files stream individually, up to 90 MiB each. A station may contain up to 250 items and 4 GiB of audio.
3. `POST /stations/:id/publish` commits the snapshot once every file has arrived. The booth can retry a completed upload or publish. `DELETE /stations/:id` discards an unpublished draft and its audio. Atomic finalization protects published audio from a competing cancellation.

Public `GET /stations/:id` returns a versioned ordered manifest with audio URLs. Audio supports `GET`, `HEAD`, and a single HTTP byte range for seeking. Revisions get fresh station links. `/health` reports whether required runtime bindings exist.
