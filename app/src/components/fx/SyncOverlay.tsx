import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState } from "react";
import { BRAND, spring } from "../../lib/motion";
import Icon from "../ui/Icon";

const STEPS = [
  "Connecting to Outlook",
  "Reading your inbox",
  "Checking Teams chats",
  "Sorting what needs you",
  "Folding it into your plan",
];
const ENVELOPES = [BRAND.teal, BRAND.coral, BRAND.gold, BRAND.blue, BRAND.teal];

/** Floating card shown while a sync runs: envelopes fly into the tray and steps tick by. */
export default function SyncOverlay({ syncing, teams }: { syncing: boolean; teams: boolean }) {
  const steps = teams ? STEPS : STEPS.filter((s) => !s.includes("Teams"));
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (!syncing) return;
    setStep(0);
    const id = setInterval(() => setStep((s) => Math.min(s + 1, steps.length - 1)), 1400);
    return () => clearInterval(id);
  }, [syncing, steps.length]);

  return (
    <AnimatePresence>
      {syncing && (
        <motion.div
          role="status"
          aria-label="Syncing"
          initial={{ opacity: 0, y: -24, scale: 0.92 }}
          animate={{ opacity: 1, y: 0, scale: 1, transition: spring }}
          exit={{ opacity: 0, y: -16, scale: 0.95, transition: { duration: 0.2 } }}
          className="pointer-events-none absolute left-1/2 top-4 z-40 w-[340px] -translate-x-1/2 overflow-hidden rounded-2xl border border-white/70 bg-white/90 p-4 shadow-[0_24px_60px_-24px_rgba(16,33,75,0.55)] backdrop-blur-xl"
        >
          <div className="flex items-center gap-4">
            {/* Envelopes flying into the tray */}
            <div className="relative h-12 w-16 shrink-0">
              {ENVELOPES.map((c, i) => (
                <motion.span
                  key={i}
                  className="absolute left-1/2 top-0 h-3.5 w-5 -translate-x-1/2 rounded-[3px]"
                  style={{ background: c, boxShadow: "0 2px 4px rgba(16,33,75,0.25)" }}
                  initial={{ y: -14, x: (i - 2) * 9, opacity: 0, rotate: (i - 2) * 12 }}
                  animate={{
                    y: [-14, 10, 22],
                    x: [(i - 2) * 9, 0, 0],
                    opacity: [0, 1, 0],
                    rotate: [(i - 2) * 12, 0, 0],
                    scale: [1, 1, 0.6],
                  }}
                  transition={{ duration: 1.3, repeat: Infinity, delay: i * 0.26, ease: "easeIn" }}
                />
              ))}
              <motion.div
                className="absolute bottom-0 left-1/2 flex h-6 w-14 -translate-x-1/2 items-center justify-center rounded-lg bg-[#10214B] text-white"
                animate={{ scaleY: [1, 0.9, 1], y: [0, 1, 0] }}
                transition={{ duration: 0.52, repeat: Infinity }}
              >
                <Icon name="inbox" className="size-3.5" />
              </motion.div>
            </div>
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <motion.span
                  animate={{ rotate: 360 }}
                  transition={{ repeat: Infinity, duration: 1.1, ease: "linear" }}
                  className="inline-flex text-[#1D4ED8]"
                >
                  <Icon name="refresh" className="size-4" />
                </motion.span>
                Syncing
              </p>
              <AnimatePresence mode="wait">
                <motion.p
                  key={step}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.2 }}
                  className="truncate text-xs text-slate-500"
                >
                  {steps[step]}…
                </motion.p>
              </AnimatePresence>
            </div>
          </div>
          {/* Indeterminate progress */}
          <div className="mt-3 h-1 overflow-hidden rounded-full bg-slate-100">
            <motion.div
              className="h-full w-1/3 rounded-full bg-gradient-to-r from-[#4A8F9A] via-[#4F8CFF] to-[#E9C46A]"
              animate={{ x: ["-110%", "320%"] }}
              transition={{ duration: 1.4, repeat: Infinity, ease: "easeInOut" }}
            />
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
