# BUNNY — Video Editor Portfolio

A black-and-gold portfolio website with a private dashboard.

| Part | What it does |
|---|---|
| Public website (`/`) | Home, showreel, portfolio with category filters, about, skills, contact and enquiry form. No login. |
| Dashboard (`/admin.html`) | Sign in, upload and manage videos, manage categories, manage client enquiries, see new-enquiry alerts. |
| Supabase | Admin login, database, storage for original videos, security rules. |
| Cloudinary | Optimised delivery, adaptive HLS streaming, automatic posters. |
| Netlify Functions | Saves enquiries and performs every action that needs a secret key. |
| Resend | Emails each new enquiry to esampallybunny083@gmail.com. |

Setup takes about 30–45 minutes. Follow the steps in order.

---

## 1. Before you start

Install:

- [Node.js](https://nodejs.org) **22 or newer** (the LTS download)
- [Visual Studio Code](https://code.visualstudio.com)
- [Git](https://git-scm.com) (for GitHub)

Create accounts at [Supabase](https://supabase.com), [Cloudinary](https://cloudinary.com),
[Resend](https://resend.com), [GitHub](https://github.com) and [Netlify](https://netlify.com).

> Sign up to **Resend with esampallybunny083@gmail.com**. Until you verify your own
> domain, Resend only delivers to the address that owns the account.

## 2. Open and install

1. Extract the ZIP.
2. In VS Code choose **File → Open Folder** and pick `bunny-portfolio`.
3. Open **Terminal → New Terminal** and run:

```bash
npm install
```

4. Copy `.env.example` to a new file named `.env`:

```bash
cp .env.example .env        # Windows Command Prompt: copy .env.example .env
```

## 3. Supabase

1. Create a **New project**. Save the database password somewhere safe.
2. Open **SQL Editor → New query**, paste all of `supabase/01_schema.sql`, press **Run**.
   This creates the tables, the eight categories, the security rules and two storage buckets.
3. **Turn off public sign-up:** under **Authentication**, find the sign-in settings and
   switch **Allow new users to sign up** off. Keep email sign-in on.
4. Create your account: **Authentication → Users → Add user → Create new user**.
   Use `esampallybunny083@gmail.com`, a long unique password, and tick **Auto Confirm User**.
5. In the SQL Editor run all of `supabase/02_make_admin.sql`.
   The result must show **one row** with your email. No other account can manage the site.
6. Copy these into `.env` (find them under **Project Settings → API / API Keys**):

| `.env` name | Supabase value |
|---|---|
| `SUPABASE_URL` | Project URL, like `https://abcd.supabase.co` |
| `SUPABASE_ANON_KEY` | **Publishable** key (or legacy `anon`) |
| `SUPABASE_SERVICE_ROLE_KEY` | **Secret** key (or legacy `service_role`) — keep private |

7. Check the upload limit under **Storage → Settings**. See [File size limits](#file-size-limits).

## 4. Cloudinary

From the Cloudinary dashboard / **API Keys** page copy:

```
CLOUDINARY_CLOUD_NAME=...
CLOUDINARY_API_KEY=...
CLOUDINARY_API_SECRET=...     # keep private
```

No upload preset is needed: every upload is signed by your server function.
Leave **Strict transformations** off, so the website can request streams and posters.

## 5. Resend

1. Create an **API key** (sending access is enough) and put it in `RESEND_API_KEY`.
2. Keep `RESEND_FROM=BUNNY Portfolio <onboarding@resend.dev>` to begin with.
3. Later, with your own domain: verify it in Resend, then set
   `RESEND_FROM=BUNNY Portfolio <hello@yourdomain.com>`.

Check your spam folder for the first email and mark it "Not spam".

## 6. Run and test on your computer

```bash
npm run dev
```

- Website: <http://localhost:8888>
- Dashboard: <http://localhost:8888/admin.html>

This local server runs the same server functions as Netlify. It talks to your **real**
Supabase, Cloudinary and Resend accounts. Restart it after changing `.env`.

Automated checks (no accounts needed):

```bash
npm test
```

### Test checklist

- [ ] Submit the enquiry form on the website.
- [ ] The email arrives at esampallybunny083@gmail.com.
- [ ] Sign in to the dashboard. **Client Enquiries** shows a gold badge.
- [ ] Open the enquiry and change its status to Contacted, then Completed.
- [ ] **Upload new video**: add a title, category and a short file. Tick Publish.
- [ ] Refresh the website. The video is under its category. Play it and go full screen.
- [ ] Unpublish it (it disappears), publish it again, edit it, then delete a test video.
- [ ] Open the website in a private window: no dashboard data is available without signing in.

## 7. Upload to GitHub

Create an empty repository on GitHub (private is fine), then:

```bash
git init
git add .
git commit -m "BUNNY portfolio"
git branch -M main
git remote add origin https://github.com/YOUR-USERNAME/bunny-portfolio.git
git push -u origin main
```

`.env` is listed in `.gitignore`, so your secrets are not uploaded. Never remove that line.

## 8. Deploy on Netlify

1. Netlify → **Add new project → Import an existing project → GitHub**, choose the repository.
2. The build settings come from `netlify.toml` (command `npm run build`, publish `dist`,
   functions `netlify/functions`). Leave them as they are.
3. Add **environment variables** (Project configuration → Environment variables). Add every
   filled-in line of your `.env`. Netlify can import the whole file.
   Skip `SITE_URL` unless you use a custom domain.
4. **Deploy**. If you add or change variables later, run **Deploys → Trigger deploy**.
5. Open your site, then `/admin.html`, and repeat the test checklist.

Do not use drag-and-drop deployment: it does not build the server functions.

**Custom domain:** add it under Domain management, set `SITE_URL=https://yourdomain.com`, redeploy.

---

## Using the dashboard

**Add a video** — *Upload new video* → title, description, category → choose **Upload a video
file** or **YouTube link** → optional thumbnail → *Publish* → **Save video**. Keep the tab open
until it finishes. A published video appears in its category immediately.

Cloudinary prepares the streaming versions in the background. A large video can take several
minutes before it plays smoothly. If it still does not, use **Retry processing**.

**Settings** — the **Settings** tab edits the website's wording without touching code: portfolio
name, hero heading and description, an optional muted background video (MP4, up to 20 MB), the
showreel (choose any published video), skills and software, contact email, social links and
footer text. Press **Save changes**, then refresh the website. Empty fields keep the built-in
text. The contact email shown on the website is separate from `NOTIFY_EMAIL`, which still
receives the enquiry emails. After updating, run `supabase/01_schema.sql` again.

**Showreel** — the Showreel section stays empty until you choose a video. Upload or edit a
video, tick **Show in the Showreel section** and **Publish**, then save. Choosing another video
replaces it. The video also stays listed under its category.

**Updating an older copy** — run `supabase/01_schema.sql` again in the SQL Editor. It is safe
to repeat and adds anything new without removing your data.

**Notifications** — an email is sent for each enquiry. In the dashboard you get a badge, a
banner and a pop-up message, updating live (and checking every 45 seconds as a backup). Press
**Enable desktop alerts** for browser notifications while the dashboard is open. If an email
fails, the enquiry is still saved and shows **Send email again**.

**Forgot your password** — in Supabase delete the user under Authentication → Users, add it
again with a new password, then run `supabase/02_make_admin.sql`. Videos and enquiries are kept.

## File size limits

These come from the services, not from this website. Check the current numbers on their
pricing pages.

| Service | Free plan at the time of writing | If a file is bigger |
|---|---|---|
| Supabase Storage | 50 MB per file, 1 GB total | The video is still sent to Cloudinary, and the dashboard warns that the original was **not** kept in Supabase. A paid plan raises the limit (also raise it in Storage → Settings). |
| Cloudinary | 100 MB per video, monthly usage credits | Upload fails. Export a smaller file, upgrade, or publish it through YouTube instead. |

Tips for DaVinci Resolve exports: MP4, H.264, **1080p at about 10–16 Mbps** keeps a one-minute
edit near 100 MB or less. For free plans, export shorter clips under 50 MB or use the YouTube
option for long videos. 4K delivery needs a 4K original and enough plan quota. Streaming and 4K
use more Cloudinary credits.

Free Supabase projects can be paused after a period without activity. If the portfolio stops
loading, restore the project in the Supabase dashboard.

## How video quality works

- The original is stored privately in Supabase (within your limit).
- Cloudinary creates an adaptive **HLS** stream (`sp_auto`), allowing up to 2160p when the
  source is larger than 1080p. It never upscales.
- The player uses hls.js (native HLS where needed), with Auto or manual quality.
- If the stream is not ready, it falls back to an optimised MP4 (long side up to 1920 px),
  then to the uploaded file.
- DASH is not generated: HLS covers current desktop and mobile browsers.
- YouTube entries use YouTube's own player and quality.

## Security

- Row Level Security: visitors can read only categories and **published** videos. They cannot
  read, write or delete enquiries.
- Only the account listed in the `admins` table can manage anything. Signing in alone is not enough.
- Enquiries are inserted by a server function that validates input, has a spam trap and
  limits each visitor to 5 per hour.
- Secret keys exist only in environment variables used by server functions. The build stops
  if a secret Supabase key is placed in `SUPABASE_ANON_KEY`.
- Video playback links are public by design, so anyone with a link can watch it. Unpublishing
  hides a video from the website but does not disable a link someone already copied. Delete the
  video to remove it.
- Use a unique password, and turn on two-step verification for Supabase, Cloudinary, Resend,
  GitHub and Netlify.

## Project structure

```
public/                  The website (edit these files)
  index.html             Public page: text, links, sections
  admin.html             Private dashboard
  css/                   base.css (colours, fonts), site.css, admin.css
  js/site.js             Filters, showreel, enquiry form
  js/player.js           Video player
  js/media-urls.js       Cloudinary and thumbnail addresses
  js/validate.js         Form rules and the list of services
  js/admin/              Dashboard code
netlify/functions/       enquiry.mjs, media.mjs, notify.mjs
netlify/lib/             Server helpers (Supabase, Cloudinary, email)
supabase/                01_schema.sql (tables, security, storage), 02_make_admin.sql
framer/                  Optional Framer component
scripts/                 Build and local server
tests/                   Security and server tests
netlify.toml             Netlify settings
.env.example             List of environment variables
```

`dist/` is generated by the build. Do not edit it.

**Common edits:** colours and fonts are at the top of `public/css/base.css`. Text is in
`public/index.html`. Services are in
`js/validate.js` (and the Framer file). If you change your email or links, search the whole
project for the old value.

## Troubleshooting

| Problem | Fix |
|---|---|
| "The server is not configured yet (missing …)" | Add that variable, then restart (local) or redeploy (Netlify). |
| Dashboard says it is not connected | `SUPABASE_URL` / `SUPABASE_ANON_KEY` missing at build time. Rebuild. |
| "This account is not authorised" | Run `02_make_admin.sql`; it must return your email. |
| Upload fails immediately | Run `01_schema.sql`; check you are signed in as the admin. |
| "Invalid Signature" from Cloudinary | API key and secret do not match; copy them again without spaces. |
| Email "Failed to send" | Check `RESEND_API_KEY`; with the test sender the recipient must be your Resend account email. Netlify → Logs → Functions shows the reason. |
| Video shows "still processing" | Wait a few minutes, then use **Retry processing**. Check your Cloudinary quota. |
| Port 8888 is busy | macOS/Linux: `PORT=3000 npm run dev`. Or add `PORT=3000` to `.env`. |
