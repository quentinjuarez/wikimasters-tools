# Data page: export, import, settings, features

## Intent

Prices and the collection snapshot live only in `chrome.storage.local`. Uninstalling the extension erases them, and recomputing thousands of prices takes hours because of the site's rate limit. The owner wants a way to save that data to a file and load it back, inside a page of the extension reachable from the site's own navigation.

## Goals

- A new item "Prix et données" in the site's left navigation opens a full-width page over the main area. The site's sidebar stays visible, and clicking any other sidebar item closes the page. No route change, no reload.
- Section **Données**: export to one JSON file, import from a JSON file with a preview before anything is written.
- Section **Réglages**: the existing settings in one place (automatic calculation on market and global collection, remember filters, sale amount and duration) plus "Vider le cache des prix" with a confirmation.
- Section **Fonctionnalités**: a short static list of what the extension does, kept in sync with the README.

## Non-goals and anti-goals

- No network call, no cloud sync, no account. Everything stays local, as the privacy policy says.
- No new permission, no background script.
- No automatic or scheduled export, no price expiry. Not needed today, can be added later.
- Importing must never replace a fresher price with an older one, and must never write a malformed record.

## Approaches considered

1. **Overlay on the main area (chosen).** Same mechanism as the current estimate panel, immune to the site's routing, same visual language. The URL does not change, so the page cannot be bookmarked.
2. Real route `/wmt` via `pushState`. Shareable URL and working Back button, but the server answers 404 and React can overwrite injected content. Most fragile.
3. Extension page in a new tab (`chrome-extension://`). Fully ours and independent of the site, but it leaves the site, needs its own CSS and a manifest declaration.

## Design

### Navigation item

`nav.js` (new) clones the style of the existing sidebar links (same classes) and appends one item with a lucide-style icon, no emoji. It re-inserts itself when the navigation is re-rendered, with the same observer approach as `prefs.syncPage`. Active state is set while the page is open.

### Page

`data.js` (new) builds the overlay over `main`. Three sections, one per heading, no tabs. Reuses `ui.js` helpers and the existing `card-frame wmt-card` classes. Closing: sidebar click on another item, an explicit close button, or Escape.

### Export format

File name `wikimasters-tools-backup-YYYY-MM-DD.json`.

```
{
  "app": "wikimasters-tools",
  "format": 1,
  "exportedAt": 1764665000000,
  "extensionVersion": "1.0.1",
  "prices": [{ "id", "averages": { "R": 12 }, "fetchedAt", "title", "rarity" }],
  "collection": { "cards": [...], "meta": {...} },
  "settings": { "prefs", "sale", "filters", "rate-setting" }
}
```

Three checkboxes at export time: prices (always on, locked), collection snapshot, settings. Download through a `Blob` and an `<a download>`. The count of each part is shown before the click.

### Import

1. File input (`.json`). Read with `FileReader`, parse, validate `app` and `format`. Reject anything else with a plain message, write nothing.
2. Each record is validated (finite non-negative averages, known rarities, string id). Invalid records are counted and skipped.
3. Preview before writing: "N prix: X nouveaux, Y plus récents que le cache, Z ignorés car plus anciens, W invalides". Collection and settings appear as separate checkboxes, off by default for settings.
4. Confirm button applies the merge:
   - prices: per card id, keep the entry with the higher `fetchedAt`; per rarity inside it, the entry kept wins as a whole;
   - collection snapshot: replaced only when the imported one is newer than the current one;
   - settings: overwritten only when the box was ticked.
5. The merge goes through the prices module (new `prices.importRecords`) so the in-memory data, storage and the badges stay consistent. Badges refresh once at the end.

### Settings

Bound to the existing `prefs`, `sale` and `rate-setting` keys through the existing modules, so the in-panel controls and the page never disagree. The request pace control stays in the estimate panel; the page only links to it. "Vider le cache" removes the prices table only, after a confirmation that states the count.

### Features

A constant array of short French strings in `data.js`, one source of truth for the page. The README features list stays the reference and a test asserts the page lists the same headings.

## Constraints

- Plain JavaScript, no build step, `window.WMT` globals, French UI text, no emoji, plain ASCII punctuation.
- Comments only where the code cannot say it.
- Tests with jsdom like the existing ones; the format and the merge rules are pure functions in `logic.js` (or a new `backup.js`) so they are unit tested without DOM.

## Left to the builder

- Exact visual layout of the three sections, within the existing classes.
- Icon choice for the navigation item.
- File and function names beyond those listed here.
- Whether to bump the version (suggested: 1.1.0, new feature).
