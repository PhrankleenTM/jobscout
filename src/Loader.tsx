// From Uiverse.io by dovatgabriel - https://uiverse.io/dovatgabriel/tidy-walrus-92
// MIT License, Copyright (c) dovatgabriel (Gabriel)
// Adapted to React and scoped as js-loader so it cannot collide with other styles.
import type { CSSProperties } from "react";

export default function Loader({ size = 24 }: { size?: number }) {
  return (
    <span
      className="js-loader"
      style={{ "--uib-size": `${size}px` } as CSSProperties}
      aria-hidden="true"
    >
      <span className="js-loader__dot" />
      <span className="js-loader__dot" />
      <span className="js-loader__dot" />
    </span>
  );
}
