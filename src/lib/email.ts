import nodemailer from "nodemailer";

function escapeHtml(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

interface SendOtpOptions {
  to: string;
  name: string;
  otp: string;
}

interface LoginAlertOptions {
  eventType: "NEW_USER_REGISTERED" | "USER_VERIFIED" | "USER_LOGIN";
  name?: string | null;
  email: string;
  username?: string | null;
  provider?: string;
}

function createSmtpTransporter() {
  const smtpHost = process.env.SMTP_HOST || process.env.EMAIL_SERVER_HOST || (process.env.GMAIL_USER ? "smtp.gmail.com" : undefined);
  const smtpUser = process.env.SMTP_USER || process.env.EMAIL_SERVER_USER || process.env.GMAIL_USER;
  const smtpPass = process.env.SMTP_PASS || process.env.EMAIL_SERVER_PASSWORD || process.env.GMAIL_APP_PASSWORD;
  const smtpPort = parseInt(process.env.SMTP_PORT || process.env.EMAIL_SERVER_PORT || "587", 10);

  if (!smtpHost || !smtpUser || !smtpPass) return null;

  return {
    smtpUser,
    transporter: nodemailer.createTransport({
      host: smtpHost,
      port: smtpPort,
      secure: smtpPort === 465,
      requireTLS: smtpPort !== 465,
      auth: {
        user: smtpUser,
        pass: smtpPass,
      },
      connectionTimeout: 7000,
      greetingTimeout: 7000,
      socketTimeout: 9000,
    }),
  };
}

export async function sendLoginAlertEmail({
  eventType,
  name,
  email,
  username,
  provider = "Credentials",
}: LoginAlertOptions): Promise<{ success: boolean }> {
  const alertRecipient = process.env.ADMIN_ALERT_EMAIL;
  if (!alertRecipient) return { success: false };
  const smtp = createSmtpTransporter();
  const fromEmail =
    process.env.SMTP_FROM ||
    process.env.EMAIL_FROM ||
    (smtp?.smtpUser ? `ChatSphere <${smtp.smtpUser}>` : "ChatSphere <no-reply@chatsphere.io>");
  const timestamp = new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });

  const label =
    eventType === "NEW_USER_REGISTERED"
      ? "New User Registered"
      : eventType === "USER_VERIFIED"
      ? "New User Verified & Joined"
      : "User Logged In";

  if (smtp) {
    try {
      await smtp.transporter.sendMail({
        from: fromEmail,
        to: alertRecipient,
        subject: `[ChatSphere Alert] ${label}: ${name || username || email}`,
        html: `
          <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 520px; margin: 0 auto; padding: 28px; background-color: #0E0916; color: #FAFAFB; border-radius: 16px; border: 1px solid #2E0260;">
            <div style="margin-bottom: 18px;">
              <span style="display: inline-block; padding: 8px 14px; background: linear-gradient(135deg, #9102E0, #BC25FA); border-radius: 10px; font-weight: 700; font-size: 14px; color: #FAFAFB;">
                🔔 ChatSphere Account Alert
              </span>
            </div>
            <h2 style="font-size: 20px; font-weight: 700; margin: 0 0 8px; color: #FAFAFB;">${label}</h2>
            <p style="color: #B1B2C2; font-size: 13px; margin: 0 0 20px;">
              A user activity was detected on your ChatSphere app.
            </p>
            <div style="background: #171024; border-radius: 12px; padding: 16px; font-size: 13px; line-height: 1.7;">
              <div><strong style="color: #D0D2DC;">Name:</strong> ${escapeHtml(name || "N/A")}</div>
              <div><strong style="color: #D0D2DC;">Username:</strong> ${username ? `@${escapeHtml(username)}` : "N/A"}</div>
              <div><strong style="color: #D0D2DC;">Email:</strong> ${escapeHtml(email)}</div>
              <div><strong style="color: #D0D2DC;">Provider:</strong> ${provider}</div>
              <div><strong style="color: #D0D2DC;">Time (IST):</strong> ${timestamp}</div>
            </div>
          </div>
        `,
      });
      console.log(`[Email] ✅ Alert sent to ${alertRecipient} (${label}: ${email})`);
      return { success: true };
    } catch (err: any) {
      console.error(`[Email] ❌ Failed to send login alert email:`, err.message);
    }
  }

  return { success: false };
}

