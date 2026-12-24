# Changelog

All notable changes to ISS Track (web) are listed here, newest first.

## 1.7.0 - 2026-12-23

### Added
- **An illustrated guide.** It follows one real pass over Philadelphia, from 13 minutes before the station arrives until it fades out. The screens in it are captures of the site itself.
  - **A new chapter, "Four ways to see the Earth"**, shows the four map views within the same minute and says what each is best for and how to read it.
  - Numbered pictures explain the map and the card for your next pass.
  - New drawings: why the station is lit when you are in the dark, when in the day to look, three laps landing farther west, sixty days of passes, the height of a pass measured in fists, a brightness scale, and a pass across the evening sky.
  - The settings, the place picker and the reminders each have a picture beside the words.
- **A Chapters menu in the guide on phones**, where the list of chapters used to be hidden.

### Changed
- Distances in the guide give miles first, with kilometers beside them.
- The advice for going outside follows the pass in the picture, step by step.

### Fixed
- The guide said each lap lands about 2,300 km farther west. At the equator it is about 1,600 miles (2,600 km).
- The guide said runs of evening or morning passes last a week or two. They usually last a few weeks.

## 1.6.0 - 2026-12-23

### Added
- **Four ways to see the Earth.** A button on the map chooses between them, and the browser remembers the choice. New visitors still start on the flat map.
  - **Flat map**: the whole world at once, as before.
  - **Globe**: the Earth as a ball with the orbit drawn at its true height around it. It keeps the station in view. Drag to turn it, and a Follow button appears that takes you back to the station.
  - **From your place**: a chart centered on the place you are watching from, with true directions and distances: compass marks around the edge, and rings every 1,000 miles or kilometers. Without a place, it asks for one first.
  - **From the station**: looking straight down from the station's height, out to its horizon, which is about 1,400 miles (2,300 km) away.
- **New pictures of the Earth, from NASA Earth Observatory**: Blue Marble Next Generation by day and Black Marble, with its city lights, by night. The land is brightened a little, so it is easier to make out on a screen.
- `tools/build_earth.py`, which cuts NASA's pictures into the tiles the map uses.

### Changed
- **The map is sharp on every screen.** It used to be drawn in page pixels from pictures 1,920 pixels wide, so it looked soft on phones and other high-resolution screens. The new pictures are up to 21,600 pixels wide, cut into small tiles, and a page fetches only the tiles in view at the sharpness its screen can show. The first pictures weigh less than the two they replace.
- **Day fades into night** across the width of twilight, where there used to be a hard line.
- The rings on the map carry on across the date line, where they used to run off the edge.
- **The guide describes the views**, and says what the green circle around the station really is: the ground within about 1,200 miles (2,000 km). It used to say the station was above the horizon only inside it, and that area is larger. The privacy page lists the chosen view among the things your browser remembers.
- **Credits.** NASA Earth Observatory is credited for the pictures of the Earth. The old map pictures are no longer used.

### Fixed
- In full screen on a very wide display, the flat map no longer runs off the bottom of the screen.

## 1.5.1 - 2026-11-15

### Changed
- **The privacy page explains how your settings are remembered without cookies.** They are kept in the browser's local storage, which the browser never sends anywhere by itself. The page now says so in plain words, at the top and in "What your browser remembers", and says what the site does see: the blurred position and the pass settings in a request for passes, and the place and settings in a calendar address. It also says that each browser and device keeps its own.

## 1.5.0 - 2026-11-15

