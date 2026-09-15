const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const session = require('express-session');
const multer = require('multer');
const { db, getSettings, setSetting, hashPassword, verifyPassword } = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.set('trust proxy', 1);
app.use(express.urlencoded({ extended: true, limit: '2mb' }));
app.use(express.json({ limit: '2mb' }));
app.use(session({
  name: 'sharati.sid',
  secret: process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex'),
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', maxAge: 1000 * 60 * 60 * 8 },
}));
app.use(express.static(path.join(__dirname, 'public'), { maxAge: '7d' }));

// uploads
const UPLOAD_DIR = path.join(__dirname, 'public', 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
const upload = multer({
  storage: multer.diskStorage({
    destination: (r, f, cb) => cb(null, UPLOAD_DIR),
    filename: (r, f, cb) => cb(null, Date.now() + '-' + f.originalname.replace(/[^\w.\-]/g, '_')),
  }),
  limits: { fileSize: 6 * 1024 * 1024 },
  fileFilter: (r, f, cb) => cb(null, /^image\//.test(f.mimetype)),
});

// ---------- helpers ----------
const all = (sql, ...p) => db.prepare(sql).all(...p);
const one = (sql, ...p) => db.prepare(sql).get(...p);
const run = (sql, ...p) => db.prepare(sql).run(...p);
const clean = (v, max = 5000) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

app.use((req, res, next) => {
  res.locals.s = getSettings();
  res.locals.path = req.path;
  res.locals.waLink = (msg) => `https://wa.me/${res.locals.s.whatsapp}?text=${encodeURIComponent(msg || 'Hello Sharati Private School, I would like to enquire about enrolment.')}`;
  res.locals.user = req.session.admin || null;
  next();
});

function requireAdmin(req, res, next) {
  if (req.session.admin) return next();
  return res.redirect('/admin/login?next=' + encodeURIComponent(req.originalUrl));
}

function siteData() {
  return {
    classes: all('SELECT * FROM classes ORDER BY sort'),
    subjects: all('SELECT * FROM subjects ORDER BY sort'),
    facilities: all('SELECT * FROM facilities ORDER BY sort'),
    activities: all('SELECT * FROM activities ORDER BY sort'),
    staff: all('SELECT * FROM staff ORDER BY sort'),
    news: all('SELECT * FROM news WHERE published=1 ORDER BY date DESC, id DESC'),
    gallery: all('SELECT * FROM gallery ORDER BY sort, id'),
    announcements: all('SELECT * FROM announcements WHERE active=1 ORDER BY date DESC'),
    steps: all('SELECT * FROM admission_steps ORDER BY sort'),
    requirements: all('SELECT * FROM requirements ORDER BY sort'),
    fees: all('SELECT * FROM fees ORDER BY sort'),
    calendar: all('SELECT * FROM calendar ORDER BY sort'),
  };
}

// ================= PUBLIC =================
app.get('/', (req, res) => {
  const d = siteData();
  res.render('pages/home', { page: 'home', d, seo: { title: null, desc: null } });
});

const simple = (route, view, page, title, desc) => app.get(route, (req, res) =>
  res.render(view, { page, d: siteData(), seo: { title, desc } }));

simple('/about', 'pages/about', 'about', 'About Us', 'Learn about our mission, vision and core values as a nursery and primary school in Lilongwe, Malawi.');
simple('/academics', 'pages/academics', 'academics', 'Academics', 'Nursery and primary classes, subjects and the integrated Malawi & Cambridge curriculum.');
simple('/admissions', 'pages/admissions', 'admissions', 'Admissions', 'Admissions are open. See our simple five-step admission process and entry requirements.');
simple('/facilities', 'pages/facilities', 'facilities', 'Facilities', 'Modern classrooms, library, computer room, playground, sports facilities and safe grounds.');
simple('/activities', 'pages/activities', 'activities', 'Activities', 'Football, netball, volleyball, athletics, music, drama, debate, art and educational trips.');
simple('/gallery', 'pages/gallery', 'gallery', 'Gallery', 'Photos of our classrooms, pupils, teachers, sports and school events.');
simple('/parents', 'pages/parents', 'parents', 'Parent Information', 'School calendar, term dates, fees, uniform, school rules and parent meetings.');
simple('/staff', 'pages/staff', 'staff', 'Our Teachers & Leadership', 'Meet the leadership team and teachers.');
simple('/contact', 'pages/contact', 'contact', 'Contact Us', 'Phone, WhatsApp, email, opening hours, contact form and directions to the school.');
simple('/apply', 'pages/apply', 'apply', 'Apply Now', 'Apply online for a place at our nursery or primary school in Lilongwe, Malawi.');

app.get('/news', (req, res) => res.render('pages/news', { page: 'news', d: siteData(), seo: { title: 'News & Announcements', desc: 'Latest school news, announcements and notices for parents.' } }));

app.get('/news/:id', (req, res) => {
  const article = one('SELECT * FROM news WHERE id=? AND published=1', req.params.id);
  if (!article) return res.status(404).render('pages/404', { page: '', d: siteData(), seo: { title: 'Not found', desc: '' } });
  res.render('pages/article', { page: 'news', d: siteData(), article, seo: { title: article.title, desc: (article.summary || '').slice(0, 155) } });
});

// forms
app.post('/contact', (req, res) => {
  const { name, phone, email, subject, message } = req.body;
  if (!clean(name) || !clean(message) || (!clean(phone) && !clean(email))) {
    return res.redirect('/contact?status=error#contact-form');
  }
  run('INSERT INTO messages(name,phone,email,subject,message) VALUES(?,?,?,?,?)',
    clean(name, 120), clean(phone, 40), clean(email, 160), clean(subject, 160) || 'General enquiry', clean(message, 4000));
  res.redirect('/contact?status=sent#contact-form');
});

app.post('/apply', (req, res) => {
  const b = req.body;
  if (!clean(b.child_name) || !clean(b.parent_name) || !clean(b.phone)) return res.redirect('/apply?status=error#form');
  run(`INSERT INTO applications(child_name,child_dob,class_applied,parent_name,phone,email,previous_school,notes)
       VALUES(?,?,?,?,?,?,?,?)`,
    clean(b.child_name, 120), clean(b.child_dob, 40), clean(b.class_applied, 60), clean(b.parent_name, 120),
    clean(b.phone, 40), clean(b.email, 160), clean(b.previous_school, 160), clean(b.notes, 3000));
  res.redirect('/apply?status=sent#form');
});

// SEO
app.get('/robots.txt', (req, res) => res.type('text/plain').send(`User-agent: *\nAllow: /\nDisallow: /admin\nSitemap: ${req.protocol}://${req.get('host')}/sitemap.xml\n`));
app.get('/sitemap.xml', (req, res) => {
  const base = `${req.protocol}://${req.get('host')}`;
  const urls = ['/', '/about', '/academics', '/admissions', '/facilities', '/activities', '/gallery', '/news', '/parents', '/staff', '/contact', '/apply']
    .concat(all('SELECT id FROM news WHERE published=1').map(n => '/news/' + n.id));
  res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(u => `<url><loc>${base}${u}</loc></url>`).join('\n')}\n</urlset>`);
});

// ================= ADMIN =================
app.get('/admin/login', (req, res) => {
  if (req.session.admin) return res.redirect('/admin');
  res.render('admin/login', { error: req.query.error, next: req.query.next || '/admin' });
});

const attempts = new Map();
app.post('/admin/login', (req, res) => {
  const ip = req.ip;
  const rec = attempts.get(ip) || { n: 0, t: Date.now() };
  if (Date.now() - rec.t > 15 * 60 * 1000) { rec.n = 0; rec.t = Date.now(); }
  if (rec.n >= 8) return res.redirect('/admin/login?error=' + encodeURIComponent('Too many attempts. Try again later.'));
  const u = one('SELECT * FROM admins WHERE username=?', clean(req.body.username, 60));
  let ok = false;
  try { ok = !!u && verifyPassword(String(req.body.password || ''), u.salt, u.hash); } catch (e) { ok = false; }
  if (!ok) { rec.n++; attempts.set(ip, rec); return res.redirect('/admin/login?error=' + encodeURIComponent('Invalid username or password.')); }
  attempts.delete(ip);
  req.session.regenerate(() => {
    req.session.admin = { id: u.id, username: u.username };
    res.redirect(typeof req.body.next === 'string' && req.body.next.startsWith('/admin') ? req.body.next : '/admin');
  });
});

app.post('/admin/logout', requireAdmin, (req, res) => req.session.destroy(() => res.redirect('/admin/login')));

app.get('/admin', requireAdmin, (req, res) => {
  res.render('admin/dashboard', {
    counts: {
      news: one('SELECT COUNT(*) c FROM news').c,
      gallery: one('SELECT COUNT(*) c FROM gallery').c,
      staff: one('SELECT COUNT(*) c FROM staff').c,
      messages: one('SELECT COUNT(*) c FROM messages WHERE read=0').c,
      applications: one("SELECT COUNT(*) c FROM applications WHERE status='new'").c,
      announcements: one('SELECT COUNT(*) c FROM announcements').c,
    },
    recentMessages: all('SELECT * FROM messages ORDER BY id DESC LIMIT 5'),
    recentApps: all('SELECT * FROM applications ORDER BY id DESC LIMIT 5'),
  });
});

// --- settings ---
app.get('/admin/settings', requireAdmin, (req, res) => res.render('admin/settings', { saved: req.query.saved }));
app.post('/admin/settings', requireAdmin, (req, res) => {
  const allowed = ['school_name', 'short_name', 'motto', 'tagline', 'address', 'postal', 'phone', 'phone_display', 'whatsapp', 'email', 'hours', 'facebook', 'map_embed', 'map_link', 'about_intro', 'mission', 'vision', 'fees_note', 'uniform_info', 'rules_info', 'meetings_info', 'admissions_open'];
  const tx = db.transaction(() => {
    for (const k of allowed) if (k in req.body) setSetting.run(k, clean(req.body[k], 8000));
    if (!('admissions_open' in req.body)) setSetting.run('admissions_open', '0');
  });
  tx();
  res.redirect('/admin/settings?saved=1');
});

// --- password ---
app.post('/admin/password', requireAdmin, (req, res) => {
  const u = one('SELECT * FROM admins WHERE id=?', req.session.admin.id);
  const cur = String(req.body.current || ''), np = String(req.body.new || '');
  let ok = false; try { ok = verifyPassword(cur, u.salt, u.hash); } catch (e) {}
  if (!ok) return res.redirect('/admin/settings?saved=badpass');
  if (np.length < 8) return res.redirect('/admin/settings?saved=short');
  const { salt, hash } = hashPassword(np);
  run('UPDATE admins SET salt=?, hash=? WHERE id=?', salt, hash, u.id);
  res.redirect('/admin/settings?saved=pass');
});

// --- generic CRUD factory ---
const RESOURCES = {
  news: { table: 'news', label: 'News', fields: ['title', 'date', 'image', 'summary', 'body', 'published'], order: 'date DESC, id DESC', imageField: 'image' },
  gallery: { table: 'gallery', label: 'Gallery', fields: ['category', 'caption', 'image', 'sort'], order: 'sort, id', imageField: 'image' },
  staff: { table: 'staff', label: 'Teachers & Staff', fields: ['name', 'position', 'bio', 'photo', 'sort'], order: 'sort, id', imageField: 'photo' },
  facilities: { table: 'facilities', label: 'Facilities', fields: ['title', 'description', 'icon', 'image', 'sort'], order: 'sort, id', imageField: 'image' },
  activities: { table: 'activities', label: 'Activities', fields: ['title', 'description', 'icon', 'image', 'sort'], order: 'sort, id', imageField: 'image' },
  classes: { table: 'classes', label: 'Classes', fields: ['level', 'name', 'age_range', 'description', 'sort'], order: 'sort, id' },
  subjects: { table: 'subjects', label: 'Subjects', fields: ['name', 'level', 'sort'], order: 'sort, id' },
  requirements: { table: 'requirements', label: 'Admission Requirements', fields: ['text', 'sort'], order: 'sort, id' },
  steps: { table: 'admission_steps', label: 'Admission Steps', fields: ['title', 'description', 'sort'], order: 'sort, id' },
  fees: { table: 'fees', label: 'School Fees', fields: ['class_name', 'term_fee', 'notes', 'sort'], order: 'sort, id' },
  announcements: { table: 'announcements', label: 'Announcements', fields: ['title', 'body', 'date', 'active'], order: 'date DESC, id DESC' },
  calendar: { table: 'calendar', label: 'Term Dates', fields: ['term', 'opens', 'closes', 'notes', 'sort'], order: 'sort, id' },
};
const BOOLS = new Set(['published', 'active']);
const LONG = new Set(['body', 'bio', 'description', 'summary', 'notes']);

app.get('/admin/r/:res', requireAdmin, (req, res) => {
  const cfg = RESOURCES[req.params.res];
  if (!cfg) return res.status(404).send('Unknown section');
  res.render('admin/resource', { key: req.params.res, cfg, rows: all(`SELECT * FROM ${cfg.table} ORDER BY ${cfg.order}`), BOOLS, LONG, editing: null });
});

app.get('/admin/r/:res/:id/edit', requireAdmin, (req, res) => {
  const cfg = RESOURCES[req.params.res];
  if (!cfg) return res.status(404).send('Unknown section');
  const editing = one(`SELECT * FROM ${cfg.table} WHERE id=?`, req.params.id);
  res.render('admin/resource', { key: req.params.res, cfg, rows: all(`SELECT * FROM ${cfg.table} ORDER BY ${cfg.order}`), BOOLS, LONG, editing });
});

function collect(cfg, body, file) {
  const vals = {};
  for (const f of cfg.fields) {
    if (BOOLS.has(f)) vals[f] = body[f] ? 1 : 0;
    else vals[f] = clean(body[f], 20000);
  }
  if (file && cfg.imageField) vals[cfg.imageField] = '/uploads/' + file.filename;
  return vals;
}

app.post('/admin/r/:res', requireAdmin, upload.single('upload'), (req, res) => {
  const cfg = RESOURCES[req.params.res];
  if (!cfg) return res.status(404).send('Unknown section');
  const vals = collect(cfg, req.body, req.file);
  const id = clean(req.body.id, 20);
  if (id) {
    if (cfg.imageField && !vals[cfg.imageField]) delete vals[cfg.imageField];
    const keys = Object.keys(vals);
    run(`UPDATE ${cfg.table} SET ${keys.map(k => k + '=?').join(',')} WHERE id=?`, ...keys.map(k => vals[k]), id);
  } else {
    const keys = Object.keys(vals);
    run(`INSERT INTO ${cfg.table}(${keys.join(',')}) VALUES(${keys.map(() => '?').join(',')})`, ...keys.map(k => vals[k]));
  }
  res.redirect('/admin/r/' + req.params.res);
});

app.post('/admin/r/:res/:id/delete', requireAdmin, (req, res) => {
  const cfg = RESOURCES[req.params.res];
  if (!cfg) return res.status(404).send('Unknown section');
  run(`DELETE FROM ${cfg.table} WHERE id=?`, req.params.id);
  res.redirect('/admin/r/' + req.params.res);
});

// --- inbox ---
app.get('/admin/messages', requireAdmin, (req, res) =>
  res.render('admin/messages', { rows: all('SELECT * FROM messages ORDER BY id DESC') }));
app.post('/admin/messages/:id/read', requireAdmin, (req, res) => { run('UPDATE messages SET read=1 WHERE id=?', req.params.id); res.redirect('/admin/messages'); });
app.post('/admin/messages/:id/delete', requireAdmin, (req, res) => { run('DELETE FROM messages WHERE id=?', req.params.id); res.redirect('/admin/messages'); });

app.get('/admin/applications', requireAdmin, (req, res) =>
  res.render('admin/applications', { rows: all('SELECT * FROM applications ORDER BY id DESC') }));
app.post('/admin/applications/:id/status', requireAdmin, (req, res) => {
  const st = ['new', 'contacted', 'accepted', 'closed'].includes(req.body.status) ? req.body.status : 'new';
  run('UPDATE applications SET status=? WHERE id=?', st, req.params.id); res.redirect('/admin/applications');
});
app.post('/admin/applications/:id/delete', requireAdmin, (req, res) => { run('DELETE FROM applications WHERE id=?', req.params.id); res.redirect('/admin/applications'); });

app.use((req, res) => res.status(404).render('pages/404', { page: '', d: siteData(), seo: { title: 'Page not found', desc: '' } }));

app.listen(PORT, '0.0.0.0', () => console.log('Sharati school site running on http://0.0.0.0:' + PORT));
