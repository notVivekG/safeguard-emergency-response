import axios from 'axios';
import User from '../models/User.js';

const TELEGRAM_API_BASE = 'https://api.telegram.org';
let missingTokenWarned = false;

/**
 * Escapes HTML special characters for Telegram HTML parse_mode.
 */
const escapeHtml = (value) => {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
};

/**
 * Parses comma-separated Telegram chat IDs from environment variables.
 */
const parseEnvChatIds = (...envValues) => {
  const ids = [];
  for (const raw of envValues) {
    if (!raw || typeof raw !== 'string') continue;
    for (const part of raw.split(',')) {
      const trimmed = part.trim();
      if (trimmed) ids.push(trimmed);
    }
  }
  return ids;
};

/**
 * Collects unique Telegram chat IDs for all active admins,
 * combined with any optional broadcast chat IDs configured in environment variables.
 */
export const getAdminChatIds = async () => {
  const chatIds = new Set(
    parseEnvChatIds(
      process.env.TELEGRAM_ADMIN_CHAT_ID,
      process.env.TELEGRAM_CHAT_ID
    )
  );

  try {
    const admins = await User.find({
      role: 'admin',
      isActive: { $ne: false },
      telegramChatId: { $exists: true, $nin: [null, ''] }
    }).select('telegramChatId');

    for (const admin of admins) {
      const chatId = admin.telegramChatId?.trim();
      if (chatId) {
        chatIds.add(chatId);
      }
    }
  } catch (error) {
    console.error('Error querying Telegram chat IDs for admins:', error.message);
  }

  return Array.from(chatIds);
};

/**
 * Sends a single Telegram message via the Bot API.
 */
export const sendTelegramMessage = async (chatId, text, options = {}) => {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) {
    if (!missingTokenWarned) {
      console.warn('TELEGRAM_BOT_TOKEN missing. Telegram notifications are disabled.');
      missingTokenWarned = true;
    }
    return null;
  }

  const targetChatId = String(chatId || '').trim();
  if (!targetChatId) return null;

  try {
    const response = await axios.post(
      `${TELEGRAM_API_BASE}/bot${token}/sendMessage`,
      {
        chat_id: targetChatId,
        text,
        parse_mode: 'HTML',
        disable_web_page_preview: false,
        ...options
      },
      { timeout: 10000 }
    );
    return response.data;
  } catch (error) {
    const apiMessage = error.response?.data?.description || error.message;
    console.error(`Failed to send Telegram message to chat ${targetChatId}:`, apiMessage);
    return null;
  }
};

/**
 * Broadcasts a Telegram message to all configured admins.
 */
const broadcastToAdmins = async (message) => {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) {
    if (!missingTokenWarned) {
      console.warn('TELEGRAM_BOT_TOKEN missing. Telegram notifications are disabled.');
      missingTokenWarned = true;
    }
    return;
  }

  const chatIds = await getAdminChatIds();
  if (chatIds.length === 0) {
    return;
  }

  await Promise.allSettled(
    chatIds.map((chatId) => sendTelegramMessage(chatId, message))
  );
};

/**
 * Formats coordinates and Google Maps link when valid lat/lng are provided.
 */
const formatLocationBlock = (lat, lng, address) => {
  const safeAddress = escapeHtml(address || 'Location not available');
  const parsedLat = Number(lat);
  const parsedLng = Number(lng);
  const hasCoords = Number.isFinite(parsedLat) && Number.isFinite(parsedLng);

  if (!hasCoords) {
    return `<b>Location:</b> ${safeAddress}`;
  }

  const mapsUrl = `https://maps.google.com/?q=${parsedLat},${parsedLng}`;
  return [
    `<b>Location:</b> ${safeAddress}`,
    `<b>Coordinates:</b> <code>${parsedLat.toFixed(6)}, ${parsedLng.toFixed(6)}</code>`,
    `<a href="${mapsUrl}">Open in Google Maps</a>`
  ].join('\n');
};

/**
 * Sends a Telegram notification to admins when an Emergency SOS is triggered.
 */
export const notifyTelegramSOS = async ({
  userName,
  userPhone,
  address,
  lat,
  lng,
  missionId,
  alertId
}) => {
  const lines = [
    '🚨 <b>EMERGENCY SOS ALERT</b> 🚨',
    '',
    `<b>User:</b> ${escapeHtml(userName || 'Unknown User')}`,
    userPhone ? `<b>Phone:</b> ${escapeHtml(userPhone)}` : null,
    formatLocationBlock(lat, lng, address),
    missionId ? `<b>Mission ID:</b> <code>${escapeHtml(missionId)}</code>` : null,
    alertId ? `<b>Alert ID:</b> <code>${escapeHtml(alertId)}</code>` : null,
    `<b>Time:</b> ${new Date().toLocaleString('en-US', { timeZone: 'UTC' })} UTC`,
    '',
    'Immediate response required!'
  ].filter(Boolean);

  await broadcastToAdmins(lines.join('\n'));
};

const SEVERITY_EMOJI = {
  critical: '🔴',
  high: '🟠',
  medium: '🟡',
  low: '🟢'
};

/**
 * Sends a Telegram notification to admins when a new incident is reported.
 */
export const notifyTelegramIncident = async ({
  title,
  description,
  type,
  severity,
  address,
  lat,
  lng,
  reporterName,
  incidentId
}) => {
  const normalizedSeverity = String(severity || 'medium').toLowerCase();
  const badge = SEVERITY_EMOJI[normalizedSeverity] || '⚠️';
  const truncatedDesc = description && description.length > 300
    ? `${description.slice(0, 297)}...`
    : description;

  const lines = [
    `${badge} <b>NEW INCIDENT REPORTED</b>`,
    '',
    `<b>Title:</b> ${escapeHtml(title || 'Untitled Incident')}`,
    `<b>Type:</b> ${escapeHtml(type || 'General')}`,
    `<b>Severity:</b> ${escapeHtml(normalizedSeverity.toUpperCase())}`,
    truncatedDesc ? `<b>Description:</b> ${escapeHtml(truncatedDesc)}` : null,
    reporterName ? `<b>Reported By:</b> ${escapeHtml(reporterName)}` : null,
    formatLocationBlock(lat, lng, address),
    incidentId ? `<b>Incident ID:</b> <code>${escapeHtml(incidentId)}</code>` : null,
    `<b>Time:</b> ${new Date().toLocaleString('en-US', { timeZone: 'UTC' })} UTC`
  ].filter(Boolean);

  await broadcastToAdmins(lines.join('\n'));
};
