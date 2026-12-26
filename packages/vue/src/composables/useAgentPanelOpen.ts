import { computed, ref, type ComputedRef } from 'vue';
import type { AgentPanelOptions } from '../components/DocxEditor/types';

export interface UseAgentPanelOpenReturn {
  /** Whether the panel is open. Always false when no `agentPanel` options are supplied. */
  isOpen: ComputedRef<boolean>;
  /** Request an open/closed state; notifies `agentPanel.onOpenChange` in both modes. */
  setOpen: (next: boolean) => void;
}

/**
 * Open-state control for the `agentPanel` prop. Mirrors React's
 * `DocxEditor.tsx` logic: controlled when `agentPanel.open` is defined,
 * otherwise the editor owns the state; `onOpenChange` fires in both modes.
 */
export function useAgentPanelOpen(
  getAgentPanel: () => AgentPanelOptions | undefined
): UseAgentPanelOpenReturn {
  const internalOpen = ref(false);
  const isControlled = () => getAgentPanel()?.open !== undefined;
  const isOpen = computed(() => {
    const options = getAgentPanel();
    if (!options) return false;
    return isControlled() ? !!options.open : internalOpen.value;
  });

  function setOpen(next: boolean) {
    getAgentPanel()?.onOpenChange?.(next);
    if (!isControlled()) internalOpen.value = next;
  }

  return { isOpen, setOpen };
}
