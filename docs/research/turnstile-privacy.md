# Turnstile and the privacy policy (managed widget, no pre-clearance)

Date: 2026-12-08. Branch: `feat/demo-abuse-protection`. Sources: official Cloudflare pages and the public Turnstile loader script, all fetched 2026-12-08. Decision waiting: the privacy policy text (Q11 in `docs/plans/demo-abuse-protection.grill.md`).

## Question

For a Cloudflare Turnstile managed widget without pre-clearance: (1) what does it collect from the visitor, (2) does it set cookies or use browser storage, (3) how long does Cloudflare keep the data, (4) is Cloudflare a processor or a controller, and which page should a site's privacy policy cite? Also: what are the current test sitekeys and secret keys?

## Answer first

1. **Data:** client-side signals "such as" client IP address, TLS fingerprint, User-Agent header, sitekey and the associated origin. The list is given as examples, not as complete.
2. **Cookies and storage:** the documented output of a widget without pre-clearance is a token, not a cookie; `cf_clearance` is added only with pre-clearance. No official page found says that Turnstile sets no cookies and uses no storage, so the policy should not claim that on Cloudflare's authority.
3. **Retention:** no Turnstile retention period is published in the pages checked.
4. **Role:** both. Processor (the site operator is controller) for protecting the site; controller for using the same signals to improve Turnstile's bot detection. The page to cite is the Turnstile Privacy Addendum: https://www.cloudflare.com/turnstile-privacy-policy/ (last updated June 18, 2025).

## 1. Data collected

Facts:

