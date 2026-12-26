"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { page } = require("./harness");

const FLOWERS = 263;

test("the script stays hidden until the player opens a Send form by hand", async () => {
  const p = page({ recipients: [1111, 2222] });
  assert.equal(p.label(), null);
  await p.torn.openForm(FLOWERS);
  assert.equal(p.label(), "Fill ID [1111]");
});

test("a Tap fills the User ID with the next Recipient", async () => {
  const p = page({ recipients: [1111, 2222] });
  await p.torn.openForm(FLOWERS);
  const done = await p.tap();
  assert.equal(done.fill, p.within(FLOWERS, "input[name=userID]"));
  assert.equal(done.value, "1111");
});

test("with an empty Message, the Tap after Fill ID clicks SEND", async () => {
  const p = page({ recipients: [1111, 2222] });
  await p.torn.openForm(FLOWERS);
  await p.tap();
  assert.equal(p.label(), "SEND to [1111]");
  const done = await p.tap();
  assert.equal(done.click, p.within(FLOWERS, "input.torn-btn[type=submit]"));
});

// Taps through one Send up to the confirm form (empty Message).
async function toConfirm(p, id = 1111, item = FLOWERS) {
  if (!p.within(item, "form")) await p.tap(); // Open
  if (!p.within(item, "form")) await p.torn.openForm(item);
  await p.tap(); // Fill ID
  await p.tap(); // SEND
  await p.torn.confirm(item, { userID: String(id) });
}

test("after a click, the button waits for Torn's page to change", async () => {
  const p = page({ recipients: [1111, 2222] });
  await p.torn.openForm(FLOWERS);
  await p.tap();
  await p.tap(); // SEND
  assert.equal(p.label(), "Waiting…");
  assert.equal(p.ui.button().disabled, true);
  await p.torn.confirm(FLOWERS, { userID: "1111" });
  assert.equal(p.ui.button().disabled, false);
  assert.equal(p.label(), "Confirm: Bunch of Flowers to Alice [1111]");
});

test("Confirm clicks Torn's Yes link and not Close", async () => {
  const p = page({ recipients: [1111, 2222] });
  await p.torn.openForm(FLOWERS);
  await toConfirm(p);
  const done = await p.tap();
  assert.equal(done.click, p.within(FLOWERS, "a.next-act"));
});

// One whole Send with an empty Message, from the current page state.
async function sendOne(p, id, item = FLOWERS) {
  await toConfirm(p, id, item);
  await p.tap(); // Yes
  await p.torn.success(item);
}

test("after a success, the next Tap opens the next Send for the next Recipient", async () => {
  const p = page({ recipients: [1111, 2222] });
  await p.torn.openForm(FLOWERS);
  await sendOne(p, 1111);
  assert.equal(p.label(), "Open Send: Bunch of Flowers");
  const done = await p.tap();
  assert.equal(done.click, p.within(FLOWERS, "button.option-send"));
  await p.torn.openForm(FLOWERS);
  assert.equal(p.label(), "Fill ID [2222]");
});

test("the rotation goes back to the top after the last Recipient", async () => {
  const p = page({ recipients: [1111, 2222] });
  await p.torn.openForm(FLOWERS);
  await sendOne(p, 1111);
  await sendOne(p, 2222);
  await p.tap();
  await p.torn.openForm(FLOWERS);
  assert.equal(p.label(), "Fill ID [1111]");
});

test("a full Send with an empty Message takes 4 Taps", async () => {
  const p = page({ recipients: [1111] });
  await p.torn.openForm(FLOWERS);
  await sendOne(p, 1111);
  const taps = [];
  taps.push(await p.tap()); // Open
  await p.torn.openForm(FLOWERS);
  taps.push(await p.tap()); // Fill ID
  taps.push(await p.tap()); // SEND
  await p.torn.confirm(FLOWERS, { userID: "1111" });
  taps.push(await p.tap()); // Yes
  assert.deepEqual(
    taps.map((t) => (t.click ? t.click.classList[0] || t.click.value : t.fill.name)),
    ["option-send", "userID", "torn-btn", "next-act"],
  );
});

test("a full Send with a Message takes 6 Taps", async () => {
  const p = page({ recipients: [1111], message: "Happy holidays!" });
  await p.torn.openForm(FLOWERS);
  const steps = [];
  steps.push([p.label(), await p.tap()]);
  steps.push([p.label(), await p.tap()]);
  await p.torn.showMessage(FLOWERS);
  steps.push([p.label(), await p.tap()]);
  steps.push([p.label(), await p.tap()]);
  await p.torn.confirm(FLOWERS, { userID: "1111", tag: "Happy holidays!" });
  steps.push([p.label(), await p.tap()]);
  await p.torn.success(FLOWERS, { tag: "Happy holidays!" });
  steps.push([p.label(), await p.tap()]);
  const describe = ([label, t]) => [
    label,
    t.click ? t.click.classList[0] || t.click.value : `${t.fill.name}=${t.value}`,
  ];
  assert.deepEqual(steps.map(describe), [
    ["Fill ID [1111]", "userID=1111"],
    ["Add message", "action-message"],
    ["Fill Message", "tag=Happy holidays!"],
    ["SEND to [1111]", "torn-btn"],
    ["Confirm: Bunch of Flowers to Alice [1111]", "next-act"],
    ["Open Send: Bunch of Flowers", "option-send"],
  ]);
});

