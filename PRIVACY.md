# Privacy

Scouty B2B Prospector does one thing: when you press Capture on a lead's profile on a supported social
network, it reads that
person's profile and their recent posts, comments and reactions from the tab in front of you, and
sends that content to your Scouty workspace so Scouty can suggest how to approach them.

It reads only the pages of the person you capture: that person's six profile pages in your tab (the
profile, its experience and skills detail pages, and the posts, comments and reactions activity
pages), loaded as you would by clicking, and it makes no other request to the network. To read
longer posts and lists in full it presses only inline "see more" and "show more results" controls,
which the network's own page answers as it would for you. It never posts, likes, comments, follows,
connects or messages, and sends nothing to the network. It does not read your password, cookies,
messages, contacts or feed, and it reads nothing until you press Capture or Quick check. It reads one
person at a time. The only background work it does is finishing sending a capture you started (see "When"
below).

Two smaller things also happen only because of what you do. Once you have accepted the first-run
notice, opening the extension's window on a profile sends that profile's address (never its content)
to Scouty, to ask whether your workspace has a plan for that person; Scouty answers only for a person
your workspace has already captured, and the extension then shows the plan, with why now is a good
moment and each text ready to copy. While that plan is shown beside the profile, the extension asks
again when you come back to the tab and at most once a minute. Copy puts a text on your clipboard and
sends nothing. When you press Quick check,
it reads only the top of the profile page you are on (the name, headline and first sections) and
sends that to Scouty, which asks its AI provider how well the person fits your offer: no capture is
made, and neither Scouty nor your workspace keeps what was read.

When you write to the Scouty team with Send feedback or Report a problem, the extension sends your
message to Scouty with your Scouty account, the extension's version, your browser and the name of the
screen you were on (never anything read from the social network), and Scouty emails it to its team, who reply
to your account's address. On Scouty's own pages, the extension listens for one notice from the Scouty
app, that a plan changed there (it carries the profile's address and nothing else), so the plan shown
next to the profile is current when you come back; it reads nothing else of those pages.

To send captures to your workspace it signs you in to Scouty through your browser. This is the
one piece of authentication information it handles: a Scouty access token (and the refresh token
that renews it), stored only in the browser's extension storage and sent only to Scouty, for that
purpose only. It never reads your credentials for the network. You can disconnect in the extension or
revoke the connection in Scouty under Settings, Connected Apps. While a capture is being sent, its
content is held in the browser's memory so an interrupted upload can finish; it is never written to
disk and is gone as soon as Scouty confirms it or you close the browser.

Apart from that token, what it collects is about the person whose profile you capture: the text of their profile and
activity as the network shows it to you. This is sent only to Scouty, stored in your workspace,
processed by Scouty's AI provider to write suggestions, and deleted as described in Scouty's
privacy policy.

The same commitments apply in every browser the extension is offered for. The data it collects is:

- used only to provide the extension's single purpose described above, and never for anything
  else;
- not sold, and not transferred to anyone except as needed to provide that purpose (Scouty and its
  AI provider), to comply with the law, or as part of a merger or acquisition with notice to you;
- not used or transferred for advertising, including personalized or interest-based ads, and not
  used to decide anyone's creditworthiness or for lending;
- not read by people at Scouty, except with your permission, when needed for security or to
  investigate abuse, to comply with the law, or in aggregated and anonymized form for running the
  service.

The extension follows the Chrome Web Store User Data Policy, including its Limited Use
requirements, the Microsoft Edge Add-ons policies, and Mozilla's Add-on Policies.

Opening a profile is a profile view the person may see. Social networks
often don't allow automated tools like this one and may restrict accounts that use them. You use
this extension at your own risk.

## In detail

| Question | Answer |
| --- | --- |
| Which pages are read | Six pages of the one person you chose: the profile, its experience and skills detail pages, and the posts, comments and reactions activity pages. A Quick check reads only the top of the profile page you are on. Never the contact-info overlay, your messages, your feed or any other page. |
| When | Only after you press Capture or Quick check, in the tab you are looking at. Opening the extension's window on a profile (once the first-run notice was accepted) sends only that profile's address, to ask whether Scouty has a plan for that person; a plan shown beside the profile asks again when you return to the tab and at most once a minute. Nothing is ever read in the background. The only background work is finishing a capture you started: if sending it fails (for example while you are offline), the extension keeps what was already read, in memory, and tries sending it again while the browser stays open, for up to 20 minutes; after that it is deleted. |
| Where it is sent | Only to the Scouty app (`https://scouty.to`). The extension has no other network destination and sends no analytics. A message you write with Send feedback or Report a problem goes there too, and on to the Scouty team by email. |
| What is stored in the browser | Your Scouty connection, which is authentication information: a short-lived Scouty access token in memory and a refresh token in the extension's local storage, both in the browser's extension storage only and sent only to Scouty. Also the fact that you accepted the first-run notice; for the browser session only, Scouty's last answers about the profiles you opened, the last Quick check result, and a feedback message you started but did not send (all gone when the browser closes). Captured content is held in memory only while it is being sent. |
| Data types declared to the stores | Website content and personally identifying information (the captured person's profile and activity), and authentication information (the Scouty access token and refresh token above). Chrome Web Store data usage: "Personally identifiable information", "Website content" and "Authentication information". Firefox `data_collection_permissions`: `websiteContent`, `personallyIdentifyingInfo` and `authenticationInfo`. |
| Permissions | `scripting` to read the page you chose; `storage` for the items above; `identity` to sign you in to Scouty; `alarms` to try sending a capture you started again after a failure, even when the browser has paused the extension's background; access to the supported network's profile pages (`/in/*`, the only pages read; the manifest's host permission names the site) and to the Scouty origin (the only place data is sent; on its pages the extension also listens for the app's "plan changed" notice, and reads nothing else). |
| Remote code | None. Everything the extension runs is in the package. |

This text needs legal sign-off before the extension is listed in a store (see RELEASE.md).
