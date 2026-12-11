import { eslintCompatPlugin } from '@oxlint/plugins';

import { doAlarmRunChecked } from './do-alarm-run-checked.ts';
import { effectLoadCleanup } from './effect-load-cleanup.ts';
import { moneyNoFloat } from './money-no-float.ts';
import { noErrorTextParsing } from './no-error-text-parsing.ts';
import { routerInvalidateSync } from './router-invalidate-sync.ts';

export default eslintCompatPlugin({
  meta: { name: 'mt' },
  rules: {
    'do-alarm-run-checked': doAlarmRunChecked,
    'effect-load-cleanup': effectLoadCleanup,
    'money-no-float': moneyNoFloat,
    'no-error-text-parsing': noErrorTextParsing,
    'router-invalidate-sync': routerInvalidateSync,
  },
});
