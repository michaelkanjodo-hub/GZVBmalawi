# Sharati Private School & Sharati Kidz Centre — Website

A complete, database-backed website and administrator dashboard for a nursery & primary school in Lilongwe, Malawi.

## Run it

```bash
cd sharati-school
npm install
npm start          # http://localhost:3000
```

Optional environment variables:

| Variable | Purpose | Default |
|---|---|---|
| `PORT` | HTTP port | `3000` |
| `ADMIN_USER` | first admin username (created on first run only) | `admin` |
| `ADMIN_PASSWORD` | first admin password (created on first run only) | `Sharati@2026` |
| `SESSION_SECRET` | session signing secret — **set this in production** | random per boot |

## Admin dashboard

Visit **`/admin`** (also linked as “Staff Login” in the footer).

Default credentials: `admin` / `Sharati@2026` — **change the password immediately** under
Settings → Change Password.

From the dashboard staff can manage, with no code editing:

- School identity, contact details, WhatsApp number, map, mission/vision, fees note, uniform, rules, parent meetings
- News articles (add / edit / delete, publish toggle)
- Announcements
- Gallery photos (upload, category, caption, ordering)
- Teachers & staff profiles
- Classes, subjects, facilities, activities
- Admission steps, requirements, fees table, term dates
- Contact message inbox and admission application inbox (with status tracking and one-click WhatsApp reply)

## Images

**No stock or generated photos are bundled.** Every image slot uses a neutral SVG placeholder
(`public/img/placeholder.svg`, `avatar.svg`, `logo.svg`). Replace them:

- **Logo:** overwrite `public/img/logo.svg` with the school logo (keep the filename, or update the
  `/img/logo.svg` references in `views/partials/head.ejs`, `nav.ejs`, `footer.ejs`, `admin/*`).
- **All other photos:** upload through the admin dashboard — Gallery, News, Teachers, Facilities
  and Activities each have an image upload field. Uploads are saved to `public/uploads/`.

## Placeholder content

Seeded text that must be replaced is prefixed with `PLACEHOLDER` (staff names, fee amounts,
term dates, sample news articles). No awards, exam results or accreditation claims are invented.

## Architecture

```
sharati-school/
├── server.js        Express app: public routes, forms, SEO, admin routes, generic CRUD
├── db.js            SQLite schema, seed data, scrypt password hashing
├── data/school.db   SQLite database (git-ignored, created on first run)
├── views/
│   ├── partials/    head, nav, footer, page header, CTA band
│   ├── pages/       home, about, academics, admissions, facilities, activities,
│   │                gallery, news, article, staff, parents, contact, apply, 404
│   └── admin/       login, dashboard, generic resource editor, settings, inboxes
└── public/          css/style.css, js/main.js, img/, uploads/
```

### Database tables

`settings`, `admins`, `news`, `announcements`, `gallery`, `staff`, `facilities`, `activities`,
`classes`, `subjects`, `requirements`, `admission_steps`, `fees`, `calendar`, `messages`,
`applications`.

### Security

- scrypt password hashing with per-user salt, timing-safe comparison
- httpOnly, sameSite session cookies; session regenerated on login
- login rate limiting (8 attempts / 15 min per IP)
- all admin routes behind an auth guard; `/admin` excluded from robots.txt and marked `noindex`
- parameterised SQL everywhere, input length-clamped, uploads restricted to images ≤ 6 MB

### Front-end

No frameworks or build step — one hand-written stylesheet and ~100 lines of vanilla JS
(mobile menu, sticky header, scroll reveal, gallery filter + lightbox, delete confirmations).
Mobile-first responsive, lazy-loaded images, `prefers-reduced-motion` respected, semantic HTML,
labelled forms, keyboard-accessible lightbox and navigation.

### SEO

Per-page titles and meta descriptions, Open Graph + Twitter cards, JSON-LD `School` schema,
clean URLs, dynamic `/sitemap.xml` and `/robots.txt`, Malawi/Lilongwe local keywords.
