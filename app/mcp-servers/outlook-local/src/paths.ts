import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

/** Machine-local, git-ignored data folder: app/.local, or DAYFOLD_DATA_DIR (the container's volume). */
export const LOCAL_DIR = process.env.DAYFOLD_DATA_DIR
  ? path.resolve(process.env.DAYFOLD_DATA_DIR)
  : path.resolve(here, "../../../.local");
export const PLAN_FILE = path.join(LOCAL_DIR, "plan.json");
export const SETTINGS_FILE = path.join(LOCAL_DIR, "settings.json");
/** Jira API token, encrypted with Windows DPAPI for the current user. */
export const JIRA_TOKEN_FILE = path.join(LOCAL_DIR, "jira-token.bin");
/** Built MCP server entry point. */
export const MCP_ENTRY = path.join(here, "index.js");
