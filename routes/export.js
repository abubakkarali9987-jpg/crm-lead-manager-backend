const express = require('express');
const Lead = require('../models/Lead');
const { auth } = require('../middleware/auth');

const router = express.Router();

// @route   GET /api/export/leads
// @desc    Export leads as CSV or JSON
// @access  Private
router.get('/leads', auth, async (req, res) => {
  try {
    const format = req.query.format || 'json';
    const status = req.query.status || '';

    const query = {};
    if (status) query.status = status;

    const leads = await Lead.find(query)
      .populate('assignedTo', 'name email')
      .sort({ createdAt: -1 });

    if (format === 'csv') {
      const headers = ['Name', 'Email', 'Phone', 'Status', 'Priority', 'Source', 'Assigned To', 'Created At', 'Notes'];
      const rows = leads.map(lead => [
        lead.name,
        lead.email,
        lead.phone,
        lead.status,
        lead.priority,
        lead.source,
        lead.assignedTo?.name || 'Unassigned',
        lead.createdAt.toISOString(),
        lead.notes || ''
      ]);

      const csvContent = [
        headers.join(','),
        ...rows.map(row => row.map(cell => `"${cell}"`).join(','))
      ].join('\n');

      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', 'attachment; filename="leads-export.csv"');
      return res.send(csvContent);
    }

    res.json({
      success: true,
      count: leads.length,
      leads
    });
  } catch (error) {
    res.status(500).json({ message: 'Server error exporting leads' });
  }
});

module.exports = router;