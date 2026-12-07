"use client";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import useMeasure from "react-use-measure";

/**
 * A button label that changes without the button jumping: the width springs
 * to the new text while the old text slides out and the new one in. After
 * JP's (dqnamo.com) "Dynamic Button" pattern; written here from scratch, as
 * his kitchen code carries no licence.
 *
 * Put it inside a Button. The text is the accessible name, so a screen
 * reader hears "Uploading 2 of 3" rather than a stale label.
 */
export default function DynamicLabel({ children }: { children: string }) {
  const [ref, bounds] = useMeasure();
  const reduce = useReducedMotion();
  return (
    <motion.span
      className="relative inline-flex overflow-hidden whitespace-nowrap"
      animate={{ width: bounds.width || "auto" }}
      transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 34 }}
    >
      <span ref={ref} className="invisible absolute whitespace-nowrap" aria-hidden>
        {children}
      </span>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={children}
          initial={reduce ? false : { y: 8, opacity: 0, filter: "blur(2px)" }}
          animate={{ y: 0, opacity: 1, filter: "blur(0px)" }}
          exit={reduce ? undefined : { y: -8, opacity: 0, filter: "blur(2px)" }}
          transition={{ duration: 0.18 }}
        >
          {children}
        </motion.span>
      </AnimatePresence>
    </motion.span>
  );
}
