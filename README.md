# Life in Russia

A responsive local cultural guide with white editorial surfaces, dark-blue text, Russian-flag red and blue accents, and a fixed watercolor background. Russian-language navigation, featured stories, calendar, article cards, editorial collections and footer form the main page structure. The header includes a Podcasts button and an optional Live camera badge. Six section carousels lead the page by default. The generated background is `assets/sky-clean-background.png` (watercolor sky and flag waves, with all lettering and fireworks removed). The shared public/admin palette is defined in `assets/site-theme.css`.

## Run locally

This repository includes the application and built-in demo content. The private production database, uploads, credentials and recovery archives are excluded. Use **Start Site.command** and **Stop Site.command** for a fresh checkout. The optional Snapshot launchers require a separate local restore under `.data/snapshot-20261221/`.

Requires Node.js 20.9 or newer. Run `npm ci` after checkout. The local launcher uses the JSON store by default. On macOS, double-click **Start Site.command** to start the server in the background and open the administrator page. Double-click **Stop Site.command** to end that instance.

```sh
npm run site:start
```

Open **http://localhost:5173** to browse the public site, or **http://localhost:5173/admin** to sign in as an administrator.

To stop the background instance:

```sh
npm run site:stop
```

The start script reuses an existing managed instance. The stop script verifies the saved process identity before stopping it. Runtime details and logs are kept in `.data/`. To use another port: `PORT=8080 npm run site:start`.

For a foreground server, `npm start` (or `npm run dev`) still works; end that process with Ctrl+C in its terminal.

You can also open `index.html` directly in a browser to preview the public page. Administrator sign-in and visitor statistics require the local server. All scripts, fonts, styles and images are local; the only API requests go to this site's own server.

The fixed **RU / EN** switch below the Government link opens the Russian or English public edition and saves the choice in the browser. Links can specify `?lang=ru` or `?lang=en`. The English edition includes the built-in articles. An article added or edited in the administrator console shows its current published text until a matching translation is available.

## Production on one Linux server

The Compose stack runs Caddy, Node, and PostgreSQL. Only Caddy publishes ports. Caddy terminates HTTPS, compresses text responses, and reads authorized published WebP derivatives directly from the media volume. Node checks article visibility before handing over a file. Originals and pending or draft pictures stay private. Dating photos retain their access rules and stay in the private state mount.

1. Point the site's DNS name at the host, allow inbound TCP 80 and 443, and install Docker with Compose, Restic, and the Linux `flock` command. UDP 443 is optional for HTTP/3.
2. Mount the HDD at the storage location, copy `deploy/site.env.example` to `.env`, and secure it with mode `0600`. Set the domain and absolute storage path. Generate `POSTGRES_PASSWORD` with `openssl rand -hex 32` because it goes into a URL. Generate a separate `ADMIN_PASSWORD` with the command in `deploy/site.env.example`. Keep the environment file and Restic password in a separate secure recovery location.
3. Create the mount directories, replacing the example path with `LAR_STORAGE_ROOT`.

   ```sh
   sudo install -d -m 0750 /srv/life-in-russia
   sudo install -d -m 0700 /srv/life-in-russia/postgres
   sudo install -d -m 0700 -o 1000 -g 1000 /srv/life-in-russia/state /srv/life-in-russia/media
   docker compose config --quiet
   ```

4. To migrate a local library, stop local editorial writes and copy its `.data/` contents to the new `state` directory. Preserve an untouched backup. Give the files to UID/GID 1000 on the server. If the local launch used a separate `LAR_MEDIA_DIRECTORY`, copy that directory’s contents into the new `media` mount too. First startup imports the JSON data and converts attached legacy uploads to the new image pipeline. It keeps article IDs, event dates, gallery order, and captions. Existing published upload URLs redirect to the corresponding new image. PostgreSQL holds articles, gallery metadata, calendar dates, settings, analytics, dating records, and Telegram state.
5. Run `docker compose up -d --build --wait`. Before switching DNS for an existing site, open the public HTTPS homepage in a private browser window and confirm it loads directly. Check representative articles, published images and calendar entries. Verify administrator sign-in, an upload, private draft preview, and administrator logout on the same hostname. Retain the original export through the cutover. Rollback before new editorial writes can use the original export. After live writes, restore a database and media backup to preserve those changes.

