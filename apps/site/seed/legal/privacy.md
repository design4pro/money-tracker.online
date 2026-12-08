---
title: Privacy Policy
description: What personal data money-tracker.online processes, why, how long it is kept and your rights.
---

Last updated: [EFFECTIVE DATE]

This policy explains what personal data we process when you visit money-tracker.online or use the hosted app at app.money-tracker.online (together, the service), why we process it, and what you can do about it.

The software is open source. If someone else hosts a copy of it, that operator is responsible for the data in that copy, and this policy does not apply to it.

## Who is responsible

The controller of your personal data is DESIGN4PRO:

- Registered name: [REGISTERED COMPANY NAME]
- Registered address: [REGISTERED ADDRESS]
- Registry and tax numbers: [REGISTRY AND TAX NUMBERS]

For anything about your personal data, write to [privacy@money-tracker.online](mailto:privacy@money-tracker.online).

## What we process

### Account and sign-in data

- Your name, your email address and whether that address is verified.
- The address of your profile picture, if you signed up with Google or GitHub.
- If you sign up with a password, a salted hash of the password. We do not store the password itself.
- When the account was created and last changed.
- One-time records used to reset your password or complete a social sign-in. The links we email you to verify your address or reset your password stay valid for 1 hour.

### Sign-in with Google or GitHub

You can use these instead of a password, where the sign-in screen offers them.

- From Google we request the `openid`, `email` and `profile` scopes: your Google account identifier, name, email address, whether it is verified, and the address of your profile picture.
- From GitHub we request the `read:user` and `user:email` scopes: your GitHub account identifier, name or user name, the email addresses on your account (we keep one of them, normally the primary one) and the address of your profile picture.

We also store the tokens the provider returns to us at sign-in and the scopes they cover. We use this data only to create your account and sign you in. We do not read your mail, files, contacts, calendar or repositories, we do not sell this data, and we do not use it for advertising. We never receive your Google or GitHub password.

### Session data

For each signed-in session we store a session token, when it was created and when it expires, and the IP address and browser description (user agent) of the sign-in, where they are available.

### Your financial data

What you enter or import: accounts and balances; transactions with their amounts, currencies, dates and notes; transfers and splits; categories, payees and tags; budgets, goals and recurring payments; the history of your imports; and your settings, such as your base currency, dashboard layout and the assumptions you enter for the financial independence figures.

The service does not connect to your bank. When you import a CSV file or restore a backup, its contents become part of your data. Notes and names are free text, so please do not put sensitive information about yourself or other people in them.

### Technical logs

Our servers run on Cloudflare, which records requests to the website and the app. A record can include the time, the address requested (which can contain search or filter values), the response status, your IP address, an approximate location derived from it and your browser description. The app also writes error and maintenance messages, which can include internal identifiers such as your user ID.

### Messages you send us

If you write to us, we process your email address and what you send.

## Why we process it, and on what legal basis

| Purpose                                                        | Data                                         | Legal basis (GDPR Article 6(1))                                                |
| -------------------------------------------------------------- | -------------------------------------------- | ------------------------------------------------------------------------------ |
| Creating your account and providing the service                | Account, sign-in, session and financial data | Performance of our contract with you, point (b)                                |
| Sending verification and password reset emails                 | Name and email address                       | Performance of our contract with you, point (b)                                |
| Keeping the service secure, preventing abuse and fixing faults | Session data, IP address, technical logs     | Our legitimate interest in a working and secure service, point (f)             |
| Answering your messages and requests                           | Your messages and the data they concern      | Legal obligation, point (c), or our legitimate interest in replying, point (f) |
| Establishing or defending legal claims                         | The data relevant to the claim               | Our legitimate interest, point (f)                                             |

You do not have to give us any data, but we cannot create an account without a name and an email address, together with a password or a Google or GitHub sign-in.

We do not make decisions about you by automated means that have legal or similarly significant effects, and we do not profile you.

## No advertising, analytics or tracking

The code of the website and the app includes no advertising, analytics or error tracking service. We do not sell your personal data.

## Who else receives data

- **Cloudflare** hosts the service: it runs the website and the app, stores the database (Cloudflare D1 and Durable Objects) and keeps the technical logs.
- **Resend** delivers our verification and password reset emails. It receives your email address and the content of the message, which includes your name and the link.
- **Google** or **GitHub**, if you choose to sign in with them, learn that you are signing in to this service. They process your data under their own privacy policies.
- **Public authorities**, where the law requires us to disclose data.

Exchange rates are European Central Bank reference rates, which our server downloads from the Frankfurter service. That request carries no data about you.

## Transfers outside the European Economic Area