// The form is ready for SEND, then `tamper` breaks one thing. The Tap must
// halt with no interaction, and the next Tap must still do nothing.
async function assertHaltsBeforeSend(tamper, reason, { message = "" } = {}) {
  const p = page({ recipients: [1111], message });
  await p.torn.openForm(FLOWERS);
  await p.tap(); // Fill ID
  if (message) {
    await p.tap();
    await p.torn.showMessage(FLOWERS);
    await p.tap();
  }
  assert.equal(p.label(), "SEND to [1111]");
  await tamper(p);
  assert.equal(await p.tap(), null);
  assert.match(p.label(), new RegExp("^Halted: .*" + reason, "i"));
  assert.equal(await p.tap(), null);
  assert.match(p.label(), /^Halted: /);
}

const sendForm = (p, sel) => p.within(FLOWERS, `form:not([data-confirm]) ${sel}`);

test("halts before SEND when the hidden itemID is another item", async () => {
  await assertHaltsBeforeSend((p) => (sendForm(p, "input[name=itemID]").value = "260"), "item");
});

test("halts before SEND when the heading names another item", async () => {
  await assertHaltsBeforeSend(
    (p) => (p.within(FLOWERS, "#wai-action-desc .bold").textContent = "Dahlia"),
    "item",
  );
});

test("halts before SEND when the amount is not 1", async () => {
  await assertHaltsBeforeSend((p) => (sendForm(p, "input.amount.input-money").value = "2"), "amount");
  await assertHaltsBeforeSend((p) => (sendForm(p, "input[name=amount]").value = "5"), "amount");
});

test("halts before SEND when data-max is below 1", async () => {
  await assertHaltsBeforeSend(
    (p) => sendForm(p, "input.amount.input-money").setAttribute("data-max", "0"),
    "amount",
  );
});

test("halts before SEND when the User ID changed", async () => {
  await assertHaltsBeforeSend((p) => (sendForm(p, "input[name=userID]").value = "1112"), "User ID");
});

test("halts before SEND when Torn changed the Message after the fill", async () => {
  await assertHaltsBeforeSend(
    (p) => (sendForm(p, "input[name=tag]").value = "Happy holi"),
    "Message",
    { message: "Happy holidays!" },
  );
});

test("halts before SEND when the Message field has text but the Message is empty", async () => {
  await assertHaltsBeforeSend((p) => (sendForm(p, "input[name=tag]").value = "hi"), "Message");
});

test("halts and never overwrites text the player typed in User ID", async () => {
  const p = page({ recipients: [1111] });
  await p.torn.openForm(FLOWERS);
  p.within(FLOWERS, "input[name=userID]").value = "99";
  assert.equal(await p.tap(), null);
  assert.match(p.label(), /^Halted: .*User ID/);
  assert.equal(await p.tap(), null);
  assert.equal(p.within(FLOWERS, "input[name=userID]").value, "99");
});

test("halts and never overwrites text the player typed in the Message field", async () => {
  const p = page({ recipients: [1111], message: "Happy holidays!" });
  await p.torn.openForm(FLOWERS);
  await p.tap();
  await p.tap();
  await p.torn.showMessage(FLOWERS);
  p.within(FLOWERS, "input[name=tag]").value = "my own words";
  assert.equal(await p.tap(), null);
  assert.match(p.label(), /^Halted: .*Message/);
  assert.equal(p.within(FLOWERS, "input[name=tag]").value, "my own words");
});

async function assertHaltsBeforeYes(confirmOpts, reason, { message = "" } = {}) {
  const p = page({ recipients: [1111], message });
  await p.torn.openForm(FLOWERS);
  await p.tap(); // Fill ID
  if (message) {
    await p.tap();
    await p.torn.showMessage(FLOWERS);
    await p.tap();
  }
  await p.tap(); // SEND
  await p.torn.confirm(FLOWERS, { userID: "1111", tag: message, ...confirmOpts });
  assert.match(p.label(), new RegExp("^Halted: .*" + reason, "i"));
  assert.equal(await p.tap(), null);
  assert.match(p.label(), /^Halted: /);
}

test("halts before Yes when the confirm form names another Recipient ID", async () => {
  await assertHaltsBeforeYes({ userID: "2222" }, "User ID");
});

test("halts before Yes when the confirm amount is not 1", async () => {
  await assertHaltsBeforeYes({ amount: "2" }, "amount");
});

test("halts before Yes when the confirm Message differs", async () => {
  await assertHaltsBeforeYes({ tag: "Happy holi" }, "Message", { message: "Happy holidays!" });
  await assertHaltsBeforeYes({ tag: "surprise" }, "Message");
});

test("halts before Yes when the confirm text names another item", async () => {
  await assertHaltsBeforeYes({ item: "Dahlia" }, "item");
});

test("halts before Yes when the confirm form has no XID", async () => {
  await assertHaltsBeforeYes({ xid: null }, "XID");
});

test("halts before Yes when the Yes link does not say Yes", async () => {
  const p = page({ recipients: [1111] });
  await p.torn.openForm(FLOWERS);
  await p.tap();
  await p.tap();
  await p.torn.confirm(FLOWERS, { userID: "1111" });
  p.within(FLOWERS, "a.next-act").textContent = "Close";
  assert.equal(await p.tap(), null);
  assert.match(p.label(), /^Halted: .*Yes/);
});

