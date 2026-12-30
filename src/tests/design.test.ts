import { readFileSync } from 'node:fs';
import { it, expect } from 'vitest';

const globalCss = readFileSync(new URL('../index.css', import.meta.url), 'utf8');
const financeCss = readFileSync(new URL('../features/finance/finance.css', import.meta.url), 'utf8');
const pwaPlugin = readFileSync(new URL('../../build/pwa-plugin.ts', import.meta.url), 'utf8');

it('defines the fintech palette, typography and responsive budget card layouts', () => {
  expect(globalCss).toContain('--c-bg: 245 247 246');
  expect(globalCss).toContain('--c-accent: 24 58 55');
  expect(globalCss).toContain('--c-positive: 57 131 110');
  expect(globalCss).toContain('--c-warning: 212 154 69');
  expect(globalCss).toContain('--c-danger: 200 89 89');
  expect(globalCss).toContain('--font-body:');
  expect(globalCss).toContain('--radius-card: 16px');
  expect(financeCss).toContain('grid-template-columns: repeat(2, minmax(0, 1fr))');
  expect(financeCss).toContain('@media (max-width: 660px)');
  expect(financeCss).toContain('grid-template-columns: 1fr');
  expect(financeCss).toContain('font-variant-numeric: tabular-nums');
  expect(financeCss).toContain('.dark .finance');
});

it('includes push notifications, click-through navigation and badge handling in the service worker', () => {
  expect(pwaPlugin).toContain("self.addEventListener('push'");
  expect(pwaPlugin).toContain("self.addEventListener('notificationclick'");
  expect(pwaPlugin).toContain('setAppBadge');
  expect(pwaPlugin).toContain('clearAppBadge');
});
