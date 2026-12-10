import User from '../models/User.js';
import Incident from '../models/Incident.js';
import { notifyTelegramSOS } from '../services/telegram.js';

export const getProfile = async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select('-password');
    res.json(user);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const updateProfile = async (req, res) => {
  try {
    const { name } = req.body;
    
    // Validate name
    if (name !== undefined) {
      const trimmedName = name.trim();
      if (!trimmedName || trimmedName.length === 0) {
        return res.status(400).json({ message: 'Name cannot be empty' });
      }
      if (trimmedName.length > 50) {
        return res.status(400).json({ message: 'Name cannot exceed 50 characters' });
      }
    }

    const user = await User.findById(req.user._id);
    
    if (user) {
      if (name !== undefined) user.name = name.trim();
      user.phone = req.body.phone || user.phone;
      if (req.body.location) user.location = req.body.location;
      if (req.body.telegramChatId !== undefined) {
        user.telegramChatId = String(req.body.telegramChatId).trim();
      }

      const updatedUser = await user.save();
      res.json({
        _id: updatedUser._id,
        name: updatedUser.name,
        email: updatedUser.email,
        phone: updatedUser.phone,
        role: updatedUser.role,
        telegramChatId: updatedUser.telegramChatId
      });
    } else {
      res.status(404).json({ message: 'User not found' });
    }
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const triggerSOS = async (req, res) => {
  try {
    const { location, address } = req.body;
    
    const incident = await Incident.create({
      title: 'SOS Emergency',
      description: 'Immediate help needed!',
      type: 'medical',
      severity: 'high',
      location: {
        type: 'Point',
        coordinates: [location.lng, location.lat]
      },
      address: address || 'Unknown Location',
      reportedBy: req.user._id,
      timeline: [{ action: 'SOS Triggered', performedBy: req.user._id }]
    });

    req.io.emit('sos:alert', incident);

    notifyTelegramSOS({
      userName: req.user.name,
      userPhone: req.user.phone,
      address: incident.address,
      lat: location?.lat,
      lng: location?.lng,
      alertId: incident._id
    }).catch((err) => console.error('Telegram SOS notification error:', err));

    res.status(201).json(incident);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const getUserReports = async (req, res) => {
  try {
    const reports = await Incident.find({ reportedBy: req.user._id }).sort({ createdAt: -1 });
    res.json(reports);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const saveEmergencyContact = async (req, res) => {
    try {
        const user = await User.findById(req.user._id);
        user.savedContacts.push(req.body);
        await user.save();
        res.json(user.savedContacts);
    } catch(err) {
        res.status(500).json({ message: err.message });
    }
}
