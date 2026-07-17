const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const store = require('./db');

const app = express();
const PORT = process.env.PORT || 4000;
// Dev fallback only - set JWT_SECRET in the host environment before real use.
const JWT_SECRET = process.env.JWT_SECRET || 'clixedge-design-dev-secret';

app.use(cors());
app.use(express.json());

const publicUser = (u) => ({ id: u.id, name: u.name, email: u.email, role: u.role, status: u.status });
const maskedSubmission = (s) => ({ id: s.id, name: s.name, phone: s.phone, service: s.service, profession: s.profession, status: s.status });

function auth(...roles) {
  return (req, res, next) => {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) return res.status(401).json({ error: 'Missing token' });
    try {
      const payload = jwt.verify(token, JWT_SECRET);
      const user = store.get().users.find((u) => u.id === payload.id);
      if (!user || user.status !== 'active') return res.status(401).json({ error: 'Invalid user' });
      if (roles.length && !roles.includes(user.role)) return res.status(403).json({ error: 'Forbidden' });
      req.user = user;
      next();
    } catch {
      return res.status(401).json({ error: 'Invalid token' });
    }
  };
}

const sign = (u) => jwt.sign({ id: u.id, role: u.role }, JWT_SECRET, { expiresIn: '7d' });

// Leads = open submissions + open tickets, unified (same derivation as the real ClicxEdge design)
function buildLeads() {
  const d = store.get();
  const subLeads = d.submissions.map((s) => ({ id: 'L-' + s.id, refId: s.id, type: 'submission', name: s.name, phone: s.phone, service: s.service, status: s.status }));
  const ticketLeads = d.tickets.map((t) => ({ id: 'L-' + t.id, refId: t.id, type: 'ticket', name: t.clientName, phone: '', service: t.service, status: t.status === 'pending' ? 'new' : t.status }));
  return [...subLeads, ...ticketLeads];
}

app.get('/', (_req, res) => res.json({
  service: 'clixedge-design-api',
  status: 'running',
  note: 'All endpoints live under /api/*',
  health: '/api/health',
  frontend: 'https://suneha3.github.io/clixedge-design/'
}));

app.get('/api/health', (_req, res) => res.json({ ok: true, service: 'clixedge-design-api' }));

// ---------- Auth ----------
app.post('/api/auth/signup', (req, res) => {
  const { name, email, password } = req.body || {};
  if (!name || !email || !password) return res.status(400).json({ error: 'name, email, password required' });
  const d = store.get();
  if (d.users.some((u) => u.email.toLowerCase() === String(email).toLowerCase())) {
    return res.status(409).json({ error: 'Email already registered' });
  }
  const user = { id: d.counters.user++, name, email, role: 'client', status: 'active', password: bcrypt.hashSync(password, 10) };
  d.users.push(user);
  store.persist();
  res.status(201).json({ token: sign(user), user: publicUser(user) });
});

app.post('/api/auth/login', (req, res) => {
  const { email, password, role } = req.body || {};
  const user = store.get().users.find((u) => u.email.toLowerCase() === String(email || '').toLowerCase());
  if (!user || !bcrypt.compareSync(password || '', user.password)) {
    return res.status(401).json({ error: 'Invalid email or password' });
  }
  if (user.status !== 'active') return res.status(403).json({ error: 'Account inactive' });
  // Portal gates: the employee/admin login cards must reject other roles
  if (role === 'employee' && user.role !== 'employee') return res.status(403).json({ error: 'Not an employee account' });
  if (role === 'admin' && user.role !== 'super_admin') return res.status(403).json({ error: 'Not an admin account' });
  res.json({ token: sign(user), user: publicUser(user) });
});

// ---------- Role-scoped bootstrap: one call loads everything a dashboard needs ----------
app.get('/api/bootstrap', auth(), (req, res) => {
  const d = store.get();
  const me = req.user;
  const out = { user: publicUser(me) };
  if (me.role === 'client') {
    out.tickets = d.tickets.filter((t) => t.userId === me.id);
    out.meetings = d.meetings.filter((m) => m.userId === me.id);
  }
  if (me.role === 'employee' || me.role === 'super_admin') {
    out.leads = buildLeads();
    out.meetings = d.meetings;
    out.invoices = d.invoices;
  }
  if (me.role === 'super_admin') {
    out.users = d.users.map(publicUser);
    out.submissions = maskedList(d);
    out.auditLog = d.auditLog;
    out.analytics = analytics(d);
  }
  res.json(out);
});
const maskedList = (d) => d.submissions.map(maskedSubmission);
const analytics = (d) => {
  const scheduled = d.meetings.length;
  const totalLeads = d.submissions.length + d.tickets.length;
  return {
    submissions: d.submissions.length,
    tickets: d.tickets.length,
    meetings: scheduled,
    conversionRate: totalLeads ? ((scheduled / totalLeads) * 100).toFixed(1) + '%' : '0%'
  };
};

// ---------- Tickets (client raises, staff manage) ----------
app.post('/api/tickets', auth('client'), (req, res) => {
  const { service, slots } = req.body || {};
  if (!service) return res.status(400).json({ error: 'service required' });
  const d = store.get();
  const ticket = {
    id: 'T-' + d.counters.ticket++,
    userId: req.user.id,
    clientName: req.user.name,
    service,
    slots: Array.isArray(slots) && slots.length ? slots : ['No slot set'],
    status: 'pending'
  };
  d.tickets.unshift(ticket);
  store.persist();
  res.status(201).json(ticket);
});

// ---------- Leads ----------
app.get('/api/leads', auth('employee', 'super_admin'), (_req, res) => res.json(buildLeads()));

