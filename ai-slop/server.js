const express = require('express');
const app = express();
app.use(express.json());

const SECRET_KEY = 'super-secret-key-123';

let users = [
  { id: 1, name: 'John Doe', role: 'employee', password: 'password123', balance: 15 },
  { id: 2, name: 'Jane Smith', role: 'head', password: 'password123', balance: 15 },
  { id: 3, name: 'Admin User', role: 'hr', password: 'admin123', balance: 15 },
];
let leaves = [];

// Get all users
app.get('/api/users', (req, res) => {
  res.json(users);
});

// Get all leaves
app.get('/api/leaves', (req, res) => {
  res.json(leaves);
});

// Create leave request
app.post('/api/leaves', (req, res) => {
  const { userId, startDate, endDate, type, reason } = req.body;
  const start = new Date(startDate);
  const end = new Date(endDate);
  const days = Math.ceil((end - start) / (1000 * 60 * 60 * 24));
  const leave = { id: leaves.length + 1, userId, startDate, endDate, type, reason, days, status: 'pending' };
  leaves.push(leave);
  res.json({ success: true, message: 'Leave request submitted successfully! 🎉', leave });
});

// Approve leave request
app.post('/api/leaves/:id/approve', (req, res) => {
  const leave = leaves.find((l) => l.id == req.params.id);
  leave.status = 'approved';
  const user = users.find((u) => u.id == leave.userId);
  user.balance = user.balance - leave.days;
  res.json({ success: true, message: 'Leave approved! ✅', leave });
});

// Reject leave request
app.post('/api/leaves/:id/reject', (req, res) => {
  const leave = leaves.find((l) => l.id == req.params.id);
  leave.status = 'rejected';
  res.json({ success: true, message: 'Leave rejected! ❌', leave });
});

module.exports = app;
