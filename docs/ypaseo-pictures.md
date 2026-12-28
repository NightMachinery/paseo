# Pictures from the internet

An address can carry anything: `![](https://some.host/x.png?d=...)` in a reply sends
whatever follows `d=` to that host as soon as the picture is drawn. So YPaseo does not load a
picture from the internet in text an agent wrote until the reader taps it.

## What the reader sees

- In the picture's place, **where it comes from**: "Picture from some.host". The app writes this
  itself, from the address it parsed, so `https://github.com@evil.example/x.png` says
  `evil.example`. The agent's own words for the picture stand beside it, in quotes.
- A picture on a line of its own gets a box with the **whole address**. In the middle of a line, in a
  table or in a quote it is a short button; its address appears on hover and on focus, and in the
  menu that a right click or holding it opens.
- **One tap loads that one address.** The app remembers it until it is closed. There is no "always
  from this host", because the next address there could carry something else.
- A picture inside a link loads on a tap and does not open the link.
- The picture's site is not told where YPaseo is open: no request carries a referrer.
- If it does not load, the place says so, and another tap tries again.

Files from the workspace or a host and pictures embedded in the text (`data:`) appear as before.
So do pull request comments, changelogs and plugin pages: other people wrote those, and cannot put
the reader's data into an address.

Settings > Chat and panes > Pictures has a switch, per device, to load them by themselves as
upstream does. It is off until someone turns it on, also on a device that already had the app.

## How it works

1. `source.ts` finds the pictures; `ypaseo/pictures/place.ts` replaces each one that waits with a
   fence (the box) or a link (the button) whose id only the app knows. A placeholder that an agent
   writes itself has no picture and does nothing.
2. Nothing measures an address before the tap: `images.ts` asks `use-remote-pictures.ts` first.
3. **The last step refuses the rest.** Whatever draws a picture gets the list of addresses that
   were tapped, and loads no other one, however it was spelled: `GatedPicture` on web, and
   `RemotePictureGate` (Android) and `ENRMMayLoadRemoteImage` (iOS) in the Markdown library. The
   native ones read the list from the request header `x-ypaseo-allowed-pictures`, which they take
   out before a request.

What is loaded is the address that was shown: one spelling, made by `remotePicture`, serves both.

`ypaseo/pictures/planted-replies.ts` holds a reply with every way we know to make the app fetch
something. `pictures.test.ts` and `e2e/browser/ypaseo-pictures.spec.ts` use it. Add a way there when
you find one.

## What still leaves with a tap

A link the reader opens also carries its whole address.
