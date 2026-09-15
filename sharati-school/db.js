// Database layer - SQLite via better-sqlite3
const Database = require('better-sqlite3');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');

const DATA_DIR = path.join(__dirname, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new Database(path.join(DATA_DIR, 'school.db'));
db.pragma('journal_mode = WAL');

db.exec(`
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS admins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  salt TEXT NOT NULL,
  hash TEXT NOT NULL,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS news (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL, date TEXT, image TEXT,
  summary TEXT, body TEXT, published INTEGER DEFAULT 1,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS gallery (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category TEXT, caption TEXT, image TEXT NOT NULL, sort INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS staff (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL, position TEXT, bio TEXT, photo TEXT, sort INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS facilities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL, description TEXT, icon TEXT, image TEXT, sort INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS activities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL, description TEXT, icon TEXT, image TEXT, sort INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS classes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  level TEXT NOT NULL, name TEXT NOT NULL, description TEXT, age_range TEXT, sort INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS subjects (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, level TEXT, sort INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS requirements (
  id INTEGER PRIMARY KEY AUTOINCREMENT, text TEXT NOT NULL, sort INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS admission_steps (
  id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, description TEXT, sort INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS fees (
  id INTEGER PRIMARY KEY AUTOINCREMENT, class_name TEXT, term_fee TEXT, notes TEXT, sort INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS announcements (
  id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, body TEXT,
  date TEXT, active INTEGER DEFAULT 1
);
CREATE TABLE IF NOT EXISTS calendar (
  id INTEGER PRIMARY KEY AUTOINCREMENT, term TEXT, opens TEXT, closes TEXT, notes TEXT, sort INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, phone TEXT, email TEXT,
  subject TEXT, message TEXT, read INTEGER DEFAULT 0, created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS applications (
  id INTEGER PRIMARY KEY AUTOINCREMENT, child_name TEXT, child_dob TEXT, class_applied TEXT,
  parent_name TEXT, phone TEXT, email TEXT, previous_school TEXT, notes TEXT,
  status TEXT DEFAULT 'new', created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
`);

// ---------- password helpers ----------
function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}
function verifyPassword(password, salt, hash) {
  const cand = crypto.scryptSync(password, salt, 64).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(cand, 'hex'), Buffer.from(hash, 'hex'));
}

// ---------- settings ----------
const getSettings = () => Object.fromEntries(db.prepare('SELECT key,value FROM settings').all().map(r => [r.key, r.value]));
const setSetting = db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');

