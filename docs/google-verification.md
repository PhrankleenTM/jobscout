# Getting the Gmail connection verified by Google

The "Google hasn't verified this app" warning goes away only after Google reviews the
OAuth app. This is the checklist.

## 1. A domain you own (blocker)

Google's authorized-domain field needs a **top private domain** you control. A
`vercel.app` subdomain does not qualify because `vercel.app` belongs to Vercel.

You need something like `jobscout.ng`, `jobscout.com.ng` or any domain you own, added
to the app, and verified in Google Search Console. Until then verification cannot pass.

## 2. OAuth consent screen

Google Cloud Console -> APIs & Services -> OAuth consent screen.

- User type: **External**
- App name: `Job Scout`
- User support email: `franklyneziofor2020@gmail.com`
- App logo: optional
- Application home page: `https://<your-domain>`
- Privacy policy: `https://<your-domain>/privacy.html`
- Terms of service: `https://<your-domain>/terms.html`
- Authorized domains: `<your-domain>`
- Developer contact email: the same address

## 3. Scopes

Add only:

```
https://www.googleapis.com/auth/gmail.send
```

(`openid` and `email` are not sensitive and need no justification.)

### Scope justification (ready to paste)

> Job Scout is a job application assistant. Users connect their own Gmail account so
> that applications they have written and explicitly approved are sent from their own
> address. The app uses gmail.send only to send those approved messages. It does not
> read the user's mailbox with this scope. Users can disconnect at any time in Settings
> or at myaccount.google.com/permissions.

## 4. Demo video

Record a short screen capture (2 to 3 minutes) that:

1. Shows the public home page and the sign-in.
2. Opens Settings -> Sending email and presses **Connect Gmail**.
3. Shows the Google consent screen and the requested scope.
4. Returns to the app, shows "Gmail connected", and sends one test email.
5. Shows where to disconnect in Settings.

Upload it as unlisted on YouTube and paste the link in the verification form.

## 5. Submit

On the consent screen, press **Publish app**, then **Prepare for verification** and
submit. Keep test users added while you wait (Testing mode allows up to 100).

## 6. Meanwhile

Until Google approves, the platform sender (Job Scout address, user's address as
reply-to) needs no consent screen at all and is the smoother default for users.