test("halts when the Sending item matches more than one row", async () => {
  const p = page({ recipients: [1111] });
  await p.torn.openForm(FLOWERS);
  const copy = p.torn.row(FLOWERS).cloneNode(true);
  copy.querySelector("div.action-wrap.send-act").remove();
  p.q("ul.items-cont").append(copy);
  await p.flush();
  assert.match(p.label(), /^Halted: .*row/);
  assert.equal(await p.tap(), null);
});

test("halts when an element it needs is missing", async () => {
  const p = page({ recipients: [1111] });
  await p.torn.openForm(FLOWERS);
  p.within(FLOWERS, "input[name=userID]").remove();
  assert.equal(await p.tap(), null);
  assert.match(p.label(), /^Halted: .*User ID/);
});

test("halts when an element it needs matches more than once", async () => {
  const p = page({ recipients: [1111] });
  await p.torn.openForm(FLOWERS);
  await p.tap();
  const send = p.within(FLOWERS, "input.torn-btn[type=submit]");
  send.after(send.cloneNode());
  await p.flush();
  assert.equal(await p.tap(), null);
  assert.match(p.label(), /^Halted: .*SEND/);
});

test("halts at Open when the row's Send button does not name the item", async () => {
  const p = page({ recipients: [1111, 2222] });
  await p.torn.openForm(FLOWERS);
  await sendOne(p, 1111);
  p.within(FLOWERS, "button.option-send").setAttribute("aria-label", "Send Dahlia");
  await p.flush();
  assert.equal(await p.tap(), null);
  assert.match(p.label(), /^Halted: .*Send button/);
});

test("a Refusal after SEND drops the Recipient, then Close, then the next Send", async () => {
  const p = page({ recipients: [1111, 2222, 1111, 3333] });
  await p.torn.openForm(FLOWERS);
  await p.tap(); // Fill ID
  await p.tap(); // SEND
  await p.torn.refuse(FLOWERS, "There is no user with that ID");
  assert.equal(p.label(), "Dropped [1111]. Close");
  assert.deepEqual(p.savedRecipients(), [2222, 3333]);
  // Torn's reason stays visible under the button.
  assert.match(p.within(FLOWERS, "div.action-wrap.send-act").textContent, /There is no user with that ID/);
  const done = await p.tap();
  assert.equal(done.click, p.within(FLOWERS, "a.close-act"));
  await p.torn.hideBox(FLOWERS);
  assert.equal(p.label(), "Open Send: Bunch of Flowers");
  await p.tap();
  await p.torn.openForm(FLOWERS);
  assert.equal(p.label(), "Fill ID [2222]");
});

test("a Refusal after Yes is handled the same way", async () => {
  const p = page({ recipients: [1111, 2222, 3333] });
  await p.torn.openForm(FLOWERS);
  await sendOne(p, 1111);
  await toConfirm(p, 2222);
  await p.tap(); // Yes
  await p.torn.refuse(FLOWERS, "You cannot send items to yourself!");
  assert.equal(p.label(), "Dropped [2222]. Close");
  assert.deepEqual(p.savedRecipients(), [1111, 3333]);
  await p.tap();
  await p.torn.hideBox(FLOWERS);
  await p.tap();
  await p.torn.openForm(FLOWERS);
  assert.equal(p.label(), "Fill ID [3333]");
});

test("an unrelated page change after a result does not count it twice", async () => {
  const p = page({ recipients: [1111, 2222, 3333] });
  await p.torn.openForm(FLOWERS);
  await toConfirm(p, 1111);
  await p.tap();
  await p.torn.success(FLOWERS);
  await p.torn.noise();
  await p.torn.noise();
  await p.tap();
  await p.torn.openForm(FLOWERS);
  assert.equal(p.label(), "Fill ID [2222]");
});

// Refuse the Send to `id` at SEND, then Close the error box.
async function refuseAndClose(p, id, text) {
  if (!p.within(FLOWERS, "form")) {
    await p.tap();
    await p.torn.openForm(FLOWERS);
  }
  await p.tap();
  await p.tap();
  await p.torn.refuse(FLOWERS, text);
  return id;
}

test("a second Refusal in a row halts with Torn's text and drops nothing", async () => {
  const p = page({ recipients: [1111, 2222, 3333] });
  await p.torn.openForm(FLOWERS);
  await refuseAndClose(p, 1111, "There is no user with that ID");
  await p.tap(); // Close
  await p.torn.hideBox(FLOWERS);
  await refuseAndClose(p, 2222, "You cannot send items while traveling");
  assert.equal(p.label(), "Halted: You cannot send items while traveling");
  assert.deepEqual(p.savedRecipients(), [2222, 3333]);
  // The Tap that clears the halt does nothing on Torn.
  assert.equal(await p.tap(), null);
  assert.equal(p.label(), "Close");
  await p.tap();
  await p.torn.hideBox(FLOWERS);
  await p.tap();
  await p.torn.openForm(FLOWERS);
  assert.equal(p.label(), "Fill ID [2222]");
});

test("a success resets the Refusal guard", async () => {
  const p = page({ recipients: [1111, 2222, 3333, 4444] });
  await p.torn.openForm(FLOWERS);
  await refuseAndClose(p, 1111, "There is no user with that ID");
  await p.tap(); // Close
  await p.torn.hideBox(FLOWERS);
  await p.tap(); // Open
  await p.torn.openForm(FLOWERS);
  await sendOne(p, 2222);
  await refuseAndClose(p, 3333, "There is no user with that ID");
  assert.equal(p.label(), "Dropped [3333]. Close");
  assert.deepEqual(p.savedRecipients(), [2222, 4444]);
});

const DAHLIA = 260;

