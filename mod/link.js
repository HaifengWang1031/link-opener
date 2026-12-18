import { appHome, exec, notify, readTextFile } from "herdr";
import { createLinkHandler } from "./handler.js";

const handler = createLinkHandler({
  configPath: `${appHome()}/link-opener.json`,
  readTextFile: (path) => readTextFile(path),
  exec: (command, args) => exec(command, args),
  notify: (notification) => notify(notification),
});

export function handleLink(click) {
  return handler.handleLink(click);
}