import { chromium, firefox } from "playwright";
import { preview } from "vite";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { fresh, schema } from "../src/model.ts";
const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
const url = "http://127.0.0.1:" + server.httpServer.address().port;
const date = "2026-06-16";
function entry(kind, title, category, extra) {
  return {
    kind,
    title,
    category,
    date,
    notes: "",
    id: crypto.randomUUID(),
    ...extra,
  };
}
const sample = {
  ...fresh,
  name: "Alex",
  items: [
    ...[
      "Review the launch checklist",
      "Book a dentist appointment",
      "Plan weekend hike",
      "Send project update",
      "Morning run",
    ].map((title, i) =>
      entry(
        "Task",
        title,
        ["Work", "Personal", "Outdoors", "Work", "Health"][i],
        {
          priority: ["High", "Medium", "Low", "Medium", "Low"][i],
          done: i >= 3,
        },
      ),
    ),
    ...["Design review", "Lunch with Sam", "Yoga class", "Team planning"].map(
      (title, i) =>
        entry("Event", title, "", {
          date: i === 3 ? "2026-06-17" : date,
          start: ["10:00", "12:30", "18:00", "09:00"][i],
          end: ["10:45", "13:30", "19:00", "10:00"][i],
        }),
    ),
    ...[
      "Sketch workshop",
      "Trail walk",
      "Book club",
      "Studio visit",
      "Dinner with friends",
      "Volunteer day",
      "Piano lesson",
      "Community meetup",
    ].map((title, i) =>
      entry("Event", title, "", {
        date: "2026-06-" + ["02", "06", "10", "12", "14", "20", "23", "27"][i],
        start: "",
        end: "",
      }),
    ),
    entry("Goal", "Read 24 books", "Personal", {
      target: 24,
      current: 15,
      unit: "books",
      date: "2026-12-31",
      plan: "",
      reason: "",
    }),
    entry("Goal", "Run 100 km", "Health", {
      target: 100,
      current: 42,
      unit: "km",
      date: "2026-07-31",
      plan: "",
      reason: "",
    }),
  ],
};
async function run(engine) {
  const browser = await engine.launch(
    engine === chromium ? { channel: "chromium" } : {},
  );
  try {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
      timezoneId: "Europe/London",
      reducedMotion: "reduce",
    });
    const loading = await browser.newPage({ javaScriptEnabled: false });
    await loading.goto(url);
    assert.equal(
      await loading
        .getByRole("status")
        .evaluate((el) => getComputedStyle(el).color),
      "rgb(236, 236, 236)",
    );
    await loading.close();

    const p = await context.newPage();
    async function checkPageBackground() {
      const colors = await p
        .locator(".app")
        .evaluate((app) => [
          getComputedStyle(document.body).backgroundColor,
          getComputedStyle(app).backgroundColor,
        ]);
      assert.equal(colors[0], colors[1]);
    }
    p.setDefaultTimeout(10000);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    await p.clock.setFixedTime(new Date(date + "T08:00:00Z"));
    const button = (name) => p.getByRole("button", { name, exact: true });
    const click = (name) => button(name).first().click();
    const nav = async (name) => {
      await p.getByRole("link", { name, exact: true }).click();
      await p.locator("a[aria-current]").filter({ hasText: name }).waitFor();
    };
    const field = (n) => p.locator("dialog [name=" + n + "]");
    const fill = (n, v) => field(n).fill(v);
    const task = (n) => p.locator("form.composer [name=" + n + "]");
    const text = (t) => p.getByText(t, { exact: true }).first();
    const audit = async (name) => {
      await p.addScriptTag({ path: "node_modules/axe-core/axe.min.js" });
      const failures = await p.evaluate(async () =>
        (
          await window.axe.run(document, {
            runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"],
          })
        ).violations.map((v) => [
          v.id,
          v.nodes.slice(0, 2).map((n) => [n.target, n.failureSummary]),
        ]),
      );
      if (failures.length) errors.push({ name, failures });
      await fit(name);
    };
    async function fit(name) {
      assert.ok(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        name + " overflows",
      );
    }
    const upload = async (data) =>
      p.locator("#backup").setInputFiles({
        name: "backup.json",
        mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify(data)),
      });
    await p.goto(url);
    await text("No tasks here").waitFor();
    await audit("first visit");
    await click("Toggle sidebar");
    await p.locator(".collapsed").waitFor();
    await click("Toggle sidebar");
    await click("personalise your workspace");
    await p.getByLabel("Display name").waitFor();
    await nav("Home");
    for (const name of ["Add goal", "Add event", "Goal", "Event"]) {
      await click(name);
      await click("Close");
    }
    await click("Add task");
    assert.equal(await task("date").inputValue(), date);
    await p.keyboard.press("Escape");
    await p.locator("form.composer").waitFor({ state: "detached" });
    await click("New");
    await p
      .locator("dialog")
      .getByRole("button", { name: "Task", exact: true })
      .click();
    assert.equal(await p.locator("dialog").count(), 0);
    await task("title").pressSequentially("Draft for deletion");
    await task("notes").fill("Preserve this while editing.");
    await click("Add task");
    await text("Draft for deletion").waitFor();
    assert.equal(await task("title").inputValue(), "");
    await click("Cancel");
    await text("Draft for deletion").click();
    await task("title").fill("Keep these changes");
    await click("Delete");
    await p.locator("dialog").getByRole("button", { name: "Cancel" }).click();
    assert.equal(await task("title").inputValue(), "Keep these changes");
    await click("Delete");
    await p.keyboard.press("Escape");
    assert.equal(
      await task("notes").inputValue(),
      "Preserve this while editing.",
    );
    await click("Delete");
    await click("Delete permanently");
    await text("No tasks here").waitFor();
    await click("View all today’s tasks");
    const rows = () => p.locator(".task .grow").allTextContents();
    for (const [title, when, cat, priority] of [
      ["Buy oat milk", "2026-06-15", "Home", "Low"],
      ["Arrange handover", "2026-06-18", "Work", "High"],
      ["Read a chapter", "", "Home", "Medium"],
    ]) {
      await click("New task");
      await task("title").fill(title);
      await task("date").fill(when);
      await task("category").fill(cat);
      await task("priority").selectOption(priority);
      await click("Add task");
      await text(title).waitFor();
    }
    await click("Cancel");
    await click("Overdue");
    assert.deepEqual(await rows(), ["Buy oat milk"]);
    await click("Upcoming");
    assert.deepEqual(await rows(), ["Arrange handover"]);
    await click("All");
    for (const [sort, expected] of [
      ["Priority", "Arrange handover"],
      ["Title", "Arrange handover"],
      ["Due date", "Buy oat milk"],
    ]) {
      await p.getByLabel("Sort by").selectOption(sort);
      assert.equal((await rows())[0], expected);
    }
    await p.getByLabel("Filter category").selectOption("Home");
    await p.locator("h1", { hasText: "Home" }).waitFor();
    assert.equal((await rows()).length, 2);
    await p.getByLabel("Search list").fill("OAT");
    assert.deepEqual(await rows(), ["Buy oat milk"]);
    await p.getByLabel("Search list").fill("unknown");
    await click("Clear filters");
    await p.locator(".task").nth(2).waitFor();
    assert.equal((await rows()).length, 3);
    // Quick-add syntax, recurring tasks, undo and the Q shortcut.
    await p.locator("article").focus();
    await p.keyboard.press("q");
    await task("title").fill("Water plants tomorrow p1 #Garden every week");
    await p.locator(".parsed mark").filter({ hasText: "every week" }).waitFor();
    await click("Add task");
    await click("Cancel");
    const plants = p.locator(".task").filter({ hasText: "Water plants" });
    await plants.getByText("Jun 17").waitFor();
    await plants.getByText("Garden").waitFor();
    await plants.getByRole("img", { name: "Repeats weekly" }).waitFor();
    await plants.locator(".High").waitFor();
    await p.getByRole("checkbox", { name: "Water plants" }).click();
    await p.locator(".toast", { hasText: "Next due Wed, Jun 24" }).waitFor();
    await plants.getByText("Jun 24").waitFor();
    assert.equal(
      await p
        .getByRole("checkbox", { name: "Water plants" })
        .getAttribute("aria-checked"),
      "false",
    );
    await p.locator(".toast").getByRole("button", { name: /Undo/ }).click();
    await text("Undone").waitFor();
    await plants.getByText("Jun 17").waitFor();
    await p.getByRole("checkbox", { name: "Buy oat milk" }).click();
    await p.locator(".toast", { hasText: "Task completed" }).waitFor();
    await p.locator("article").focus();
    await p.keyboard.press("Control+z");
    await text("Undone").waitFor();
    assert.equal(
      await p
        .getByRole("checkbox", { name: "Buy oat milk" })
        .getAttribute("aria-checked"),
      "false",
    );
    // The undo toast waits while Undo has focus, then toasts close as usual.
    await p.getByRole("checkbox", { name: "Buy oat milk" }).click();
    await p.locator(".toast").getByRole("button", { name: /Undo/ }).focus();
    await p.waitForTimeout(6500);
    await p.keyboard.press("Enter");
    await text("Undone").waitFor();
    assert.equal(
      await p
        .getByRole("checkbox", { name: "Buy oat milk" })
        .getAttribute("aria-checked"),
      "false",
    );
    await p.locator(".toast:empty").waitFor({ state: "attached" });
    await plants.locator(".row").click();
    await click("Delete");
    await click("Delete permanently");
    await p.locator(".toast", { hasText: "Task deleted" }).waitFor();
    await p.locator("dialog").waitFor({ state: "detached" });
    await plants.waitFor({ state: "detached" });
    assert.equal(
      await p
        .getByRole("link", { name: "Tasks", exact: true })
        .locator(".count")
        .textContent(),
      "1",
    );
    // 1.0: day groups, projects, subtasks, row menu and shortcuts.
    const groups = () =>
      p
        .locator(".group h2")
        .evaluateAll((els) => els.map((e) => e.firstChild.textContent));
    assert.deepEqual(await groups(), [
      "Overdue",
      "Thursday, Jun 18",
      "No date",
    ]);
    await p.getByRole("link", { name: "Work project" }).click();
    await p.locator("h1", { hasText: "Work" }).waitFor();
    assert.ok(p.url().endsWith("#tasks/Work"));
    assert.deepEqual(await rows(), ["Arrange handover"]);
    await p.locator("article").focus();
    await p.keyboard.press("q");
    assert.equal(await task("category").inputValue(), "Work");
    await task("title").fill("Draft agenda");
    await p.getByLabel("Add subtask").fill("Collect topics");
    await p.getByLabel("Add subtask").press("Enter");
    await p.getByLabel("Subtask 1", { exact: true }).waitFor();
    await p.getByLabel("Add subtask").fill("Send invite");
    await click("Add task");
    await click("Cancel");
    const agenda = p.locator(".task").filter({ hasText: "Draft agenda" });
    await agenda.locator(".progress", { hasText: "0/2" }).waitFor();
    await agenda.locator(".row").click();
    await p.getByLabel("Subtask 1 done").check();
    assert.equal(
      await p.getByLabel("Subtask 2", { exact: true }).inputValue(),
      "Send invite",
    );
    await click("Save");
    await agenda.locator(".progress", { hasText: "1/2" }).waitFor();
    await p
      .getByRole("button", { name: "More actions for Draft agenda" })
      .click();
    await p.getByRole("menuitem", { name: "Tomorrow" }).click();
    await p.locator(".toast", { hasText: "Moved to tomorrow" }).waitFor();
    assert.deepEqual(await groups(), ["Tomorrow", "Thursday, Jun 18"]);
    await p.locator("article").focus();
    await p.keyboard.press("Control+z");
    await p.locator(".toast", { hasText: "Undone" }).waitFor();
    assert.deepEqual(await groups(), ["Today", "Thursday, Jun 18"]);
    await p
      .getByRole("button", { name: "More actions for Draft agenda" })
      .click();
    await p.keyboard.press("Escape");
    await p.getByRole("menu").waitFor({ state: "detached" });
    await p
      .getByRole("button", { name: "More actions for Draft agenda" })
      .click();
    await p.getByRole("menuitem", { name: "Delete" }).click();
    await agenda.waitFor({ state: "detached" });
    await p.locator("article").focus();
    await p.keyboard.press("?");
    await p.getByRole("heading", { name: "Keyboard shortcuts" }).waitFor();
    await audit("shortcuts");
    await p.keyboard.press("Escape");
    await p.keyboard.press("g");
    await p.keyboard.press("h");
    await p.locator("a[aria-current]").filter({ hasText: "Home" }).waitFor();
    await p.keyboard.press("/");
    await p.getByRole("searchbox", { name: "Search everything" }).waitFor();
    await p.keyboard.press("Escape");
    await nav("Home");
    await click("View all active goals");
    await click("Active");
    await nav("Home");
    await click("View all upcoming events");
    await click("Previous");
    await text("May 2026").waitFor();
    await p.getByLabel("Jump to date").fill("2026-06-18");
    await p.getByRole("button", { name: "2026-06-18 · 1 scheduled" }).click();
    await click("+ Task");
    assert.equal(await task("date").inputValue(), "2026-06-18");
    await click("Cancel");
    await click("+ Event");
    await fill("title", "Call the garage");
    await click("Create event");
    await text("Call the garage").waitFor();
    await click("Week");
    await p.locator(".agenda header button").first().click();
    await click("Next");
    await click("Previous");
    await click("Today");
    await click("Month");
    await click("Personalisation");
    for (const [label, value] of [
      ["Start of week", "Sunday"],
      ["Time format", "24-hour"],
      ["Appearance", "System"],
    ]) {
      await p.getByLabel(label).selectOption(value);
      await p.locator("main[aria-busy=false]").waitFor();
      assert.equal(await p.getByLabel(label).inputValue(), value);
    }
    await p.emulateMedia({ colorScheme: "light" });
    await p.reload();
    await p.locator("[data-theme=System]").waitFor();
    await checkPageBackground();
    assert.equal(
      await p
        .locator(".app")
        .evaluate((el) => getComputedStyle(el).colorScheme),
      "light",
    );
    await nav("Calendar");
    assert.equal(await p.locator(".month small").first().textContent(), "Sun");
    await p.getByRole("button", { name: "2026-06-18 · 2 scheduled" }).click();
    await text("09:00 – 10:00").waitFor();
    await click("Search Orbit");
    await p.getByLabel("Search everything").fill("missing");
    await text("No results").waitFor();
    await click("Close");
    await nav("Settings");
    const chooser = p.waitForEvent("filechooser");
    await click("Import JSON");
    await (
      await chooser
    ).setFiles({
      name: "reset.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(fresh)),
    });
    await click("Replace data");
    await p.locator("[data-theme=Dark]").waitFor();
    await checkPageBackground();
    await nav("Home");
    await click("Task");
    await task("title").fill("Test task");
    await task("category").fill("Planning");
    await task("priority").selectOption("High");
    await audit("editor");
    await click("Add task");
    await text("Test task").waitFor();
    await p.reload();
    await text("Test task").click();
    await task("title").fill("Updated task");
    await click("Save");
    await p.locator("form.composer").waitFor({ state: "detached" });
    await nav("Tasks");
    await click("Today");
    await p.getByRole("checkbox").click();
    await click("Completed");
    await text("Updated task").waitFor();
    await p.getByRole("checkbox").click();
    await click("All");
    await audit("tasks");
    await p.keyboard.press("Control+k");
    await p
      .getByRole("searchbox", { name: "Search everything" })
      .fill("updated");
    await p.locator("dialog .row").click();
    await p.keyboard.press("Escape");
    await nav("Goals");
    await click("New goal");
    await fill("title", "Walk");
    await fill("unit", "km");
    await fill("target", "50");
    await text("SMART goal guidance").click();
    await fill("plan", "Walk each day");
    await click("Create goal");
    await text("Walk").click();
    await fill("current", "50");
    await click("Save changes");
    await click("Completed");
    await text("100%").waitFor();
    await audit("goals");
    await nav("Calendar");
    await click("New event");
    await fill("title", "Meeting");
    await fill("end", "08:00");
    await click("Create event");
    await text("End time must be after start time.").waitFor();
    await p.getByLabel("All day").check();
    await click("Create event");
    await text("Meeting").waitFor();
    await click("Next");
    await text("July 2026").waitFor();
    await click("Today");
    await click("Week");
    await text("Meeting").click();
    await p.getByLabel("All day").uncheck();
    await fill("start", "14:00");
    await fill("end", "15:00");
    await click("Save changes");
    await click("Day");
    await text("2:00 PM – 3:00 PM").waitFor();
    await text("Updated task").waitFor();
    await nav("Settings");
    await p.getByLabel("Display name").fill("Sky");
    await click("Save name");
    await text("Preferences saved").waitFor();
    await p.getByLabel("Appearance").selectOption("Light");
    await p.locator("[data-theme=Light]").waitFor();
    await checkPageBackground();
    await audit("settings light");
    const downloading = p.waitForEvent("download");
    await click("Export JSON");
    const backup = schema.parse(
      JSON.parse(await readFile(await (await downloading).path(), "utf8")),
    );
    await p.locator(".backed", { hasText: "Last backup: today" }).waitFor();
    assert.equal(backup.items.length, 3);
    assert.equal(backup.name, "Sky");
    await upload({ broken: true });
    await p.getByRole("alert").waitFor();
    await upload(sample);
    await click("Cancel");
    await upload(sample);
    await click("Replace data");
    await p.locator("[data-theme=Dark]").waitFor();
    await nav("Home");
    await p.getByRole("heading", { name: "Good morning, Alex." }).waitFor();
    // The restored sample has never been exported, so Home suggests a backup.
    const reminder = p.getByText(/Your last backup was never/);
    await reminder.waitFor();
    const saving = p.waitForEvent("download");
    await click("Export a backup now");
    await saving;
    await reminder.waitFor({ state: "detached" });
    await p.locator(".toast:empty").waitFor({ state: "attached" });
    await audit("dashboard");
    const screenshot = async (name) => {
      await p.mouse.move(1, 1);
      if (process.env.SCREENSHOTS && engine === chromium)
        await p.screenshot({
          path: "docs/" + name + ".png",
          fullPage: name !== "mobile",
        });
    };
    await screenshot("dashboard");
    await nav("Calendar");
    await audit("calendar");
    await screenshot("calendar");
    await p.locator(".more").first().click();
    await text("Lunch with Sam").waitFor();
    await click("Month");
    await nav("Settings");
    await p.getByLabel("Appearance").selectOption("Light");
    await p.locator("[data-theme=Light]").waitFor();
    for (const page of ["Home", "Goals", "Tasks", "Settings", "Calendar"]) {
      await nav(page);
      await audit(page + " light");
    }
    await nav("Settings");
    await p.getByLabel("Appearance").selectOption("Dark");
    await p.locator("[data-theme=Dark]").waitFor();
    await nav("Calendar");
    await p.locator(".toast:empty").waitFor({ state: "attached" });

    await p.setViewportSize({ width: 390, height: 844 });
    await fit("mobile month");
    await click("Agenda " + date);
    await text("Design review").waitFor();
    await nav("Home");
    await screenshot("mobile");
    await audit("mobile");
    await p.setViewportSize({ width: 320, height: 700 });
    for (const name of ["Home", "Tasks", "Goals", "Calendar", "Settings"]) {
      await nav(name);
      await fit(name);
    }
    await upload(backup);
    await click("Replace data");
    await nav("Home");
    for (const title of ["Updated task", "Meeting", "Walk"]) {
      await p.keyboard.press("Control+k");
      await p.locator("dialog .row").filter({ hasText: title }).click();
      await fit("mobile edit");
      await click("Delete");
      await click("Delete permanently");
      await p.locator("dialog").first().waitFor({ state: "detached" });
    }
    await p.reload();
    await text("No tasks here").waitFor();
    const other = await p.context().newPage();
    await other.goto(url);
    await other.getByText("No tasks here").waitFor();
    await click("Task");
    await task("title").fill("Persist this");
    await click("Add task");
    await text("Persist this").waitFor();
    await other.getByRole("button", { name: "Task", exact: true }).click();
    await other.locator("input[name=title]").fill("Stale");
    await other.getByRole("button", { name: "Add task" }).click();
    await other
      .getByText(/Orbit changed in another tab/)
      .waitFor({ timeout: 4000 });
    await other.reload();
    await other.getByText("Persist this").waitFor();
    const mobile = await browser.newContext({
      viewport: { width: 375, height: 812 },
      hasTouch: true,
      colorScheme: "light",
    });
    const phone = await mobile.newPage();
    phone.setDefaultTimeout(9000);
    phone.on("pageerror", (e) => errors.push(e.message));
    await phone.goto(url);
    const tap = async (name) =>
      phone.getByRole("button", { name, exact: true }).first().tap();
    const phoneNav = async (name) =>
      phone.getByRole("link", { name, exact: true }).tap();
    await tap("Task");
    await phone.locator("[name=title]").fill("Take the train 🚆");
    await phone.locator("[name=category]").fill("Travel");
    await tap("Add task");
    await phone.getByText("Take the train 🚆").waitFor();
    await tap("Cancel");
    await phone.getByRole("checkbox").tap();
    await phone.locator("[aria-checked=true]").waitFor();
    await phoneNav("Settings");
    await phone.getByLabel("Appearance").selectOption("Light");
    await phone.locator("[data-theme=Light]").waitFor();
    await phoneNav("Goals");
    await tap("New goal");
    await phone.locator("[name=title]").fill("Practice piano");
    await phone.locator("[name=unit]").fill("hours");
    await phone.locator("[name=target]").fill("20");
    await phone.locator("[name=current]").fill("2.5");
    await tap("Create goal");
    await phone.getByText("13%").waitFor();
    await phoneNav("Calendar");
    await tap("New event");
    await phone.locator("[name=title]").fill("Rehearsal");
    await phone.getByLabel("All day").check();
    await tap("Create event");
    await phone.locator("dialog").waitFor({ state: "detached" });
    await tap("Day");
    await phone.getByText("Rehearsal").waitFor();
    await phoneNav("Home");
    await phone.reload();
    await phone.locator("[data-theme=Light] [aria-checked=true]").waitFor();
    await phone.getByText("Practice piano").waitFor();
    await phone.getByText("Rehearsal").waitFor();
    await mobile.close();
    assert.deepEqual(errors, []);
    console.log(
      engine.name(),
      "passed workflows, responsive checks and axe scans",
    );
  } finally {
    await browser.close();
  }
}
try {
  for (const engine of [chromium, firefox]) await run(engine);
} finally {
  await server.close();
}