### Changed
- **The pages are lighter.** A first visit downloads about 45% less, and the pages look the same. The two fonts are sent as WOFF2 and split in two: the Latin letters every page uses (25 KB each, where the whole font was 145 KB), and the rest of the font, which a browser fetches only when a page shows a character from it, such as a place name in Polish or Russian. The Moon's position is computed by the author's own minified build of the same library, a quarter of the size, the Moon picture is the 128 pixels its name says, where it was 400, and the station icon is saved in 256 colors, a fifth of its size.
- **The privacy page says who records your internet address.** Cloudflare does, as the company that delivers the site; the site itself does not. The page said so under "Counting visits" and now says it in the short version at the top as well, and that section is named "Cloudflare and your internet address".
- **CelesTrak is spelled the way CelesTrak spells it**, and its name links to [celestrak.org](https://celestrak.org/) in the guide and the README as well as the footer.

### Added
- **Links to the changelog and to the issues board** at the bottom of every page, for seeing what changed and for reporting a problem or suggesting an improvement. The guide's footer also links to the source.
- **Browsers are told to stay on HTTPS.** Behind a tunnel or proxy (`ISS_TRACK_TRUST_PROXY`) every reply carries a `Strict-Transport-Security` header for this host, for one year, so an old or typed `http` address is turned into `https` by the browser itself before anything is sent.

### Fixed
- **Fonts are sent as fonts.** In the container they went out as `application/octet-stream`, a type a proxy does not compress.

## 1.4.0 - 2026-11-15

### Added
- **Grid locators.** Radio amateurs can type a Maidenhead grid locator, such as `EN71kb`, in the place search, and passes are predicted for the center of that square. Four, six and eight characters are accepted, in any letter case. A four-character locator is marked as coarse, because its square is about a hundred miles across. The site works the position out itself; a locator is not passed on to the place search service. Pass times for a locator are shown in your own time zone. Asked for by a visitor.

## 1.3.1 - 2026-11-10

### Fixed
- **The guide and the privacy page open in one step.** Their links had no closing slash, so every click was redirected, and behind a tunnel the redirect pointed at plain `http`, which the proxy then sent back to `https`: two hops for one page. The links now name the folders directly, and a redirect back to the site itself is sent as a bare path, so a typed `/guide` or `/privacy` takes one hop and stays on `https`.

## 1.3.0 - 2026-11-10

### Fixed
- **The live video plays again.** NASA ended the stream the page pointed at on October 22 and started a new one under a new address, so clicking the station showed "Video unavailable". The site now shows the current stream.

### Added
- **The site follows NASA's stream by itself.** NASA restarts its stream every few months and nothing announces it. With a YouTube Data API key in `YOUTUBE_API_KEY`, the server asks YouTube about once an hour which of NASA's streams is live and the page shows that one. A failed lookup keeps the last stream found. Without a key the stream built into the version is shown, as before. The README says how to get a key; it is free.
- **A notice when there is no stream.** Between NASA's streams the video window says "No live video right now" and links to NASA's channel, in place of YouTube's error screen.

### Changed
- The page no longer carries a video address. It asks the site (`/api/video`) when the station is clicked, and still asks YouTube for nothing until then. The address it opens no longer has YouTube's share-tracking tag on it.

## 1.2.4 - 2026-11-10

### Added
- **A privacy policy.** A page at `/privacy`, linked from the bottom of the site, says in plain language what happens to your location and how coarsely the site knows it (to within about half a mile), what the server's log holds, what your browser remembers, what a calendar address reveals, how visits are counted and which other services are involved. Statements about this used to be spread over the footer, the place picker, the guide and the README; they now live in that one place.

### Changed
- **Credits.** The site is credited to Matthew Baker, first.
- **Cloudflare Web Analytics is allowed.** The content security policy lets a page load Cloudflare's analytics script and report to it, so a site hosted behind Cloudflare can count visits and measure page load times. They are the only two outside addresses the page may run code from or talk to. The policy used to refuse the script, which logged an error on every page load of the public site.
- **The live video is fetched only when you open it.** The YouTube player used to load with every page, whether or not anyone watched.
- **US spelling throughout**, on the pages and in the code.

## 1.2.3 - 2026-11-10

### Fixed
- **A new version reaches visitors at once.** The page, its scripts and its styles are now sent with `Cache-Control: no-cache`, so a browser or a proxy in front checks them on every visit and an unchanged file costs one short 304. They used to carry no caching instruction at all: Cloudflare kept them for four hours and browsers for as long as they pleased, so after 1.2.2 people ran the old page until they forced a reload. Pictures and fonts are kept for a day.
- **`/favicon.ico` answers with the station icon.** Crawlers and some browsers ask for that address whatever icon the page names, and got a 404; it was a third of all the site's 404s in its first three days.

## 1.2.2 - 2026-11-07

### Fixed
- **The Google Calendar button works.** Google's add-a-calendar page accepts only the `webcal://` form of a feed address; given `https://` it said "Unable to add calendar. Check the URL." The button now hands it the webcal address. Found on the first public deployment, at iss.whereisitin.space.

## 1.2.1 - 2026-11-07

### Added
- **A warning on a private address.** When the site is opened at a home-network address (localhost, 192.168.x.x and the like), the Remind me sheet says that Google Calendar and Outlook.com fetch the feed from their own servers and cannot reach it, so nobody adds a calendar that stays empty. The calendar file is unaffected.

## 1.2.0 - 2026-11-07

### Changed
- **Remind me, one step on every device.** On a computer the top button downloads a calendar file named after the place; opening it imports the next ten days of matching passes, reminders included. An iPhone or iPad subscribes Apple Calendar with one tap, and Android opens Google Calendar's add-a-calendar page. Google Calendar and Outlook.com are one-step subscribe links everywhere. The feed address, the webcal link and a Microsoft 365 link sit under a fold.

### Fixed
- The calendar feed answers a HEAD request; it used to return 404, which a probing calendar client would read as "no such feed".

## 1.1.0 - 2026-11-06

### Added
- **Reminders through your calendar.** The bell in the top bar gives you a calendar feed for your place and settings. Subscribe once and every matching pass appears in your calendar for the next ten days, with a reminder 5, 10, 15 or 30 minutes before. The feed's address carries the place and the settings; the sky forecast is written into each event and never drops a pass.
- **A guide.** The question mark in the top bar opens a plain-language guide: what the map shows, why passes happen at dusk and dawn, a gentle chapter on orbits, how to read a pass, the settings, privacy, and what to do outside.

## 1.0.0 - 2026-11-06

### Added
- The first version of ISS Track as a standalone website: the live map, the station's position, visible passes for any place, pass settings saved in the browser, the sky forecast from Open-Meteo, and the note and dashed track for unseen overflights.
- The engine is the ISS Track integration's own, pinned at version 2.0.2 as a git submodule.
