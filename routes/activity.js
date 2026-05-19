const express = require('express');
const ActivityLog = require('../models/ActivityLog');
const { auth } = require('../middleware/auth');

const router = express.Router();

// @route   GET /api/activity
// @desc    Get activity logs with pagination
// @access  Private
router.get('/', auth, async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 20;
    const skip = (page - 1) * limit;

    const [logs, total] = await Promise.all([
      ActivityLog.find()
        .populate('performedBy', 'name email')
        .sort({ timestamp: -1 })
        .skip(skip)
        .limit(limit),
      ActivityLog.countDocuments()
    ]);

    res.json({
      success: true,
      logs,
      pagination: {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit)
      }
    });
  } catch (error) {
    res.status(500).json({ message: 'Server error fetching activity logs' });
  }
});

// @route   GET /api/activity/recent
// @desc    Get recent activity (last 10)
// @access  Private
router.get('/recent', auth, async (req, res) => {
  try {
    const logs = await ActivityLog.find()
      .populate('performedBy', 'name email')
      .sort({ timestamp: -1 })
      .limit(10);

    res.json({
      success: true,
      logs
    });
  } catch (error) {
    res.status(500).json({ message: 'Server error' });
  }
});

module.exports = router;