test("after the last item, Close removes the row, the script hides, and a new item goes on with the next Recipient", async () => {
  const p = page({ recipients: [1111, 2222, 3333] });
  await p.torn.openForm(FLOWERS);
  await toConfirm(p, 1111);
  await p.tap(); // Yes
  await p.torn.success(FLOWERS, { last: true });
  assert.equal(p.label(), "Close");
  const done = await p.tap();
  assert.equal(done.click, p.within(FLOWERS, "a.close-act.remove-act"));
  await p.torn.removeRow(FLOWERS);
  assert.equal(p.label(), null);
  await p.torn.openForm(DAHLIA);
  assert.equal(p.label(), "Fill ID [2222]");
  await p.tap();
  await p.tap();
  await p.torn.confirm(DAHLIA, { userID: "2222" });
  assert.equal(p.label(), "Confirm: Dahlia to Alice [2222]");
});

test("Stop hides the script until that Send box closes and the player opens Send again", async () => {
  const p = page({ recipients: [1111, 2222, 3333] });
  await p.torn.openForm(FLOWERS);
  await sendOne(p, 1111);
  await p.tap(); // Open
  await p.torn.openForm(FLOWERS);
  await p.clickLink("Stop");
  assert.equal(p.label(), null);
  await p.torn.noise();
  assert.equal(p.label(), null);
  await p.torn.closeBox(FLOWERS);
  assert.equal(p.label(), null);
  await p.torn.openForm(DAHLIA);
  assert.equal(p.label(), "Fill ID [2222]");
});

test("Stop in the middle of a Send goes on with the same unsent Recipient", async () => {
  const p = page({ recipients: [1111, 2222] });
  await p.torn.openForm(FLOWERS);
  await p.tap(); // Fill ID 1111
  await p.clickLink("Stop");
  await p.torn.closeBox(FLOWERS);
  await p.torn.openForm(FLOWERS);
  assert.equal(p.label(), "Fill ID [1111]");
});

test("with two Send boxes open and no bulk send, the script halts and picks nothing", async () => {
  const p = page({ recipients: [1111] });
  // Both open before the script sees either one.
  await Promise.all([p.torn.openForm(FLOWERS), p.torn.openForm(DAHLIA)]);
  assert.equal(p.label(), null);
  assert.deepEqual(p.notices(), [
    "Halted: more than one Send box is open",
    "Halted: more than one Send box is open",
  ]);
  await p.torn.closeBox(DAHLIA);
  assert.equal(p.label(), "Fill ID [1111]");
});

test("a Send box on another row halts the run and shows only a notice there", async () => {
  const p = page({ recipients: [1111] });
  await p.torn.openForm(FLOWERS);
  assert.equal(p.label(), "Fill ID [1111]");
  await p.torn.openForm(DAHLIA);
  assert.match(p.label(), /^Halted: .*more than one Send box/i);
  assert.equal(await p.tap(), null);
  assert.deepEqual(p.notices(), ["Bulk send is on for Bunch of Flowers. Tap Stop to change items."]);
  assert.equal(p.within(DAHLIA, "[data-bsx=tap]"), null);
  await p.torn.closeBox(DAHLIA);
  assert.equal(p.label(), "Fill ID [1111]");
  assert.deepEqual(p.notices(), []);
});

function panel(p) {
  const el = p.ui.panel();
  if (!el || el.hidden) return null;
  const button = (text) => [...el.querySelectorAll("button")].find((b) => b.textContent === text);
  return {
    recipients: el.querySelector("textarea"),
    message: el.querySelector("input"),
    text: el.textContent,
    async save() {
      button("Save").click();
      await p.flush();
    },
    async cancel() {
      button("Cancel").click();
      await p.flush();
    },
  };
}

test("with an empty Recipient list, the button reads Add Recipients and a Tap opens the panel", async () => {
  const p = page();
  await p.torn.openForm(FLOWERS);
  assert.equal(p.label(), "Add Recipients");
  assert.equal(panel(p), null);
  assert.equal(await p.tap(), null);
  assert.ok(panel(p));
});

test("Save reads bare IDs, profile links and Name [ID], keeps duplicates, and ignores blank lines", async () => {
  const p = page();
  await p.torn.openForm(FLOWERS);
  await p.tap();
  const f = panel(p);
  f.recipients.value = [
    "1111",
    "",
    "https://www.torn.com/profiles.php?XID=2222",
    "  Alice [3333]  ",
    "   ",
    "1111",
  ].join("\n");
  f.message.value = "Happy holidays!";
  await f.save();
  assert.deepEqual(p.savedRecipients(), [1111, 2222, 3333, 1111]);
  assert.equal(p.savedMessage(), "Happy holidays!");
  assert.equal(panel(p), null);
  assert.equal(p.label(), "Fill ID [1111]");
});

test("Save refuses a list with a bad line, lists the line numbers, and keeps the old list", async () => {
  const p = page({ recipients: [1111] });
  await p.torn.openForm(FLOWERS);
  await p.clickLink("List");
  const f = panel(p);
  assert.match(f.text, /1 Recipients?/);
  f.recipients.value = "2222\nBob\n\nprofiles.php?XID=\n3333";
  await f.save();
  assert.deepEqual(p.savedRecipients(), [1111]);
  assert.ok(panel(p));
  assert.match(panel(p).text, /bad lines: 2, 4/i);
});

