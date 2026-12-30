# Message Desk

Keep message data on the sender's device or in an authenticated private store.
Do not commit source material, prepared messages, recipient records, schedules,
receipts or exports. A public site is unsuitable for delivery. The original
phone shortcut is the only sender.

## Local preparation

Use Node 22 or newer. Run the tests with `node --test message-desk/engine.test.mjs`.
Use `prepare` locally. The command-line form reads JSON from a private file or
standard input and writes private JSON to standard output. Redirect the output
into a restricted file outside the checkout. Never run with personal input in
CI, in shared logs, or on a publicly served path.

The input takes profile, existing, previousReceipt, sourceTag, candidates and an
optional Sydney date. Keep each profile isolated and use a stable opaque tag.
Confirm the current profile revision and the last receipt before replacing a
private output. A prepared note is not a delivery receipt. Never replay missed
days. An absent date must skip sending. Do a dry run with a dummy entry and no
send action before connecting a new source.

Treat feedPath values as legacy identifiers only. Never write to those paths
in a web checkout. Ignore rules are a precaution for untracked files only.