One bounded image worker validates JPEG, PNG, and WebP uploads and generates WebP sizes up to 320, 640, and 1280 pixels. Checksums are captured during upload and checked when assigning pictures to articles. In production, the database enforces one article owner per picture. The application uses a single active writer and can be restarted against the same volumes. Keep the stable `/media/<id>/<size>.webp` URLs if the backing store moves to object storage. Versioned branding images can be cached publicly. Article responses, media derivatives, and administration bypass shared caches.

The Docker image includes FFmpeg and FFprobe. Article videos are stored in `/srv/media/videos` on the existing media mount and included in the media backup. When importing a local site that did not set `LAR_MEDIA_DIRECTORY`, copy `.data/videos` to `media/videos` on the storage root. Video playback and thumbnails use the same article visibility rules as pictures.

### Backups and recovery

Use an encrypted Restic repository on a different server or storage service. Copy `deploy/backup.env.example` to `/etc/life-in-russia/backup.env`, secure it and its password file with mode `0600`, and initialize the repository with `restic init` using that configuration. For an installation at `/opt/life-in-russia`, install the supplied service and timer files in `/etc/systemd/system`. Adjust paths for another installation.

```sh
sudo install -m 0644 deploy/life-in-russia-*.service deploy/life-in-russia-*.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now life-in-russia-backup.timer life-in-russia-check.timer
sudo systemctl start life-in-russia-backup.service
```

The backup pauses application writes by stopping the app, takes a PostgreSQL dump, and saves the dump, state, and media as one Restic snapshot. It restarts an app that was running even if a backup fails. The app is unavailable during this window, so schedule it for quiet hours and measure the duration as the library grows. Move to filesystem snapshots plus a shorter write pause when that window becomes too long. The hourly check reports app/database availability, HDD space, recent media processing failures, and backup freshness in the systemd journal. Connect failed units to the host's alerting service. Set a Restic retention policy for your off-server capacity.

To rehearse recovery on a separate host or storage root, use `restic restore latest --tag lar-consistent --target /path/to/staging`. The staging directory contains the backed-up absolute tree beneath it. Copy the restored `state` and `media` to the new mounts with their ownership and modes intact. Start the database alone with `docker compose up -d --wait db`, then run `sh deploy/restore-database.sh /path/to/staged/.backup/database.dump`. The restore command requires an empty app database. Start the stack, verify public articles and pictures, then confirm that a draft image still requires admin access. Record the time and snapshot date. Use daily backup frequency as the initial recovery point and retest on a clean host before production traffic.

### Loading and HDD checks

The website fetches an index of article summaries for the selected language. Article text and galleries load on demand. Publication notices invalidate the cached index, and an ETag check is the fallback. Categories initially show 12 cards. Responsive images use smaller versions on narrow screens when available. Managed image URLs are stable across edits.

On the actual server, test a cold mobile load while an administrator processes an image and during a quiet period. Check the first-screen image transfer size and the 75th-percentile mobile LCP target of 2.5 seconds. Keep one image worker on a shared HDD and put PostgreSQL on a small SSD first if one becomes available.

## Editorial content and interactions

The homepage is one continuous page. Public category sections remain available
by scrolling, including the separate Cartoons and Learning Russian sections.
The main menu, category links, quick links and editorial picture links jump to
their corresponding section without hiding the landing area or other topics.
The default homepage places Headlines directly below the landing carousels, followed by Calendar. Category links use real
section anchors such as `#section-science`, `#top-ten-section` and
`#friendships-section`; existing `#category/<id>` bookmarks still work.
Search, format, sort and load-more controls apply to the separate search
results and do not remove category sections from the page. Published changes
refresh each section's article cards in place.

