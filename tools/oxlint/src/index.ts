import { eslintCompatPlugin } from '@oxlint/plugins';

import { moneyNoFloat } from './money-no-float.ts';
import { noErrorTextParsing } from './no-error-text-parsing.ts';

export default eslintCompatPlugin({
  meta: { name: 'mt' },
  rules: {
    'money-no-float': moneyNoFloat,
    'no-error-text-parsing': noErrorTextParsing,
  },
});