function seed() {
  const defaults = {
    school_name: 'Sharati Private School & Sharati Kidz Centre',
    short_name: 'Sharati Private School',
    motto: 'Building Bright Futures Through Quality Education',
    tagline: 'Providing a safe, caring and inspiring learning environment where every child can grow, learn and reach their full potential.',
    address: 'Area 51, Green Village (Kwa Mutu), Sharati Street, Lilongwe',
    postal: 'P.O. Box 30528, Lilongwe, Malawi',
    phone: '+265 889 977 555',
    phone_display: '0889 97 75 55',
    whatsapp: '265889977555',
    email: 'sharati.invest@gmail.com',
    hours: 'Monday – Friday: 7:00 AM – 4:30 PM | Saturday: 8:00 AM – 12:00 PM',
    facebook: 'https://facebook.com/',
    map_embed: 'https://www.google.com/maps?q=Area%2051%20Lilongwe%20Malawi&output=embed',
    map_link: 'https://www.google.com/maps/search/?api=1&query=Area+51+Lilongwe+Malawi',
    about_intro: 'Sharati Private School & Sharati Kidz Centre is a preschool and primary school in Area 51, Lilongwe, offering an integrated Malawi and Cambridge syllabus. We provide nursery and primary education in a safe, welcoming environment where academic excellence goes hand in hand with discipline, confidence, creativity, good character and practical life skills.',
    mission: 'To provide affordable, high quality nursery and primary education that develops every child academically, socially, physically and morally, and prepares them to take confident steps into the next stage of learning.',
    vision: 'To be a trusted centre of learning in Lilongwe where every child is known, nurtured and equipped to reach their full potential.',
    fees_note: 'PLACEHOLDER — please update with the school\'s current fee structure. Affordable fees with flexible payment arrangements are available; contact the school office for details.',
    uniform_info: 'PLACEHOLDER — Uniform: school shirt/blouse with the school badge, navy shorts or skirt, black shoes and white socks. A sports kit is required for Physical Education days. Uniforms may be purchased at the school office.',
    rules_info: 'PLACEHOLDER — Pupils are expected to arrive on time, wear full uniform, respect teachers and fellow pupils, keep the school clean, and complete all homework. Mobile phones are not allowed in class.',
    meetings_info: 'PLACEHOLDER — Parents\' meetings are held once each term. Dates are announced in advance via WhatsApp and on this website.',
    admissions_open: '1',
    admin_seeded_password: '',
  };
  const tx = db.transaction(() => {
    for (const [k, v] of Object.entries(defaults)) {
      const exists = db.prepare('SELECT 1 FROM settings WHERE key=?').get(k);
      if (!exists) setSetting.run(k, v);
    }
  });
  tx();

  if (!db.prepare('SELECT COUNT(*) c FROM admins').get().c) {
    const pwd = process.env.ADMIN_PASSWORD || 'Sharati@2026';
    const { salt, hash } = hashPassword(pwd);
    db.prepare('INSERT INTO admins(username,salt,hash) VALUES(?,?,?)').run(process.env.ADMIN_USER || 'admin', salt, hash);
    console.log(`[seed] Admin account created -> user: ${process.env.ADMIN_USER || 'admin'} / password: ${pwd}`);
  }

  const seedIf = (table, rows, cols) => {
    if (db.prepare(`SELECT COUNT(*) c FROM ${table}`).get().c) return;
    const stmt = db.prepare(`INSERT INTO ${table}(${cols.join(',')}) VALUES(${cols.map(() => '?').join(',')})`);
    const tx2 = db.transaction(() => rows.forEach(r => stmt.run(cols.map(c => r[c] ?? null))));
    tx2();
  };

  seedIf('classes', [
    { level: 'Nursery', name: 'Baby Class', age_range: '2 – 3 years', description: 'A gentle first step into school: songs, stories, play and building confidence away from home.', sort: 1 },
    { level: 'Nursery', name: 'Middle Class', age_range: '3 – 4 years', description: 'Letters, numbers, colours and shapes through structured play and creative activities.', sort: 2 },
    { level: 'Nursery', name: 'Reception', age_range: '4 – 5 years', description: 'Early reading, writing and numeracy that prepare children for a smooth start in Standard 1.', sort: 3 },
    { level: 'Primary', name: 'Standard 1', age_range: '5 – 6 years', description: 'Foundation literacy and numeracy with plenty of guided practice.', sort: 4 },
    { level: 'Primary', name: 'Standard 2', age_range: '6 – 7 years', description: 'Confident reading, writing and number work across core subjects.', sort: 5 },
    { level: 'Primary', name: 'Standard 3', age_range: '7 – 8 years', description: 'Wider subject learning including Science and Social Studies.', sort: 6 },
    { level: 'Primary', name: 'Standard 4', age_range: '8 – 9 years', description: 'Independent study habits and structured written work.', sort: 7 },
    { level: 'Primary', name: 'Standard 5', age_range: '9 – 10 years', description: 'Deeper subject knowledge with regular assessment and feedback.', sort: 8 },
    { level: 'Primary', name: 'Standard 6', age_range: '10 – 11 years', description: 'Strengthening comprehension, problem solving and research skills.', sort: 9 },
    { level: 'Primary', name: 'Standard 7', age_range: '11 – 12 years', description: 'Exam technique, revision skills and leadership responsibilities.', sort: 10 },
    { level: 'Primary', name: 'Standard 8', age_range: '12 – 13 years', description: 'Final primary year with focused preparation for secondary selection.', sort: 11 },
  ], ['level', 'name', 'age_range', 'description', 'sort']);

  seedIf('subjects', [
    ...['English', 'Chichewa', 'Mathematics', 'Science', 'Social Studies', 'Agriculture', 'Expressive Arts', 'Life Skills', 'Computer Studies'].map((n, i) => ({ name: n, level: 'Primary', sort: i })),
    ...['Basic Literacy', 'Numeracy', 'Communication Skills', 'Creative Activities', 'Social Development', 'Play-Based Learning', 'Early Childhood Development'].map((n, i) => ({ name: n, level: 'Nursery', sort: i })),
  ], ['name', 'level', 'sort']);

  seedIf('facilities', [
    { title: 'Modern Classrooms', description: 'Bright, well-ventilated classrooms with small class sizes so every child gets attention.', icon: '🏫', image: '/img/placeholder.svg', sort: 1 },
    { title: 'Library', description: 'A quiet reading corner stocked with age-appropriate story and reference books.', icon: '📚', image: '/img/placeholder.svg', sort: 2 },
    { title: 'Computer Room', description: 'Computers for Computer Studies lessons and basic digital skills from an early age.', icon: '💻', image: '/img/placeholder.svg', sort: 3 },
    { title: 'Science Learning Area', description: 'A practical space for simple experiments and hands-on discovery lessons.', icon: '🔬', image: '/img/placeholder.svg', sort: 4 },
    { title: 'Playground', description: 'Safe outdoor play equipment where younger learners build strength and confidence.', icon: '🛝', image: '/img/placeholder.svg', sort: 5 },
    { title: 'Sports Facilities', description: 'Grounds for football, netball, volleyball and athletics practice.', icon: '⚽', image: '/img/placeholder.svg', sort: 6 },
    { title: 'Clean Toilets', description: 'Separate, regularly cleaned sanitation facilities with handwashing points.', icon: '🚻', image: '/img/placeholder.svg', sort: 7 },
    { title: 'Safe School Grounds', description: 'Fenced and supervised premises with controlled entry and pupil sign-out.', icon: '🛡️', image: '/img/placeholder.svg', sort: 8 },
  ], ['title', 'description', 'icon', 'image', 'sort']);

  seedIf('activities', [
    { title: 'Football', description: 'Boys and girls train and play friendly matches each term.', icon: '⚽', image: '/img/placeholder.svg', sort: 1 },
    { title: 'Netball', description: 'Team practice and inter-class competitions.', icon: '🏐', image: '/img/placeholder.svg', sort: 2 },
    { title: 'Volleyball', description: 'Coaching sessions that build coordination and teamwork.', icon: '🏐', image: '/img/placeholder.svg', sort: 3 },
    { title: 'Athletics', description: 'Track and field practice leading to our annual sports day.', icon: '🏃', image: '/img/placeholder.svg', sort: 4 },
    { title: 'Music', description: 'Singing, rhythm and performance for all age groups.', icon: '🎵', image: '/img/placeholder.svg', sort: 5 },
    { title: 'Drama', description: 'Class plays and stage performances that build confidence.', icon: '🎭', image: '/img/placeholder.svg', sort: 6 },
    { title: 'Debate', description: 'Public speaking clubs that sharpen thinking and expression.', icon: '🗣️', image: '/img/placeholder.svg', sort: 7 },
    { title: 'Art', description: 'Drawing, painting and craft work displayed around the school.', icon: '🎨', image: '/img/placeholder.svg', sort: 8 },
    { title: 'Educational Trips', description: 'Guided visits that connect classroom learning to the real world.', icon: '🚌', image: '/img/placeholder.svg', sort: 9 },
    { title: 'Cultural Activities', description: 'Traditional dance, storytelling and celebration of Malawian heritage.', icon: '🪘', image: '/img/placeholder.svg', sort: 10 },
  ], ['title', 'description', 'icon', 'image', 'sort']);

  seedIf('admission_steps', [
    { title: 'Submit an enquiry', description: 'Call, WhatsApp or send us the enquiry form on this website and tell us about your child.', sort: 1 },
    { title: 'Visit the school', description: 'Come and see our classrooms and grounds and meet the teachers. Visits are welcome during office hours.', sort: 2 },
    { title: 'Complete the application form', description: 'Fill in the online application form or collect a printed copy from the school office.', sort: 3 },
    { title: 'Submit required documents', description: 'Bring the documents listed under Requirements to the office.', sort: 4 },
    { title: 'Receive admission confirmation', description: 'We confirm your child\'s place and share the starting date, class and fee arrangements.', sort: 5 },
  ], ['title', 'description', 'sort']);

  seedIf('requirements', [
    { text: 'Child\'s birth certificate (or under-five card)', sort: 1 },
    { text: 'Previous school records or transfer letter, where applicable', sort: 2 },
    { text: 'Two passport-size photographs of the child', sort: 3 },
    { text: 'Parent/guardian identification (National ID)', sort: 4 },
    { text: 'Completed application form', sort: 5 },
  ], ['text', 'sort']);

  seedIf('fees', [
    { class_name: 'Baby / Middle Class', term_fee: 'PLACEHOLDER', notes: 'Contact the office for current fees', sort: 1 },
    { class_name: 'Reception', term_fee: 'PLACEHOLDER', notes: 'Flexible payment plans available', sort: 2 },
    { class_name: 'Standard 1 – 4', term_fee: 'PLACEHOLDER', notes: 'Flexible payment plans available', sort: 3 },
    { class_name: 'Standard 5 – 8', term_fee: 'PLACEHOLDER', notes: 'Flexible payment plans available', sort: 4 },
  ], ['class_name', 'term_fee', 'notes', 'sort']);

  seedIf('calendar', [
    { term: 'Term 1 (PLACEHOLDER)', opens: 'September 2026', closes: 'December 2026', notes: 'Mid-term break in October', sort: 1 },
    { term: 'Term 2 (PLACEHOLDER)', opens: 'January 2027', closes: 'April 2027', notes: 'Parents\' meeting in February', sort: 2 },
    { term: 'Term 3 (PLACEHOLDER)', opens: 'April 2027', closes: 'July 2027', notes: 'End of year examinations', sort: 3 },
  ], ['term', 'opens', 'closes', 'notes', 'sort']);

  seedIf('staff', [
    { name: 'PLACEHOLDER — Headteacher Name', position: 'Headteacher', bio: 'Leads the school and oversees teaching, discipline and day-to-day management. Replace this placeholder with the headteacher\'s real name and biography.', photo: '/img/avatar.svg', sort: 1 },
    { name: 'PLACEHOLDER — Deputy Head Name', position: 'Deputy Headteacher', bio: 'Supports the headteacher and coordinates pupil welfare and staff duties. Replace with real details.', photo: '/img/avatar.svg', sort: 2 },
    { name: 'PLACEHOLDER — Academic Director', position: 'Academic Director', bio: 'Oversees the integrated Malawi and Cambridge curriculum, assessment and teacher development.', photo: '/img/avatar.svg', sort: 3 },
    { name: 'PLACEHOLDER — Nursery Coordinator', position: 'Nursery Coordinator', bio: 'Leads the Kidz Centre and the Baby, Middle and Reception classes.', photo: '/img/avatar.svg', sort: 4 },
    { name: 'PLACEHOLDER — Class Teacher', position: 'Class Teacher, Lower Primary', bio: 'Qualified primary teacher responsible for foundation literacy and numeracy.', photo: '/img/avatar.svg', sort: 5 },
    { name: 'PLACEHOLDER — Class Teacher', position: 'Class Teacher, Upper Primary', bio: 'Qualified primary teacher preparing pupils for secondary selection.', photo: '/img/avatar.svg', sort: 6 },
  ], ['name', 'position', 'bio', 'photo', 'sort']);

  seedIf('news', [
    { title: '2026 School Opening Dates', date: '2026-08-20', image: '/img/placeholder.svg', summary: 'PLACEHOLDER — Term dates for the new academic year have been confirmed. Please note the reporting day for each class.', body: 'PLACEHOLDER ARTICLE. Replace this text from the admin dashboard.\n\nAll pupils are expected to report on the first day of term in full uniform and with the required books and stationery. Nursery classes begin at 7:30 AM and primary classes at 7:00 AM.\n\nParents with questions about reporting dates should contact the school office on 0889 97 75 55.' },
    { title: 'Parents Meeting Announcement', date: '2026-08-28', image: '/img/placeholder.svg', summary: 'PLACEHOLDER — All parents and guardians are invited to the termly parents\' meeting at the school hall.', body: 'PLACEHOLDER ARTICLE. Replace this text from the admin dashboard.\n\nThe meeting will cover pupil progress, the term calendar, fees arrangements and school activities. Class teachers will be available afterwards for individual discussions.' },
    { title: 'Inter-School Sports Competition', date: '2026-09-05', image: '/img/placeholder.svg', summary: 'PLACEHOLDER — Our football and netball teams will take part in the zone competition this month.', body: 'PLACEHOLDER ARTICLE. Replace this text from the admin dashboard.\n\nPupils selected for the teams will train after classes on Tuesday and Thursday. Parents are welcome to come and support.' },
    { title: 'End of Term Examination Timetable', date: '2026-09-10', image: '/img/placeholder.svg', summary: 'PLACEHOLDER — The examination timetable is now available at the school office and from class teachers.', body: 'PLACEHOLDER ARTICLE. Replace this text from the admin dashboard.\n\nPupils should revise daily and arrive on time for every paper. Reports will be issued to parents at the end of term.' },
  ], ['title', 'date', 'image', 'summary', 'body']);

  seedIf('announcements', [
    { title: 'Enrolment is open for the new intake', body: 'PLACEHOLDER — Places are available in Baby Class through Standard 7. Visit the school or send us an enquiry to reserve a place.', date: '2026-09-11', active: 1 },
    { title: 'Remedial classes available', body: 'PLACEHOLDER — Extra support lessons are offered for pupils who need additional help in English and Mathematics.', date: '2026-09-01', active: 1 },
  ], ['title', 'body', 'date', 'active']);

  seedIf('gallery', [
    { category: 'Classrooms', caption: 'Learning together in class', image: '/img/placeholder.svg', sort: 1 },
    { category: 'Classrooms', caption: 'Our Kidz Centre classroom', image: '/img/placeholder.svg', sort: 2 },
    { category: 'Pupils', caption: 'Reading time in the library', image: '/img/placeholder.svg', sort: 3 },
    { category: 'Pupils', caption: 'Computer Studies lesson', image: '/img/placeholder.svg', sort: 4 },
    { category: 'Teachers', caption: 'Our teaching team', image: '/img/placeholder.svg', sort: 5 },
    { category: 'Sports', caption: 'Sports on the school field', image: '/img/placeholder.svg', sort: 6 },
    { category: 'Activities', caption: 'Playground fun', image: '/img/placeholder.svg', sort: 7 },
    { category: 'School Events', caption: 'Music and drama performance', image: '/img/placeholder.svg', sort: 8 },
    { category: 'School Events', caption: 'Around the school', image: '/img/placeholder.svg', sort: 9 },
  ], ['category', 'caption', 'image', 'sort']);
}

seed();

module.exports = { db, getSettings, setSetting, hashPassword, verifyPassword };
