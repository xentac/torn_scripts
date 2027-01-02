Shows faction tags as plain text instead of images, so that pages with animated
tags run faster. You can still see who is in which faction.

## What it does

- Replaces the faction tag images next to player names with the tag's text, on
  every Torn page.
- Hides the tag images on the Faction Warfare page and in the Hall of Fame's
  faction lists, where Torn doesn't give the tag's text. The faction's name is
  right beside each one.
- Keeps the links to the factions.
- Leaves honor bars and all other images alone.

There is nothing to set up. Install it and reload Torn. To get the images back,
turn the script off and reload.

## Is it safe to use?

- It makes no requests, to Torn or anywhere else. The text comes from
  Torn's own page.
- It needs no API key, and it collects and saves nothing.
- It does not click or fill in anything.

## Does it make Torn faster?

Yes, on pages with animated tags. On a test page with 100 tags, 20 of them
animated, loading, scrolling, resizing, and redrawing the list all took less
CPU with the script, in Chromium and Firefox. While the page was still, it used
almost none. Pages without tags run about the same as before.

## Good to know

- All faction tag images become text, because the script can't tell which ones
  are animated.
- Version 1 was called Freeze Faction Tags and showed a still picture of each
  tag. That made some things slower, so version 2 shows text instead.

## Something looks wrong?

Leave feedback here with the page you were on, your browser, and the faction
whose tag looks wrong. The code is on
[GitHub](https://github.com/xentac/torn_scripts).
