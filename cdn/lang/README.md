# Translation compatibility

Older web interfaces (including 5.8.11) fetch these JSON files from
`@latest/cdn/lang`, even when their JavaScript uses a versioned CDN URL.
Keep existing translation keys and their meaning when replacing UI flows.
Add new keys for new wording; leave old keys available for older interfaces.
In particular, `lbl-download-popup-1` and `lbl-download-popup-2` belong to the
two-confirmation firmware update flow and must remain in every language.

The current JavaScript resolves `lang` relative to its own script URL and
preserves the query string, so a script loaded from `@5.11/cdn` also loads its
translations from `@5.11/cdn/lang`. This does not change URLs in already
installed older interfaces. Restored legacy keys therefore need to be
included in a release served by `@latest` to reach those users; changing
the working tree or only the `5.11` branch is insufficient.

Run `node tests/test_translation_compatibility.cjs` and
`node tests/test_update_flow.cjs` from the repository root after changes.
