import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { HideAmountsButton, HideAmountsProvider, useHideAmounts } from '~/components/hide-amounts';
import { Money } from '~/components/money';
import { GroupTotal } from '~/components/sidebar-accounts';
import { SidebarProvider } from '~/components/ui/sidebar';

function Hidden({ children }: { children: ReactNode }) {
  return <HideAmountsProvider initialHidden>{children}</HideAmountsProvider>;
}

afterEach(() => {
  document.cookie = 'mt_sidebar=; path=/; max-age=0';
});

describe('Money while amounts are hidden', () => {
  it('prints four dots for the eye and "amount hidden" for screen readers, with no figure or currency', () => {
    const { container } = render(
      <Hidden>
        <Money amount="-1234.5" currency="USD" />
      </Hidden>,
    );
    const money = container.querySelector('[data-slot="money"]')!;
    expect(money.textContent).toBe('••••amount hidden');
    expect(money.textContent).not.toMatch(/\d|USD/);
    expect(money).toHaveAttribute('data-masked');
    expect(within(money as HTMLElement).getByText('••••')).toHaveAttribute('aria-hidden', 'true');
    expect(within(money as HTMLElement).getByText('amount hidden')).toHaveClass('sr-only');
  });

  it.each([
    ['a negative level', { amount: '-5' }],
    ['an income flow', { amount: '5', flow: 'in' as const }],
    ['a positive change', { amount: '5', change: true }],
  ])('drops the colour of %s', (_, props) => {
    const { container } = render(
      <Hidden>
        <Money currency="USD" {...props} className="text-destructive" />
      </Hidden>,
    );
    const money = container.querySelector('[data-slot="money"]')!;
    expect(money).toHaveClass('text-subtle');
    expect(money).not.toHaveClass('text-destructive');
    expect(money).not.toHaveClass('text-success');
  });

  it("keeps the caller's layout classes", () => {
    const { container } = render(
      <Hidden>
        <Money amount="5" currency="USD" className="text-right min-w-24" />
      </Hidden>,
    );
    expect(container.querySelector('[data-slot="money"]')).toHaveClass('text-right', 'min-w-24', 'text-subtle');
  });

  it('prints the figure outside a provider', () => {
    const { container } = render(<Money amount="1234.5" currency="USD" />);
    expect(container.textContent).toMatch(/USD\s1,234\.50/);
    expect(container.querySelector('[data-slot="money"]')).not.toHaveAttribute('data-masked');
  });
});

describe('GroupTotal while amounts are hidden', () => {
  it('leaves out "≈" and "approximately"', () => {
    const { container } = render(
      <Hidden>
        <GroupTotal total={{ amount: '1234', currency: 'PLN', approx: true }} />
      </Hidden>,
    );
    expect(container.textContent).not.toContain('≈');
    expect(container.textContent).not.toContain('approximately');
    expect(container.textContent).toContain('amount hidden');
  });
});

describe('useHideAmounts', () => {
  it('shows amounts and ignores changes outside a provider', async () => {
    function Probe() {
      const { hidden, setHidden } = useHideAmounts();
      return (
        <button type="button" onClick={() => setHidden(true)}>
          {hidden ? 'hidden' : 'shown'}
        </button>
      );
    }
    render(<Probe />);
    await userEvent.click(screen.getByRole('button'));
    expect(screen.getByRole('button')).toHaveTextContent('shown');
    expect(document.cookie).not.toContain('ha%3A');
  });
});

describe('HideAmountsButton', () => {
  it('says what a click does, masks every amount and stores the choice', async () => {
    const { container } = render(
      <SidebarProvider>
        <HideAmountsProvider initialHidden={false}>
          <HideAmountsButton />
          <Money amount="12.5" currency="USD" />
        </HideAmountsProvider>
      </SidebarProvider>,
    );
    const button = screen.getByRole('button', { name: 'Hide amounts' });
    expect(button).not.toHaveAttribute('aria-pressed');
    expect(container.textContent).toMatch(/USD\s12\.50/);

    await userEvent.click(button);
    expect(button).toHaveAccessibleName('Show amounts');
    expect(container.querySelector('[data-slot="money"]')).toHaveAttribute('data-masked');
    expect(container.textContent).not.toMatch(/12\.50/);
    expect(document.cookie).toContain('ha%3A1');

    await userEvent.click(button);
    expect(button).toHaveAccessibleName('Hide amounts');
    expect(container.textContent).toMatch(/USD\s12\.50/);
    expect(document.cookie).toContain('ha%3A0');
  });
});
