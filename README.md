# Bingo de Reveillon (New Years Bingo)

Get your friends together, write down things to do next year, draw them from a hat one by one, and tick them off all year.

**Play:** https://mxtalaris.github.io/new-years-bingo/

## How it works

1. One person hosts, and can give the bingo a name. Everyone else joins on the same Wi-Fi, by QR code, by link, or with the four-letter code.
2. The 24 spaces are shared out between the players. What is left over (or what the host decides) becomes placeholder activities.
3. Everyone writes their activities, or taps "Surprise me!".
4. The host draws the activities from the hat. Each one lands in a different place on everybody's scorecard.
5. The empty spaces are filled in, and the scorecard is saved on each phone.

## Languages and themes

Everyone picks their own, with the half-filled circle at the top of the screen: Brazilian Portuguese (default) or English, and one of three themes: Revolution (default), Elegant or Prototype. Friends in the same room can use different ones.

To change the texts, edit these files. Each line has both languages side by side:

- [`js/ideas.js`](js/ideas.js): the placeholder activities
- [`js/texts.js`](js/texts.js): everything else on screen

`npm test` checks that nothing is missing, repeated or too long.

## No server, no cost

This is a static site with no build step and no account. The host's browser *is* the server: phones connect straight to it with WebRTC.

- **Introductions** go through the free public [PeerJS](https://peerjs.com) broker, so everybody needs internet access for the ceremony. The activities themselves travel between phones. If two phones can't reach each other directly, PeerJS' public relay may carry the (encrypted) traffic.
- **Same Wi-Fi detection:** web pages can't scan a network, but phones on one Wi-Fi share a public address, found with a public STUN server. The host announces the room under a hash of that address. VPNs and mobile data defeat this; the code always works.
- **Scorecards** live in the browser's local storage. The backup link contains the whole scorecard after the `#`, which browsers never send to a web server.

The host should keep the page open until everyone has their scorecard. If a phone locks or reloads, it reconnects and carries on.

## Development

Needs Node 22 or newer, and nothing to install.

    npm start   # http://localhost:8080
    npm test

Both commands also write a new version number into `index.html` when the code changed (`npm run stamp` does only that). Commit it with your change: it keeps phones from mixing cached files from two versions.

To play several players on one computer, open `http://localhost:8080`, `http://ana.localhost:8080`, `http://bia.localhost:8080`… Each address has its own storage, like a separate phone.

| File | What it does |
| --- | --- |
| `js/game.js` | The rules |
| `js/net.js` | WebRTC connections and Wi-Fi discovery |
| `js/room.js` | A room, seen from the host or from a player |
| `js/cards.js` | Saved scorecards and backup links |
| `js/app.js`, `js/ceremony.js`, `js/board.js` | The screens |
| `js/ideas.js`, `js/texts.js` | Placeholder activities and interface texts, in both languages |
| `js/prefs.js` | Language, theme, and a small surprise |
| `themes.css`, `js/background.js`, `js/reveal.js` | Each theme's colours, background, and way of revealing a card |

`vendor/` holds PeerJS and qrcode-generator (MIT), and the fonts Bowlby One, Marcellus, Sofia Sans Condensed and Unbounded (OFL).
