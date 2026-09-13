# PockIt static guide

This folder is a dependency-free static website.

## Publish

Copy the complete `guide` directory to the web server so these URLs resolve without authentication:

- `https://joshikiran.com/pockit/guide/`
- `https://joshikiran.com/pockit/guide/delete-account.html`
- `https://joshikiran.com/pockit/guide/privacy.html`

For an Apache deployment whose document root already contains `pockit`, copy this directory to:

```text
<document-root>/pockit/guide/
```

No build command is required.

## Add screenshots

Existing screenshots are embedded beside the relevant walkthroughs, with full-size image links and compact Android layouts. They show an earlier version with Dhanam branding and do not verify the live deployment.

For new captures, follow [the screenshot checklist](screenshots/README.md). Capture the actual web app or Android UI with fictional data, convert to WebP, and use the listed filenames. The guide automatically displays a new screenshot when the corresponding file exists; until then it displays a labelled slot. Existing screenshots also display when JavaScript is disabled.

Recommended dimensions:

- Desktop web: 1440 × 900
- Android: 1080 × 1920

Never publish real email addresses, balances, card digits, notification text, personal notes, tokens, or passwords. Fictional amounts can remain visible to explain calculations.

## Review locally

From the repository root, run `python -m http.server 4173 --bind 127.0.0.1 --directory guide` and open `http://127.0.0.1:4173/`. Check desktop and mobile layouts, section links, guide search, full-size image links, and print preview. Missing optional captures intentionally retain their labelled slots.

The expanded guide covers all 18 features in the product brief. Walkthrough wording was checked against the project source; live deployment and Android feature parity still require a separate release check.