Cloudflare, Resend, Google and GitHub operate internationally, so your data may be processed outside the European Economic Area. Safeguards for these transfers: [INTERNATIONAL TRANSFER SAFEGUARDS]. You can ask us for details at the address above.

## How long we keep it

- **Account and financial data:** until you delete your account. We do not delete inactive accounts automatically.
- **Transactions you move to the trash:** you can restore them for 30 days. A daily job then deletes them permanently.
- **Sessions:** a session lasts 7 days and is extended while you use the app. Signing out deletes its record. The record of a session you never sign out of can remain after it expires, until you delete your account.
- **Demo accounts:** see below.
- **Database recovery history:** Cloudflare keeps a history of the database so it can be restored after a fault. Deleted data can remain in that history for up to 30 days.
- **Technical logs:** for the period Cloudflare’s logging service keeps them under our plan.
- **Messages you send us:** as long as needed to deal with them and with any claim that may follow.
- **Copies held by providers:** emails delivered through Resend, and log entries that contain your user ID, are not removed when you delete your account. They are kept for the providers’ retention periods.

## Demo accounts

When the live demo is offered, one click creates a temporary account filled with sample data. We do not ask for your name or email address. The session records your IP address and browser description, where available, like any other, and your IP address is used to limit how often demos can be started. The demo account and everything in it is removed after 4 hours, or as soon as you sign out. If that removal fails, a daily job removes the account.

Starting a demo runs Cloudflare Turnstile, a check that tells people and automated programs apart. Our API passes your IP address to Cloudflare so that it can verify the result. Cloudflare processes the data of this check on our behalf, as our processor, and as a controller in its own right when it uses signals from the check to improve its bot detection. The [Turnstile Privacy Addendum](https://www.cloudflare.com/turnstile-privacy-policy/) describes what Turnstile collects and how it is used.

To limit the number of demos per day, we keep only a keyed hash of your IP address for that day, with the number of demos started from it, and not the address itself. The hash is deleted after that day, at the latest with the next daily maintenance run.

## Cookies and browser storage

Our code for the website at money-tracker.online sets no cookies for visitors and stores nothing in your browser. The app uses only what it needs to sign you in and to remember how you arranged the screen. Over HTTPS the names of the sign-in cookies start with `__Secure-`.

- `better-auth.session_token` (cookie): keeps you signed in. Lasts 7 days, extended while you use the app, or 4 hours for a demo.
- `better-auth.state` (cookie): protects a Google or GitHub sign-in while it is in progress. Lasts 5 minutes.
- `mt_sidebar` (cookie): remembers the sidebar, meaning whether it is open, its width, the open groups, and whether amounts and zero balances are hidden. Lasts 1 year.
- `sidebar_state` (cookie): remembers whether the sidebar is open. Lasts 7 days.
- `tsr-scroll-restoration-v1_3` (session storage): returns you to your scroll position. Lasts until you close the tab.

These are needed for what you ask the app to do, so we do not show a consent banner. You can delete or block them in your browser, but you cannot stay signed in without the sign-in cookie.

The page that starts a demo (`/demo`) also loads Cloudflare's check from `challenges.cloudflare.com`. That check may store data in your browser under Cloudflare's own address; we do not control that.

## Your rights

Under the GDPR you can ask us to:

- give you access to your personal data and a copy of it;
- correct data that is wrong or incomplete;
- delete your data;
- restrict how we use it;
- give you the data you provided in a portable format.

You can also **object** to processing based on our legitimate interests, for reasons connected with your particular situation.

You can do much of this yourself. In the app, open Settings, then Import and export, to download your transactions as CSV or a full JSON backup of your financial data, and to delete your account. Deleting your account removes your profile, sign-in methods, sessions and financial data from the live database at once, and cannot be undone. A one-time record, such as an unused password reset link that holds your internal user ID, can remain until it is cleared after it expires. The backup does not contain your profile or session data: ask us for those.

To use any other right, write to [privacy@money-tracker.online](mailto:privacy@money-tracker.online). We answer within one month; the GDPR lets us extend this for complex or numerous requests, and we will tell you if we do.

You can complain to a data protection authority. In Poland this is the President of the Personal Data Protection Office (Prezes Urzędu Ochrony Danych Osobowych), [uodo.gov.pl](https://uodo.gov.pl). You can also complain to the authority of the EU country where you live or work.

## Security

Access to financial data requires a signed-in session, and each request is limited to the data of that account. Sign-in cookies are not readable by scripts in the page. No system is completely secure; please use a password you do not use elsewhere.

## Children

The service is not meant for people under 16.

## Changes

We will update this page when what we do changes, and change the date at the top. If a change affects you significantly, we will tell you by email or in the app before it applies.
