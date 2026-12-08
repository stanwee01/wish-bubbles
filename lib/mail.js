import nodemailer from 'nodemailer';

// Sends email through a Gmail account using a Google "app password".
// Set GMAIL_USER and GMAIL_APP_PASSWORD in Vercel ▸ Settings ▸ Environment Variables.
const user = process.env.GMAIL_USER, pass = process.env.GMAIL_APP_PASSWORD;
export const mailReady = !!(user && pass);

let tx = null;
export async function sendMail({ to, subject, text, html }) {
  if (!mailReady) throw new Error('mail not configured');
  tx ||= nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user, pass: pass.replace(/\s+/g, '') } });
  await tx.sendMail({ from: `"Wish Bubbles" <${user}>`, to, subject, text, html });
}
