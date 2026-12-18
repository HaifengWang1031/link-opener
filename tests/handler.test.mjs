import test from "node:test";
import assert from "node:assert/strict";
import { createLinkHandler } from "../mod/handler.js";

const CONFIG_PATH = "/Users/test/.config/herdr-app/link-opener.json";
const PDF = "/tmp/paper.pdf";

function localClick(path) {
  return {
    link: { kind: "file", raw: path, path },
    source: { terminal: "t1", machine: null, cwd: "/tmp", pane: "p1", tab: "tab1", space: "s1" },
  };
}

function validConfig(rules) {
  return JSON.stringify({ rules });
}

function setup(options = {}) {
  const state = {
    text: options.text ?? null,
    readError: options.readError ?? null,
    execImpl: options.execImpl ?? (async () => ({ code: 0, stdout: "", stderr: "" })),
    notifyError: options.notifyError ?? false,
  };
  const reads = [];
  const execCalls = [];
  const notifications = [];
  const handler = createLinkHandler({
    configPath: CONFIG_PATH,
    readTextFile: async (path) => {
      reads.push(path);
      if (state.readError) {
        throw state.readError;
      }
      return state.text;
    },
    exec: async (command, args) => {
      execCalls.push([command, args]);
      return state.execImpl(command, args);
    },
    notify: (notification) => {
      notifications.push(notification);
      if (state.notifyError) {
        throw new Error("notify failed");
      }
    },
  });
  return { handler, state, reads, execCalls, notifications };
}

test("ineligible clicks pass without reading config or executing anything", async () => {
  const { handler, reads, execCalls, notifications } = setup({
    text: validConfig([{ ext: ["pdf"], app: "Skim" }]),
  });
  const clicks = [
    {
      link: { kind: "url", raw: "https://example.com", url: "https://example.com" },
      source: { machine: null },
    },
    {
      link: { kind: "file", raw: "/tmp/a.pdf", path: null },
      source: { machine: null },
    },
    {
      link: { kind: "file", raw: "/tmp/a.pdf", path: "/tmp/a.pdf" },
      source: { machine: "vps" },
    },
  ];
  for (const click of clicks) {
    assert.equal(await handler.handleLink(click), "pass");
  }
  assert.equal(reads.length, 0);
  assert.equal(execCalls.length, 0);
  assert.equal(notifications.length, 0);
});

test("missing config is an empty rule set, silent pass, no file creation", async () => {
  const { handler, reads, execCalls, notifications } = setup({ text: null });
  assert.equal(await handler.handleLink(localClick(PDF)), "pass");
  assert.equal(reads.length, 1);
  assert.equal(reads[0], CONFIG_PATH);
  assert.equal(execCalls.length, 0);
  assert.equal(notifications.length, 0);
});

test("matched rule opens the app and returns handled", async () => {
  const { handler, execCalls } = setup({
    text: validConfig([{ ext: ["pdf"], app: "Skim" }]),
  });
  assert.equal(await handler.handleLink(localClick(PDF)), "handled");
  assert.deepEqual(execCalls, [["open", ["-a", "Skim", PDF]]]);
});

test("first matching rule wins when multiple rules match", async () => {
  const { handler, execCalls } = setup({
    text: validConfig([
      { ext: ["pdf"], path: "正文|译文", app: "Preview" },
      { ext: ["pdf"], app: "Skim" },
    ]),
  });
  assert.equal(await handler.handleLink(localClick("/papers/正文/a.pdf")), "handled");
  assert.equal(await handler.handleLink(localClick("/papers/b.pdf")), "handled");
  assert.deepEqual(execCalls, [
    ["open", ["-a", "Preview", "/papers/正文/a.pdf"]],
    ["open", ["-a", "Skim", "/papers/b.pdf"]],
  ]);
});

test("unmatched link passes without executing", async () => {
  const { handler, execCalls, notifications } = setup({
    text: validConfig([{ ext: ["pdf"], app: "Skim" }]),
  });
  assert.equal(await handler.handleLink(localClick("/tmp/notes.md")), "pass");
  assert.equal(execCalls.length, 0);
  assert.equal(notifications.length, 0);
});

test("config is re-read on every click so edits take effect immediately", async () => {
  const { handler, state, reads, execCalls } = setup({
    text: validConfig([{ ext: ["pdf"], app: "Skim" }]),
  });
  assert.equal(await handler.handleLink(localClick(PDF)), "handled");
  state.text = validConfig([{ ext: ["pdf"], app: "Preview" }]);
  assert.equal(await handler.handleLink(localClick(PDF)), "handled");
  assert.equal(reads.length, 2);
  assert.deepEqual(execCalls, [
    ["open", ["-a", "Skim", PDF]],
    ["open", ["-a", "Preview", PDF]],
  ]);
});

