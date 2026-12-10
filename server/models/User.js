import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';

const userSchema = new mongoose.Schema({
  name: { type: String, required: true },
  email: { type: String, required: true, unique: true },
  password: { type: String, required: true },
  role: { type: String, enum: ['user', 'volunteer', 'admin'], default: 'user' },
  phone: { type: String },
  profilePhoto: { type: String },
  location: {
    lat: { type: Number },
    lng: { type: Number }
  },
  fcmToken: { type: String },
  telegramChatId: { type: String, default: '' },
  savedContacts: [{
    name: String,
    phone: String,
    relation: String
  }],
  isActive: { type: Boolean, default: true },
  presence: {
    type: String,
    enum: ['online', 'away', 'offline'],
    default: 'offline'
  },
  lastSeenAt: { type: Date },
  resetOTP: { type: String },
  resetOTPExpiry: { type: Date },
}, { timestamps: true });

userSchema.pre('save', async function() {
  if (!this.isModified('password')) return;
  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
});

userSchema.methods.matchPassword = async function(enteredPassword) {
  return await bcrypt.compare(enteredPassword, this.password);
};

export default mongoose.model('User', userSchema);
