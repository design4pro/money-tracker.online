/** The parts of the site's content that stay in code: an editor words around them but cannot change them. */

const github = 'https://github.com/design4pro/money-tracker.online';

/** Links the code depends on. The AGPL source and license links are among them. */
export const codeUrls = {
  github,
  license: `${github}/blob/main/LICENSE`,
  /** The app's sign-in route opened on its sign-up form. */
  signUp: 'https://app.money-tracker.online/login?mode=sign-up',
  /** The app's route that starts a demo account. Linked only when `demoEnabled` (`~/lib/demo`). */
  demo: 'https://app.money-tracker.online/demo',
} as const;

export const repository = {
  license: 'AGPL-3.0',
  /** `owner/name`, for the repository figures. */
  name: 'design4pro/money-tracker.online',
  cloneCommand: `git clone ${github}`,
} as const;

/** The screenshots in src/assets/screenshots, written by `pnpm -F @mt/site screenshots`. */
export const screenshotNames = ['overview', 'spending'] as const;
export type ScreenshotName = (typeof screenshotNames)[number];

export function screenshotFile(name: ScreenshotName, scheme: 'light' | 'dark', size: 'desktop' | 'mobile'): string {
  return `${name}-${scheme}-${size}.webp`;
}

/** The icons a feature card can have (`FeatureIcon.tsx`). */
export const iconNames = ['globe', 'wallet', 'target', 'repeat'] as const;
export type IconName = (typeof iconNames)[number];
