import test from "node:test";
import assert from "node:assert/strict";
import {
  ConfigError,
  extensionOf,
  findMatch,
  isEligibleClick,
  matchesRule,
  parseConfigText,
  validateConfig,
} from "../mod/matcher.js";

const INITIAL_CONFIG = JSON.stringify({
  rules: [
    { ext: ["pdf"], app: "Skim", note: "普通 PDF 用 Skim" },
    {
      ext: ["png", "jpg", "jpeg", "gif", "webp", "heic", "tif", "tiff"],
      app: "Preview",
      note: "常见图片用 Preview",
    },
  ],
});

function assertConfigError(fn, pattern) {
  assert.throws(
    fn,
    (err) => err instanceof ConfigError && pattern.test(err.message),
  );
}

test("parses the initial config and matches pdf and images", () => {
  const rules = parseConfigText(INITIAL_CONFIG);
  assert.equal(findMatch(rules, "/tmp/paper.pdf").app, "Skim");
  assert.equal(findMatch(rules, "/tmp/PHOTO.JPG").app, "Preview");
  assert.equal(findMatch(rules, "/tmp/notes.md"), null);
});

test("normalizes ext values: case-insensitive, leading dots, duplicates", () => {
  const rules = validateConfig({
    rules: [{ ext: [".PDF", "pdf", ".Png"], app: "SomeApp" }],
  });
  assert.deepEqual(rules[0].ext, ["pdf", "png"]);
  assert.equal(rules[0].app, "SomeApp");
});

test("rejects malformed top-level config", () => {
  assertConfigError(() => parseConfigText("not json"), /JSON 语法错误/);
  assertConfigError(() => validateConfig([]), /顶层必须是 JSON 对象/);
  assertConfigError(() => validateConfig({}), /缺少 "rules" 数组/);
  assertConfigError(() => validateConfig({ rules: [], extra: 1 }), /顶层含未知字段 "extra"/);
  assertConfigError(() => validateConfig({ rules: "nope" }), /缺少 "rules" 数组/);
});

test("rejects malformed rules", () => {
  assertConfigError(() => validateConfig({ rules: [null] }), /rules\[0\] 必须是对象/);
  assertConfigError(
    () => validateConfig({ rules: [{ ext: ["pdf"], app: "Skim", exts: ["x"] }] }),
    /rules\[0\] 含未知字段 "exts"/,
  );
  assertConfigError(() => validateConfig({ rules: [{ ext: ["pdf"] }] }), /rules\[0\]\.app 必须是非空字符串/);
  assertConfigError(
    () => validateConfig({ rules: [{ ext: ["pdf"], app: "  " }] }),
    /rules\[0\]\.app 必须是非空字符串/,
  );
  assertConfigError(
    () => validateConfig({ rules: [{ ext: [], app: "Skim" }] }),
    /rules\[0\]\.ext 必须是非空字符串数组/,
  );
  assertConfigError(
    () => validateConfig({ rules: [{ ext: "pdf", app: "Skim" }] }),
    /rules\[0\]\.ext 必须是非空字符串数组/,
  );
  assertConfigError(
    () => validateConfig({ rules: [{ ext: [123], app: "Skim" }] }),
    /rules\[0\]\.ext 的每一项必须是字符串/,
  );
  assertConfigError(
    () => validateConfig({ rules: [{ ext: ["."], app: "Skim" }] }),
    /rules\[0\]\.ext 含空扩展名/,
  );
  assertConfigError(
    () => validateConfig({ rules: [{ path: "", app: "Skim" }] }),
    /rules\[0\]\.path 必须是非空字符串/,
  );
  assertConfigError(
    () => validateConfig({ rules: [{ path: "(", app: "Skim" }] }),
    /rules\[0\]\.path 不是合法正则/,
  );
  assertConfigError(
    () => validateConfig({ rules: [{ app: "Skim", note: 42 }] }),
    /rules\[0\]\.note 必须是字符串/,
  );
  assertConfigError(
    () => validateConfig({ rules: [{ app: "Skim" }] }),
    /rules\[0\] 至少需要 ext 或 path 之一/,
  );
});

test("extensionOf handles case, missing extensions, and dotfiles", () => {
  assert.equal(extensionOf("/a/b/Paper.PDF"), "pdf");
  assert.equal(extensionOf("/a/b/archive.tar.gz"), "gz");
  assert.equal(extensionOf("/a/b/noext"), null);
  assert.equal(extensionOf("/a/b/.bashrc"), null);
  assert.equal(extensionOf("/a/b/trailing."), null);
});

test("first matching rule in order wins", () => {
  const rules = parseConfigText(
    JSON.stringify({
      rules: [
        { ext: ["pdf"], path: "正文|译文", app: "Preview" },
        { ext: ["pdf"], app: "Skim" },
      ],
    }),
  );
  assert.equal(findMatch(rules, "/papers/正文/paper.pdf").app, "Preview");
  assert.equal(findMatch(rules, "/papers/other/paper.pdf").app, "Skim");
});

test("ext and path conditions are ANDed", () => {
  const [rule] = parseConfigText(
    JSON.stringify({ rules: [{ ext: ["pdf"], path: "正文", app: "Preview" }] }),
  );
  assert.equal(matchesRule(rule, "/papers/正文/paper.pdf"), true);
  assert.equal(matchesRule(rule, "/papers/正文/image.png"), false);
  assert.equal(matchesRule(rule, "/papers/other/paper.pdf"), false);
});

test("path regex is a case-insensitive partial match without implicit anchors", () => {
  const [rule] = parseConfigText(
    JSON.stringify({ rules: [{ path: "docs/spec", app: "Preview" }] }),
  );
  assert.equal(matchesRule(rule, "/Users/me/DOCS/spec/a.pdf"), true);
  assert.equal(matchesRule(rule, "/Users/me/docs/specs-archive/a.pdf"), true);
  assert.equal(matchesRule(rule, "/Users/me/docs/other/a.pdf"), false);
});

test("empty rules list is valid and matches nothing", () => {
  const rules = validateConfig({ rules: [] });
  assert.deepEqual(rules, []);
  assert.equal(findMatch(rules, "/tmp/a.pdf"), null);
});

test("isEligibleClick only accepts local file links with a non-empty path", () => {
  const localFile = (path) => ({
    link: { kind: "file", raw: path, path },
    source: { terminal: "t1", machine: null, cwd: "/tmp", pane: "p1", tab: "tab1", space: "s1" },
  });
  assert.equal(isEligibleClick(localFile("/tmp/a.pdf")), true);

  assert.equal(
    isEligibleClick({
      link: { kind: "url", raw: "https://example.com", url: "https://example.com" },
      source: { machine: null },
    }),
    false,
  );
  assert.equal(isEligibleClick(localFile(null)), false);
  assert.equal(isEligibleClick(localFile("")), false);
  assert.equal(
    isEligibleClick({
      link: { kind: "file", raw: "/tmp/a.pdf", path: "/tmp/a.pdf" },
      source: { machine: "vps" },
    }),
    false,
  );
  assert.equal(
    isEligibleClick({
      link: { kind: "file", raw: "/tmp/a.pdf", path: "/tmp/a.pdf" },
    }),
    false,
  );
});