test("Save starts the rotation again at the top of the new list", async () => {
  const p = page({ recipients: [1111, 2222, 3333] });
  await p.torn.openForm(FLOWERS);
  await sendOne(p, 1111);
  await p.clickLink("List");
  const f = panel(p);
  f.recipients.value = "4444\n5555";
  await f.save();
  await p.tap();
  await p.torn.openForm(FLOWERS);
  assert.equal(p.label(), "Fill ID [4444]");
});

test("Cancel closes the panel and keeps the saved list", async () => {
  const p = page({ recipients: [1111], message: "hi" });
  await p.torn.openForm(FLOWERS);
  await p.clickLink("List");
  panel(p).recipients.value = "9999";
  await panel(p).cancel();
  assert.equal(panel(p), null);
  assert.deepEqual(p.savedRecipients(), [1111]);
  assert.equal(p.savedMessage(), "hi");
});

test("the List link is hidden from Fill ID until Yes succeeds", async () => {
  const p = page({ recipients: [1111, 2222] });
  await p.torn.openForm(FLOWERS);
  assert.ok(p.ui.link("List"));
  await p.tap(); // Fill ID
  assert.equal(p.ui.link("List"), undefined);
  await p.tap(); // SEND
  await p.torn.confirm(FLOWERS, { userID: "1111" });
  assert.equal(p.ui.link("List"), undefined);
  await p.tap(); // Yes
  await p.torn.success(FLOWERS);
  assert.ok(p.ui.link("List"));
  assert.ok(p.ui.link("Stop"));
});

test("after drops empty the list, the button reads No Recipients left. Edit list", async () => {
  const p = page({ recipients: [1111] });
  await p.torn.openForm(FLOWERS);
  await p.tap();
  await p.tap();
  await p.torn.refuse(FLOWERS);
  assert.equal(p.label(), "Dropped [1111]. Close");
  assert.deepEqual(p.savedRecipients(), []);
  await p.tap();
  await p.torn.hideBox(FLOWERS);
  assert.equal(p.label(), "No Recipients left. Edit list");
  assert.equal(await p.tap(), null);
  assert.ok(panel(p));
});

test("a reload keeps the list and the Message and starts the rotation at the top", async () => {
  const p = page({ recipients: [1111, 2222], message: "hi" });
  await p.torn.openForm(FLOWERS);
  await p.tap();
  await p.tap();
  await p.torn.showMessage(FLOWERS);
  await p.tap();
  await p.tap();
  await p.torn.confirm(FLOWERS, { userID: "1111", tag: "hi" });
  await p.tap();
  await p.torn.success(FLOWERS, { tag: "hi" });
  const again = page({ storage: p.storageDump() });
  await again.torn.openForm(FLOWERS);
  assert.equal(again.label(), "Fill ID [1111]");
  await again.tap();
  assert.equal(again.label(), "Add message");
});

test("a Tap on the script's button does not reach Torn's row", async () => {
  const p = page({ recipients: [1111] });
  await p.torn.openForm(FLOWERS);
  let seen = 0;
  p.torn.row(FLOWERS).addEventListener("click", () => seen++);
  p.torn.row(FLOWERS).addEventListener("mousedown", () => seen++);
  p.ui.button().dispatchEvent(new p.window.MouseEvent("mousedown", { bubbles: true }));
  await p.tap();
  assert.equal(seen, 0);
});

test("a page change outside the item row does not end the wait", async () => {
  const p = page({ recipients: [1111] });
  await p.torn.openForm(FLOWERS);
  await p.tap(); // Fill ID
  await p.tap(); // SEND
  await p.torn.noise();
  assert.equal(p.label(), "Waiting…");
  assert.equal(await p.tap(), null);
  await p.torn.confirm(FLOWERS, { userID: "1111" });
  assert.equal(p.label(), "Confirm: Bunch of Flowers to Alice [1111]");
});

test("an open List panel closes when a Send starts", async () => {
  const p = page({ recipients: [1111] });
  await p.torn.openForm(FLOWERS);
  await p.clickLink("List");
  assert.ok(panel(p));
  await p.tap(); // Fill ID
  assert.equal(panel(p), null);
});

test("when Torn shows the Message field inside the click, the next step is ready at once", async () => {
  const p = page({ recipients: [1111], message: "hi", instant: true });
  await p.torn.openForm(FLOWERS);
  await p.tap(); // Fill ID
  await p.tap(); // Add message
  assert.equal(p.label(), "Fill Message");
});

test("when Torn hides the error box inside the click, the next step is ready at once", async () => {
  const p = page({ recipients: [1111, 2222], instant: true });
  await p.torn.openForm(FLOWERS);
  await p.tap();
  await p.tap();
  await p.torn.refuse(FLOWERS);
  await p.tap(); // Close
  assert.equal(p.label(), "Open Send: Bunch of Flowers");
});

test("when Torn removes the last-item row inside the click, a new item can start", async () => {
  const p = page({ recipients: [1111, 2222], instant: true });
  await p.torn.openForm(FLOWERS);
  await toConfirm(p, 1111);
  await p.tap();
  await p.torn.success(FLOWERS, { last: true });
  await p.tap(); // Close removes the row
  assert.equal(p.label(), null);
  await p.torn.openForm(DAHLIA);
  assert.equal(p.label(), "Fill ID [2222]");
});

test("a change in the item row that is not Torn's answer does not end the wait", async () => {
  const p = page({ recipients: [1111] });
  await p.torn.openForm(FLOWERS);
  await toConfirm(p, 1111);
  await p.tap(); // Yes
  p.torn.row(FLOWERS).classList.add("some-other-script");
  await p.flush();
  assert.equal(p.label(), "Waiting…");
  assert.equal(await p.tap(), null);
});