- 87 complete Russian articles in 21 editorial categories, grouped into 20 top-level sections. Every category except Friendships has at least three articles dedicated to it
- Original summaries, cultural guides and exercises, with linked sources and visible verification dates (7 November 2026 for the original edition; 14 November for the destination guides)
- A dedicated Top 10 Russia travel category and section with full guides to Moscow, Saint Petersburg, Kazan, Vladimir/Suzdal, Karelia/Kizhi, Solovki, Baikal, Altai, Kamchatka and Derbent. The order is an editorial selection, not a statistical ranking
- Two original illustrations in each destination gallery, with subjects drawn from its guide
- Ten additional Travel guides with original Russian and English text, linked factual sources, and individual WebP illustrations. The guides import once into existing libraries.
- Dated news about international cooperation, culture and research; a curated edition rather than a live news feed
- Three explicitly attributed summaries of published interviews
- Original, individually composed article covers in `assets/editorial/illustrations/`
- Headlines shows the 12 latest publications across all categories, newest first from left to right. News is an editorial category. Articles formerly assigned to Headlines are filed under News.
- Opening carousels feature up to three recent publications per assigned section, newest first. Administrators assign one or more topics to each carousel
- Edge-to-edge cover images in the landing cards, with readable text and control overlays
- Five-second carousel cycles staggered 1.25 seconds apart; arrows, keyboard navigation, swipes, pause/play, hover pause and reduced-motion support
- Autoplay keeps a newly promoted publication on screen for at least five seconds before advancing, skipping a too-early tick without resetting the staggered schedule; manual navigation remains available
- Publishing refreshes the recent selection and opens a genuinely newer lead article in its assigned carousel. Ordinary edits preserve publication order and ownership; unpublishing or deleting removes the article from the selection. Empty sets show a placeholder with disabled controls, and single-article sets disable cycling; if no published articles remain, the opening grid is hidden
- Full-text search, article-format filters, date/title sorting and load more
- Seven additional public filters and editor categories: Top ten historical figures, Sports, Family, Gatherings, Podcasts, Education and Dating. The historical-figures category is separate from the Top 10 travel category; all seven contain full articles
- Learning Russian has its own section. Games and Animations articles remain searchable, with their existing links
- Full article dialogs with sources, related reading, favourites and shareable `#article/<id>` links
- Russian word puzzle with a revealable answer and grammar explanation
- Calendar directly below the landing carousels, with three source-backed November/December events, independent date filters, inclusive date ranges and a rolling 56-day date strip
- Browser-local favourites; separate member accounts for the Dating section
- Email form explicitly marked as local storage only; email delivery is not connected
- Responsive desktop/mobile layouts and password-protected visitor statistics
- Fixed links to Gosuslugi and Timepad in the upper-right corner, available while scrolling

Bundled article records live in `assets/articles.js`. Direct file previews load the bundled catalog, while hosted pages fetch summaries and open article bodies individually. Each has a stable ID, category, title, introduction, body paragraphs, image/caption, publication and verification dates, format and source links. The original edition has three paragraphs per article; the ten destination guides have six paragraphs each (about 400–430 words) and a `topTenRank` field for their curated order. The `date` field identifies the news/context date; articles shown in Calendar set `showInCalendar` and include `eventStart`, `eventEnd` and an optional `venue`. Publication dates are shown separately from event/context dates. Historical reports and announcements are not presented as current live events.

Existing article stores import the ten destination guides once, retaining editor-created articles and edits. The import marker persists with the library, so deleting a guide does not make it reappear on restart. Editing a guide preserves its Top 10 position; unpublishing or deleting removes it from the public section.