- "Cloudflare Turnstile processes a variety of client-side signals (“Signals”) such as client IP address, TLS Fingerprint, User-Agent Header and Sitekey and associated origin. Cloudflare does not have the ability to directly identify any individuals from any of the Signals Turnstile collects, including IP addresses." [Addendum, section 3](https://www.cloudflare.com/turnstile-privacy-policy/).
- The purpose "is not to identify, profile or target any individuals but solely to detect and block bots". Addendum, section 4(i).
- The widget runs JavaScript challenges that gather signals about the visitor or browser environment: proof-of-work, proof-of-space, probing for web APIs, browser quirks and human behavior. [Turnstile overview](https://developers.cloudflare.com/turnstile/).
- "Turnstile does not access, store, or transmit user communications, form entries, or other page inputs." Same page.
- Managed mode picks between a non-interactive check and a checkbox based on the visitor's signals and risk level. [Widgets](https://developers.cloudflare.com/turnstile/concepts/widget/).
- Server-side validation takes an optional `remoteip` field, "The visitor's IP address". If our API sends it, that is our own transfer of the IP to Cloudflare. [Server-side validation](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/).

## 2. Cookies and browser storage

Facts:

- "By default, Turnstile issues a one-time use token to the visitor when they solve a Challenge via the widget." With pre-clearance enabled, "a `cf_clearance` cookie is issued to the visitor in addition to the default Turnstile token." Pre-clearance is off by default (`no_clearance`). [Clearance](https://developers.cloudflare.com/cloudflare-challenges/concepts/clearance/).
- The addendum's "Cookies" section (section 6) says the Signals are strictly necessary for detecting and blocking bots, and points to the [Cookie Policy](https://www.cloudflare.com/cookie-policy/) and the Turnstile developer docs. It does not list what Turnstile stores. The "strictly necessary" wording there is about the Signals.
- The Cookie Policy (last updated November 24, 2026) does not mention Turnstile. Its cookie list is about Cloudflare's own websites.
- The Cloudflare cookies reference lists `cf_clearance` and `cf_chl_rc_i`, `cf_chl_rc_ni`, `cf_chl_rc_m` as cookies "used by the Challenge Platform". It does not say whether an embedded Turnstile widget sets the `cf_chl_rc_*` ones. [Cloudflare cookies](https://developers.cloudflare.com/fundamentals/reference/policies-compliances/cloudflare-cookies/).
- The mobile WebView guide says: "Cookies and local storage not persisting between sessions can cause Turnstile to fail because it relies on these mechanisms to maintain state and track visitor behavior." [Mobile implementation](https://developers.cloudflare.com/turnstile/get-started/mobile-implementation/). It does not name the keys or cookies, or say which modes this applies to.
- Ephemeral IDs need "No cookies or local storage". That statement covers only that feature. [Ephemeral IDs](https://developers.cloudflare.com/turnstile/additional-configuration/ephemeral-id/).

Observed in the loader script ([api.js](https://challenges.cloudflare.com/turnstile/v0/api.js), which redirected to build `bf2c3846b6c1`, SHA-256 `a05704cfe1d8da94bcd0ecc9af86dcf32b559201bb95bbc0ca7fcbd621550153`):

- It contains no `document.cookie`, `sessionStorage` or `indexedDB` string.
- It contains one `localStorage.setItem` and one `localStorage.getItem`, for the key `_cftscs_<sitekey>`. Both run only when the render parameter `session-continuity-persist` is exactly `true`. These run on the embedding page, so under our own origin.
- That parameter does not appear in the Turnstile docs.

Inference:

- A widget rendered without `session-continuity-persist` should not write `localStorage` on our origin from this script. The script can change at any time.
- The loader says nothing about the widget iframe on `challenges.cloudflare.com`, whose code was not inspected. The WebView note suggests that it may use cookies or storage on Cloudflare's origin.

## 3. Retention

Facts:

- The Turnstile addendum states no retention period.
- The addendum is supplemental to the main policy, so the general rule applies: data is stored "for a period of time that is consistent with the business purposes" of the policy "or as long as needed to fulfill and comply with legal obligations". [Privacy Policy, section 11](https://www.cloudflare.com/privacypolicy/) (effective November 4, 2025).
- The customer DPA (version 6.4, effective April 3, 2026), Annex 1, gives the retention criterion for processor data: until the earlier of the end of the main agreement or the point where processing is no longer necessary. [DPA](https://www.cloudflare.com/cloudflare-customer-dpa/). Annex 1 does not name Turnstile.

Not retention periods, so do not quote them as such:

- Turnstile Analytics lookback of 7 days (free) or 30 days (Enterprise) is how far back the dashboard shows metrics. [Plans](https://developers.cloudflare.com/turnstile/plans/).
- Ephemeral IDs "expire within a few days". [Ephemeral IDs](https://developers.cloudflare.com/turnstile/additional-configuration/ephemeral-id/).

## 4. Role and what to cite

Facts:

- Processor: "Cloudflare is a data processor of Signals that we process to provide the Turnstile service to our customers", on behalf of website operators, "who are the data controllers". Visitors are told to contact the website operator to exercise rights over this processing. [Addendum, section 4(i)](https://www.cloudflare.com/turnstile-privacy-policy/).
- Controller: "Cloudflare is a data controller of Signals that we process to improve Turnstile’s bot detection capabilities." Addendum, section 4(ii).
- Lawful basis (EU and UK): the customer determines it for the processor part; Cloudflare relies on legitimate interests for the controller part. Addendum, section 5.
- The addendum also covers the Challenge Platform (section 2). Privacy contact: dpo@cloudflare.com.
- The DPA is incorporated by reference into the [Self-Serve Subscription Agreement](https://www.cloudflare.com/terms/).
- Citing the addendum is an explicit condition for [Invisible mode](https://developers.cloudflare.com/turnstile/concepts/widget/) and for [Offlabel](https://developers.cloudflare.com/turnstile/additional-configuration/offlabel/). No such condition for Managed mode was found.

Inference: the addendum is the page that describes both roles, so it is the one to link, whether or not Managed mode requires it. The main Privacy Policy links to it (section 18).

## 5. Test keys

Confirmed against [Testing](https://developers.cloudflare.com/turnstile/troubleshooting/testing/) (page modified 2026-11-05).

| Sitekey                    | Behavior                        | Widget    |
| -------------------------- | ------------------------------- | --------- |
| `1x00000000000000000000AA` | Always passes                   | Visible   |
| `2x00000000000000000000AB` | Always fails                    | Visible   |
| `1x00000000000000000000BB` | Always passes                   | Invisible |
| `2x00000000000000000000BB` | Always fails                    | Invisible |
| `3x00000000000000000000FF` | Forces an interactive challenge | Visible   |

| Secret key                            | Behavior                                               |
| ------------------------------------- | ------------------------------------------------------ |
| `1x0000000000000000000000000000000AA` | Always passes validation                               |
| `2x0000000000000000000000000000000AA` | Always fails validation                                |
| `3x0000000000000000000000000000000AA` | Returns "token already spent" (`timeout-or-duplicate`) |

- Test sitekeys work on any domain and produce `XXXX.DUMMY.TOKEN.XXXX`. Test secret keys accept only that token; production secret keys reject it.
- A successful test validation returns `hostname` `example.com` and no `action` or `cdata`.

## Unknown

- How long Cloudflare keeps Turnstile signals, in either role. Only Cloudflare can answer (dpo@cloudflare.com).
- The full list of signals.
- Which cookies or storage the widget iframe uses on `challenges.cloudflare.com` in Managed mode without pre-clearance. A browser check with a real sitekey would show what one visit stores; it was not run.
- What `session-continuity-persist` is for, and its stability, since it is undocumented.
