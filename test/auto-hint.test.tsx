import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it } from 'vitest';
import { ScheduleFields } from '@/components/recurring';
import { t } from '@/lib/i18n';

// What the form says about an automatic recurring depends on who records it.
function hint(mode: string) {
  localStorage.setItem('wealth:mode', mode);
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement('div');
  const root = createRoot(host);
  act(() =>
    root.render(
      <ScheduleFields
        value={{
          frequency: 'MONTHLY',
          day: 1,
          startsOn: '2026-12-01',
          endsOn: '',
          mode: 'AUTO',
        }}
        onChange={() => {}}
      />,
    ),
  );
  const text = host.textContent ?? '';
  act(() => root.unmount());
  return text;
}

afterEach(() => localStorage.clear());

it('saysTheDeviceRecordsItInLocalMode', () => {
  const text = hint('{"kind":"local"}');
  expect(text).toContain(t().mode.autoOnDevice);
  expect(text).not.toContain(t().mode.autoOnServer);
});

it('saysTheServerRecordsItInServerMode', () => {
  const text = hint('{"kind":"server","url":"https://w.example"}');
  expect(text).toContain(t().mode.autoOnServer);
  expect(text).not.toContain(t().mode.autoOnDevice);
});