Interview articles are summaries, not invented first-person conversations. Research plans are distinguished from reported results. Health explanations use WHO sources, economic explanations use Bank of Russia sources. Article illustrations use original geometric drawings and are captioned as editorial artwork. The source in `scripts/draw-article-illustrations.cjs` defines each composition using shapes drawn for this site. It uses no external images or fonts. Run `node scripts/draw-article-illustrations.cjs` to recreate the WebP files. The original `sky.jpg` is not used; the clean generated background remains in place.

The supplied image filenames map to:

| Downloaded file | Website asset | Main use |
| --- | --- | --- |
| `2026-11-07 08.21.59.jpg` | `editorial/tango.jpg` | Tango |
| `2026-11-07 08.22.26.jpg` | `editorial/historic-moscow.jpg` | Historical city painting |
| `2026-11-07 08.22.29.jpg` | `editorial/russian-puzzle.jpg` | Russian exercise |
| `2026-11-07 08.22.35.jpg` | `editorial/russia-meme.jpg` | Cultural stereotypes |
| `2026-11-07 08.22.38.jpg` | `editorial/illustrated-map.jpg` | Geography and travel |

## Friendships

The **Friendships** hub requires a member sign-in. It has separate round links for **Public chat**, **Dating**, **Parties**, **Meetups**, and **Marriage**. Parties and Meetups open article lists inside the hub. The old Parties and Meetups bookmarks point to the new panels. Public chat and Marriage show a placeholder until URLs are configured in `assets/friendships.js`.

Articles assigned to Friendships, Parties, or Meetups require member sign-in, including through direct links and when they also have a public category. They stay out of the public catalog, Headlines, and carousels. Editors can still manage those articles in **Admin → Articles**.

## Dating accounts inside Friendships

Members sign in to browse profiles and pictures, send likes and messages, and edit their own profile. Registration asks for an email, a password of at least ten characters, an adult age, and explicit consent to show the profile to signed-in members. Each member can edit or hide their profile, upload, replace or remove one profile picture, sign out, or delete their account. Pictures accept JPEG, PNG or static WebP up to 3 MiB, 8000 pixels per side and 40 megapixels. Email addresses stay private. Passwords use salted scrypt hashes; member sessions use a separate HttpOnly, SameSite cookie and expire after seven days or a server restart.

The initial six profiles are clearly marked fictional adult demos. Their portraits were generated with the built-in image generator; the prompts are retained in `assets/dating/prompts.json`. Demos never create matches or reply. Real members can exchange private messages after both have liked each other. The profile list shows real members first, with six cards per page.

Member records, likes, and messages persist in `.data/dating.json`, excluded from Git and blocked from direct HTTP access. Uploaded photos use `.data/dating-media/`; pictures of visible profiles are available to signed-in members, and hidden-profile pictures are limited to their owner and existing mutual matches. Replacement and deletion remove the old file. Run the Node server for dating features; a direct HTML file preview cannot provide accounts or the profile list.

## Administrator accounts and disk usage

In **Admin → Administrators**, administrators can edit existing accounts. Account creation and removal are disabled in the dashboard and API. Accounts sign in with a username or email address. Accounts provisioned with a temporary password must set a new password before they can access administrator features. New passwords, including the initial production password, must contain 10 to 256 characters with at least one uppercase letter, one number, and one special character. Leave the password field blank when editing to keep the current password. Changing an account's sign-in name or password invalidates its existing sessions.

`ADMIN_USERNAME` and `ADMIN_PASSWORD` configure the initial sign-in before the first account change. After that, the persisted account list is authoritative. PostgreSQL deployments store accounts in the database. Local deployments use `.data/admin-accounts.json`, which is also imported when migrating local state to PostgreSQL.

The Articles list and editor identify who created an article. The editor also shows who last edited it. These names are recorded when the action happens, so attribution survives account deletion. Older articles have no recorded creator. The public byline is a separate field.

