import { AnimatePresence, motion } from "framer-motion";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { BRAND, bouncy, pick, rand } from "../../lib/motion";

const COLORS = [BRAND.teal, BRAND.coral, BRAND.gold, BRAND.blue, "#7A5CFF"];
const SHAPES = ["circle", "square", "ribbon", "star"] as const;
const MESSAGES = [
  "Nice work!",
  "One less thing.",
  "Crushed it.",
  "Folded and done.",
  "Look at you go.",
  "Momentum!",
  "That's a wrap.",
  "Progress feels good.",
  "Another one down.",
  "Smooth.",
];

interface Particle {
  id: number;
  x: number;
  y: number;
  dx: number;
  dy: number;
  rotate: number;
  size: number;
  color: string;
  shape: (typeof SHAPES)[number];
  duration: number;
}

interface Toast {
  id: number;
  text: string;
  big: boolean;
}

export interface CelebrateOptions {
  big?: boolean;
  message?: string;
  /** Toast only, no confetti. */
  quiet?: boolean;
}

const Ctx = createContext<(opts?: CelebrateOptions) => void>(() => {});
export const useCelebrate = () => useContext(Ctx);

let nextId = 1;

/**
 * Confetti burst at the last pointer position plus a random cheer.
 * Each burst is different: angles, distances, shapes and colours are randomised.
 */
export function CelebrationProvider({ children }: { children: ReactNode }) {
  const [particles, setParticles] = useState<Particle[]>([]);
  const [toast, setToast] = useState<Toast | null>(null);
  const pointer = useRef({ x: window.innerWidth / 2, y: window.innerHeight / 2 });

  useEffect(() => {
    const track = (e: PointerEvent) => (pointer.current = { x: e.clientX, y: e.clientY });
    window.addEventListener("pointerdown", track, true);
    return () => window.removeEventListener("pointerdown", track, true);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.big ? 3200 : 2000);
    return () => clearTimeout(t);
  }, [toast]);

  const celebrate = useCallback((opts: CelebrateOptions = {}) => {
    if (opts.quiet) {
      setToast({ id: nextId++, text: opts.message ?? "", big: false });
      return;
    }
    const { x, y } = pointer.current;
    const count = opts.big ? 70 : 26;
    const burst: Particle[] = Array.from({ length: count }, () => {
      const angle = rand(0, Math.PI * 2);
      const dist = rand(opts.big ? 120 : 50, opts.big ? 320 : 150);
      return {
        id: nextId++,
        x,
        y,
        dx: Math.cos(angle) * dist,
        dy: Math.sin(angle) * dist - rand(20, 70),
        rotate: rand(-540, 540),
        size: rand(5, opts.big ? 12 : 9),
        color: pick(COLORS),
        shape: pick(SHAPES),
        duration: rand(0.7, 1.3),
      };
    });
    setParticles((p) => [...p, ...burst]);
    const ids = new Set(burst.map((b) => b.id));
    setTimeout(() => setParticles((p) => p.filter((q) => !ids.has(q.id))), 1500);
    setToast({ id: nextId++, text: opts.message ?? pick(MESSAGES), big: !!opts.big });
  }, []);

  return (
    <Ctx.Provider value={celebrate}>
      {children}
      {createPortal(
        <>
          <div
            aria-hidden="true"
            className="pointer-events-none fixed inset-0 z-[60] overflow-hidden"
          >
            {particles.map((p) => (
              <motion.span
                key={p.id}
                className="absolute block"
                style={{
                  left: p.x,
                  top: p.y,
                  width: p.shape === "ribbon" ? p.size * 0.5 : p.size,
                  height: p.shape === "ribbon" ? p.size * 1.8 : p.size,
                  background: p.color,
                  borderRadius: p.shape === "circle" ? 999 : p.shape === "ribbon" ? 2 : 3,
                  clipPath:
                    p.shape === "star"
                      ? "polygon(50% 0,61% 35%,98% 35%,68% 57%,79% 91%,50% 70%,21% 91%,32% 57%,2% 35%,39% 35%)"
                      : undefined,
                }}
                initial={{ x: 0, y: 0, scale: 0.4, opacity: 1, rotate: 0 }}
                animate={{
                  x: p.dx,
                  y: [0, p.dy, p.dy + 90],
                  scale: [0.4, 1.1, 0.9],
                  opacity: [1, 1, 0],
                  rotate: p.rotate,
                }}
                transition={{ duration: p.duration, ease: [0.15, 0.7, 0.3, 1] }}
              />
            ))}
          </div>
          <div className="pointer-events-none fixed inset-x-0 bottom-8 z-[61] flex justify-center">
            <AnimatePresence>
              {toast && (
                <motion.div
                  key={toast.id}
                  role="status"
                  initial={{ opacity: 0, y: 24, scale: 0.9 }}
                  animate={{ opacity: 1, y: 0, scale: 1, transition: bouncy }}
                  exit={{ opacity: 0, y: 12, scale: 0.95, transition: { duration: 0.18 } }}
                  className={`flex items-center gap-2.5 rounded-2xl px-4 py-2.5 text-sm font-semibold text-white shadow-[0_20px_40px_-16px_rgba(16,33,75,0.6)] ${
                    toast.big
                      ? "bg-gradient-to-r from-[#10214B] via-[#2F5D8A] to-[#4A8F9A] text-base"
                      : "bg-[#10214B]"
                  }`}
                >
                  <motion.span
                    aria-hidden="true"
                    animate={{ rotate: [0, -18, 14, -8, 0], scale: [1, 1.25, 1] }}
                    transition={{ duration: 0.7 }}
                    className="text-[#E9C46A]"
                  >
                    ✦
                  </motion.span>
                  {toast.text}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </>,
        document.body,
      )}
    </Ctx.Provider>
  );
}
