/**
 * True when the site is built with `PUBLIC_DEMO_ENABLED=true`. Set it only where the linked app has `DEMO_ENABLED`
 * on, so the site never links to a demo that answers 404.
 */
export const demoEnabled = import.meta.env.PUBLIC_DEMO_ENABLED === 'true';