**Admin → Disk usage** shows used, available, and total space on each filesystem that holds application state or media. A shared disk appears once. If PostgreSQL is on a separate disk, use the deployment health check to monitor that volume.

## Administrator statistics

Double-click **Start Site.command**, or run `npm run site:start`, and open **http://localhost:5173/admin**. You can also use the Administrator link in the served website's footer. Opening `admin.html` directly from disk shows startup instructions because a file preview cannot authenticate. The local defaults are username `admin@admin.ru` and password `admin`. Production requires separate configured passwords. The default password is stored as a scrypt hash on the server, not in browser code. Set `ADMIN_USERNAME` and `ADMIN_PASSWORD` before starting to configure the initial account.

The dashboard includes one interactive line chart for total daily visitors and all nine homepage sections, the same data in a daily table, an Entire history view selected by default, optional 7/30/90-day periods, and CSV export. The history view includes every day from the first recorded visit through today, including zero-visit days; the chart, daily table, summaries and CSV all use that same period. Legend buttons toggle chart lines; keyboard arrows inspect individual dates.

Visitor statistics are real recorded visits, not simulated data. A random browser cookie deduplicates visits to the whole site and each viewed section per calendar day in `Europe/Moscow`. Sections count when visible on screen. A person can visit several sections, so section counts overlap; sums across days are visitor-days, not unique people for the entire period. Admin page visits are excluded. No historical visits are fabricated. Direct `file://` previews do not record traffic.

Analytics persist locally in `.data/analytics.json`, which is excluded from Git and blocked from HTTP serving. The data contains salted visitor identifiers rather than IP addresses. Administrator sessions use HttpOnly cookies, expire after eight hours, and end on server restart. Logout invalidates the session. Statistics endpoints require authentication.

## Files

- `index.html`: page structure
- `styles.css`: design tokens and responsive layout
- `app.js`: article browsing and browser-local interactions
- `assets/articles.js`: 87 sourced articles with Russian and English editions, including ten ranked destinations and ten additional Travel guides
- `tests/articles.test.cjs`: category coverage, content integrity, sources, images and calendar checks
- `server.cjs`: dependency-free local HTTP server bound to loopback
- `Start Site.command`, `Stop Site.command`: double-clickable macOS launchers
- `scripts/start.cjs`, `scripts/stop.cjs`: background instance lifecycle commands
- `admin.html`, `admin.css`, `admin.js`: administrator sign-in and statistics dashboard
- `tests/server.test.cjs`: authentication, visitor counting, persistence and HTTP integration checks
- `assets/`: local photographs (Unsplash), generated cathedral artwork, Russian flag and favicon

Run `npm run check` for JavaScript syntax checks and `npm test` for content and backend tests. Edit the overrides in `assets/site-theme.css` to change the current palette.

## Original cathedral artwork

`assets/cathedral-generated.png` was newly generated using the built-in image generation tool, with no input photograph or reference image. It is an illustrative interpretation of the Cathedral of Christ the Saviour, not a documentary photograph or a downloaded copy. The complete generation prompt is saved in `assets/cathedral-prompt.txt`.

Homepage analytics keep their original internal section IDs for visitor-history compatibility; the displayed labels match the updated sections.

The current masthead is the transparent vector wordmark `assets/life-in-russia-logo.svg`, with blue and red accents and the name Life in Russia. The previous generated logos and their prompts remain in `assets/` as historical artwork.

## Telegram channel feed

The optional feed adds the latest 12 linked previews after the calendar. It uses Telegram's Bot API long polling, so the existing local server can receive updates without a publicly reachable webhook. It does not send messages. Text posts and photo/video captions become previews; the first nonempty line is the headline, followed by an excerpt and a direct `https://t.me/<channel>/<post>` link. Captionless media and service messages are ignored. Edited posts update the existing preview.

To activate:

