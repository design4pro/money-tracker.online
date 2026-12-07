import { defineLiveCollection } from 'astro:content';
import { emdashLoader } from 'emdash/runtime';

// `getEmDashEntry` reads every EmDash collection through this one.
export const collections = { _emdash: defineLiveCollection({ loader: emdashLoader() }) };
