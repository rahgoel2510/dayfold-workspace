/**
 * The Jira address the user types, checked before anything is sent to it.
 * Only https, no embedded user name or password, no query or fragment. A path such as /jira is kept
 * for servers that run under one. The Jira API token is only ever sent to this address.
 */
export class JiraUrlError extends Error {}

export function normalizeJiraUrl(raw: string): string {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    throw new JiraUrlError("The Jira address must look like https://yourcompany.atlassian.net");
  }
  if (u.protocol !== "https:") throw new JiraUrlError("The Jira address must start with https://");
  if (u.username || u.password)
    throw new JiraUrlError("Leave the user name and password out of the address.");
  if (u.search || u.hash)
    throw new JiraUrlError("The Jira address should not have a query or fragment.");
  if (!u.hostname.includes(".") && u.hostname !== "localhost")
    throw new JiraUrlError("That does not look like a Jira address.");
  return (u.origin + u.pathname).replace(/\/+$/, "");
}
