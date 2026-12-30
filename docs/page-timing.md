# Page timing

`page_timing.user.js` records how long Torn takes to respond and sends the
numbers to VictoriaLogs on this computer (`127.0.0.1:9428`). It works in
Tampermonkey on Chrome and Firefox. It is not for Torn PDA or a phone, which
can't reach that address.

It makes no requests to Torn. It reads and sends only while the page has the
focus. From an address it keeps only Torn's own words: the file name, `sid`,
`step`, and the `tab` after the `#`. For the API it keeps only the section.
While the database is down, it keeps the last 2,000 records.

## Records

Every record has `app=torn-timing`, `browser`, `kind`, `page`, `label`,
`frame` (`top` or `iframe`), and `load_id`, which is the same for all records of
one page load. All times are in milliseconds.

- **`load`**: one page load. `server_ms` is the wait for the first byte.
  `origin_ms` is Torn's own part of that, if Cloudflare reports it. `ready_ms`,
  `load_ms`, and `main_paint_ms` count from the start of the load. `torntools`
  says whether TornTools was on the page.
- **`request`**: one request that the page made. `request` is its kind, with
  `server_ms` and `total_ms`. If `after_click` is true, `click_to_data_ms` is
  the time from the click to the full answer, and `input` says whether it was a
  `pointer` or a `key`. Typing counts as a key.
- **`click`**: one click or key press that took 16 ms or more. `total_ms` runs
  until the next paint, split into `delay_ms`, `work_ms`, and `paint_ms`.
- **`busy`**: the long frames since the last send. `blocking_ms` is how long
  clicks would have had to wait, and `longest_ms` the worst frame. Chrome also
  gives `page_script_ms`, `layout_ms`, and `other_ms`.

`other_ms` holds userscripts and extensions, small tasks, and garbage
collection. Chrome doesn't name userscripts, so the numbers can't show which
one is slow. To find out, set a label in the Tampermonkey menu, turn one
script off, and compare.

`page_script_ms` includes scripts from other companies on Torn's page.

A frame on the page, such as an attack window, is recorded only while the focus
is inside it.

A load with `background=true` started in a background tab. Leave those out,
because browsers slow such tabs down.

## Queries

Run them in Grafana's Explore view with the VictoriaLogs data source.

Compare labels:

```text
{app="torn-timing"} kind:=load background:=false
| stats by (label) count() loads, quantile(0.5, server_ms) server,
  quantile(0.5, ready_ms) ready, quantile(0.95, ready_ms) ready_p95
```

What the player waits for after a click, by request:

```text
{app="torn-timing"} kind:=request after_click:=true input:=pointer
| stats by (request) count() n, quantile(0.5, server_ms) server,
  quantile(0.5, click_to_data_ms) wait
| sort by (n desc)
```

The page's scripts against everything else, by page:

```text
{app="torn-timing"} kind:=busy
| stats by (page) sum(page_script_ms) page_scripts, sum(other_ms) other,
  max(longest_ms) longest
| sort by (other desc)
```

To compare with the machine, add `_time:1m` to `stats by`, and line the
minutes up with the CPU, swap, and ping metrics in VictoriaMetrics.
