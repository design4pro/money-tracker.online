import { createFileRoute, useRouter } from '@tanstack/react-router';
import { BaseCurrencyChangeProvider } from '~/components/base-currency-change';
import { BaseCurrencyForm } from '~/components/base-currency-form';
import { CreditLimitSettingForm } from '~/components/credit-limit-setting-form';
import { UserCurrenciesForm } from '~/components/user-currencies-form';
import { getSettingsFn, listCurrenciesFn } from '~/server/api';

export const Route = createFileRoute('/_app/settings/')({
  loader: async () => {
    const [settings, currencies] = await Promise.all([getSettingsFn(), listCurrenciesFn()]);
    return { settings, currencies };
  },
  head: () => ({ meta: [{ title: 'Settings - money-tracker.online' }] }),
  component: SettingsPage,
});

function SettingsPage() {
  const { settings, currencies } = Route.useLoaderData();
  const router = useRouter();
  return (
    <>
      <h1 className="mb-6 text-2xl font-semibold">Settings</h1>
      <BaseCurrencyChangeProvider initial={settings.baseCurrencyChange}>
        <BaseCurrencyForm currencies={currencies} baseCurrencyCode={settings.baseCurrencyCode} />
      </BaseCurrencyChangeProvider>
      <CreditLimitSettingForm
        includeCreditLimit={settings.includeCreditLimitInStats}
        onSaved={() => router.invalidate()}
      />
      <UserCurrenciesForm
        currencies={currencies}
        selected={settings.currencyCodes}
        onSaved={() => router.invalidate()}
      />
    </>
  );
}
