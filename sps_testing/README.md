# Life in Russia project notes

## Local development and release

- The public site opens directly. Old visitor-login URLs redirect to the homepage. The administrator and member sign-ins are separate.
- Start locally with `npm start` or `npm run site:start`. Use `npm run check` for syntax and `npm test` for the test suite. Set `LAR_TEST_DATABASE_URL` to an isolated test database to include the PostgreSQL integration test.
- The production Compose stack contains Caddy, Node.js, and PostgreSQL. It requires a host, persistent state and media, credentials, and off-host backups. A domainless rehearsal can use private access. Public IP hosting requires a trusted IP certificate with automated renewal. See the root README for rollout and recovery.
- Changes in this batch are for local development. A Git push updates source control separately from deployment.

## Administration and publishing

- Administrators manage accounts by name, email, and password. Credential changes end existing sessions, and at least one administrator must remain.
- The article editor supports preview, publishing, moving published content to drafts, and deletion. Preview uses unsaved inputs and the shared gallery. It omits source links and uses the dashboard layout.
- The editor records the creator and latest editor privately. The public byline is separate. Older articles can have no recorded creator.
- One article can belong to a primary category and additional categories under the same URL. It appears at most once across the landing carousels.
- Admins choose the public 6×1, 2×2, or 4×2 layout and topic assignments. The layouts keep their own settings, and updates reach open pages through the article event stream.
- The admin website preview embeds the live site. Its visits are excluded from analytics. Disk usage reports the filesystems holding application data and media.

## Public navigation and membership

- News is an editorial category. Headlines orders the 12 latest public articles by publication time.
- Friendships contains Parties and Meetups as separate round links. Members sign in before viewing Friendship articles or dating profiles. Articles assigned to a Friendship category are member-only even if they have another category.
- Editor’s Picks, Discover Something New, Games, and Animations have no standalone landing sections. Existing editorial articles were retained.
- The site header’s flag link has been removed. A fixed Back to top link is available throughout the page. The Podcasts header button shows a Live camera badge when an administrator turns it on. Science is labeled Science and education.

## Checks for future changes

- Verify anonymous versus member access to Friendship lists, direct article URLs, and uploads. Confirm logout clears protected content from the page.
- Verify both Friendship links from a fresh page load, including deep links after sign-in.
- Verify a new publication leads Headlines, while normal edits preserve its position.
- Check that category changes preserve article URLs and that a saved layout updates the live admin preview.
