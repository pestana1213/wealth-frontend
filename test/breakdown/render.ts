import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';

// Renders into a detached node; rerender keeps the same root.
export function render(node: ReactNode) {
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  const container = document.createElement('div');
  const root = createRoot(container);
  act(() => root.render(node));
  return {
    container,
    rerender: (next: ReactNode) => act(() => root.render(next)),
  };
}
