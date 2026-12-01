// Entry point required by wrangler; the spike is exercised through tests only.
export default { fetch: () => new Response('ledger-spike') };