test("non-zero exec exit warns and falls back with pass", async () => {
  const { handler, notifications } = setup({
    text: validConfig([{ ext: ["pdf"], app: "Skim" }]),
    execImpl: async () => ({ code: 1, stdout: "", stderr: "Unable to find application" }),
  });
  assert.equal(await handler.handleLink(localClick(PDF)), "pass");
  assert.equal(notifications.length, 1);
  assert.equal(notifications[0].title, "Link Opener");
  assert.equal(notifications[0].level, "warning");
  assert.match(notifications[0].body, /Skim/);
  assert.match(notifications[0].body, /paper\.pdf/);
  assert.match(notifications[0].body, /退出码 1/);
  assert.match(notifications[0].body, /Unable to find application/);
});

test("rejected exec warns and falls back without throwing", async () => {
  const { handler, notifications } = setup({
    text: validConfig([{ ext: ["pdf"], app: "Skim" }]),
    execImpl: async () => {
      throw new Error("spawn failed");
    },
  });
  assert.equal(await handler.handleLink(localClick(PDF)), "pass");
  assert.equal(notifications.length, 1);
  assert.match(notifications[0].body, /spawn failed/);
});

test("notify failures never break the click result", async () => {
  const { handler } = setup({
    text: validConfig([{ ext: ["pdf"], app: "Skim" }]),
    execImpl: async () => ({ code: 1, stdout: "", stderr: "" }),
    notifyError: true,
  });
  assert.equal(await handler.handleLink(localClick(PDF)), "pass");
});

test("broken config warns once per distinct error and falls back to empty rules", async () => {
  const { handler, state, notifications, execCalls } = setup({ text: "{bad" });
  assert.equal(await handler.handleLink(localClick(PDF)), "pass");
  assert.equal(notifications.length, 1);
  assert.match(notifications[0].body, new RegExp(CONFIG_PATH.replaceAll("/", "\\/")));
  assert.match(notifications[0].body, /配置无效/);

  assert.equal(await handler.handleLink(localClick(PDF)), "pass");
  assert.equal(notifications.length, 1, "same error is not toasted twice");

  state.text = JSON.stringify({ rules: [{ ext: ["pdf"], app: "Skim", extra: 1 }] });
  assert.equal(await handler.handleLink(localClick(PDF)), "pass");
  assert.equal(notifications.length, 2, "a different error toasts again");
  assert.match(notifications[1].body, /未知字段/);

  state.text = validConfig([{ ext: ["pdf"], app: "Skim" }]);
  assert.equal(await handler.handleLink(localClick(PDF)), "handled");
  assert.equal(execCalls.length, 1);

  state.text = "{bad";
  assert.equal(await handler.handleLink(localClick(PDF)), "handled", "last good rules still apply");
  assert.equal(notifications.length, 3, "error state was reset by the valid config");
});

test("invalid config after a valid load keeps the last good rules", async () => {
  const { handler, state, notifications, execCalls } = setup({
    text: validConfig([{ ext: ["pdf"], app: "Skim" }]),
  });
  assert.equal(await handler.handleLink(localClick(PDF)), "handled");
  state.text = "not json";
  assert.equal(await handler.handleLink(localClick(PDF)), "handled");
  assert.equal(notifications.length, 1);
  assert.equal(execCalls.length, 2);
  assert.deepEqual(execCalls[1], ["open", ["-a", "Skim", PDF]]);
});

test("deleting the config resets last good rules silently", async () => {
  const { handler, state, notifications, execCalls } = setup({
    text: validConfig([{ ext: ["pdf"], app: "Skim" }]),
  });
  assert.equal(await handler.handleLink(localClick(PDF)), "handled");
  state.text = null;
  assert.equal(await handler.handleLink(localClick(PDF)), "pass");
  assert.equal(execCalls.length, 1);
  assert.equal(notifications.length, 0);
});

test("read failures warn once per error and keep last good rules when available", async () => {
  const { handler, state, notifications, execCalls } = setup({
    readError: new Error("permission denied"),
  });
  assert.equal(await handler.handleLink(localClick(PDF)), "pass");
  assert.equal(notifications.length, 1);
  assert.match(notifications[0].body, /无法读取配置文件/);
  assert.match(notifications[0].body, /permission denied/);

  assert.equal(await handler.handleLink(localClick(PDF)), "pass");
  assert.equal(notifications.length, 1, "same read error is not toasted twice");

  state.readError = null;
  state.text = validConfig([{ ext: ["pdf"], app: "Skim" }]);
  assert.equal(await handler.handleLink(localClick(PDF)), "handled");
  assert.equal(execCalls.length, 1);

  state.readError = new Error("permission denied");
  assert.equal(await handler.handleLink(localClick(PDF)), "handled", "last good rules still apply");
  assert.equal(notifications.length, 2, "read error toasts again after recovery");
});