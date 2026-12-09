// Shared motion: one easing and a few entrances, so every part of the dashboard moves the same way.
// Motion follows the computer's reduce-motion setting (MotionConfig in main.tsx).
import { AnimatePresence, motion, type HTMLMotionProps } from "motion/react";
import type { ReactNode } from "react";

export const EASE = [0.22, 1, 0.36, 1] as const;
export const QUICK = { duration: 0.18, ease: EASE };
export const SPRING = { type: "spring", stiffness: 420, damping: 34 } as const;

/** Fades and lifts in when it appears. */
export function Rise({ delay = 0, ...props }: HTMLMotionProps<"div"> & { delay?: number }) {
  return <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28, ease: EASE, delay }} {...props} />;
}

/** Children marked with StaggerItem come in one after another. */
export function Stagger({ as = "div", ...props }: HTMLMotionProps<"div"> & { as?: "div" | "ol" | "ul" }) {
  const Tag = motion[as] as typeof motion.div;
  return <Tag initial="hidden" animate="shown" variants={{ shown: { transition: { staggerChildren: 0.04 } } }} {...props} />;
}

export const staggerItem = {
  hidden: { opacity: 0, y: 10 },
  shown: { opacity: 1, y: 0, transition: { duration: 0.3, ease: EASE } },
};

/** Shows or hides its child with a fade and height change, so the page below slides instead of jumping. */
export function Reveal({ show, children }: { show: boolean; children: ReactNode }) {
  return (
    <AnimatePresence initial={false}>
      {show ? (
        <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.22, ease: EASE }} className="overflow-hidden">
          {children}
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
