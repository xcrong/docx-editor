/**
 * SVG icon primitive - Material Symbols wrapper.
 *
 * Leaf module extracted from ./Icons so the icon registries
 * (./Icons, ./contextMenuIcons) can both depend on it without
 * forming an import cycle. No imports from either registry.
 */

import type { CSSProperties } from 'react';

export interface IconProps {
  size?: number;
  className?: string;
  style?: CSSProperties;
}

const defaultSize = 20;

// SVG wrapper for Material Symbols (viewBox 0 -960 960 960)
export function SvgIcon({
  size = defaultSize,
  className = '',
  style,
  children,
}: IconProps & { children: React.ReactNode }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 -960 960 960"
      fill="currentColor"
      className={className}
      style={{ display: 'inline-flex', flexShrink: 0, ...style }}
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}
