# How Torn PDA runs userscripts

Research for [issue #5](https://github.com/xentac/torn_scripts/issues/5)
(parent map: [issue #1](https://github.com/xentac/torn_scripts/issues/1)).
Researched 2026-12-03.

## Sources and how current they are

All Torn PDA facts come from the app's own source on GitHub,
[Manuito83/torn-pda](https://github.com/Manuito83/torn-pda), read at
`master` commit
[`5bf2fb6`](https://github.com/Manuito83/torn-pda/tree/5bf2fb622de40f238ff158673b08892e18c6972f)
(pushed 2026-11-26). Every PDA link below is pinned to that commit.

The app build on a player's phone can lag behind `master`. Where behaviour
is new (for example `PDA_storage` or the bulk `GM_*Values` helpers), do not
rely on it. The recommendations below stick to features that both an older
PDA build and Tampermonkey have.

Tampermonkey facts come from the
[Tampermonkey documentation](https://www.tampermonkey.net/documentation.php).
No torn.com page was loaded for this research.

Short names used below for PDA files (all at commit `5bf2fb6`):

- `model`:
  [lib/models/userscript_model.dart](https://github.com/Manuito83/torn-pda/blob/5bf2fb622de40f238ff158673b08892e18c6972f/lib/models/userscript_model.dart)
- `provider`:
  [lib/providers/userscripts_provider.dart](https://github.com/Manuito83/torn-pda/blob/5bf2fb622de40f238ff158673b08892e18c6972f/lib/providers/userscripts_provider.dart)
- `webview`:
  [lib/widgets/webviews/webview_full.dart](https://github.com/Manuito83/torn-pda/blob/5bf2fb622de40f238ff158673b08892e18c6972f/lib/widgets/webviews/webview_full.dart)
- `handlers`:
  [lib/utils/js_snippets/js_handlers.dart](https://github.com/Manuito83/torn-pda/blob/5bf2fb622de40f238ff158673b08892e18c6972f/lib/utils/js_snippets/js_handlers.dart)
- `gm-doc`:
  [docs/userscripts/gm-compatibility.md](https://github.com/Manuito83/torn-pda/blob/5bf2fb622de40f238ff158673b08892e18c6972f/docs/userscripts/gm-compatibility.md)

## Short answer

- PDA parses `@match` (Tampermonkey style, hash ignored) and `@run-at`.
  It ignores `@include`, `@exclude` and `@require`, and does not enforce
  `@grant`.
- `@run-at document-start` runs before the page. Any other value, or no
  value, runs once after the page finishes loading. A script runs once per
  document. Hash changes and in-page navigation do not run it again.
- PDA has a built-in set of `GM_*` / `GM.*` functions, including
  `GM_getValue`, `GM_setValue` and `GM_addStyle`. It has no
  `GM_registerMenuCommand`. `localStorage` works, and PDA's `GM_*Value`
  functions are themselves stored in the page's `localStorage`.
- The Inventory page (`item.php`) changes category through the URL hash
  and loads rows later. The exact DOM can only be learned from the live
  site (ticket #2). The script must find rows with a `MutationObserver`,
  not rely on running when a category opens.
- This repo's `GMforPDA.user.js` is an old fork. On current PDA it does
  nothing, and the new script does not need it.

## 1. Matching and injection

### `@match`

PDA reads the header with a ViolentMonkey-derived regex in
`UserScriptModel.parseHeader`
([model L355-L398](https://github.com/Manuito83/torn-pda/blob/5bf2fb622de40f238ff158673b08892e18c6972f/lib/models/userscript_model.dart#L355-L398)).
It keeps `@match`, `@grant`, `@require`, `@run-at`, `@name`, `@version`,
`@author`, `@downloadURL` and `@updateURL`. A script with no `@match` gets
`["*"]` and runs on every page
([model L390](https://github.com/Manuito83/torn-pda/blob/5bf2fb622de40f238ff158673b08892e18c6972f/lib/models/userscript_model.dart#L390)).

Pattern matching
([model L445-L462](https://github.com/Manuito83/torn-pda/blob/5bf2fb622de40f238ff158673b08892e18c6972f/lib/models/userscript_model.dart#L445-L462),
[`_patternToRegex` L515-L565](https://github.com/Manuito83/torn-pda/blob/5bf2fb622de40f238ff158673b08892e18c6972f/lib/models/userscript_model.dart#L515-L565)):

- `*` alone matches everything.
- Scheme `*` or `http*` matches http and https.
- Host `*.torn.com` matches with or without a subdomain.
- `*` in the path matches any characters.
- The URL hash is removed before matching, unless the pattern itself
  contains `#`. PDA's docs say this copies Tampermonkey
  ([docs/architecture.md L239-L248](https://github.com/Manuito83/torn-pda/blob/5bf2fb622de40f238ff158673b08892e18c6972f/docs/architecture.md#L239-L248)).
- Patterns with no scheme get `*://` added. Patterns that fail to parse
  fall back to a plain "URL contains" test.

`@include` and `@exclude` are listed as not supported, and `@require` is
parsed but not loaded
([gm-doc L58-L102](https://github.com/Manuito83/torn-pda/blob/5bf2fb622de40f238ff158673b08892e18c6972f/docs/userscripts/gm-compatibility.md#L58-L102)).
`@grant` is stored but not enforced
([gm-doc L36-L56](https://github.com/Manuito83/torn-pda/blob/5bf2fb622de40f238ff158673b08892e18c6972f/docs/userscripts/gm-compatibility.md#L36-L56)).

PDA's own test uses the pattern `*://www.torn.com/item.php*` and expects
it to match `https://www.torn.com/item.php`
([test/models/userscript_model_test.dart L247-L254](https://github.com/Manuito83/torn-pda/blob/5bf2fb622de40f238ff158673b08892e18c6972f/test/models/userscript_model_test.dart#L247-L254)).
Because the hash is removed, that same pattern also matches
`item.php#medical-items` and every other category hash.

**For the new script:** use `@match https://www.torn.com/item.php*`. It
works in both PDA and Tampermonkey. Do not put `#` in the pattern.

### `@run-at` and timing

Only two times exist: `UserScriptTime { start, end }`
([model L18](https://github.com/Manuito83/torn-pda/blob/5bf2fb622de40f238ff158673b08892e18c6972f/lib/models/userscript_model.dart#L18)).
`@run-at document-start` maps to `start`. Every other value
(`document-end`, `document-idle`, `document-body`) and no value map to
`end` ([model L393](https://github.com/Manuito83/torn-pda/blob/5bf2fb622de40f238ff158673b08892e18c6972f/lib/models/userscript_model.dart#L393),
[L277](https://github.com/Manuito83/torn-pda/blob/5bf2fb622de40f238ff158673b08892e18c6972f/lib/models/userscript_model.dart#L277)).

How each time is injected, from the code (not the diagram in
`docs/architecture.md`, which shows a separate `AT_DOCUMENT_END` step that
the code does not use):

- **start:** registered with the webview as `AT_DOCUMENT_START` user
  scripts, guarded by a JavaScript copy of the `@match` test and a
  once-per-document flag
  ([provider L372-L400](https://github.com/Manuito83/torn-pda/blob/5bf2fb622de40f238ff158673b08892e18c6972f/lib/providers/userscripts_provider.dart#L372-L400),
  [model L79-L84](https://github.com/Manuito83/torn-pda/blob/5bf2fb622de40f238ff158673b08892e18c6972f/lib/models/userscript_model.dart#L79-L84)).
- **end:** run with `evaluateJavascript` from the webview's `onLoadStop`
  callback, after the page finishes loading. Each script is wrapped in
  `oncePerDocument`. The code comment says this is so that hash
  navigation, which fires `onLoadStop` again, does not run the script a
  second time
  ([webview L1964-L1996](https://github.com/Manuito83/torn-pda/blob/5bf2fb622de40f238ff158673b08892e18c6972f/lib/widgets/webviews/webview_full.dart#L1964-L1996)).
- In-page navigation (`pushState`, hash changes) fires
  `onUpdateVisitedHistory`. That handler does not inject userscripts
  ([webview L2097-L2121](https://github.com/Manuito83/torn-pda/blob/5bf2fb622de40f238ff158673b08892e18c6972f/lib/widgets/webviews/webview_full.dart#L2097-L2121)).

So PDA's default "end" time is after load, later than Tampermonkey's
`document-end` (at `DOMContentLoaded`) and close to Tampermonkey's default
`document-idle`
([Tampermonkey: @run-at](https://www.tampermonkey.net/documentation.php?q=run_at)).
In both managers the script runs once per page load.

Other details of the wrapper:

- Each script is wrapped in its own function,
  `(function() { const PDA_storage = ...; <body> }());`
  ([model L109-L115](https://github.com/Manuito83/torn-pda/blob/5bf2fb622de40f238ff158673b08892e18c6972f/lib/models/userscript_model.dart#L109-L115)).
  Top-level `const` and `let` stay private to the script.
- Before injection, PDA replaces `###PDA-APIKEY###` with the player's API
  key, and replaces curly quotes (`“ ” ‘ ’`) anywhere in the source with
  straight quotes
  ([model L104-L107](https://github.com/Manuito83/torn-pda/blob/5bf2fb622de40f238ff158673b08892e18c6972f/lib/models/userscript_model.dart#L104-L107)).
  Do not put curly quotes in string literals. Use `“` escapes if
  needed.

**For the new script:** use `@run-at document-end` (or leave it out) and
`@grant none` or the `@grant` lines for the `GM_*` functions it uses.
Write the start-up code so that it works whether the rows already exist
or arrive later.

## 2. `GM_*` functions and storage

PDA injects a built-in GM handler at `AT_DOCUMENT_START` on every page,
before any userscript
([provider L351-L358](https://github.com/Manuito83/torn-pda/blob/5bf2fb622de40f238ff158673b08892e18c6972f/lib/providers/userscripts_provider.dart#L351-L358),
source in [handlers L230-L471](https://github.com/Manuito83/torn-pda/blob/5bf2fb622de40f238ff158673b08892e18c6972f/lib/utils/js_snippets/js_handlers.dart#L230-L471)).
It reports itself as "GMforPDA version 2.2". The supported list
([gm-doc L9-L32](https://github.com/Manuito83/torn-pda/blob/5bf2fb622de40f238ff158673b08892e18c6972f/docs/userscripts/gm-compatibility.md#L9-L32)):

| Function | Notes |
| --- | --- |
| `GM_info` / `GM.info` | `script` is an empty object; only `scriptHandler` and `version` are set |
| `GM_getValue`, `GM_setValue`, `GM_deleteValue`, `GM_listValues` | `GM_*` forms are synchronous; `GM.*` forms return promises |
| `GM_getValues`, `GM_setValues`, `GM_deleteValues` | New (GMforPDA 2.3.0); avoid on older builds |
| `GM_addStyle` | Works before `<head>` exists |
| `GM_notification` | Shown as a native `confirm()` dialog |
| `GM_setClipboard` | `navigator.clipboard.writeText` |
| `GM_xmlhttpRequest` / `GM.xmlHttpRequest` | Routed through PDA's native HTTP handlers |
| `unsafeWindow` | The page `window` |

Not provided: `GM_registerMenuCommand`, `GM_openInTab`,
`GM_addValueChangeListener`, `GM_getResourceText`, `GM_download`, and
`window.onurlchange`.

All of these are defined on `window` with `writable: false` and
`configurable: false`, and the handler skips everything if `GM` already
exists ([handlers L233](https://github.com/Manuito83/torn-pda/blob/5bf2fb622de40f238ff158673b08892e18c6972f/lib/utils/js_snippets/js_handlers.dart#L233),
[L449-L456](https://github.com/Manuito83/torn-pda/blob/5bf2fb622de40f238ff158673b08892e18c6972f/lib/utils/js_snippets/js_handlers.dart#L449-L456)).

### Storage differences that matter

- PDA's `GM_setValue` writes to the **page's `localStorage`** under the
  key you give, with the value stored as `"GMV2_" + JSON.stringify(value)`
  ([handlers L236-L280](https://github.com/Manuito83/torn-pda/blob/5bf2fb622de40f238ff158673b08892e18c6972f/lib/utils/js_snippets/js_handlers.dart#L236-L280)).
  It is shared by every script on `www.torn.com` and visible to Torn's own
  page code. Use a unique key prefix.
- Tampermonkey's `GM_setValue` writes to "the userscript's storage"
  ([Tampermonkey: GM_setValue](https://www.tampermonkey.net/documentation.php?q=GM_values)),
  separate from the page.
- So the same key holds different data in the two managers. That is fine
  for this script, because data saved in one is never read by the other.
- Plain `localStorage` works in PDA. The PDA README says it is about 5 MB,
  shared with Torn and every userscript, and the engine can clear it under
  pressure
  ([userscripts/TornPDA_Storage.md L1-L10](https://github.com/Manuito83/torn-pda/blob/5bf2fb622de40f238ff158673b08892e18c6972f/userscripts/TornPDA_Storage.md#L1-L10)).
  For a short Recipient list and a Message this is fine.
- PDA also has `PDA_storage`, an async per-script store backed by the app
  ([userscripts/TornPDA_Storage.md](https://github.com/Manuito83/torn-pda/blob/5bf2fb622de40f238ff158673b08892e18c6972f/userscripts/TornPDA_Storage.md)).
  It is PDA-only and new, so the script should not need it.

**For the new script:** if the Recipient list and Message are saved, use
plain `localStorage` with a unique key (for example
`xentac-bulk-send:recipients`). It behaves the same in PDA and
Tampermonkey, and needs no `@grant`. `GM_addStyle` is the only `GM_*`
function worth using, and a `<style>` element added by hand works as well.

## 3. How the Inventory page changes views

What the available sources show. None of this is Torn's own code; it is
what PDA's authors assume about the page:

- The Inventory page is `item.php`, and categories are URL hashes.
  PDA opens `https://www.torn.com/item.php#medical-items` and
  `item.php#drugs-items` directly
  ([webview L5631](https://github.com/Manuito83/torn-pda/blob/5bf2fb622de40f238ff158673b08892e18c6972f/lib/widgets/webviews/webview_full.dart#L5631),
  [L5692](https://github.com/Manuito83/torn-pda/blob/5bf2fb622de40f238ff158673b08892e18c6972f/lib/widgets/webviews/webview_full.dart#L5692)).
- PDA's Quick Items code looks for rows as `li[data-item]` with a
  `data-category` attribute, and for the list container under one of
  `div.items-wrap`, `.items-cont` or `#items`. The list of fallback
  selectors suggests the authors are not sure which one applies
  ([lib/utils/js_snippets/js_quick_items.dart L364](https://github.com/Manuito83/torn-pda/blob/5bf2fb622de40f238ff158673b08892e18c6972f/lib/utils/js_snippets/js_quick_items.dart#L364),
  [L494-L498](https://github.com/Manuito83/torn-pda/blob/5bf2fb622de40f238ff158673b08892e18c6972f/lib/utils/js_snippets/js_quick_items.dart#L494-L498)).
- That code watches `document.body` with a `MutationObserver`
  (`childList`, `subtree`) to catch rows as they are added, and has a
  "scroll fallback" that scrolls the list to make more rows load
  ([L385-L396](https://github.com/Manuito83/torn-pda/blob/5bf2fb622de40f238ff158673b08892e18c6972f/lib/utils/js_snippets/js_quick_items.dart#L385-L396),
  [L514-L519](https://github.com/Manuito83/torn-pda/blob/5bf2fb622de40f238ff158673b08892e18c6972f/lib/utils/js_snippets/js_quick_items.dart#L514-L519)).
  This points to rows that load lazily, on category change and on scroll.

How a script should find rows that load later, given section 1:

- The script runs once per page load. Changing category (hash) does not
  run it again in PDA or Tampermonkey. So it must not do its work only at
  start-up.
- Use one `MutationObserver` on a stable container (or `document.body`)
  to notice when rows or Torn's send dialog appear, and update the
  script's own button label. Optionally also listen for `hashchange`.
  This only reads the page the player is looking at, makes no requests
  and takes no action, so it fits the map's "no timers, act only on a Tap"
  rule and the Torn scripting rule.
- Do the real lookup (find the Sending item's row, check the dialog) at
  the moment of each Tap, with fresh `querySelector` calls. Do not cache
  row elements, because Torn may re-render them.
- Do not copy the PDA "scroll fallback". Scrolling the page to force rows
  to load is an automated action. If the Sending item's row is not in the
  DOM, the script halts and tells the player to scroll or open the right
  category.

### Left for ticket #2 (live, human-observed)

These cannot be learned from the sources above. The human must observe
them on the live page:

- The real row selector and attribute names (`li[data-item]`,
  `data-category`, item ID and quantity) on the 386px PDA layout.
- Whether a category change replaces the list, appends to it, or reuses
  the same elements.
- Whether rows load in batches on scroll, and what container they go into.
- Whether the URL hash changes on every category tap, and whether
  `hashchange` fires.
- The Send button and dialog structure (covered by the recorded Send flow).

## 4. This repo's `GMforPDA.user.js`

What it is: an old copy of Kwack's GMforPDA (header `@version 1.0`,
internal `ver = 0.2`), last changed in commit `bd26e51` (2025-05-17) to add
a `registerMenuCommand` that inserts an item into Torn's settings menu
([GMforPDA.user.js](../../GMforPDA.user.js)). It provides `getValue`,
`setValue`, `deleteValue`, `listValues` (on `localStorage`, raw strings),
`addStyle`, `setClipboard`, a basic `xmlhttpRequest` (GET and POST via
`PDA_httpGet` / `PDA_httpPost`), `notification` (as `confirm()`),
`openInTab`, `registerMenuCommand` and a stub `info`. It throws unless
`window.flutter_inappwebview` exists, so it is PDA-only.

What it does on current PDA (derived from reading the code; not tested on
a device):

- The built-in handler has already defined `window.GM` and every
  `GM_*` name as non-writable and non-configurable at document-start
  (section 2).
- The repo file runs later (it has no `@run-at`, so "end"). Its
  `window.GM = {...}` assignment is silently ignored, because PDA wraps
  scripts in a non-strict function. In strict mode it would throw.
- It then copies `Object.entries(GM)` to `window.GM_*`. `GM` is still
  PDA's built-in object, which has no `registerMenuCommand` or
  `openInTab`, so those two are never attached.
- Result: the file has no effect on current PDA. `torn_war_stuff_enhanced.js`,
  which calls `GM_registerMenuCommand`, cannot get it from this file.

PDA ships its own, newer `GMforPDA.user.js` (v2.3.0, `@run-at
document-start`)
([userscripts/GMforPDA.user.js](https://github.com/Manuito83/torn-pda/blob/5bf2fb622de40f238ff158673b08892e18c6972f/userscripts/GMforPDA.user.js)).
PDA's doc says loading it "overrides the built-in handler"
([gm-doc L11](https://github.com/Manuito83/torn-pda/blob/5bf2fb622de40f238ff158673b08892e18c6972f/docs/userscripts/gm-compatibility.md#L11)),
but both it and the built-in handler start with
`if ("GM" in window) return`, so whichever runs first wins. This
discrepancy is reported here, not resolved.

**For the new script:** it does not need any GMforPDA. Use plain DOM APIs
and `localStorage`; if it uses `GM_addStyle`, PDA's built-in handler
already provides it.

## Recommended header

```javascript
// ==UserScript==
// @name         Inventory Bulk Send
// @namespace    https://github.com/xentac/torn_scripts
// @version      0.1.0
// @match        https://www.torn.com/item.php*
// @grant        none
// @run-at       document-end
// ==/UserScript==
```

`@grant none` in Tampermonkey runs the script without the sandbox, in the
page context, which matches how PDA runs it. Use semantic versions; PDA
compares versions with semver rules
([gm-doc L104-L116](https://github.com/Manuito83/torn-pda/blob/5bf2fb622de40f238ff158673b08892e18c6972f/docs/userscripts/gm-compatibility.md#L104-L116)).
