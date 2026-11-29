// Canonical implementation lives in core — this module is a thin
// compatibility re-export so existing relative imports keep working.
// See ADR-001 (docs/arch-governance/decisions/ADR-001-canonical-core-pattern.md).
export { cn, type ClassValue } from '@xcrong/docx-editor-core/utils/cn';