export async function sendOtpEmail({ to, name, otp }: SendOtpOptions): Promise<{ success: boolean }> {
  const smtp = createSmtpTransporter();
  const fromEmail =
    process.env.SMTP_FROM ||
    process.env.EMAIL_FROM ||
    (smtp?.smtpUser ? `ChatSphere <${smtp.smtpUser}>` : "ChatSphere <no-reply@chatsphere.io>");

  // If SMTP is configured, send the real email!
  if (smtp) {
    try {
      await smtp.transporter.sendMail({
        from: fromEmail,
        to,
        subject: `Your ChatSphere Verification Code: ${otp}`,
        html: `
          <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 500px; margin: 0 auto; padding: 30px; background-color: #0E0916; color: #FAFAFB; border-radius: 16px; border: 1px solid #2E0260;">
            <div style="text-align: center; margin-bottom: 24px;">
              <div style="display: inline-block; padding: 12px 20px; background: linear-gradient(135deg, #9102E0, #BC25FA); border-radius: 12px; font-weight: bold; font-size: 20px; color: #FAFAFB;">
                💬 ChatSphere
              </div>
            </div>
            <h2 style="font-size: 22px; font-weight: 700; text-align: center; margin-bottom: 8px; color: #FAFAFB;">Verify Your Email Address</h2>
            <p style="color: #D0D2DC; font-size: 14px; text-align: center; margin-bottom: 24px;">
              Hi <strong>${escapeHtml(name)}</strong>, use the 6-digit verification code below to activate your ChatSphere account:
            </p>
            <div style="text-align: center; margin: 28px 0;">
              <span style="display: inline-block; font-size: 36px; font-weight: 800; letter-spacing: 8px; padding: 14px 28px; background: #2E0260; color: #FAFAFB; border: 2px dashed #BC25FA; border-radius: 12px;">
                ${otp}
              </span>
            </div>
            <p style="color: #B1B2C2; font-size: 12px; text-align: center; margin-top: 24px;">
              This code will expire in 10 minutes. If you didn't create a ChatSphere account, you can safely ignore this email.
            </p>
          </div>
        `,
      });

      console.log(`[Email] ✅ Real verification OTP sent to ${to}`);
      return { success: true };
    } catch (err: any) {
      console.error(`[Email] ❌ Failed to send SMTP email:`, err?.code || "", err?.responseCode || "", err?.message);
    }
  }

  throw new Error("Verification email unavailable");
}

export async function sendPinResetOtpEmail({ to, name, otp }: SendOtpOptions): Promise<{ success: boolean }> {
  const smtp = createSmtpTransporter();
  const fromEmail =
    process.env.SMTP_FROM ||
    process.env.EMAIL_FROM ||
    (smtp?.smtpUser ? `ChatSphere <${smtp.smtpUser}>` : "ChatSphere <no-reply@chatsphere.io>");

  if (smtp) {
    try {
      await smtp.transporter.sendMail({
        from: fromEmail,
        to,
        subject: `Your ChatSphere PIN Reset Code: ${otp}`,
        html: `
          <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 500px; margin: 0 auto; padding: 30px; background-color: #0E0916; color: #FAFAFB; border-radius: 16px; border: 1px solid #2E0260;">
            <div style="text-align: center; margin-bottom: 24px;">
              <div style="display: inline-block; padding: 12px 20px; background: linear-gradient(135deg, #9102E0, #BC25FA); border-radius: 12px; font-weight: bold; font-size: 20px; color: #FAFAFB;">
                ChatSphere
              </div>
            </div>
            <h2 style="font-size: 22px; font-weight: 700; text-align: center; margin-bottom: 8px; color: #FAFAFB;">Reset Your 4-Digit PIN</h2>
            <p style="color: #D0D2DC; font-size: 14px; text-align: center; margin-bottom: 24px;">
              Hi <strong>${escapeHtml(name)}</strong>, enter this 6-digit code in ChatSphere to reset your 4-digit security PIN:
            </p>
            <div style="text-align: center; margin: 28px 0;">
              <span style="display: inline-block; font-size: 36px; font-weight: 800; letter-spacing: 8px; padding: 14px 28px; background: #2E0260; color: #FAFAFB; border: 2px dashed #BC25FA; border-radius: 12px;">
                ${otp}
              </span>
            </div>
            <p style="color: #B1B2C2; font-size: 12px; text-align: center; margin-top: 24px;">
              This code expires in 10 minutes. If you did not request a PIN reset, you can safely ignore this email.
            </p>
          </div>
        `,
      });
      console.log(`[Email] PIN reset OTP sent to ${to}`);
      return { success: true };
    } catch (err: any) {
      console.error(`[Email] Failed to send PIN reset OTP:`, err?.code || "", err?.responseCode || "", err?.message);
    }
  }

  throw new Error("Verification email unavailable");
}

export async function sendResetEmail(to: string, link: string) {
  const smtp = createSmtpTransporter();
  if (!smtp) throw new Error("SMTP unavailable");
  await smtp.transporter.sendMail({
    from: process.env.SMTP_FROM || process.env.EMAIL_FROM || smtp.smtpUser,
    to,
    subject: "Reset your ChatSphere password",
    text: "Use this link within one hour to reset your password:\n" + link +
      "\nIf you didn't request this, you can ignore this email.",
  });
}
