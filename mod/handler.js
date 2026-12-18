// 点击处理流程：依赖通过参数注入，便于离线测试；link.js 负责注入真实的 herdr 函数。

import { findMatch, isEligibleClick, parseConfigText } from "./matcher.js";

function errorMessage(err) {
  if (err instanceof Error) {
    return err.message || String(err);
  }
  return String(err);
}

function baseName(filePath) {
  const slash = filePath.lastIndexOf("/");
  const base = slash === -1 ? filePath : filePath.slice(slash + 1);
  return base || filePath;
}

export function createLinkHandler({ configPath, readTextFile, exec, notify }) {
  let lastGoodRules = [];
  let lastConfigError = null;

  function reportConfigError(detail) {
    if (detail === lastConfigError) {
      return;
    }
    lastConfigError = detail;
    try {
      notify({
        title: "Link Opener",
        body: `${configPath}：${detail}`,
        level: "warning",
      });
    } catch {
      // 通知失败不影响点击流程
    }
  }

  async function loadRules() {
    let text;
    try {
      text = await readTextFile(configPath);
    } catch (err) {
      reportConfigError(`无法读取配置文件：${errorMessage(err)}`);
      return lastGoodRules;
    }
    if (text === null || text === undefined) {
      lastGoodRules = [];
      lastConfigError = null;
      return lastGoodRules;
    }
    try {
      const rules = parseConfigText(text);
      lastGoodRules = rules;
      lastConfigError = null;
      return rules;
    } catch (err) {
      reportConfigError(`配置无效：${errorMessage(err)}`);
      return lastGoodRules;
    }
  }

  function reportOpenFailure(app, filePath, detail) {
    try {
      notify({
        title: "Link Opener",
        body: `无法用 “${app}” 打开 ${baseName(filePath)}，已回退系统默认（${detail}）`,
        level: "warning",
      });
    } catch {
      // 通知失败不改变回退结果
    }
  }

  async function handleLink(click) {
    if (!isEligibleClick(click)) {
      return "pass";
    }

    const rules = await loadRules();
    const rule = findMatch(rules, click.link.path);
    if (!rule) {
      return "pass";
    }

    try {
      const result = await exec("open", ["-a", rule.app, click.link.path]);
      if (result && result.code === 0) {
        return "handled";
      }
      const code = result ? result.code : undefined;
      const stderr =
        result && typeof result.stderr === "string" ? result.stderr.trim() : "";
      const detail = stderr ? `退出码 ${code}：${stderr}` : `退出码 ${code}`;
      reportOpenFailure(rule.app, click.link.path, detail);
      return "pass";
    } catch (err) {
      reportOpenFailure(rule.app, click.link.path, errorMessage(err));
      return "pass";
    }
  }

  return { handleLink };
}