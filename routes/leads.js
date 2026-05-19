const express = require('express');
const { body, validationResult } = require('express-validator');
const Lead = require('../models/Lead');
const ActivityLog = require('../models/ActivityLog');
const { auth } = require('../middleware/auth');

const router = express.Router();

// Helper to log activity
const logActivity = async (io, action, lead, user, details = {}) => {
  const log = new ActivityLog({
    action,
    leadId: lead._id,
    leadName: lead.name,
    performedBy: user.id,
    performedByName: user.name,
    details,
    timestamp: new Date()
  });
  await log.save();

  // Emit real-time update
  if (io) {
    io.emit('activity-update', {
      log: await log.populate('performedBy', 'name email')
    });
  }
};

// @route   POST /api/leads
// @desc    Create a new lead
// @access  Private
router.post('/', [
  auth,
  body('name').trim().isLength({ min: 2 }).withMessage('Name must be at least 2 characters'),
  body('email').isEmail().withMessage('Please enter a valid email'),
  body('phone').matches(/^\+?[1-9]\d{1,14}$/).withMessage('Please enter a valid phone number'),
  body('assignedTo').isMongoId().withMessage('Valid assigned user ID required')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { name, email, phone, status, assignedTo, source, notes, priority } = req.body;

    const lead = new Lead({
      name,
      email: email.toLowerCase(),
      phone,
      status: status || 'new',
      assignedTo,
      source: source || 'other',
      notes,
      priority: priority || 'medium'
    });

    await lead.save();
    await lead.populate('assignedTo', 'name email');

    // Log activity
    const io = req.app.get('io');
    await logActivity(io, 'created', lead, req.user, { status: lead.status });

    res.status(201).json({
      success: true,
      lead
    });
  } catch (error) {
    console.error('Create lead error:', error);
    res.status(500).json({ message: 'Server error creating lead' });
  }
});

// @route   GET /api/leads
// @desc    Get all leads with pagination, search, and filter
// @access  Private
router.get('/', auth, async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 10;
    const search = req.query.search || '';
    const status = req.query.status || '';
    const assignedTo = req.query.assignedTo || '';
    const priority = req.query.priority || '';
    const sortBy = req.query.sortBy || 'createdAt';
    const sortOrder = req.query.sortOrder === 'asc' ? 1 : -1;

    const query = {};

    if (search) {
      query.$or = [
        { name: { $regex: search, $options: 'i' } },
        { email: { $regex: search, $options: 'i' } },
        { phone: { $regex: search, $options: 'i' } }
      ];
    }

    if (status) query.status = status;
    if (assignedTo) query.assignedTo = assignedTo;
    if (priority) query.priority = priority;

    const skip = (page - 1) * limit;

    const [leads, total] = await Promise.all([
      Lead.find(query)
        .populate('assignedTo', 'name email')
        .sort({ [sortBy]: sortOrder })
        .skip(skip)
        .limit(limit),
      Lead.countDocuments(query)
    ]);

    // Get analytics
    const analytics = await Lead.aggregate([
      {
        $group: {
          _id: '$status',
          count: { $sum: 1 }
        }
      }
    ]);

    const statusCounts = {
      new: 0,
      contacted: 0,
      converted: 0,
      lost: 0
    };
    analytics.forEach(item => {
      statusCounts[item._id] = item.count;
    });

    res.json({
      success: true,
      leads,
      pagination: {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit),
        hasMore: page * limit < total
      },
      analytics: statusCounts
    });
  } catch (error) {
    console.error('Get leads error:', error);
    res.status(500).json({ message: 'Server error fetching leads' });
  }
});

