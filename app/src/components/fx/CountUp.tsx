import { animate, useMotionValue, useTransform, motion } from "framer-motion";
import { useEffect } from "react";

/** Number that springs to its new value whenever it changes. */
export default function CountUp({
  value,
  suffix = "",
  className,
}: {
  value: number;
  suffix?: string;
  className?: string;
}) {
  const mv = useMotionValue(value);
  const text = useTransform(mv, (v) => `${Math.round(v)}${suffix}`);

  useEffect(() => {
    const controls = animate(mv, value, { type: "spring", stiffness: 120, damping: 20 });
    return () => controls.stop();
  }, [mv, value]);

  return <motion.span className={className}>{text}</motion.span>;
}