test("if the player closes the last item by hand, a Send box on another item starts a new run", async () => {
  const p = page({ recipients: [1111, 2222] });
  await p.torn.openForm(FLOWERS);
  await toConfirm(p, 1111);
  await p.tap();
  await p.torn.success(FLOWERS, { last: true });
  await p.torn.removeRow(FLOWERS); // the player's own click on Close
  await p.torn.openForm(DAHLIA);
  assert.equal(p.label(), "Fill ID [2222]");
});

test("a Send that the player finishes by hand still advances the rotation", async () => {
  const p = page({ recipients: [1111, 2222] });
  await p.torn.openForm(FLOWERS);
  await p.tap(); // Fill ID
  // The player clicks SEND and Yes by hand.
  await p.torn.confirm(FLOWERS, { userID: "1111" });
  await p.torn.success(FLOWERS);
  await p.tap(); // Open
  await p.torn.openForm(FLOWERS);
  assert.equal(p.label(), "Fill ID [2222]");
});

// Torn keeps the same item row in more than one list; only the open
// category list is shown.
function addHiddenList(p) {
  const ul = p.doc.createElement("ul");
  ul.className = "items-cont";
  ul.id = "all-items";
  ul.style.display = "none";
  for (const li of p.doc.querySelectorAll("#flowers-items > li")) ul.append(li.cloneNode(true));
  p.q(".content-wrapper").prepend(ul);
}

test("a copy of the item row in a hidden list does not count", async () => {
  const p = page({ recipients: [1111, 2222] });
  addHiddenList(p);
  await p.torn.openForm(FLOWERS);
  assert.equal(p.label(), "Fill ID [1111]");
  assert.equal(p.ui.holder().closest("ul").id, "flowers-items");
  await sendOne(p, 1111);
  assert.equal(p.label(), "Open Send: Bunch of Flowers");
  const done = await p.tap();
  assert.equal(done.click, p.within(FLOWERS, "button.option-send"));
});

test("collapsing the row stops the bulk send and hides everything", async () => {
  const p = page({ recipients: [1111, 2222] });
  await p.torn.openForm(FLOWERS);
  await sendOne(p, 1111);
  await p.clickLink("List");
  p.within(FLOWERS, "div.cont-wrap").style.display = "none";
  await p.flush();
  assert.equal(p.label(), null);
  assert.equal(p.ui.holder(), null);
  assert.deepEqual(p.notices(), []);
  // Expanding the row again and opening Send goes on with the next Recipient.
  p.within(FLOWERS, "div.cont-wrap").style.display = "";
  await p.torn.openForm(FLOWERS);
  assert.equal(p.label(), "Fill ID [2222]");
  assert.equal(panel(p), null);
});

// ---------- Send period

const CONFIRM_1111 = "Confirm: Bunch of Flowers to Alice [1111]";
const CONFIRM_2222 = "Confirm: Bunch of Flowers to Alice [2222]";

test("the default Send period is 5 seconds, counts down, and Taps do nothing until it ends", async () => {
  const p = page({ recipients: [1111, 2222], period: null, clock: true });
  await p.torn.openForm(FLOWERS);
  await sendOne(p, 1111);
  await toConfirm(p, 2222);
  assert.equal(p.label(), "Wait 5s: Confirm");
  assert.equal(p.ui.button().disabled, true);
  assert.equal(await p.tap(), null);
  await p.advance(1000);
  assert.equal(p.label(), "Wait 4s: Confirm");
  assert.equal(await p.tap(), null);
  await p.advance(3999);
  assert.equal(p.label(), "Wait 1s: Confirm");
  await p.advance(1);
  assert.equal(p.label(), CONFIRM_2222);
  assert.equal(p.ui.button().disabled, false);
  const done = await p.tap();
  assert.equal(done.click, p.within(FLOWERS, "a.next-act"));
});

test("the steps before Yes go on during the Send period", async () => {
  const p = page({ recipients: [1111, 2222], period: "5", clock: true });
  await p.torn.openForm(FLOWERS);
  await sendOne(p, 1111);
  assert.equal(p.label(), "Open Send: Bunch of Flowers");
  assert.ok((await p.tap()).click); // Open
  await p.torn.openForm(FLOWERS);
  assert.equal((await p.tap()).value, "2222"); // Fill ID
  assert.ok((await p.tap()).click); // SEND
  await p.torn.confirm(FLOWERS, { userID: "2222" });
  assert.equal(p.label(), "Wait 5s: Confirm");
});

test("the countdown rounds up to whole seconds", async () => {
  const p = page({ recipients: [1111, 2222], period: "2.5", clock: true });
  await p.torn.openForm(FLOWERS);
  await sendOne(p, 1111);
  await toConfirm(p, 2222);
  assert.equal(p.label(), "Wait 3s: Confirm");
  await p.advance(500);
  assert.equal(p.label(), "Wait 2s: Confirm");
  await p.advance(1999);
  assert.equal(p.label(), "Wait 1s: Confirm");
  await p.advance(1);
  assert.equal(p.label(), CONFIRM_2222);
});

test("the countdown updates without any change on Torn's page", async () => {
  const p = page({ recipients: [1111, 2222], period: "0.05" });
  await p.torn.openForm(FLOWERS);
  await sendOne(p, 1111);
  await toConfirm(p, 2222);
  assert.equal(p.label(), "Wait 1s: Confirm");
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(p.label(), CONFIRM_2222);
});

