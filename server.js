const express = require('express');
const path = require('path');
const bcrypt = require('bcryptjs');
const cors = require('cors');
const { createClient } = require('@libsql/client');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Database Setup (Turso / LibSQL)
const db = createClient({
  url: process.env.TURSO_DATABASE_URL,
  authToken: process.env.TURSO_AUTH_TOKEN,
});

async function initDB() {
  await db.execute(`
    CREATE TABLE IF NOT EXISTS departments (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      color TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS employees (
      id TEXT PRIMARY KEY,
      first_name TEXT NOT NULL,
      last_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      department_id TEXT NOT NULL,
      position TEXT NOT NULL,
      join_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Active',
      password_hash TEXT NOT NULL,
      FOREIGN KEY (department_id) REFERENCES departments(id)
    );
    CREATE TABLE IF NOT EXISTS leave_types (
      type TEXT PRIMARY KEY,
      total_days INTEGER NOT NULL,
      is_paid INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS leave_balances (
      employee_id TEXT NOT NULL,
      leave_type TEXT NOT NULL,
      used_days INTEGER NOT NULL DEFAULT 0,
      total_days INTEGER NOT NULL,
      PRIMARY KEY (employee_id, leave_type),
      FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE,
      FOREIGN KEY (leave_type) REFERENCES leave_types(type)
    );
    CREATE TABLE IF NOT EXISTS leaves (
      id TEXT PRIMARY KEY,
      employee_id TEXT NOT NULL,
      leave_type TEXT NOT NULL,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Pending',
      applied_date TEXT NOT NULL,
      FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE,
      FOREIGN KEY (leave_type) REFERENCES leave_types(type)
    );
    CREATE TABLE IF NOT EXISTS attendance (
      date TEXT NOT NULL,
      employee_id TEXT NOT NULL,
      status TEXT NOT NULL,
      clock_in TEXT,
      clock_out TEXT,
      PRIMARY KEY (date, employee_id),
      FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS salary_configs (
      employee_id TEXT PRIMARY KEY,
      basic_salary REAL NOT NULL,
      bank_name TEXT DEFAULT '',
      account_number TEXT DEFAULT '',
      branch TEXT DEFAULT '',
      FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS allowances (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id TEXT NOT NULL,
      name TEXT NOT NULL,
      amount REAL NOT NULL DEFAULT 0,
      FOREIGN KEY (employee_id) REFERENCES salary_configs(employee_id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS holidays (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      date TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'Public'
    );
    CREATE TABLE IF NOT EXISTS announcements (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      priority TEXT NOT NULL DEFAULT 'Normal',
      target TEXT NOT NULL DEFAULT 'All',
      date TEXT NOT NULL,
      author TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS clock_records (
      date_employee TEXT PRIMARY KEY,
      clock_in TEXT,
      clock_out TEXT
    );
    CREATE TABLE IF NOT EXISTS audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL,
      user_name TEXT NOT NULL,
      action TEXT NOT NULL,
      details TEXT,
      ip_address TEXT,
      timestamp TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);
  await seedData();
}

async function seedData() {
  const res = await db.execute('SELECT COUNT(*) as c FROM departments');
  if (res.rows[0].c > 0) return;

  console.log('Seeding default data...');
  
  await db.executeMany({
    sql: 'INSERT INTO departments (id, name, color) VALUES (?, ?, ?)',
    args: [
      ['d1','Engineering','#0D7C66'], ['d2','Design','#2C6E8A'], ['d3','Marketing','#D4880F'],
      ['d4','Human Resources','#C0392B'], ['d5','Finance','#8E44AD']
    ]
  });

  await db.executeMany({
    sql: 'INSERT OR IGNORE INTO leave_types (type, total_days, is_paid) VALUES (?, ?, ?)',
    args: [
      ['Annual',14,1], ['Sick',7,1], ['Casual',7,0], ['Maternity',84,1], ['Paternity',5,1], ['Unpaid',30,0]
    ]
  });

  const adminHash = bcrypt.hashSync('admin123', 10);
  await db.execute({ sql: "INSERT OR IGNORE INTO settings (key, value) VALUES ('admin_password_hash', ?)", args: [adminHash] });

  const emps = [
    {id:'e1',fn:'Sarah',ln:'Chen',email:'sarah.chen@company.com',dept:'d1',pos:'Senior Developer',jd:'2022-03-15'},
    {id:'e2',fn:'Marcus',ln:'Johnson',email:'marcus.j@company.com',dept:'d1',pos:'Backend Engineer',jd:'2022-06-01'},
    {id:'e3',fn:'Aisha',ln:'Patel',email:'aisha.p@company.com',dept:'d2',pos:'UI/UX Designer',jd:'2021-11-20'},
    {id:'e4',fn:'James',ln:'Wilson',email:'james.w@company.com',dept:'d3',pos:'Marketing Manager',jd:'2020-08-10'},
    {id:'e5',fn:'Priya',ln:'Sharma',email:'priya.s@company.com',dept:'d4',pos:'HR Specialist',jd:'2023-01-05'},
    {id:'e6',fn:'David',ln:'Kim',email:'david.k@company.com',dept:'d5',pos:'Financial Analyst',jd:'2022-09-12'},
    {id:'e7',fn:'Emma',ln:'Thompson',email:'emma.t@company.com',dept:'d1',pos:'Frontend Developer',jd:'2023-04-18'},
    {id:'e8',fn:'Raj',ln:'Perera',email:'raj.p@company.com',dept:'d2',pos:'Graphic Designer',jd:'2022-12-01',status:'On Leave'}
  ];

  for (const e of emps) {
    const hash = bcrypt.hashSync('emp123', 10);
    await db.execute({ sql: 'INSERT OR IGNORE INTO employees (id, first_name, last_name, email, department_id, position, join_date, status, password_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', args: [e.id, e.fn, e.ln, e.email, e.dept, e.pos, e.jd, e.status || 'Active', hash] });
    
    await db.executeMany({
      sql: 'INSERT OR IGNORE INTO leave_balances (employee_id, leave_type, used_days, total_days) VALUES (?, ?, 0, ?)',
      args: [
        [e.id,'Annual',14],[e.id,'Sick',7],[e.id,'Casual',7],[e.id,'Maternity',84],[e.id,'Paternity',5],[e.id,'Unpaid',30]
      ]
    });
  }

  const salaries = {
    e1:{b:150000,bk:'Bank of Ceylon',ac:'0012345678',br:'Colombo Fort',al:[{n:'Housing Allowance',a:25000},{n:'Transport Allowance',a:10000},{n:'Performance Bonus',a:15000}]},
    e2:{b:120000,bk:'Commercial Bank',ac:'0023456789',br:'Kollupitiya',al:[{n:'Housing Allowance',a:20000},{n:'Transport Allowance',a:8000}]},
    e3:{b:110000,bk:'Sampath Bank',ac:'0034567890',br:'Bambalapitiya',al:[{n:'Housing Allowance',a:18000},{n:'Transport Allowance',a:7000},{n:'Design Allowance',a:12000}]},
    e4:{b:140000,bk:'HSBC',ac:'0045678901',br:'Colombo 03',al:[{n:'Housing Allowance',a:22000},{n:'Transport Allowance',a:12000},{n:'Marketing Allowance',a:10000}]},
    e5:{b:95000,bk:'NDB',ac:'0056789012',br:'Maradana',al:[{n:'Housing Allowance',a:15000},{n:'Transport Allowance',a:5000}]},
    e6:{b:130000,bk:'HNB',ac:'0067890123',br:'Colombo 04',al:[{n:'Housing Allowance',a:20000},{n:'Transport Allowance',a:10000},{n:'Finance Allowance',a:8000}]},
    e7:{b:105000,bk:'Bank of Ceylon',ac:'0078901234',br:'Galle',al:[{n:'Housing Allowance',a:18000},{n:'Transport Allowance',a:6000}]},
    e8:{b:100000,bk:'Sampath Bank',ac:'0089012345',br:'Nugegoda',al:[{n:'Housing Allowance',a:16000},{n:'Transport Allowance',a:6000},{n:'Design Allowance',a:10000}]}
  };

  for (const [eid, s] of Object.entries(salaries)) {
    await db.execute({ sql: 'INSERT OR IGNORE INTO salary_configs (employee_id, basic_salary, bank_name, account_number, branch) VALUES (?, ?, ?, ?, ?)', args: [eid, s.b, s.bk, s.ac, s.br] });
    for (const a of s.al) {
      await db.execute({ sql: 'INSERT INTO allowances (employee_id, name, amount) VALUES (?, ?, ?)', args: [eid, a.n, a.a] });
    }
  }

  await db.executeMany({ sql: 'INSERT INTO holidays (id, name, date, type) VALUES (?, ?, ?, ?)', args: [['h1','Duruthu Full Moon Poya Day','2025-01-13','Public'],['h2','Tamil Thai Pongal Day','2025-01-14','Public'],['h3','National Independence Day','2025-02-04','Public'],['h4','Navam Full Moon Poya Day','2025-02-12','Public'],['h5','Sinhala & Tamil New Year','2025-04-14','Public']] });
  
  await db.executeMany({ sql: "INSERT INTO leaves (id, employee_id, leave_type, start_date, end_date, reason, status, applied_date) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", args: [['l1','e8','Annual','2025-01-13','2025-01-17','Family vacation','Approved','2025-01-06'],['l2','e3','Sick','2025-01-10','2025-01-10','Not feeling well','Approved','2025-01-10'],['l3','e1','Casual','2025-01-20','2025-01-20','Personal work','Pending','2025-01-15']] });

  await db.executeMany({ sql: "INSERT INTO announcements (id, title, body, priority, target, date, author) VALUES (?, ?, ?, ?, ?, ?, ?)", args: [['a1','Q1 Performance Reviews','All managers please complete Q1 performance reviews by January 31st.','Important','All','2025-01-08','Admin'],['a2','Office Maintenance Notice','The 3rd floor will undergo maintenance this weekend.','Normal','All','2025-01-12','Admin'],['a3','Urgent: Server Downtime','Critical server maintenance scheduled for tonight 11PM - 3AM.','Urgent','All','2025-01-15','Admin']] });

  await db.executeMany({ sql: "INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)", args: [['workingHoursStart','09:00'],['workingHoursEnd','17:00'],['lateThreshold','09:15']] });

  console.log('Default data seeded successfully!');
}

// Utilities
function genId() { return 'id_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6); }
async function logAction(userId, userName, action, details, req) {
  const ip = req ? (req.ip || req.connection?.remoteAddress || 'unknown') : 'system';
  await db.execute({ sql: "INSERT INTO audit_log (user_id, user_name, action, details, ip_address, timestamp) VALUES (?, ?, ?, ?, ?, datetime('now','localtime'))", args: [userId, userName, action, details, ip] });
}

// Auth Middleware
function authMiddleware(req, res, next) {
  const token = req.headers['authorization'];
  if (!token || !token.startsWith('Bearer ')) return res.status(401).json({ error: 'Not authenticated' });
  const decoded = Buffer.from(token.split(' ')[1], 'base64').toString();
  const [userId, role] = decoded.split(':');
  if (role === 'admin') { req.user = { id: 'admin', role: 'admin', name: 'Administrator' }; next(); }
  else {
    db.execute({ sql: 'SELECT id, first_name, last_name FROM employees WHERE id = ?', args: [userId] }).then(r => {
      if (!r.rows[0]) return res.status(401).json({ error: 'Invalid token' });
      req.user = { id: r.rows[0].id, role: 'employee', name: r.rows[0].first_name + ' ' + r.rows[0].last_name };
      next();
    });
  }
}
function adminOnly(req, res, next) { if (!req.user || req.user.role !== 'admin') return res.status(403).json({ error: 'Admin access required' }); next(); }

// ===== ROUTES =====
app.post('/api/auth/login', async (req, res) => {
  try {
    const { type, username, email, password } = req.body;
    if (type === 'admin') {
      const r = await db.execute({ sql: "SELECT value FROM settings WHERE key = 'admin_password_hash'", args: [] });
      if (!r.rows[0] || !bcrypt.compareSync(password, r.rows[0].value)) return res.status(401).json({ error: 'Invalid credentials' });
      await logAction('admin', 'Unknown', 'LOGIN_FAILED', 'Invalid admin attempt', req);
      res.json({ token: Buffer.from('admin:admin').toString('base64'), user: { role: 'admin', name: 'Administrator' } });
    } else {
      const r = await db.execute({ sql: 'SELECT * FROM employees WHERE email = ?', args: [email] });
      if (!r.rows[0] || !bcrypt.compareSync(password, r.rows[0].password_hash)) return res.status(401).json({ error: 'Invalid email or password' });
      const emp = r.rows[0];
      res.json({ token: Buffer.from(emp.id + ':employee').toString('base64'), user: { role: 'employee', id: emp.id, name: emp.first_name + ' ' + emp.last_name } });
    }
  } catch(e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/auth/change-password', authMiddleware, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword || newPassword.length < 4) return res.status(400).json({ error: 'Invalid input' });
    if (req.user.role === 'admin') {
      const r = await db.execute({ sql: "SELECT value FROM settings WHERE key = 'admin_password_hash'", args: [] });
      if (!bcrypt.compareSync(currentPassword, r.rows[0].value)) return res.status(400).json({ error: 'Current password incorrect' });
      await db.execute({ sql: "UPDATE settings SET value = ? WHERE key = 'admin_password_hash'", args: [bcrypt.hashSync(newPassword, 10)] });
    } else {
      const r = await db.execute({ sql: 'SELECT password_hash FROM employees WHERE id = ?', args: [req.user.id] });
      if (!bcrypt.compareSync(currentPassword, r.rows[0].password_hash)) return res.status(400).json({ error: 'Current password incorrect' });
      await db.execute({ sql: 'UPDATE employees SET password_hash = ? WHERE id = ?', args: [bcrypt.hashSync(newPassword, 10), req.user.id] });
    }
    res.json({ success: true });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/dashboard', authMiddleware, adminOnly, async (req, res) => {
  try {
    const totalEmps = (await db.execute('SELECT COUNT(*) as c FROM employees')).rows[0].c;
    const pendingLeaves = (await db.execute("SELECT COUNT(*) as c FROM leaves WHERE status = 'Pending'")).rows[0].c;
    const today = new Date().toISOString().split('T')[0];
    const presentToday = (await db.execute({ sql: "SELECT COUNT(*) as c FROM attendance WHERE date = ? AND status IN ('Present', 'Late')", args: [today] })).rows[0].c;
    const deptData = (await db.execute('SELECT d.name, d.color, COUNT(e.id) as count FROM departments d LEFT JOIN employees e ON d.id = e.department_id GROUP BY d.id')).rows;
    const recentLeaves = (await db.execute(`SELECT l.*, e.first_name || ' ' || e.last_name as employee_name FROM leaves l JOIN employees e ON l.employee_id = e.id ORDER BY l.applied_date DESC LIMIT 5`)).rows;
    res.json({ totalEmps, pendingLeaves, presentToday, deptData, recentLeaves });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/emp-dashboard', authMiddleware, async (req, res) => {
  try {
    const employee = (await db.execute({ sql: 'SELECT * FROM employees WHERE id = ?', args: [req.user.id] })).rows[0];
    const balances = (await db.execute({ sql: 'SELECT * FROM leave_balances WHERE employee_id = ?', args: [req.user.id] })).rows;
    const pendingCount = (await db.execute({ sql: "SELECT COUNT(*) as c FROM leaves WHERE employee_id = ? AND status = 'Pending'", args: [req.user.id] })).rows[0].c;
    const salary = (await db.execute({ sql: 'SELECT * FROM salary_configs WHERE employee_id = ?', args: [req.user.id] })).rows[0];
    res.json({ employee, balances, pendingCount, salary });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/departments', authMiddleware, async (req, res) => {
  try {
    const depts = (await db.execute('SELECT * FROM departments ORDER BY name')).rows;
    const result = await Promise.all(depts.map(async d => {
      const count = (await db.execute({ sql: 'SELECT COUNT(*) as c FROM employees WHERE department_id = ?', args: [d.id] })).rows[0].c;
      return { ...d, employeeCount: count };
    }));
    res.json(result);
  } catch(e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/departments', authMiddleware, adminOnly, async (req, res) => {
  try {
    const { name, color } = req.body;
    if (!name) return res.status(400).json({ error: 'Name required' });
    await db.execute({ sql: 'INSERT INTO departments (id, name, color) VALUES (?, ?, ?)', args: [genId(), name, color || '#0D7C66'] });
    res.json({ success: true });
  } catch(e) { res.status(400).json({ error: 'Department name exists' }); }
});

app.put('/api/departments/:id', authMiddleware, adminOnly, async (req, res) => {
  try {
    const { name, color } = req.body; if (!name) return res.status(400).json({ error: 'Name required' });
    await db.execute({ sql: 'UPDATE departments SET name = ?, color = ? WHERE id = ?', args: [name, color || '#0D7C66', req.params.id] });
    res.json({ success: true });
  } catch(e) { res.status(400).json({ error: 'Department name exists' }); }
});

app.delete('/api/departments/:id', authMiddleware, adminOnly, async (req, res) => {
  await db.execute({ sql: 'DELETE FROM departments WHERE id = ?', args: [req.params.id] }); res.json({ success: true });
});

app.get('/api/employees', authMiddleware, adminOnly, async (req, res) => {
  try {
    const emps = (await db.execute(`SELECT e.*, d.name as department_name, d.color as department_color, (SELECT basic_salary FROM salary_configs WHERE employee_id = e.id) as basic_salary FROM employees e LEFT JOIN departments d ON e.department_id = d.id ORDER BY e.first_name`)).rows;
    res.json(emps);
  } catch(e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/employees', authMiddleware, adminOnly, async (req, res) => {
  try {
    const { first_name, last_name, email, department_id, position, join_date, status, password } = req.body;
    if (!first_name||!last_name||!email||!position||!join_date||!password) return res.status(400).json({ error: 'All fields required' });
    const dup = (await db.execute({ sql: 'SELECT id FROM employees WHERE email = ?', args: [email] })).rows[0];
    if (dup) return res.status(400).json({ error: 'Email exists' });
    const id = genId();
    await db.execute({ sql: 'INSERT INTO employees (id, first_name, last_name, email, department_id, position, join_date, status, password_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', args: [id, first_name, last_name, email, department_id, position, join_date, status || 'Active', bcrypt.hashSync(password, 10)] });
    const leaveTypes = (await db.execute('SELECT * FROM leave_types')).rows;
    for (const lt of leaveTypes) await db.execute({ sql: 'INSERT INTO leave_balances (employee_id, leave_type, used_days, total_days) VALUES (?, ?, 0, ?)', args: [id, lt.type, lt.total_days] });
    res.json({ id, success: true });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/employees/:id', authMiddleware, adminOnly, async (req, res) => {
  try {
    const { first_name, last_name, email, department_id, position, join_date, status, password } = req.body;
    if (!first_name||!last_name||!email||!position||!join_date) return res.status(400).json({ error: 'Missing fields' });
    const dup = (await db.execute({ sql: 'SELECT id FROM employees WHERE email = ? AND id != ?', args: [email, req.params.id] })).rows[0];
    if (dup) return res.status(400).json({ error: 'Email exists' });
    if (password && password.length >= 4) await db.execute({ sql: 'UPDATE employees SET first_name=?, last_name=?, email=?, department_id=?, position=?, join_date=?, status=?, password_hash=? WHERE id=?', args: [first_name, last_name, email, department_id, position, join_date, status, bcrypt.hashSync(password, 10), req.params.id] });
    else await db.execute({ sql: 'UPDATE employees SET first_name=?, last_name=?, email=?, department_id=?, position=?, join_date=?, status=? WHERE id=?', args: [first_name, last_name, email, department_id, position, join_date, status, req.params.id] });
    res.json({ success: true });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/employees/:id', authMiddleware, adminOnly, async (req, res) => {
  await db.execute({ sql: 'DELETE FROM employees WHERE id = ?', args: [req.params.id] }); res.json({ success: true });
});

app.put('/api/profile', authMiddleware, async (req, res) => {
  try {
    const { first_name, last_name } = req.body; if (!first_name||!last_name) return res.status(400).json({ error: 'Names required' });
    await db.execute({ sql: 'UPDATE employees SET first_name = ?, last_name = ? WHERE id = ?', args: [first_name, last_name, req.user.id] });
    res.json({ success: true, name: first_name + ' ' + last_name });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/employees/active', authMiddleware, adminOnly, async (req, res) => {
  res.json((await db.execute(`SELECT e.*, d.name as department_name, d.color as department_color FROM employees e LEFT JOIN departments d ON e.department_id = d.id WHERE e.status = 'Active'`)).rows);
});

app.get('/api/attendance/:date', authMiddleware, adminOnly, async (req, res) => {
  res.json((await db.execute({ sql: `SELECT a.*, e.first_name, e.last_name, e.department_id, d.name as department_name, d.color as department_color FROM attendance a JOIN employees e ON a.employee_id = e.id LEFT JOIN departments d ON e.department_id = d.id WHERE a.date = ?`, args: [req.params.date] })).rows);
});

app.post('/api/attendance/:date/:empId', authMiddleware, adminOnly, async (req, res) => {
  const { status, clockIn, clockOut } = req.body;
  await db.execute({ sql: 'INSERT OR REPLACE INTO attendance (date, employee_id, status, clock_in, clock_out) VALUES (?, ?, ?, ?, ?)', args: [req.params.date, req.params.empId, status, clockIn || null, clockOut || null] });
  res.json({ success: true });
});

app.post('/api/clock-in', authMiddleware, async (req, res) => {
  const key = new Date().toISOString().split('T')[0] + '_' + req.user.id;
  const now = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  await db.execute({ sql: 'INSERT OR REPLACE INTO clock_records (date_employee, clock_in, clock_out) VALUES (?, ?, NULL)', args: [key, now] });
  res.json({ success: true, time: now });
});

app.post('/api/clock-out', authMiddleware, async (req, res) => {
  const key = new Date().toISOString().split('T')[0] + '_' + req.user.id;
  const now = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  await db.execute({ sql: 'UPDATE clock_records SET clock_out = ? WHERE date_employee = ?', args: [now, key] });
  res.json({ success: true, time: now });
});

app.get('/api/clock-status', authMiddleware, async (req, res) => {
  const key = new Date().toISOString().split('T')[0] + '_' + req.user.id;
  const r = (await db.execute({ sql: 'SELECT * FROM clock_records WHERE date_employee = ?', args: [key] })).rows[0];
  res.json(r || { clock_in: null, clock_out: null });
});

app.get('/api/leaves', authMiddleware, async (req, res) => {
  if (req.user.role === 'admin') res.json((await db.execute(`SELECT l.*, e.first_name || ' ' || e.last_name as employee_name FROM leaves l JOIN employees e ON l.employee_id = e.id ORDER BY l.applied_date DESC`)).rows);
  else res.json((await db.execute({ sql: 'SELECT * FROM leaves WHERE employee_id = ? ORDER BY applied_date DESC', args: [req.user.id] })).rows);
});

app.get('/api/leave-balances/:empId', authMiddleware, async (req, res) => {
  if (req.user.role !== 'admin' && req.user.id !== req.params.empId) return res.status(403).json({ error: 'Access denied' });
  res.json((await db.execute({ sql: 'SELECT * FROM leave_balances WHERE employee_id = ?', args: [req.params.empId] })).rows);
});

app.get('/api/leave-types', authMiddleware, async (req, res) => {
  res.json((await db.execute('SELECT * FROM leave_types ORDER BY type')).rows);
});

app.post('/api/leaves', authMiddleware, async (req, res) => {
  try {
    const { leave_type, start_date, end_date, reason } = req.body;
    if (!leave_type||!start_date||!end_date||!reason) return res.status(400).json({ error: 'All fields required' });
    await db.execute({ sql: "INSERT INTO leaves (id, employee_id, leave_type, start_date, end_date, reason, status, applied_date) VALUES (?, ?, ?, ?, ?, ?, 'Pending', ?)", args: [genId(), req.user.id, leave_type, start_date, end_date, reason, new Date().toISOString().split('T')[0]] });
    res.json({ success: true });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/leaves/:id/approve', authMiddleware, adminOnly, async (req, res) => {
  try {
    const leave = (await db.execute({ sql: 'SELECT * FROM leaves WHERE id = ?', args: [req.params.id] })).rows[0]; if (!leave) return res.status(404).json({ error: 'Not found' });
    const days = Math.ceil((new Date(leave.end_date) - new Date(leave.start_date)) / (1000*60*60*24)) + 1;
    await db.execute({ sql: "UPDATE leaves SET status = 'Approved' WHERE id = ?", args: [req.params.id] });
    await db.execute({ sql: 'UPDATE leave_balances SET used_days = used_days + ? WHERE employee_id = ? AND leave_type = ?', args: [days, leave.employee_id, leave.leave_type] });
    res.json({ success: true });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/leaves/:id/reject', authMiddleware, adminOnly, async (req, res) => {
  await db.execute({ sql: "UPDATE leaves SET status = 'Rejected' WHERE id = ?", args: [req.params.id] }); res.json({ success: true });
});

app.get('/api/salary/:empId', authMiddleware, async (req, res) => {
  if (req.user.role !== 'admin' && req.user.id !== req.params.empId) return res.status(403).json({ error: 'Access denied' });
  const config = (await db.execute({ sql: 'SELECT * FROM salary_configs WHERE employee_id = ?', args: [req.params.empId] })).rows[0];
  if (!config) return res.json(null);
  const allowances = (await db.execute({ sql: 'SELECT * FROM allowances WHERE employee_id = ?', args: [req.params.empId] })).rows;
  res.json({ ...config, allowances });
});

app.post('/api/salary/:empId', authMiddleware, adminOnly, async (req, res) => {
  try {
    const { basic_salary, allowances, bank_name, account_number, branch } = req.body;
    if (!basic_salary || basic_salary <= 0) return res.status(400).json({ error: 'Invalid salary' });
    await db.execute({ sql: 'INSERT OR REPLACE INTO salary_configs (employee_id, basic_salary, bank_name, account_number, branch) VALUES (?, ?, ?, ?, ?)', args: [req.params.empId, basic_salary, bank_name||'', account_number||'', branch||''] });
    await db.execute({ sql: 'DELETE FROM allowances WHERE employee_id = ?', args: [req.params.empId] });
    if (allowances && Array.isArray(allowances)) {
      for (const a of allowances) { if (a.name && a.amount > 0) await db.execute({ sql: 'INSERT INTO allowances (employee_id, name, amount) VALUES (?, ?, ?)', args: [req.params.empId, a.name, a.amount] }); }
    }
    res.json({ success: true });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/payroll/:month/:year', authMiddleware, async (req, res) => {
  try {
    const month = parseInt(req.params.month), year = parseInt(req.params.year);
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    let workingDays = 0;
    const holidayDates = (await db.execute('SELECT date FROM holidays')).rows.map(h => h.date);
    for (let d = 1; d <= daysInMonth; d++) {
      const ds = year+'-'+String(month+1).padStart(2,'0')+'-'+String(d).padStart(2,'0');
      const day = new Date(ds+'T00:00:00').getDay();
      if (day !== 0 && day !== 6 && !holidayDates.includes(ds)) workingDays++;
    }

    const emps = (await db.execute(`SELECT e.id, e.first_name, e.last_name, e.position, e.department_id, d.name as department_name, d.color as department_color FROM employees e JOIN salary_configs sc ON e.id = sc.employee_id LEFT JOIN departments d ON e.department_id = d.id`)).rows;
    
    const results = [];
    for (const emp of emps) {
      const salary = (await db.execute({ sql: 'SELECT * FROM salary_configs WHERE employee_id = ?', args: [emp.id] })).rows[0];
      const allowances = (await db.execute({ sql: 'SELECT * FROM allowances WHERE employee_id = ?', args: [emp.id] })).rows;
      let totalAllowances = 0; allowances.forEach(a => totalAllowances += a.amount);
      
      const approvedLeaves = (await db.execute({ sql: "SELECT * FROM leaves WHERE employee_id = ? AND status = 'Approved' AND leave_type IN ('Casual', 'Unpaid')", args: [emp.id] })).rows;
      let unpaidDays = 0;
      approvedLeaves.forEach(l => {
        const start = new Date(l.start_date), end = new Date(l.end_date);
        for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
          const ds = d.toISOString().split('T')[0]; const dw = d.getDay();
          if (dw !== 0 && dw !== 6 && !holidayDates.includes(ds)) unpaidDays++;
        }
      });

      const dailyRate = workingDays > 0 ? salary.basic_salary / workingDays : 0;
      const leaveDeduction = Math.round(unpaidDays * dailyRate);
      results.push({ ...emp, basic_salary: salary.basic_salary, allowances, total_allowances: totalAllowances, working_days: workingDays, unpaid_days: unpaidDays, daily_rate: Math.round(dailyRate), leave_deduction: leaveDeduction, gross_pay: salary.basic_salary + totalAllowances, net_pay: (salary.basic_salary + totalAllowances) - leaveDeduction, bank_name: salary.bank_name, account_number: salary.account_number, branch: salary.branch });
    }

    const totals = results.reduce((acc, r) => { acc.gross += r.gross_pay; acc.net += r.net_pay; acc.deductions += r.leave_deduction; return acc; }, { gross: 0, net: 0, deductions: 0 });
    res.json({ employees: results, totals, working_days: workingDays });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/holidays', authMiddleware, async (req, res) => { res.json((await db.execute('SELECT * FROM holidays ORDER BY date')).rows); });
app.post('/api/holidays', authMiddleware, adminOnly, async (req, res) => { const { name, date, type } = req.body; if(!name||!date) return res.status(400).json({error:'Missing fields'}); await db.execute({ sql: 'INSERT INTO holidays (id, name, date, type) VALUES (?, ?, ?, ?)', args: [genId(), name, date, type||'Public'] }); res.json({success:true}); });

app.get('/api/announcements', authMiddleware, async (req, res) => { res.json((await db.execute('SELECT * FROM announcements ORDER BY date DESC')).rows); });
app.post('/api/announcements', authMiddleware, adminOnly, async (req, res) => { const { title, body, priority } = req.body; if(!title||!body) return res.status(400).json({error:'Missing fields'}); await db.execute({ sql: "INSERT INTO announcements (id, title, body, priority, target, date, author) VALUES (?, ?, ?, ?, 'All', ?, ?)", args: [genId(), title, body, priority||'Normal', new Date().toISOString().split('T')[0], req.user.name] }); res.json({success:true}); });

app.get('/api/settings', authMiddleware, async (req, res) => { const rows = (await db.execute('SELECT * FROM settings')).rows; const obj = {}; rows.forEach(r => obj[r.key] = r.value); res.json(obj); });
app.put('/api/settings', authMiddleware, adminOnly, async (req, res) => { for (let key in req.body) await db.execute({ sql: 'INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', args: [key, req.body[key]] }); res.json({success:true}); });

app.get('/api/audit-log', authMiddleware, adminOnly, async (req, res) => { res.json((await db.execute('SELECT * FROM audit_log ORDER BY timestamp DESC LIMIT 200')).rows); });

// SPA Fallback
app.use((req, res, next) => {
  if (req.method === 'GET' && !req.path.startsWith('/api/')) res.sendFile(path.join(__dirname, 'public', 'index.html'));
  else next();
});

// Start Server
initDB().then(() => {
  app.listen(PORT, '0.0.0.0', () => {
    console.log('CreowaHRM Server Running on Port ' + PORT);
  });
}).catch(err => console.error('DB Init Error:', err));