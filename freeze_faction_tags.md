Stops animated faction tags from moving. Each tag shows its first frame
instead, so you can still see who is in which faction.

## What it does

- Freezes the small faction tags next to player names, on every Torn page.
- Keeps the links and the faction names that show when you hover.
- Leaves honor bars and all other images alone.

There is nothing to set up. Install it and reload Torn. To get the animations
back, turn the script off and reload.

## Is it safe to use?

- It makes no requests, to Torn or anywhere else. It uses the tag images that
  your browser has already loaded.
- It needs no API key, and it collects and saves nothing.
- It does not click or fill in anything.

## Does it slow Torn down?

On a test page with 100 animated tags, desktop Chromium used far less CPU while
the page was still: 10 ms instead of 620 ms over 4 seconds. Scrolling took
slightly more work, and loading the page or resizing the window took noticeably
more.

## Good to know

- A tag can move for a moment while it loads.
- If a faction's animation starts with an empty or half-drawn picture, that is
  what you will see.
- The script freezes all faction tags, because it can't tell which ones are
  animated. Still tags should look the same as before.

## Something looks wrong?

Leave feedback here with the page you were on, your browser, and the faction
whose tag looks wrong. The code is on
[GitHub](https://github.com/xentac/torn_scripts).