test("a Send period of 0 does not wait", async () => {
  const p = page({ recipients: [1111, 2222], period: "0", clock: true });
  await p.torn.openForm(FLOWERS);
  await sendOne(p, 1111);
  await toConfirm(p, 2222);
  assert.equal(p.label(), CONFIRM_2222);
});

test("the Send period starts at the Yes click, so the time Torn takes to answer counts", async () => {
  const p = page({ recipients: [1111, 2222], period: "5", clock: true });
  await p.torn.openForm(FLOWERS);
  await toConfirm(p, 1111);
  await p.tap(); // Yes
  await p.advance(3000);
  await p.torn.success(FLOWERS);
  await toConfirm(p, 2222);
  assert.equal(p.label(), "Wait 2s: Confirm");
});

test("a Yes that gets a Refusal also starts the Send period", async () => {
  const p = page({ recipients: [1111, 2222], period: "5", clock: true });
  await p.torn.openForm(FLOWERS);
  await toConfirm(p, 1111);
  await p.tap(); // Yes
  await p.torn.refuse(FLOWERS);
  await p.tap(); // Close
  await p.torn.hideBox(FLOWERS);
  await toConfirm(p, 2222);
  assert.equal(p.label(), "Wait 5s: Confirm");
});

test("a Yes that the player clicks by hand does not start the Send period", async () => {
  const p = page({ recipients: [1111, 2222], period: "5", clock: true });
  await p.torn.openForm(FLOWERS);
  await p.tap(); // Fill ID
  await p.tap(); // SEND
  await p.torn.confirm(FLOWERS, { userID: "1111" });
  p.within(FLOWERS, "a.next-act").click();
  await p.torn.success(FLOWERS);
  await toConfirm(p, 2222);
  assert.equal(p.label(), CONFIRM_2222);
});

test("Stop and a change of item keep the Send period", async () => {
  const p = page({ recipients: [1111, 2222], period: "5", clock: true });
  await p.torn.openForm(FLOWERS);
  await sendOne(p, 1111);
  await p.clickLink("Stop");
  await p.torn.closeBox(FLOWERS);
  await p.torn.openForm(DAHLIA);
  await toConfirm(p, 2222, DAHLIA);
  assert.equal(p.label(), "Wait 5s: Confirm");
});

test("a reload resets the Send period", async () => {
  const p = page({ recipients: [1111, 2222], period: "5", clock: true });
  await p.torn.openForm(FLOWERS);
  await sendOne(p, 1111);
  const again = page({ storage: p.storageDump(), clock: true });
  await again.torn.openForm(FLOWERS);
  await toConfirm(again, 1111);
  assert.equal(again.label(), CONFIRM_1111);
});

test("a halt before Yes shows in the Send period, not the countdown", async () => {
  const p = page({ recipients: [1111, 2222], period: "5", clock: true });
  await p.torn.openForm(FLOWERS);
  await sendOne(p, 1111);
  await p.tap(); // Open
  await p.torn.openForm(FLOWERS);
  await p.tap(); // Fill ID
  await p.tap(); // SEND
  await p.torn.confirm(FLOWERS, { userID: "2222", amount: "2" });
  assert.equal(p.label(), "Halted: the confirm amount is not 1");
});

function periodField(p) {
  return p.ui.panel().querySelector("input.bsx-period");
}

test("the panel shows the Send period, 5 by default, and Save keeps a new one", async () => {
  const p = page({ recipients: [1111], period: null });
  await p.torn.openForm(FLOWERS);
  await p.clickLink("List");
  assert.match(panel(p).text, /Seconds between Sends/);
  assert.equal(periodField(p).value, "5");
  periodField(p).value = " 2.5 ";
  await panel(p).save();
  assert.equal(panel(p), null);
  assert.equal(p.storageDump()["xentac-bulk-send:period"], "2.5");
  await p.clickLink("List");
  assert.equal(periodField(p).value, "2.5");
});

test("Save takes a Send period of 0", async () => {
  const p = page({ recipients: [1111], period: null });
  await p.torn.openForm(FLOWERS);
  await p.clickLink("List");
  periodField(p).value = "0";
  await panel(p).save();
  assert.equal(p.storageDump()["xentac-bulk-send:period"], "0");
});

for (const bad of ["", "-1", "abc", "5s", "1e3"]) {
  test(`Save refuses the Send period ${JSON.stringify(bad)} and keeps everything`, async () => {
    const p = page({ recipients: [1111], message: "hi", period: "3" });
    await p.torn.openForm(FLOWERS);
    await p.clickLink("List");
    panel(p).recipients.value = "2222";
    periodField(p).value = bad;
    await panel(p).save();
    assert.ok(panel(p));
    assert.match(panel(p).text, /Not saved\. Seconds between Sends/);
    assert.deepEqual(p.savedRecipients(), [1111]);
    assert.equal(p.storageDump()["xentac-bulk-send:period"], "3");
  });
}

test("after Yes, the button waits for Torn's answer even when the Send period ends first", async () => {
  const p = page({ recipients: [1111, 2222], period: "1", clock: true });
  await p.torn.openForm(FLOWERS);
  await toConfirm(p, 1111);
  await p.tap(); // Yes
  assert.equal(p.label(), "Waiting…");
  assert.equal(p.ui.button().disabled, true);
  await p.advance(2000);
  assert.equal(p.label(), "Waiting…");
  assert.equal(await p.tap(), null);
  await p.torn.success(FLOWERS);
  assert.equal(p.label(), "Open Send: Bunch of Flowers");
});