// @route   GET /api/leads/stats/overview
// @desc    Get lead statistics and analytics
// @access  Private
router.get('/stats/overview', auth, async (req, res) => {
  try {
    const totalLeads = await Lead.countDocuments();

    const statusStats = await Lead.aggregate([
      {
        $group: {
          _id: '$status',
          count: { $sum: 1 }
        }
      }
    ]);

    const priorityStats = await Lead.aggregate([
      {
        $group: {
          _id: '$priority',
          count: { $sum: 1 }
        }
      }
    ]);

    const sourceStats = await Lead.aggregate([
      {
        $group: {
          _id: '$source',
          count: { $sum: 1 }
        }
      }
    ]);

    const monthlyStats = await Lead.aggregate([
      {
        $group: {
          _id: {
            year: { $year: '$createdAt' },
            month: { $month: '$createdAt' }
          },
          count: { $sum: 1 }
        }
      },
      { $sort: { '_id.year': -1, '_id.month': -1 } },
      { $limit: 6 }
    ]);

    // Weekly trend (last 7 days)
    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);

    const weeklyStats = await Lead.aggregate([
      {
        $match: { createdAt: { $gte: sevenDaysAgo } }
      },
      {
        $group: {
          _id: {
            year: { $year: '$createdAt' },
            month: { $month: '$createdAt' },
            day: { $dayOfMonth: '$createdAt' }
          },
          count: { $sum: 1 }
        }
      },
      { $sort: { '_id.year': 1, '_id.month': 1, '_id.day': 1 } }
    ]);

    // Performance metrics
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const leadsToday = await Lead.countDocuments({ createdAt: { $gte: today } });

    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);
    const leadsYesterday = await Lead.countDocuments({ 
      createdAt: { $gte: yesterday, $lt: today } 
    });

    const conversionRate = totalLeads > 0 
      ? ((await Lead.countDocuments({ status: 'converted' })) / totalLeads * 100).toFixed(1)
      : 0;

    // Top performers (users with most converted leads)
    const topPerformers = await Lead.aggregate([
      { $match: { status: 'converted' } },
      {
        $group: {
          _id: '$assignedTo',
          count: { $sum: 1 }
        }
      },
      { $sort: { count: -1 } },
      { $limit: 5 },
      {
        $lookup: {
          from: 'users',
          localField: '_id',
          foreignField: '_id',
          as: 'user'
        }
      }
    ]);

    res.json({
      success: true,
      stats: {
        totalLeads,
        leadsToday,
        leadsYesterday,
        statusStats,
        priorityStats,
        sourceStats,
        monthlyStats,
        weeklyStats,
        conversionRate,
        topPerformers: topPerformers.map(tp => ({
          userId: tp._id,
          name: tp.user[0]?.name || 'Unknown',
          conversions: tp.count
        }))
      }
    });
  } catch (error) {
    console.error('Stats error:', error);
    res.status(500).json({ message: 'Server error fetching stats' });
  }
});

// @route   PUT /api/leads/:id
// @desc    Update lead status and details
// @access  Private
router.put('/:id', auth, async (req, res) => {
  try {
    const { status, assignedTo, priority, notes } = req.body;
    const updateData = {};
    const oldLead = await Lead.findById(req.params.id).populate('assignedTo', 'name email');

    if (!oldLead) {
      return res.status(404).json({ message: 'Lead not found' });
    }

    const details = {};

    if (status && status !== oldLead.status) {
      updateData.status = status;
      details.oldStatus = oldLead.status;
      details.newStatus = status;
    }
    if (assignedTo && assignedTo !== oldLead.assignedTo?._id?.toString()) {
      updateData.assignedTo = assignedTo;
      details.assignedChanged = true;
    }
    if (priority && priority !== oldLead.priority) {
      updateData.priority = priority;
      details.oldPriority = oldLead.priority;
      details.newPriority = priority;
    }
    if (notes !== undefined && notes !== oldLead.notes) {
      updateData.notes = notes;
    }
    updateData.updatedAt = Date.now();

    const lead = await Lead.findByIdAndUpdate(
      req.params.id,
      updateData,
      { new: true, runValidators: true }
    ).populate('assignedTo', 'name email');

    // Log activity
    const io = req.app.get('io');
    let action = 'updated';
    if (details.newStatus) action = 'status_changed';
    if (details.assignedChanged) action = 'assigned';

    await logActivity(io, action, lead, req.user, details);

    res.json({
      success: true,
      lead
    });
  } catch (error) {
    console.error('Update lead error:', error);
    res.status(500).json({ message: 'Server error updating lead' });
  }
});

// @route   DELETE /api/leads/:id
// @desc    Delete a lead
// @access  Private
router.delete('/:id', auth, async (req, res) => {
  try {
    const lead = await Lead.findById(req.params.id);

    if (!lead) {
      return res.status(404).json({ message: 'Lead not found' });
    }

    await Lead.findByIdAndDelete(req.params.id);

    // Log activity
    const io = req.app.get('io');
    await logActivity(io, 'deleted', lead, req.user);

    res.json({
      success: true,
      message: 'Lead deleted successfully'
    });
  } catch (error) {
    console.error('Delete lead error:', error);
    res.status(500).json({ message: 'Server error deleting lead' });
  }
});

// @route   GET /api/leads/:id
// @desc    Get single lead
// @access  Private
router.get('/:id', auth, async (req, res) => {
  try {
    const lead = await Lead.findById(req.params.id)
      .populate('assignedTo', 'name email');

    if (!lead) {
      return res.status(404).json({ message: 'Lead not found' });
    }

    // Get activity history for this lead
    const activityHistory = await ActivityLog.find({ leadId: req.params.id })
      .populate('performedBy', 'name email')
      .sort({ timestamp: -1 })
      .limit(20);

    res.json({
      success: true,
      lead,
      activityHistory
    });
  } catch (error) {
    res.status(500).json({ message: 'Server error' });
  }
});

module.exports = router;