1. Create a dedicated bot through Telegram's BotFather and add it to your public channel (channel administrator setup is the usual way to add it).
2. Set `TELEGRAM_CHANNEL` to the channel's public username, such as `@your_channel`, or its `https://t.me/your_channel` link.
3. Set `TELEGRAM_BOT_TOKEN` privately in the server environment. Never put it in frontend files or Git.
4. Restart the managed server with `npm run site:stop` and `npm run site:start` from the environment containing these variables. An already-running instance must be restarted to pick up changes.
5. Publish a new channel post. The website refreshes its feed every 30 seconds while visible.

The bot must be dedicated to this receiver: another process consuming `getUpdates` competes for updates. A bot with an existing webhook is left untouched and the integration reports a conflict. Configure a different bot or explicitly manage the old integration before switching it.

The feed and update cursor persist in `.data/telegram-feed.json` (ignored by Git and blocked from HTTP access). Only posts from the configured channel's resolved numeric ID are stored. The public endpoint is `/api/telegram/posts`; authenticated diagnostics are available at `/api/admin/telegram`. Bot tokens are not returned by either endpoint or stored in the feed file. Failed connections retain previously imported posts and retry after 15 seconds.

The server must keep running for continuous collection. Telegram retains pending bot updates for at most 24 hours. This integration starts with updates available to the bot; it does not import a channel's older history. Ordinary channel-post deletion notifications are not provided by this Bot API update flow, so deleting a Telegram post does not automatically remove its stored website preview. Public links are required so website readers can open the originals. Albums use their captioned messages as previews rather than creating cards for captionless photos.

The GitHub repository stores the application code. GitHub Pages alone cannot run this Node receiver; continuous public syncing needs a running Node service and a deployment configuration (the current server is bound to localhost).