// ---------- Tap key

test("the Tap key does a whole Send, one interaction for each press", async () => {
  const p = page({ recipients: [1111, 2222] });
  await p.torn.openForm(FLOWERS);
  assert.equal((await p.press()).value, "1111"); // Fill ID
  assert.equal((await p.press()).click, p.within(FLOWERS, "input.torn-btn[type=submit]"));
  await p.torn.confirm(FLOWERS, { userID: "1111" });
  assert.equal((await p.press()).click, p.within(FLOWERS, "a.next-act"));
  await p.torn.success(FLOWERS);
  assert.equal((await p.press()).click, p.within(FLOWERS, "button.option-send"));
  await p.torn.openForm(FLOWERS);
  assert.equal(p.label(), "Fill ID [2222]");
});

test("the Tap key goes by position, so a layout with a dead key there works", async () => {
  const p = page({ recipients: [1111] });
  await p.torn.openForm(FLOWERS);
  assert.equal((await p.press({ key: "Dead" })).value, "1111");
});

test("other keys do nothing", async () => {
  const p = page({ recipients: [1111] });
  await p.torn.openForm(FLOWERS);
  assert.equal(await p.press({ code: "Enter", key: "Enter" }), null);
  assert.equal(await p.press({ code: "Digit1", key: "1" }), null);
  assert.equal(p.label(), "Fill ID [1111]");
});

test("holding the Tap key down is one Tap", async () => {
  const p = page({ recipients: [1111] });
  await p.torn.openForm(FLOWERS);
  assert.ok(await p.press());
  assert.equal(await p.press({ repeat: true }), null);
  assert.equal(p.label(), "SEND to [1111]");
});

for (const mod of ["ctrlKey", "altKey", "metaKey", "shiftKey"]) {
  test(`the Tap key with ${mod} does nothing`, async () => {
    const p = page({ recipients: [1111] });
    await p.torn.openForm(FLOWERS);
    assert.equal(await p.press({ [mod]: true }), null);
    assert.equal(p.label(), "Fill ID [1111]");
  });
}

test("the Tap key types as normal while any field has focus", async () => {
  const p = page({ recipients: [1111] });
  await p.torn.openForm(FLOWERS);
  p.q(".content-wrapper").insertAdjacentHTML(
    "beforeend",
    `<textarea id="chat"></textarea><select id="pick"></select>
     <div id="rich" contenteditable="true" tabindex="0"><b id="inner" tabindex="0">x</b></div>`,
  );
  const fields = [
    p.within(FLOWERS, "input[name=userID]"),
    p.q("#chat"),
    p.q("#pick"),
    p.q("#rich"),
    p.q("#inner"),
  ];
  for (const el of fields) {
    el.focus();
    assert.equal(p.doc.activeElement, el);
    assert.equal(p.keydown().defaultPrevented, false);
    assert.equal(await p.press(), null);
    assert.equal(p.label(), "Fill ID [1111]");
  }
  p.doc.activeElement.blur();
  assert.equal((await p.press()).value, "1111");
});

test("the Tap key types as normal in the List panel", async () => {
  const p = page({ recipients: [1111] });
  await p.torn.openForm(FLOWERS);
  await p.clickLink("List");
  panel(p).message.focus();
  assert.equal(p.keydown().defaultPrevented, false);
  assert.equal(await p.press(), null);
  assert.ok(panel(p));
});

test("the Tap key does nothing while the button is not on the page", async () => {
  const p = page({ recipients: [1111] });
  assert.equal(p.keydown().defaultPrevented, false);
  await p.torn.openForm(FLOWERS);
  await p.clickLink("Stop");
  assert.equal(await p.press(), null);
  assert.equal(p.within(FLOWERS, "input[name=userID]").value, "");
});

test("the Tap key does nothing while the button waits for Torn", async () => {
  const p = page({ recipients: [1111] });
  await p.torn.openForm(FLOWERS);
  await p.press(); // Fill ID
  await p.press(); // SEND
  assert.equal(p.label(), "Waiting…");
  assert.equal(await p.press(), null);
});

test("the Tap key does nothing during the Send period", async () => {
  const p = page({ recipients: [1111, 2222], period: "5", clock: true });
  await p.torn.openForm(FLOWERS);
  await sendOne(p, 1111);
  await toConfirm(p, 2222);
  assert.equal(p.label(), "Wait 5s: Confirm");
  assert.equal(await p.press(), null);
  await p.advance(5000);
  assert.equal((await p.press()).click, p.within(FLOWERS, "a.next-act"));
});

test("the press that clears a halt does nothing on Torn", async () => {
  const p = page({ recipients: [1111] });
  await p.torn.openForm(FLOWERS);
  p.within(FLOWERS, "input[name=userID]").value = "99";
  assert.equal(await p.press(), null);
  assert.match(p.label(), /^Halted: /);
  assert.equal(await p.press(), null);
});

test("holding Enter on the focused button is one Tap", async () => {
  const p = page({ recipients: [1111] });
  await p.torn.openForm(FLOWERS);
  p.ui.button().focus();
  // The browser clicks a focused button on each Enter keydown that is not
  // cancelled, repeats too.
  const enter = { code: "Enter", key: "Enter" };
  assert.equal(p.keydown(enter).defaultPrevented, false);
  assert.equal(p.keydown({ ...enter, repeat: true }).defaultPrevented, true);
});
