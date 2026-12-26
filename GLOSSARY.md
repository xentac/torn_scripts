# Torn Scripts

Userscripts that run on torn.com pages, mostly in Torn PDA, and also in Tampermonkey.

## Inventory sending

**Send**:
Torn's inventory action that gives one item from the player's inventory to another player, with an optional message.
_Avoid_: Gift, trade, transfer

**Recipient**:
A player who will get an item from a Send, identified by player ID.
_Avoid_: Target, user, receiver

**Recipient list**:
The ordered list of Recipients that the script rotates through, with one Send per entry. The same Recipient can appear more than once. At the end of the list, the script starts again from the top.
_Avoid_: Queue, roster

**Sending item**:
The one item type that the script is currently giving out. The player changes it by hand, for example after they run out.
_Avoid_: Selected item, current item

**Message**:
The optional text that goes with every Send. One Message is shared by all Recipients.
_Avoid_: Note, comment

**Refusal**:
Torn's answer that a Send cannot happen. Nothing is sent.
_Avoid_: Failure, error, rejection

**Lost Send**:
A Send that Torn reports as sent, but that Torn later undoes, so the item comes back to the player.
_Avoid_: Rollback, failure, dropped

**Send period**:
The shortest time that the script allows between two Yes clicks that it does. The player sets it.
_Avoid_: Delay, cooldown, throttle, gap

**Tap**:
One press of the script's button, or of the Tap key, by the player. Each Tap does exactly one interaction with Torn's page: one click, or filling one field.
_Avoid_: Click (for the script's button), step

**Tap key**:
The keyboard key that does the same as the script's button: the backtick key, left of 1. It only types while a field has focus. Holding it down is one Tap.
_Avoid_: Hotkey, shortcut
