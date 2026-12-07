import styles from "./guide-cursors.module.css";

/**
 * Four labelled "teammate" cursors drifting across the hero, after the
 * multiplayer-cursor hero on claude-seo.md. They name who works in a sales
 * workspace, and every path passes over the two actions under the headline,
 * so the eye is walked to "Start free" / "Open workspace" rather than only
 * entertained.
 *
 * CSS only: the landing page stays a server component and the headline is
 * not delayed by hydration. Decorative — aria-hidden, never takes a click,
 * hidden on narrow screens where it would sit on the copy, and off for
 * anyone who asks for reduced motion.
 *
 * Positions are container units (cqw/cqh) of the hero copy block, so a path
 * that aims at the buttons still meets them at any window width.
 */
const CURSORS = [
  { label: "Rep", color: "var(--primary)", path: "a", seconds: 18 },
  { label: "Manager", color: "#927bda", path: "b", seconds: 22 },
  { label: "Forecast", color: "#6ba99c", path: "c", seconds: 26 },
  { label: "Renewals", color: "#e0a458", path: "d", seconds: 30 },
] as const;

export default function GuideCursors() {
  return (
    <div className={styles.layer} aria-hidden>
      {CURSORS.map((c) => (
        <div
          key={c.label}
          className={`${styles.cursor} ${styles[c.path]}`}
          style={{ animationDuration: `${c.seconds}s` }}
        >
          <svg width="16" height="18" viewBox="0 0 20 22" fill="none">
            <path
              d="M2 2L18 10L10 12L6 20L2 2Z"
              fill={c.color}
              stroke="#0a0a0a"
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
          </svg>
          <span className={styles.tag} style={{ background: c.color }}>
            {c.label}
          </span>
        </div>
      ))}
    </div>
  );
}