app.patch('/api/leads/:refId/contacted', auth('employee', 'super_admin'), (req, res) => {
  const d = store.get();
  const sub = d.submissions.find((s) => s.id === req.params.refId);
  const ticket = d.tickets.find((t) => t.id === req.params.refId);
  if (sub) sub.status = 'contacted';
  else if (ticket) ticket.status = 'contacted';
  else return res.status(404).json({ error: 'Lead not found' });
  store.persist();
  res.json({ ok: true });
});

// ---------- Meetings (staff schedule from a lead; client gets it too) ----------
app.post('/api/meetings', auth('employee', 'super_admin'), (req, res) => {
  const { refId, datetime } = req.body || {};
  const d = store.get();
  const sub = d.submissions.find((s) => s.id === refId);
  const ticket = d.tickets.find((t) => t.id === refId);
  if (!sub && !ticket) return res.status(404).json({ error: 'Lead not found' });
  const clientName = sub ? sub.name : ticket.clientName;
  const linkedUser = ticket ? ticket.userId : (d.users.find((u) => u.name === clientName) || {}).id;
  const n = d.counters.meeting++;
  const meeting = {
    id: 'M-' + String(n).padStart(2, '0'),
    userId: linkedUser || null,
    client: clientName,
    date: datetime || 'TBD',
    status: 'scheduled',
    room: 'clicxedge-m' + String(n).padStart(2, '0')
  };
  d.meetings.unshift(meeting);
  if (sub) sub.status = 'scheduled';
  if (ticket) ticket.status = 'scheduled';
  store.persist();
  res.status(201).json(meeting);
});

// ---------- Invoices ----------
app.post('/api/invoices', auth('employee', 'super_admin'), (req, res) => {
  const { client, service, amount } = req.body || {};
  const d = store.get();
  const invoice = { id: 'INV-' + d.counters.invoice++, client: client || 'Unnamed', service: service || 'Service', amount: amount || '₹0', status: 'pending' };
  d.invoices.unshift(invoice);
  store.persist();
  res.status(201).json(invoice);
});

app.patch('/api/invoices/:id/cycle', auth('employee', 'super_admin'), (req, res) => {
  const d = store.get();
  const inv = d.invoices.find((i) => i.id === req.params.id);
  if (!inv) return res.status(404).json({ error: 'Invoice not found' });
  const order = ['pending', 'paid', 'overdue'];
  inv.status = order[(order.indexOf(inv.status) + 1) % order.length];
  store.persist();
  res.json(inv);
});

// ---------- Users (admin CRUD) ----------
app.get('/api/users', auth('super_admin'), (_req, res) => res.json(store.get().users.map(publicUser)));

app.post('/api/users', auth('super_admin'), (req, res) => {
  const { name, email, role } = req.body || {};
  if (!name || !email) return res.status(400).json({ error: 'name and email required' });
  const d = store.get();
  if (d.users.some((u) => u.email.toLowerCase() === email.toLowerCase())) return res.status(409).json({ error: 'Email already exists' });
  const user = { id: d.counters.user++, name, email, role: role || 'client', status: 'active', password: bcrypt.hashSync('changeme123', 10) };
  d.users.push(user);
  store.persist();
  res.status(201).json(publicUser(user));
});

app.put('/api/users/:id', auth('super_admin'), (req, res) => {
  const d = store.get();
  const user = d.users.find((u) => u.id === Number(req.params.id));
  if (!user) return res.status(404).json({ error: 'User not found' });
  const { name, email, role, status } = req.body || {};
  if (name) user.name = name;
  if (email) user.email = email;
  if (role) user.role = role;
  if (status) user.status = status;
  store.persist();
  res.json(publicUser(user));
});

app.delete('/api/users/:id', auth('super_admin'), (req, res) => {
  const d = store.get();
  const id = Number(req.params.id);
  if (id === req.user.id) return res.status(400).json({ error: 'Cannot delete yourself' });
  const before = d.users.length;
  d.users = d.users.filter((u) => u.id !== id);
  if (d.users.length === before) return res.status(404).json({ error: 'User not found' });
  store.persist();
  res.json({ ok: true });
});

// ---------- Contact (public) ----------
app.post('/api/contact', (req, res) => {
  const { name, phone, address, govId, profession, service } = req.body || {};
  const missing = ['name', 'phone', 'address', 'govId', 'profession', 'service'].filter((k) => !(req.body || {})[k]);
  if (missing.length) return res.status(400).json({ error: 'Missing: ' + missing.join(', ') });
  const d = store.get();
  const sub = { id: 'CS-' + d.counters.submission++, name, phone, address, govId, profession, service, status: 'new' };
  d.submissions.unshift(sub);
  store.persist();
  res.status(201).json(maskedSubmission(sub));
});

app.get('/api/submissions', auth('super_admin'), (_req, res) => res.json(maskedList(store.get())));

app.post('/api/submissions/:id/reveal', auth('super_admin'), (req, res) => {
  const d = store.get();
  const sub = d.submissions.find((s) => s.id === req.params.id);
  if (!sub) return res.status(404).json({ error: 'Submission not found' });
  const entry = { text: `[${new Date().toISOString()}] reveal submission=${sub.id} admin=${req.user.email}` };
  d.auditLog.unshift(entry);
  d.auditLog = d.auditLog.slice(0, 50);
  store.persist();
  res.json({ govId: sub.govId, audit: entry });
});

app.get('/api/audit', auth('super_admin'), (_req, res) => res.json(store.get().auditLog));
app.get('/api/analytics', auth('super_admin'), (_req, res) => res.json(analytics(store.get())));

app.listen(PORT, () => console.log(`clixedge-design-api listening on :${PORT}`));
