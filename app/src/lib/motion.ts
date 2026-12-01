import type { Transition, Variants } from "framer-motion";

/** Brand palette, sampled from the Dayfold logo. */
export const BRAND = {
  navy: "#10214B",
  teal: "#4A8F9A",
  coral: "#EE6E5E",
  gold: "#E9C46A",
  blue: "#4F8CFF",
} as const;

export const spring: Transition = { type: "spring", stiffness: 420, damping: 32, mass: 0.8 };
export const softSpring: Transition = { type: "spring", stiffness: 260, damping: 26 };
export const bouncy: Transition = { type: "spring", stiffness: 520, damping: 18 };
export const ease200: Transition = { duration: 0.2, ease: [0.2, 0.8, 0.2, 1] };

/** Page-level enter/exit used between views. */
export const pageVariants: Variants = {
  initial: { opacity: 0, y: 14, filter: "blur(6px)" },
  enter: {
    opacity: 1,
    y: 0,
    filter: "blur(0px)",
    transition: { ...softSpring, staggerChildren: 0.04 },
  },
  exit: { opacity: 0, y: -8, filter: "blur(4px)", transition: { duration: 0.16 } },
};

/** Parent that staggers its children in. */
export const stagger = (step = 0.035, delay = 0): Variants => ({
  hidden: {},
  show: { transition: { staggerChildren: step, delayChildren: delay } },
});

export const fadeUp: Variants = {
  hidden: { opacity: 0, y: 10 },
  show: { opacity: 1, y: 0, transition: spring },
};

export const popIn: Variants = {
  hidden: { opacity: 0, scale: 0.94, y: 8 },
  show: { opacity: 1, scale: 1, y: 0, transition: bouncy },
};

export const dialogVariants: Variants = {
  hidden: { opacity: 0, scale: 0.96, y: 12 },
  show: { opacity: 1, scale: 1, y: 0, transition: spring },
  exit: { opacity: 0, scale: 0.97, y: 8, transition: { duration: 0.14 } },
};

export const backdropVariants: Variants = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { duration: 0.2 } },
  exit: { opacity: 0, transition: { duration: 0.15 } },
};

export const rand = (min: number, max: number) => min + Math.random() * (max - min);
export const pick = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)]!;
