/**
 * Toolbar primitives - button, group, separator and their prop types.
 *
 * Leaf module (no imports from ./Toolbar or ./ToolbarReview) so the review
 * rail can depend on the primitives without forming an import cycle.
 * Re-exported through ./Toolbar for backward compatibility of the
 * './components/Toolbar' deep path and the ui.ts public surface.
 */

import * as React from 'react';
import type { ReactNode } from 'react';
import { Button } from './Button';
import { Tooltip } from './Tooltip';
import { cn } from '../../lib/utils';
/**
 * Props for individual toolbar buttons
 */
export interface ToolbarButtonProps {
  /** Whether the button is in active/pressed state */
  active?: boolean;
  /** Whether the button is disabled */
  disabled?: boolean;
  /** Button title/tooltip */
  title?: string;
  /** Click handler */
  onClick?: () => void;
  /** Button content */
  children: ReactNode;
  /** Additional CSS class name */
  className?: string;
  /** ARIA label for accessibility */
  ariaLabel?: string;
  /** Explicit test id suffix (rendered as `toolbar-<testId>`) */
  testId?: string;
}

/**
 * Props for toolbar button groups
 */
export interface ToolbarGroupProps {
  /** Group label for accessibility */
  label?: string;
  /** Group content */
  children: ReactNode;
  /** Additional CSS class name */
  className?: string;
}

// ============================================================================
// PRIMITIVES
// ============================================================================

/**
 * Individual toolbar button with shadcn styling
 */
export function ToolbarButton({
  active = false,
  disabled = false,
  title,
  onClick,
  children,
  className,
  ariaLabel,
  testId: testIdProp,
}: ToolbarButtonProps) {
  const testId =
    testIdProp ||
    ariaLabel?.toLowerCase().replace(/\s+/g, '-') ||
    title
      ?.toLowerCase()
      .replace(/\s+/g, '-')
      // `[^()]` (not `[^)]`) so the run can't span unmatched `(` and
      // backtrack quadratically on a long parenthesis-heavy title.
      .replace(/\([^()]*\)/g, '')
      .trim();

  const handleMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
  };

  const button = (
    <Button
      variant="ghost"
      size="icon-sm"
      className={cn(
        // Hover + active states live in editor.css (.ep-toolbar-toggle); see
        // that rule for why they're not Tailwind utilities here.
        'ep-toolbar-toggle text-muted-foreground',
        disabled && 'opacity-30 cursor-not-allowed',
        className
      )}
      data-active={active ? 'true' : undefined}
      onMouseDown={handleMouseDown}
      onClick={disabled ? undefined : onClick}
      disabled={disabled}
      aria-pressed={active}
      aria-label={ariaLabel || title}
      data-testid={testId ? `toolbar-${testId}` : undefined}
    >
      {children}
    </Button>
  );

  if (title) {
    return <Tooltip content={title}>{button}</Tooltip>;
  }

  return button;
}

/**
 * Toolbar button group with modern styling
 */
export function ToolbarGroup({ label, children, className }: ToolbarGroupProps) {
  return (
    <div
      className={cn(
        'flex items-center gap-px px-1.5 border-r border-border/50 last:border-r-0 first:pl-0',
        className
      )}
      role="group"
      aria-label={label}
    >
      {children}
    </div>
  );
}

/**
 * Toolbar separator
 */
export function ToolbarSeparator() {
  return <div className="w-px h-6 bg-border mx-1.5" role="separator" />;
}
