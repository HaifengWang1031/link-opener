// 纯函数：配置解析、校验与规则匹配，不依赖 herdr，可直接用 node 离线测试。

export class ConfigError extends Error {
  constructor(message) {
    super(message);
    this.name = "ConfigError";
  }
}

const RULE_KEYS = new Set(["ext", "path", "app", "note"]);

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function normalizeRule(raw, index) {
  const at = `rules[${index}]`;
  if (!isPlainObject(raw)) {
    throw new ConfigError(`${at} 必须是对象`);
  }
  for (const key of Object.keys(raw)) {
    if (!RULE_KEYS.has(key)) {
      throw new ConfigError(`${at} 含未知字段 "${key}"`);
    }
  }

  if (typeof raw.app !== "string" || raw.app.trim() === "") {
    throw new ConfigError(`${at}.app 必须是非空字符串`);
  }
  if ("note" in raw && typeof raw.note !== "string") {
    throw new ConfigError(`${at}.note 必须是字符串`);
  }

  let ext = null;
  if ("ext" in raw) {
    if (!Array.isArray(raw.ext) || raw.ext.length === 0) {
      throw new ConfigError(`${at}.ext 必须是非空字符串数组`);
    }
    const normalized = new Set();
    for (const item of raw.ext) {
      if (typeof item !== "string") {
        throw new ConfigError(`${at}.ext 的每一项必须是字符串`);
      }
      const value = item.trim().replace(/^\.+/, "").toLowerCase();
      if (value === "") {
        throw new ConfigError(`${at}.ext 含空扩展名`);
      }
      normalized.add(value);
    }
    ext = [...normalized];
  }

  let path = null;
  if ("path" in raw) {
    if (typeof raw.path !== "string" || raw.path.trim() === "") {
      throw new ConfigError(`${at}.path 必须是非空字符串`);
    }
    try {
      path = new RegExp(raw.path, "i");
    } catch (err) {
      throw new ConfigError(`${at}.path 不是合法正则：${err.message}`);
    }
  }

  if (ext === null && path === null) {
    throw new ConfigError(`${at} 至少需要 ext 或 path 之一`);
  }

  return { ext, path, app: raw.app.trim() };
}

export function validateConfig(raw) {
  if (!isPlainObject(raw)) {
    throw new ConfigError("顶层必须是 JSON 对象");
  }
  for (const key of Object.keys(raw)) {
    if (key !== "rules") {
      throw new ConfigError(`顶层含未知字段 "${key}"`);
    }
  }
  if (!Array.isArray(raw.rules)) {
    throw new ConfigError('缺少 "rules" 数组');
  }
  return raw.rules.map((rule, index) => normalizeRule(rule, index));
}

export function parseConfigText(text) {
  if (typeof text !== "string") {
    throw new ConfigError("配置内容必须是文本");
  }
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    throw new ConfigError(`JSON 语法错误：${err.message}`);
  }
  return validateConfig(raw);
}

export function extensionOf(filePath) {
  const slash = filePath.lastIndexOf("/");
  const base = slash === -1 ? filePath : filePath.slice(slash + 1);
  const dot = base.lastIndexOf(".");
  if (dot <= 0 || dot === base.length - 1) {
    return null;
  }
  return base.slice(dot + 1).toLowerCase();
}

export function matchesRule(rule, filePath) {
  if (rule.ext && !rule.ext.includes(extensionOf(filePath))) {
    return false;
  }
  if (rule.path && !rule.path.test(filePath)) {
    return false;
  }
  return true;
}

export function findMatch(rules, filePath) {
  for (const rule of rules) {
    if (matchesRule(rule, filePath)) {
      return rule;
    }
  }
  return null;
}

export function isEligibleClick(click) {
  if (!click || !click.link || !click.source) {
    return false;
  }
  if (click.link.kind !== "file") {
    return false;
  }
  if (typeof click.link.path !== "string" || click.link.path.length === 0) {
    return false;
  }
  return click.source.machine === null;
}