References: [Bot API updates](https://core.telegram.org/bots/api#getting-updates), [getUpdates](https://core.telegram.org/bots/api#getupdates), [which messages bots receive](https://core.telegram.org/bots/faq#what-messages-will-my-bot-get).


## Write and publish without coding

Open `/admin` and sign in with the administrator account. **Articles** is the default dashboard tab; **Visitor statistics** opens the existing analytics dashboard.

In **Admin → Manage categories**, name categories in Russian and optionally in English. Use the up and down buttons to change the order of main categories or of subcategories under the same parent. The order of main categories, Headlines, and Calendar controls the navigation and homepage sections. Choose a parent to create or move a subcategory, and save to apply the arrangement. Headlines and Calendar are permanently protected from deletion. Original main categories are highlighted in amber and protected by default. To allow deletion of an original category, choose **Unprotect category**, review the warning and enter your own password. Deletion is a separate action. Built-in categories come with prefilled English names.

Deleting a category removes its assignment from affected articles. Articles with other assignments stay in those categories. The private **Category backup** keeps any article that loses its last assignment, with its text, media, and publication status. A red warning above the admin tabs links to the backup list whenever it contains articles. To return an article to the site, open it from the list and save it with a category. Drafts remain drafts until published.

In the article editor, select one or more items from **Categories**. The first selected category is primary and retains that role while selected. The article appears in each selected section with the same link. On the landing page, a carousel can pick it up through the first eligible category, and it appears at most once across all carousels.

1. Click **New article**, enter a title, select a category and write the introduction and article text. Separate paragraphs with an empty line.
2. Choose **Pictures** or **Video** under **Article media**. Add up to five JPEG, PNG or WebP pictures (up to 5 MB each), or one MP4, MOV or WebM video. With pictures, select each thumbnail to edit its description, caption or display mode. Use **Move earlier** or **Move later** to choose which picture appears first as the cover. With video, you can upload a custom thumbnail or go back to the generated thumbnail at any time. The thumbnail also appears in article cards and landing carousels.
3. Use **Preview** to review the article. **Save draft** keeps it private to the administrator. **Publish article** makes it visible on the website.
4. Published articles can be edited, moved back to drafts or deleted from the article library. To list an article in Calendar, select its editorial category and check **Show in Calendar**. Set the start date and optionally an end date and location.

The 87 built-in articles are included in the library and can be edited. Published articles feed their assigned category page, related reading and appropriate homepage rails; articles marked **Show in Calendar** also appear in Calendar. The Top 10 section selects the ten designated travel guides, independently of the mixed-category article order. The landing carousels feature the latest three publications per category, sorted by publication time, while older articles remain available in the full catalog. Actual publication timestamps are recorded on publish or republish and retained through normal edits. Context dates, future event dates and edit times do not make an article appear newer. Open pages receive a server-sent publication-change notification and refresh immediately; a conditional two-minute check remains as a fallback while visible. Notifications carry no article text, and draft-only saves do not notify public pages. The public catalog and detail endpoints expose published records only. The full public script and API remain available for older clients.

Legacy articles created in the editor before precise publication timestamps were recorded receive a one-time inferred timestamp. A saved update time is used only when its UTC date matches the publication day; otherwise the publication day starts at midnight. This estimate is then frozen, so later edits do not promote an old article. Seeded editorial articles are unchanged.

The default JSON development store uses `.data/articles.json` and `.data/uploads/`, both excluded from Git. Use the production configuration or set `LAR_MEDIA_DIRECTORY` for private upload previews and generated WebP sizes. Concurrent edits are rejected and publishing through the UI does not create Git commits.

**Admin → Disk usage → Video uploads** sets the upload limit for new videos. It starts at 500 MB and accepts whole numbers up to 10,240 MB. Local video uploads require `ffmpeg` and `ffprobe` on the server's `PATH`. The video directory defaults to `.data/videos`, or `videos` under `LAR_MEDIA_DIRECTORY` when set. Set `LAR_VIDEO_DIRECTORY` to use a different directory and include it in your backups. Uploads are converted one at a time to seekable H.264 MP4 with an automatically generated WebP thumbnail. Completed files remain on disk after an article is edited or removed.

## Adjust the landing carousels

In `/admin`, open the **Carousels** tab. **Carousel settings** contains a card for each of the four carousels. Set its name, rotation interval (2–60 whole seconds), maximum number of articles (1–50), and whether it rotates automatically. **Save carousel settings** applies all four configurations. **Reload saved settings** discards unsaved form changes; **Reset to defaults** restores all four after confirmation. Defaults are 5 seconds, at most 16 articles, and automatic rotation enabled for every carousel.

The article count caps the total slides in that carousel. The form shows the available recent articles and how many will appear with the selected cap in the active layout. Fewer slides appear when the recent selection contains fewer articles. A single slide stays in place. Each layout draws from the three latest publications per eligible section and assigns each featured article to one carousel. Publishing a new eligible article places it at the front of its assigned carousel. Autoplay gives a newly promoted article at least five seconds of display even when a shorter rotation interval is configured.

Saved settings persist in `.data/carousel-config.json` and apply to open website pages through the existing publication-notification connection. Changing settings does not edit articles or duplicate carousel timers. Rotation schedules remain staggered; reduced-motion preferences and manual pause controls are respected. Public settings are available at `/api/carousels`; administrator reads/saves and reset use authenticated `/api/admin/carousels` endpoints.

Article galleries support one to five pictures, arrow/dot navigation, keyboard navigation and swiping in the existing article cover area. The administrator preview uses the same carousel. Legacy single-image articles continue to render without navigation controls; saving keeps the first photo in the legacy cover fields as well as the ordered `images` array.

Public page side spacing is doubled at the existing responsive breakpoints. On very wide displays the gutters are capped at one quarter of the viewport each to preserve usable content width. Gosuslugi and Timepad remain fixed inside the right gutter, with vertical wordmarks on smaller screens.

The illustration update applies once to known covers and gallery photos in saved libraries. It preserves article text, publication order, gallery positions, and additional editor images. The destination gallery import gives an older single-picture guide its second illustration on first upgrade.

Economy has been removed as a category. Its three seeded articles and any stored Economy articles move to News without deleting content or changing publication dates. The one-time migration changes category and the editor revision timestamp; all IDs, text, image galleries and source credits remain intact.

The complete main category menu and article filters wrap into visible rows at every screen width. Top 10 travel destinations is independent of both Travel and Top ten historical figures. Existing ranked destination guides move once from Travel to their own category, preserving article content, photo galleries, IDs and publication dates. The landing grid keeps a usable minimum height below the expanded menu on short phone screens.

The public landing page uses the layout saved in **Admin → Editorial carousels**. Choose the 6×1 row, the 2×2 grid, or the 4×2 square grid, then assign one or more topics to each carousel. Each topic belongs to one carousel per layout. Layouts retain separate topic assignments and rotation settings. Saved changes reach open pages through the article event stream.

In **Editorial carousels**, select **Podcast is live** and save to display the camera badge beside the header button. Clear it and save when the session ends.

The 6×1 row is the default and scrolls horizontally on phones. Existing four-carousel settings are carried over to the first four positions in each layout. Use **Admin → Website preview** to browse the public page inside the dashboard.

Article images are real hyperlinks: ordinary clicks open the matching popup, while modified clicks retain native browser behavior. Landing image destinations update with every slide. Editorial picture links use shareable `#category/<id>` URLs, and article images use `#article/<id>` URLs. The former culture promotional section has been removed; Culture remains available in the category menu.

The eight category-content articles and the 17 articles added for category coverage each import once into an existing library. Existing edits, private drafts, user publications and later removals are preserved.

### Newsletter signup

The public form opens once the operator details, policy URL, consent version, token secret, and TLS SMTP settings in `deploy/site.env.example` are configured. The form records separate consent for personal-data processing and for receiving newsletters containing advertising and paid sponsorships. Change the consent version when the wording or policy changes, and keep a dated copy of each version. The confirmation link expires after 24 hours. An hourly cleanup removes expired pending signups.

Use the current **Newsletter → Download confirmed subscribers** export to send an issue. Include each recipient’s individual `unsubscribe_url`. Keep exports private and delete copies once the send is finished. Enable the mail provider’s suppression handling so an older upload cannot override an unsubscribe.

The previous signup table is excluded from all exports and email. Database restores also exclude restored opt-ins until their owners subscribe and confirm again. The planned operator country is Russia. The policy draft needs [operator’s full name], [privacy contact], [retention periods], and [processor and backup information]. If an individual runs the site, use that individual’s name. Before enabling signup, confirm the operator’s policy and applicable notices, the locations of the database, mail provider, and backup repository, and the retention period for legacy records, exports, and encrypted backups. Retention for existing backup snapshots is managed in the Restic repository.

#### Newsletter personal-data notice draft

**Operator and contact.** [Full name of the responsible individual or legal entity], Russia. For access, correction, withdrawal, or deletion requests, contact [public privacy email or address].

**What is collected and why.** Life in Russia processes the subscriber’s email address, site language, signup and confirmation timestamps, and a record of the consents given. These details are used to verify and manage subscriptions and to send newsletters that may contain ads or paid sponsorships. The subscription record contains no name or IP address. Short-lived request counters help limit abuse.

**Who receives the data.** The site operator and authorized administrators can access the information needed to manage the newsletter. [Identify the hosting and backup services, mail delivery provider, their locations, and any cross-border transfers.]

**How long it is kept.** Unconfirmed signups expire after 24 hours and are removed by the hourly cleanup. Confirmed records are retained while the subscriber is subscribed. Unsubscribing removes the active record. Copies in encrypted backups expire according to [backup retention period]. [Confirm the deletion periods for legacy records, provider copies, and temporary exports.]

**How to stop receiving the newsletter.** Use the unsubscribe link in any issue or contact [public privacy email or address]. Data restored from a database backup stays excluded from mailing exports until the subscriber signs up and confirms again.
