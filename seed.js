const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const User = require('./models/User');
const Lead = require('./models/Lead');
require('dotenv').config();

const seedData = async () => {
  try {
    await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/mini-crm');
    console.log('Connected to MongoDB');

    // Clear existing data
    await User.deleteMany({});
    await Lead.deleteMany({});
    console.log('Cleared existing data');

    // Create demo users
    const users = await User.create([
      {
        name: 'Admin User',
        email: 'admin@example.com',
        password: 'password123',
        role: 'admin'
      },
      {
        name: 'Sales Rep 1',
        email: 'sales1@example.com',
        password: 'password123',
        role: 'sales'
      },
      {
        name: 'Sales Rep 2',
        email: 'sales2@example.com',
        password: 'password123',
        role: 'sales'
      }
    ]);
    console.log('Created demo users');

    // Create demo leads
    const statuses = ['new', 'contacted', 'converted', 'lost'];
    const priorities = ['low', 'medium', 'high'];
    const sources = ['website', 'referral', 'social_media', 'email_campaign', 'other'];
    const names = [
      'John Smith', 'Sarah Johnson', 'Mike Brown', 'Emily Davis', 'Chris Wilson',
      'Lisa Anderson', 'David Martinez', 'Jennifer Taylor', 'Robert Thomas', 'Maria Garcia',
      'James Lee', 'Amanda White', 'Daniel Harris', 'Michelle Clark', 'Kevin Lewis'
    ];

    const leads = [];
    for (let i = 0; i < 25; i++) {
      const randomDate = new Date();
      randomDate.setDate(randomDate.getDate() - Math.floor(Math.random() * 30));

      leads.push({
        name: names[i % names.length] + (i >= names.length ? ` ${i}` : ''),
        email: `lead${i}@example.com`,
        phone: `+1${Math.floor(Math.random() * 9000000000 + 1000000000)}`,
        status: statuses[Math.floor(Math.random() * statuses.length)],
        assignedTo: users[Math.floor(Math.random() * users.length)]._id,
        source: sources[Math.floor(Math.random() * sources.length)],
        priority: priorities[Math.floor(Math.random() * priorities.length)],
        notes: Math.random() > 0.5 ? 'Follow up required' : '',
        createdAt: randomDate,
        updatedAt: randomDate
      });
    }

    await Lead.insertMany(leads);
    console.log('Created 25 demo leads');

    console.log('\n✅ Seed completed successfully!');
    console.log('\nDemo credentials:');
    console.log('  admin@example.com / password123');
    console.log('  sales1@example.com / password123');
    console.log('  sales2@example.com / password123');

    process.exit(0);
  } catch (error) {
    console.error('Seed error:', error);
    process.exit(1);
  }
};

seedData();