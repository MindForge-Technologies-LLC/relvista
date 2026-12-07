import type { SVGProps } from "react";

/*
 * The handful of line icons the onboarding screens use. The project has no
 * icon package (every other icon is an imported SVG asset), and adding one
 * for twelve glyphs is not worth the dependency. 24px grid, 1.75 stroke,
 * currentColor, matching the rest of the interface.
 */
function icon(paths: React.ReactNode) {
  return function Icon(props: SVGProps<SVGSVGElement>) {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
        {...props}
      >
        {paths}
      </svg>
    );
  };
}

export const ArrowRight = icon(<path d="M5 12h14M13 6l6 6-6 6" />);
export const ArrowLeft = icon(<path d="M19 12H5M11 18l-6-6 6-6" />);
export const Check = icon(<path d="M5 12.5l4.5 4.5L19 7.5" />);
export const ChevronDown = icon(<path d="M6 9l6 6 6-6" />);
export const X = icon(<path d="M6 6l12 12M18 6L6 18" />);
export const Copy = icon(
  <>
    <rect x="9" y="9" width="11" height="11" rx="2" />
    <path d="M5 15V6a2 2 0 0 1 2-2h9" />
  </>,
);
export const Sparkles = icon(
  <>
    <path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z" />
    <path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" />
  </>,
);
export const FileSpreadsheet = icon(
  <>
    <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
    <path d="M14 3v5h5M8 13h8M8 17h8M12 11v8" />
  </>,
);
export const Database = icon(
  <>
    <ellipse cx="12" cy="5.5" rx="7" ry="2.5" />
    <path d="M5 5.5v13c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5v-13M5 12c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5" />
  </>,
);
export const UserPlus = icon(
  <>
    <circle cx="9" cy="8" r="3.5" />
    <path d="M3 20c.6-3.2 3-5 6-5s5.4 1.8 6 5M19 8v6M16 11h6" />
  </>,
);
export const RotateCcw = icon(
  <>
    <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
    <path d="M3 3v5h5" />
  </>,
);
