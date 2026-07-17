// Tiny JSON-file datastore. Demo-scale by design: every write rewrites db.json.
// On Render free tier the disk is ephemeral, so data resets on redeploy/restart -
// acceptable for a design-demo backend; swap for Supabase/Postgres if this goes real.
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');

const DB_PATH = path.join(__dirname, 'db.json');

function seedData() {
  const hash = (pw) => bcrypt.hashSync(pw, 10);
  return {
    users: [
      { id: 1, name: 'Raunak Mehta', email: 'raunak@clicxedge.in', role: 'super_admin', status: 'active', password: hash('admin123') },
      { id: 2, name: 'Komal Verma', email: 'komal@clicxedge.in', role: 'employee', status: 'active', password: hash('komal123') },
      { id: 3, name: 'Ananya Rao', email: 'ananya@studiolume.in', role: 'client', status: 'active', password: hash('client123') },
      { id: 4, name: 'Feroz Khan', email: 'feroz@urbannest.in', role: 'client', status: 'active', password: hash('client123') },
      { id: 5, name: 'Priya Nair', email: 'priya@northgate.co.in', role: 'client', status: 'inactive', password: hash('client123') }
    ],
    tickets: [
      { id: 'T-501', userId: 3, clientName: 'Ananya Rao', service: 'SEO', slots: ['Jul 19, 10:00 AM', 'Jul 19, 2:00 PM'], status: 'pending' },
      { id: 'T-502', userId: 4, clientName: 'Feroz Khan', service: 'Web Development', slots: ['Jul 21, 11:00 AM'], status: 'pending' }
    ],
    meetings: [
      { id: 'M-01', userId: 3, client: 'Ananya Rao', date: 'Jul 18, 4:00 PM', status: 'scheduled', room: 'clicxedge-m01' },
      { id: 'M-02', userId: 4, client: 'Feroz Khan', date: 'Jul 20, 11:00 AM', status: 'scheduled', room: 'clicxedge-m02' }
    ],
    submissions: [
      { id: 'CS-201', name: 'Ananya Rao', phone: '+91 98xxxxxx21', service: 'SEO', govId: '2314 9987 6612', profession: 'Boutique Owner', address: 'Bengaluru', status: 'new' },
      { id: 'CS-202', name: 'Rohan Malhotra', phone: '+91 98xxxxxx77', service: 'Cyber Security', govId: '8871 4420 9930', profession: 'Founder', address: 'Delhi', status: 'new' }
    ],
    invoices: [
      { id: 'INV-1042', client: 'Ananya Rao', service: 'SEO Retainer', amount: '₹45,000', status: 'paid' },
      { id: 'INV-1043', client: 'Feroz Khan', service: 'Website Build', amount: '₹1,20,000', status: 'pending' },
      { id: 'INV-1044', client: 'Priya Nair', service: 'Ads Management', amount: '₹30,000', status: 'overdue' }
    ],
    auditLog: [],
    counters: { user: 6, ticket: 503, meeting: 3, submission: 203, invoice: 1045 }
  };
}

let data;
function load() {
  if (fs.existsSync(DB_PATH)) {
    data = JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
  } else {
    data = seedData();
    persist();
  }
}
function persist() {
  fs.writeFileSync(DB_PATH, JSON.stringify(data, null, 2));
}
load();

module.exports = {
  get: () => data,
  persist,
  reset: () => { data = seedData(); persist(); }
};
