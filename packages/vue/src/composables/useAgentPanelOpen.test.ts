import { describe, test, expect, mock } from 'bun:test';
import { shallowRef } from 'vue';
import { useAgentPanelOpen } from './useAgentPanelOpen';
import type { AgentPanelOptions } from '../components/DocxEditor/types';

/**
 * Parity with the React adapter's agentPanel open-state logic in
 * `DocxEditor.tsx` (controlled when `open` is defined, uncontrolled otherwise,
 * `onOpenChange` fires in both modes, no panel when the prop is omitted).
 */
describe('useAgentPanelOpen', () => {
  const render = () => null;

  test('omitted agentPanel: always closed and writes are a no-op', () => {
    const panel = shallowRef<AgentPanelOptions | undefined>(undefined);
    const { isOpen, setOpen } = useAgentPanelOpen(() => panel.value);

    expect(isOpen.value).toBe(false);
    setOpen(true);
    expect(isOpen.value).toBe(false);
  });

  test('uncontrolled: owns state and reports through onOpenChange', () => {
    const onOpenChange = mock((_v: boolean) => {});
    const panel = shallowRef<AgentPanelOptions | undefined>({ render, onOpenChange });
    const { isOpen, setOpen } = useAgentPanelOpen(() => panel.value);

    expect(isOpen.value).toBe(false);

    setOpen(true);
    expect(isOpen.value).toBe(true);
    expect(onOpenChange).toHaveBeenLastCalledWith(true);

    setOpen(false);
    expect(isOpen.value).toBe(false);
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
  });

  test('uncontrolled: works without an onOpenChange callback', () => {
    const panel = shallowRef<AgentPanelOptions | undefined>({ render });
    const { isOpen, setOpen } = useAgentPanelOpen(() => panel.value);

    setOpen(true);
    expect(isOpen.value).toBe(true);
  });

  test('controlled: prop is the source of truth; writes only notify', () => {
    const onOpenChange = mock((_v: boolean) => {});
    const panel = shallowRef<AgentPanelOptions | undefined>({ render, open: false, onOpenChange });
    const { isOpen, setOpen } = useAgentPanelOpen(() => panel.value);

    expect(isOpen.value).toBe(false);

    setOpen(true);
    expect(onOpenChange).toHaveBeenLastCalledWith(true);
    expect(isOpen.value).toBe(false);

    // Consumer honors the change.
    panel.value = { render, open: true, onOpenChange };
    expect(isOpen.value).toBe(true);
  });

  test('controlled false overrides any internal state', () => {
    const panel = shallowRef<AgentPanelOptions | undefined>({ render });
    const { isOpen, setOpen } = useAgentPanelOpen(() => panel.value);
    setOpen(true);
    expect(isOpen.value).toBe(true);

    panel.value = { render, open: false };
    expect(isOpen.value).toBe(false);
  });
});
