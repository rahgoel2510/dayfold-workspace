import { motion } from "framer-motion";
import { useState } from "react";
import { bouncy } from "../lib/motion";
import type { MessageDTO } from "../types";
import { useCelebrate } from "./fx/Celebration";
import { usePlanner } from "./planner/PlannerContext";
import Icon from "./ui/Icon";

type Source = Pick<MessageDTO, "id" | "sourceApp" | "deepLink">;

const label = (m: Source) =>
  m.sourceApp === "teams"
    ? "Open in Teams"
    : m.sourceApp === "jira"
      ? "Open in Jira"
      : "Open in Outlook";

/**
 * Opens the real item: the email in the Outlook desktop app, or the chat in Teams.
 * "icon" is a compact round button; "button" shows the label.
 */
export default function SourceLink({
  message,
  variant = "button",
  className = "",
}: {
  message: Source;
  variant?: "button" | "icon";
  className?: string;
}) {
  const { ctl } = usePlanner();
  const celebrate = useCelebrate();
  const [busy, setBusy] = useState(false);
  const teams = message.sourceApp === "teams";
  const jira = message.sourceApp === "jira";
  if ((teams || jira) && !message.deepLink) return null;

  const open = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (busy) return;
    setBusy(true);
    const ok = await ctl.openSource(message);
    setBusy(false);
    if (ok)
      celebrate({
        quiet: true,
        message: teams
          ? "Opening the chat in Teams"
          : jira
            ? "Opening the issue in Jira"
            : "Opened in Outlook",
      });
  };

  const tone = teams
    ? "text-violet-700 hover:bg-violet-50 border-violet-200/70"
    : jira
      ? "text-sky-700 hover:bg-sky-50 border-sky-200/70"
      : "text-[#1D4ED8] hover:bg-[#4F8CFF]/10 border-[#4F8CFF]/25";

  if (variant === "icon") {
    return (
      <motion.button
        type="button"
        onClick={open}
        aria-label={label(message)}
        title={label(message)}
        whileHover={{ scale: 1.12, rotate: -8 }}
        whileTap={{ scale: 0.9 }}
        transition={bouncy}
        className={`inline-flex size-7 shrink-0 items-center justify-center rounded-full border bg-white ${tone} ${className}`}
      >
        <motion.span
          animate={busy ? { rotate: 360 } : { rotate: 0 }}
          transition={busy ? { repeat: Infinity, duration: 0.8, ease: "linear" } : { duration: 0 }}
          className="inline-flex"
        >
          <Icon name={busy ? "refresh" : teams ? "chat" : "external"} className="size-3.5" />
        </motion.span>
      </motion.button>
    );
  }

  return (
    <motion.button
      type="button"
      onClick={open}
      whileHover="hover"
      whileTap={{ scale: 0.96 }}
      className={`group inline-flex items-center gap-1.5 rounded-lg border bg-white px-2.5 py-1 text-xs font-medium transition-colors duration-200 ${tone} ${className}`}
    >
      <Icon name={teams ? "chat" : "mail"} className="size-3.5" />
      {busy ? "Opening…" : label(message)}
      <motion.span
        variants={{ hover: { x: 2, y: -2 } }}
        transition={bouncy}
        className="inline-flex"
      >
        <Icon name="arrowUpRight" className="size-3" />
      </motion.span>
    </motion.button>
  );
}
