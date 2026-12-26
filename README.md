# Chris Xanctus — Xanctus Studio

**UI/UX Designer · Website Developer · Tech Creator · Tutor**  
Based in Ozoro, Delta State, Nigeria. Open to new work, students, and collaborations.

---

## 🌐 Live Portfolio

**[View Xanctus Studio Portfolio →](https://your-username.github.io/your-repo/)**  
*(Hosted via GitHub Pages from `index.html`)*

### Portfolio Highlights
- **Visual Style:** Ruled notebook paper background (`#f4f4f1`), ink typography (`#141414`), yellow (`#f6c945`), pink (`#f0559a`), green (`#21a35b`), and blue (`#2348d6`) accents.
- **Typography:** Google Fonts (`Jersey 10`, `Gaegu`, `Space Mono`, and `Instrument Sans`).
- **Interactive Details:** Figma-style `XANCTUS` selection frame, rotating typed headline, spinning stamp badge, pause-on-hover marquee ribbons, desktop custom cursor with magnetic CTAs, and `prefers-reduced-motion` support.
- **Zero Build Step:** Self-contained HTML/CSS/JS with inline SVG portrait medallions.

---

## 🚀 Featured Project: ✦ Tag Line

**Every event, unlocked.**

Tag Line is a minimalist, dark-mode Progressive Web App (PWA) for event discovery, digital passes, and seamless group table bookings.

### Key Features
- **Frictionless Onboarding:** Clean hero entry (`EVERY EVENT, UNLOCKED.`) routing directly to **Sign Up** (*Get Started*) or **Sign In** (*I Already Have a Pass*).
- **Squad Split (Group Bookings):** Reserve a VIP table or group package and share an invite link so friends can pay their seats individually, complete with automated deadline fallback logic (Auto-Refund, Convert to Pass, or Grace Window).
- **Digital Passes:** Instant individual passes issued upon payment for fast gate check-in.

### Brand Identity
| Element | Value |
| :--- | :--- |
| **Background** | `#0c1020` |
| **Surface / Card** | `#141a33` |
| **Accent** | `#ff7b36` |
| **Brand Mark** | `✦` |

### Tech Stack
- **Frontend:** HTML / CSS / JavaScript (PWA architecture)
- **Backend & Auth:** [Supabase](https://supabase.com/) (Database, Auth, Edge Functions)
- **Payments:** Paystack (server-side verification & refunds via Edge Functions)

---

## 🛠️ Setup & Hosting

1. Ensure your portfolio file (`index.html_2.html`) is renamed to **`index.html`** in the root of your repository.
2. Go to **Settings → Pages** on GitHub.
3. Under **Build and deployment**, set **Source** to **Deploy from a branch**, pick `main` and `/ (root)`, then click **Save**.
4. Update the `your-username` and `your-repo` placeholders in the link above once your live URL is ready.

> **Security Note:** Never commit secret keys (such as `PAYSTACK_SECRET_KEY` or `SUPABASE_SERVICE_ROLE_KEY`) to this repository. Keep payment verification and refunds inside server-side Supabase Edge Functions.

---

## 📬 Contact

Interested in working together, booking a class, or collaborating on a project? Reach out via the **Contact** button on the [live portfolio](https://your-username.github.io/your-repo/).

---

## 🔁 Rolling Back a Bad Release

**Front end (GitHub Pages)**
1. Find the bad merge commit on `main`: `git log --oneline main`.
2. Revert it: `git revert -m 1 <merge-commit>`, then push to `main`. Pages redeploys within a few minutes.
3. The revert changes `sw.js`, so phones fetch the restored app shell on their next visit.

**Database (Supabase)**
- Migrations are not undone by reverting the front end. Each migration in `supabase/migrations/` needs a matching undo written before it is applied.
- Ship database changes first, then the front end that uses them. Keep them backward compatible so an old front end still works.
- Before a risky migration, confirm the latest backup, and test a restore on a Supabase branch.

**Edge functions**
- Redeploy the previous version from git: check out the file at the last good commit and deploy it again.

---

## ✅ Automated Checks

- **Uptime** (`.github/workflows/uptime.yml`): every 30 minutes it checks the home page, the login page and the Supabase API. A failed run emails the repository owner. GitHub can delay scheduled runs, and it switches them off after 60 days without repository activity.
