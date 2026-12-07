# Distribution routes for a free, MIT-licensed handwriting app (iPad first, plus desktop/Android), without paying for the Apple Developer Program

Research date: 2026-11-22. The user is in Germany (EU). Sources are mostly from 2025–2026. Anything older or not verified is flagged.

## 1. iOS/iPadOS: Home Screen web app (PWA), EU DMA history, alternative marketplaces, web distribution, Japan/US

### Takeaway
A Home Screen web app is the only iPad route that costs the developer $0 and lasts with no expiry. iPadOS 26 makes it easier than before: any site can be added as a web app, with no manifest or service worker needed. Every native route outside the App Store still needs the $99/year Apple Developer Program, including AltStore PAL, EU Web Distribution and Japan's marketplaces. The only exception is free-Apple-ID sideloading (see section 2).

### Cited Findings
**Home Screen web apps in iOS/iPadOS 26**
- In iOS 26 and iPadOS 26, adding a site to the Home Screen from Safari's share sheet opens it as a web app by default. Before, sites without a manifest or meta tag were saved as plain bookmarks. An "Open as web app" switch turns this off. — [heise](https://heise.de/-10749652)
- Apple describes the installability requirements as "zero conditions". A manifest is not required, but if present it is honoured (for example its icons). Apple says web apps on iOS and iPadOS never *need* service workers, though they can improve the experience. — [heise](https://heise.de/-10749652); also [WebKit WWDC25 post](https://webkit.org/?p=16993)
- The sources conflict slightly. A MacRumors how-to says the toggle appears only if the site supports web apps. WebKit's own announcement says every site added to the Home Screen opens as a web app by default. — [MacRumors how-to](https://www.macrumors.com/how-to/save-safari-bookmark-web-app-iphone-home-screen/) vs [WebKit](https://webkit.org/?p=16993)
- Storage: WebKit says Safari's 7-day eviction rule does not apply the same way to Home Screen web apps, which "have their own days of use counter". WebKit grants persistent-storage requests using heuristics, such as whether the site is opened as a Home Screen web app. On iOS/iPadOS 17+, a standalone web app has the same origin quota as in the browser. — [WebKit "Updates to Storage Policy"](https://webkit.org/?p=14403)
- Script-written cookies are still capped at 7 days (WebKit engineer, bug 237350). Developers report data loss in some versions, and Apple has published no single definitive document on this. — [WebKit Bugzilla 237350](https://bugs.webkit.org/show_bug.cgi?id=237350); [Apple Dev Forums](https://developer.apple.com/forums/thread/710157)

**EU DMA history of Home Screen web apps**
- In the iOS 17.4 betas (February 2024), Apple removed Home Screen web apps in the EU and cited DMA compliance. Apple did not want web apps running on non-WebKit engines. — [TechCrunch](https://techcrunch.com/2024/03/01/apple-reverses-decision-about-blocking-web-apps-on-iphones-in-the-eu/); [The Register](https://www.theregister.com/2024/03/02/apple_reverses_pwa_decision/)
- On 1 March 2024 Apple reversed the decision and kept Home Screen web apps in the EU, on the condition that they stay built on WebKit. The European Commission had said the removal was "neither required nor justified" under the DMA. — [MacRumors](https://www.macrumors.com/2024/03/01/apple-walks-back-decision-to-disable-eu-web-apps/); [9to5Mac](https://9to5mac.com/2024/03/01/apple-home-screen-web-apps-ios-17-eu/); [TechCrunch](https://techcrunch.com/2024/03/01/apple-reverses-decision-about-blocking-web-apps-on-iphones-in-the-eu/)
- Current status: the 2026 iOS 26 changes above (default web-app install) apply globally, EU included. I found no 2025–2026 report of any new EU restriction on Home Screen web apps. — [heise](https://heise.de/-10749652)

**EU alternative distribution (marketplaces and Web Distribution)**
- From 1 October 2026 (license agreement updated 18 August 2026), Apple replaced the per-install Core Technology Fee (€0.50 per install per year above a threshold) with a **Core Technology Commission (CTC) of 5% on digital transactions**. The Initial Acquisition Fee and Store Services Fee were removed. — [Apple: DMA and apps in the EU](https://developer.apple.com/support/dma-and-apps-in-the-eu/); [AltStore blog, 19 Oct 2026](https://blog.altstore.io/2026/10/19/big-changes-to-alternative-distribution.html)
- The AltStore blog says the "Alternative EU Terms Addendum" was folded into the standard Developer Program License Agreement, that there are "no more per-download fees", and that "a free app owes Apple nothing". — [AltStore blog](https://blog.altstore.io/2026/10/19/big-changes-to-alternative-distribution.html)
- Notarization applies to **all** iOS/iPadOS apps on every channel. It combines automated checks and human review against the Notarization Review Guidelines, and is submitted through App Store Connect, which requires a paid developer membership. Apple signs the alternative-distribution packages itself and can block apps found to contain malware. — [Apple DMA page](https://developer.apple.com/support/dma-and-apps-in-the-eu/)
- Operating a marketplace or using **Web Distribution** (installing from your own website) requires the Account Holder to agree to the license agreement. It also requires meeting at least one financial criterion: a Dun & Bradstreet score, being publicly traded, venture funding, a financial audit, an approved fee waiver (nonprofit, education or government), a USD 1M stand-by letter of credit, or 1 million first annual installs. A legal entity or EU establishment is no longer required. — [Apple DMA page](https://developer.apple.com/support/dma-and-apps-in-the-eu/)
- **AltStore PAL** (for developers): requires an Apple Developer Program membership ($99/year) and notarization through App Store Connect. The developer hosts the notarized package (ADP) on their own server and publishes a JSON "source". AltStore takes 0%, and Apple's 5% CTC applies only to sales. **AltStore Classic** needs no developer account and no notarization (see section 2). — [AltStore developer docs](https://developer.altstore.io/); [AltStore fees FAQ](https://faq.altstore.io/developers/fees)
- AltStore PAL became free for EU users (earlier it was €1.50/year + VAT; that figure is from my memory and was not re-verified). — [How-To Geek](https://www.howtogeek.com/altstore-pal-is-now-free-for-eu-users/)
- AltStore PAL is available in the EU, Japan and Brazil. — [GitHub issue summarizing PAL regions](https://github.com/ewanc26/inkwell/issues/156); [MacRumors Japan launch](https://www.macrumors.com/2025/12/18/altstore-japan-launch/)

**Japan (Mobile Software Competition Act)**
- With iOS 26.2 (announced 17 December 2025), Apple opened alternative app marketplaces in Japan, plus alternative payments and link-outs. Marketplaces must be authorized by Apple, apps must be notarized, and a 5% CTC applies to digital sales. — [Apple: Changes to iOS in Japan](https://developer.apple.com/support/app-distribution-in-japan); [Apple news](https://developer.apple.com/news/?id=074b3wzz); [Michael Tsai](https://mjtsai.com/blog/2025/12/18/japan-app-marketplaces-external-payments-new-fee-structure/)
- AltStore launched in Japan one day later. — [MacRumors](https://www.macrumors.com/2025/12/18/altstore-japan-launch/)

### Inferences
- For a maintainer who won't pay $99/year, AltStore PAL, EU Web Distribution and Japanese marketplaces are all **closed**: each needs a paid membership plus notarization. The October 2026 fee change removed the per-install fee risk but left the membership in place. A free app pays $0 CTC but still $99/year.
- Even with a paid account, EU Web Distribution looks unrealistic for an individual hobbyist. It requires one of the financial criteria (D&B score, audit, letter of credit, 1M installs), and the nonprofit fee waiver excludes individuals (section 3).
- A web app on iPadOS 26 is the realistic free iPad route. Users tap Share, then "Add to Home Screen", and the app launches full-screen with its own icon and no expiry. The main risks are storage durability (so Papery should call `navigator.storage.persist()` and offer export or sync) and WebKit-only feature gaps.
- In the EU, the 2024 episode shows Apple *can* move against web apps. Regulatory pressure reversed it, and nothing since suggests a new threat, but the risk is not zero.

### Gaps
- I did not research or verify Apple Pencil-specific web capabilities in iPadOS 26 Safari: pressure and tilt through Pointer Events, latency compared with PencilKit, palm rejection, and scribble interference. This is critical for a handwriting app and should be tested on a device.
- US changes: I found no 2025–2026 source showing a US route for installing iOS apps outside the App Store. The 2025 Epic v. Apple ruling concerned payment links, not distribution (from memory, not verified here).
- Japan: I found no confirmation of direct web downloads (outside a marketplace) for individuals.
- I could not verify the current price history of AltStore PAL for users from a primary source.

## 2. Sideloading with a free Apple ID (Xcode, SideStore/AltStore Classic, LiveContainer, Sideloadly, TrollStore)

### Takeaway
It works, and it costs $0 for both developer and user. But it is fragile and too technical for normal users: apps expire every 7 days, a free account can have 3 active apps, and refresh depends on a VPN trick. In 2026 an iOS 26.4 refresh breakage left users depending on nightly builds. TrollStore is dead for any current iPad.

### Cited Findings
- Free Apple ID signing: apps expire after 7 days and must be re-signed, with a maximum of 3 sideloaded apps at once. A paid account lasts a year and has no 3-app limit. — [Engadget](https://engadget.com/2315074/how-to-sideload-apps-ios-even-in-united-states/); [Sideloadly FAQ](https://sideloadly.io/faq)
- The 10 App IDs limit is described inconsistently. One source says it resets every 7 days (Apple Dev Forums thread "10 every 7 days"), and another mentions a 4-day reset plus a limit of 3 device UDIDs per 7 days. — [Apple Dev Forums](https://developer.apple.com/forums/thread/705834); [Corellium/Sideloadly doc](https://support.corellium.com/features/apps/sideloadly)
- **LiveContainer** runs unlimited guest apps inside one host app and App ID, so the 3-app/10-App-ID limit does not apply. Only one guest app runs at a time, and paid-only entitlements (push, iCloud, Siri) won't work. — [LiveContainer GitHub](https://github.com/LiveContainer/LiveContainer); [LiveContainer FAQ](https://livecontainer.github.io/docs/faq/other-questions)
- **SideStore on iOS 26.4**: issue #1174 ("ios26.4 can't refresh apps") and several follow-up issues (#1226, #1237, #1296) report that refresh failed. A maintainer said a fix was in the nightly branch. A 16 July comment in #1296 says it is fixed in the latest nightly, with release 0.6.4 to follow, and that the nightly must be installed through iLoader. Other workarounds included rebooting, re-enabling LocalDevVPN, and chaining a second IKEv2 VPN (unofficial). — [SideStore #1174](https://github.com/SideStore/SideStore/issues/1174); [#1296](https://github.com/SideStore/SideStore/issues/1296); [#1237](https://github.com/SideStore/SideStore/issues/1237); [#1226](https://github.com/SideStore/SideStore/issues/1226); [onejailbreak (secondary)](https://onejailbreak.com/blog/sidestore-fix-ios-26-4/)
- **AltStore Classic** charges developers nothing (0% AltStore, no Apple CTC) and needs no developer account. — [AltStore fees FAQ](https://faq.altstore.io/developers/fees); [AltStore developer docs](https://developer.altstore.io/)
- **TrollStore** supports only iOS 14.0 beta 2 through 16.6.1, plus 16.7 RC and 17.0. The README says "16.7.x (excluding 16.7 RC) and 17.0.1+ will NEVER be supported" unless a new CoreTrust bug is found. — [TrollStore GitHub](https://github.com/opa334/TrollStore)
- The older MacDirtyCow 3-app-limit bypass only works on iOS 14.0–16.1.2. — [Pen Test Partners](https://www.pentestpartners.com/security-blog/how-to-load-unsigned-or-fake-signed-apps-on-ios/)

### Inferences
- A non-technical user would need a computer for the first install (Sideloadly, AltServer or iLoader/pairing file), their own Apple ID, Developer Mode turned on, and a working VPN-based refresh every 7 days. If refresh fails, the app stops launching (its data stays on the device). That is not a realistic primary channel for normal users. It is fine as an optional route for power users who want a native build.
- The developer pays $0 but must ship an .ipa and support users through breakage. The iOS 26.4 episode shows Apple point releases can break refresh for months.
- I could not confirm whether SideStore 0.6.4 stable shipped by November 2026, so treat this route as "works via nightly, unstable".

### Gaps
- No confirmation whether SideStore 0.6.4 (stable) has been released, or of its status on iOS 26.5 and later.
- I did not separately verify Xcode personal-team behaviour on Xcode 26 (the limits are assumed to be the same as above).
- No sourced data on how AltStore Classic's AltServer-based refresh behaves on iOS 26.x.

## 3. Apple Developer Program fee waivers, and whether a sponsor or foundation could publish

### Takeaway
Individuals cannot get a fee waiver. Only legal-entity nonprofits, accredited education institutions and government bodies that sell no digital goods qualify. The workable alternative is for an existing recognised nonprofit (a German e.V. with Gemeinnützigkeit, for example) to publish Papery under its own account.

### Cited Findings
- Eligible: nonprofit organizations officially recognised by a relevant authority (IRS, or an EU register of charities), accredited educational institutions, and government entities. — [Apple fee waivers](https://developer.apple.com/help/account/membership/fee-waivers/)
- Explicitly **not eligible**: individuals, sole proprietors and single-person businesses. The applicant must be a legal entity. — [Apple fee waivers](https://developer.apple.com/help/account/membership/fee-waivers/)
- Applicants must not have signed the Paid Applications Agreement and must not sell digital goods or services in any app. — [Apple fee waivers](https://developer.apple.com/help/account/membership/fee-waivers/)
- An approved fee waiver also counts as one of the financial criteria for EU marketplaces and Web Distribution. An EU marketplace run by a fee-waiver organisation may only distribute apps from other fee-waiver developers. — [Apple DMA page](https://developer.apple.com/support/dma-and-apps-in-the-eu/); [Apple fee waivers](https://developer.apple.com/help/account/membership/fee-waivers/)

### Inferences
- The maintainer personally can't avoid the $99 through a waiver. A sponsor such as an existing nonprofit open-source umbrella org could enrol with a waiver and publish Papery to the App Store as the listed seller. A sponsor could also simply pay the $99 on a normal account. Either way the publisher of record (name shown in the App Store, responsible for review and compliance) would be that organisation.
- Founding a German e.V. just to get a waiver needs 7 founding members plus recognition of nonprofit status. That is heavy overhead for one app (general German law knowledge, not researched here).

### Gaps
- I found no source listing existing umbrella foundations that publish third-party FOSS iOS apps under their account, or what they require.
- The fee-waiver page gives no country list, and I could not confirm whether a German e.V. with Gemeinnützigkeit qualifies.

## 4. Android: APK on GitHub Releases, F-Droid, Obtainium, Google developer verification (2026)

### Takeaway
Developer verification is real and being rolled out. Enforcement started on 30 September 2026 in Brazil, Indonesia, Singapore and Thailand, and global expansion is planned from 2027 (a November 2026 report says starting January 2027). Germany is not enforced yet as of 22 November 2026. Once it is, an unregistered developer's APK can only be installed through ADB or a one-time "advanced flow" with a 24-hour wait. The free hobbyist account avoids that, but only for a small number of authorized devices (Google says 20). For public distribution, the realistic options are a $25 one-time verified account, or F-Droid plus staying unregistered and accepting the advanced-flow friction.

### Cited Findings
- **Google official help page**: verification goes live 30 September 2026 in Indonesia, Singapore and Thailand (the page as fetched lists these three; other sources add Brazil). Apps from unregistered developers become "unavailable for new installation" on certified devices in affected countries, and a global expansion is planned for 2027. — [Android Developer Console Help](https://support.google.com/android-developer-console/answer/16561738?hl=en)
- Account types: a **full distribution account costs $25** and requires identity verification (organisations need a free D-U-N-S number, which can take up to 28 days). A **limited distribution account is free, needs no government ID, and allows unlimited apps on up to 20 devices**, aimed at students, hobbyists and "closed groups of trusted users". — [Android Developer Console Help](https://support.google.com/android-developer-console/answer/16561738?hl=en); [Android Developers Blog, March 2026](https://android-developers.googleblog.com/2026/03/android-developer-verification.html)
- Device-limit conflict: a November 2026 blog says 50 devices, while Google's own pages say 20. Trust Google's figure. — [kunal-chowdhury.com (secondary)](https://www.kunal-chowdhury.com/2026/11/android-sideloading-changing-forever-2027.html) vs [Google Help](https://support.google.com/android-developer-console/answer/16561738?hl=en)
- Hobbyist accounts also require manual authorization of each device, according to secondary reporting. — [Android Authority](https://www.androidauthority.com/how-android-app-verification-works-3603559/)
- **Advanced flow** (March 2026 blog): a one-time process. The user enables Developer Mode, confirms they are not being coached, restarts and re-authenticates, **waits one day**, verifies with biometrics or PIN, and can then allow unverified installs for 7 days or indefinitely. A warning with "Install Anyway" still appears per app. — [Android Developers Blog](https://android-developers.googleblog.com/2026/03/android-developer-verification.html)
- ADB installs remain possible for developers and power users, and apps distributed by an organisation's store on managed devices are exempt. — [Google Help](https://support.google.com/android-developer-console/answer/16561738?hl=en)
- November 2026 report: Google confirmed on 19 November 2026 that global expansion starts January 2027. Scope covers Play, seven OEM stores and direct website APK downloads on certified Android 8+ devices. This is secondary, citing Gadgets Now, and I could not reach Google's original. — [kunal-chowdhury.com](https://www.kunal-chowdhury.com/2026/11/android-sideloading-changing-forever-2027.html)
- Timeline conflict: the help page says verification checks installs from the seven app stores in the initial phase, while the secondary source includes website APKs. The global date is also inconsistent across sources ("2027" vs "January 2027"). — sources above
- **F-Droid** (24 February 2026 open letter, via keepandroidopen.org) opposes verification and "unequivocally advise[s] against signing up for this program, now or ever". — [F-Droid blog](https://f-droid.org/en/2026/02/24/open-letter-opposing-developer-verification.html)
- **F-Droid inclusion**: the app must be FLOSS (MIT qualifies) and is built from source by F-Droid on a fully FLOSS toolchain. Google Play Services, Firebase, Crashlytics and proprietary tracking or ad SDKs are "strictly forbidden". Anti-features are labelled, and undisclosed ones lead to rejection. Apps should normally have been actively developed for 3 months, and there is no fixed inclusion timeline. A unique Application ID is required, ideally based on a domain the developer owns. — [F-Droid Inclusion Policy](https://f-droid.org/docs/Inclusion_Policy/)

### Inferences
- An F-Droid-built APK is signed by F-Droid (or by the developer, if using reproducible builds), and the verification rule targets the *developer/package*. Whether F-Droid-distributed apps by unregistered developers will hit the advanced flow is not settled. F-Droid's stance implies it will not register on developers' behalf.
- For Papery in Germany right now: GitHub Releases APK plus F-Droid plus Obtainium (which tracks GitHub releases) all work without friction until enforcement reaches the EU (2027). After that, every user of an unregistered build needs the one-day advanced flow once, which is plausible for enthusiasts and painful for normal users.
- The $25 one-time verified account is the cheapest way to make Android sideloading friction-free after 2027. It is a one-off cost, unlike Apple's yearly fee, but it requires giving Google a government ID.
- Papery as a PWA on Android (Chrome install) avoids all of this.

### Gaps
- I did not fetch Obtainium's docs. Its behaviour under verification is not confirmed, though it uses the system package installer, so it presumably falls under the same rules.
- I found no Google statement specifically on open-source or F-Droid exemptions. None appears in the official pages fetched.
- I could not find the primary Google source for the 19 November 2026 "January 2027" announcement. The Android Authority article was not fetched in full.
- Whether "Install Anyway" still applies per app after the advanced flow is enabled indefinitely is unclear in detail.

## 5. Desktop: unsigned app warnings (macOS, Windows), Flathub, Homebrew, winget vs. PWA

### Takeaway
On macOS, unsigned apps now take a buried "Open Anyway" trip through System Settings. Notarization needs the paid Apple account, and Homebrew is disabling casks that fail Gatekeeper (from September 2026). On Windows, signing costs about $150–300/year for an individual in Germany, because Microsoft's cheap Artifact Signing is not available to EU individuals, and even signed files trigger SmartScreen until they build reputation. A PWA skips all of this.

### Cited Findings
- **macOS Sequoia (15) and later**: Control-click no longer overrides Gatekeeper for apps that aren't correctly signed or notarized. Users must try to open the app, dismiss the block, go to System Settings → Privacy & Security → "Open Anyway", confirm, and authenticate. This is once per app. — [Apple Developer News](https://developer.apple.com/news/?id=saqachfa); [MacRumors](https://www.macrumors.com/2024/08/06/macos-sequoia-gatekeeper-security-change/); [Apple Mac User Guide](https://support.apple.com/en-lb/guide/mac-help/mchleab3a043/15.0/mac/15.5)
- Notarization is done through Apple's developer tools for Developer ID-signed apps, which requires the paid program. — [Eclectic Light "Living with(out) notarization"](https://eclecticlight.co/2024/10/01/living-without-notarization/) (2024; the paid-account requirement is from general knowledge and was not separately re-verified)
- **Homebrew**: version 5.0.0 (November 2025) deprecated casks without code signing and announced that all homebrew-cask casks failing Gatekeeper would be disabled in September 2026. Homebrew 6.0.0 (June 2026) said this was still on track. Disabled casks error on install and are removed one year later. `--no-quarantine` support is being removed. — [Homebrew 5.0.0](https://brew.sh/2025/11/12/homebrew-5.0.0); [Homebrew 6.0.0](https://brew.sh/2026/06/11/homebrew-6.0.0/); [Homebrew docs: Deprecating/Disabling](https://docs.brew.sh/Deprecating-Disabling-and-Removing); [Acceptable Casks](https://docs.brew.sh/Acceptable-Casks)
- **Windows**: Microsoft's Artifact Signing (formerly Trusted Signing) is open to organisations in the US, Canada, EU and UK, but **individual developers only in the US and Canada**. Others are pointed to OV certificates from CAs at roughly $150–300/year. Neither gives instant SmartScreen trust; new files warn until they build reputation. — [Microsoft Learn: code signing options](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options)
- User reports from mid-2026 describe SmartScreen warnings even on validated-identity signed releases (anecdotal). — [Microsoft Q&A](https://learn.microsoft.com/en-us/answers/questions/5929307/)

### Inferences
- An unsigned macOS build would be invisible to Homebrew (main tap) and painful for normal users. A PWA in Safari on macOS (Sonoma and later, "Add to Dock"), or in Chrome/Edge, avoids signing entirely.
- On Windows, an unsigned installer shows the SmartScreen "Windows protected your PC → More info → Run anyway" screen. That works but scares non-technical users. Signing doesn't fully fix it for a new publisher anyway.
- Flathub (Linux) needs no paid signing and is a natural free channel if a native/Electron/Tauri build exists.

### Gaps
- I did not research Flathub submission requirements and verification badges, winget manifest acceptance of unsigned installers, or SignPath.io free code signing for OSS. These are relevant for Windows and should be checked if a native desktop build is planned.
- I did not verify Artifact Signing's current eligibility list for late 2026 (the Microsoft page date is unknown).

## 6. Free static hosting for the PWA (GitHub Pages, Codeberg Pages, Cloudflare), custom domain, privacy, German legal notes

### Takeaway
All three options are free and support custom domains. GitHub Pages is the simplest with the clearest limits. Codeberg Pages has just migrated to a new backend (git-pages), and its old v2 server is closed to new users. Cloudflare now steers new static sites to Workers static assets rather than Pages. A non-commercial hobby site by a German private person is probably exempt from the Impressum duty (§5 DDG), but the line is fuzzy. Donations or ads can trigger it, so a minimal Impressum and privacy note is the safe default.

### Cited Findings
- **GitHub Pages limits**: published site at most 1 GB, soft bandwidth limit 100 GB/month, deploy timeout 10 minutes, soft limit of 10 builds/hour (not applied to custom Actions workflows), one user/org site per account. It is not to be used for running a business, e-commerce or commercial SaaS, or for handling sensitive transactions such as passwords or card numbers. — [GitHub Docs](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits)
- **Codeberg Pages**: serves `{user}.codeberg.page` or a custom domain. It now runs on the FOSS **git-pages** server, deployed via webhook to a `pages` branch or via Forgejo Actions. The legacy Pages Server v2 is closed to new users because of abuse, and existing v2 sites can migrate. — [Codeberg Docs](https://docs.codeberg.org/codeberg-pages/)
- **Cloudflare**: the docs recommend starting new projects on **Workers with static assets**, which Cloudflare calls its primary platform, and offer a migration guide from Pages. Static-asset requests on Workers are free. — [Cloudflare: migrate from Pages](https://developers.cloudflare.com/workers/static-assets/migrate-from-pages/); [Compatibility matrix](https://developers.cloudflare.com/workers/static-assets/compatibility-matrix); [Cloudflare blog](https://blog.cloudflare.com/full-stack-development-on-cloudflare-workers/)
- A secondary source claims Cloudflare "deprecated Pages in April 2025". I did not confirm this officially. — [vibecodingwithfred (secondary)](https://vibecodingwithfred.com/blog/pages-to-workers-migration/)
- **Impressum (§5 DDG)**: the DDG has replaced the TMG since 14 May 2024. The duty applies to "geschäftsmäßige" digital services (normally offered for payment). Purely private or family sites are exempt, but sites with even an indirect business purpose are covered, and ad revenue can trigger the duty. Violations can be fined up to €50,000. Journalistic-editorial content additionally triggers §18(2) MStV. — [IHK München](https://www.ihk-muenchen.de/de/Service/Recht-und-Steuern/Internetrecht/Impressum-im-Internet/); [e-recht24](https://e-recht24.de/artikel/datenschutz/209.html); [datenschutz-generator.de](https://datenschutz-generator.de/?p=15753); [LFK](https://lfk.de/impressumspflicht)

### Inferences
- For Papery: an offline-first PWA with no analytics, no cookies and no backend keeps the GDPR footprint minimal. However, all three hosts process visitor IP addresses in server logs. A short privacy note naming the host (GitHub/Microsoft in the US, Codeberg e.V. in Germany, Cloudflare in the US) is advisable. Codeberg is the most privacy-aligned choice for a German user, since it is a German nonprofit (general knowledge, not fetched).
- Distributing a free MIT app with no ads and no donations is probably "not geschäftsmäßig". Adding a donate or sponsor link moves it into the grey zone. A lawyer-free safe path is a minimal Impressum with a ladungsfähige address, possibly through an Impressum address service.
- A custom domain is free on all three hosts (domain registration costs extra). It also makes the PWA's origin portable: changing hosts later won't break users' installed Home Screen apps or their local storage, which is tied to the origin. This matters a lot for a local-data app.

### Gaps
- I did not fetch the privacy terms or log retention for GitHub Pages, Codeberg or Cloudflare, nor whether any of them sets cookies or tracking on served pages.
- I did not fetch Cloudflare's free-tier asset count and size limits, or Codeberg Pages' size limits and content policy (Codeberg generally expects free-software-related content).
- German legal points come from IHK and legal-guide sites, not court decisions. A clear source on whether a donation link alone triggers §5 DDG for a FOSS project was not found.
