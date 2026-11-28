import { Injectable, Logger } from '@nestjs/common';
import nodemailer, { type Transporter } from 'nodemailer';
import { getFrontendUrl, getMailFromName } from '../config/app.config';
import { MINUTES_PER_HOUR, MS_PER_SECOND } from '../common/time.constants';
import {
  deadlineEmailText,
  fillMailTemplate,
  MAIL_DATE_LOCALE,
  monthlyDigestEmailText,
  newDeviceEmailText,
  resolveMailLanguage,
} from './mail-messages';

// Ports with implicit TLS. 2465 is the Resend alternative for hosts that
// block the normal SMTP ports (free Render blocks 25/465/587;
// 2587 is the alternative with STARTTLS).
const IMPLICIT_TLS_PORTS = new Set([465, 2465]);
// The nodemailer defaults wait up to 2 min for the connection: with the port
// blocked the email only failed minutes later, with nothing in the log until then.
const SMTP_CONNECTION_TIMEOUT_MS = 10 * MS_PER_SECOND;
const SMTP_GREETING_TIMEOUT_MS = 10 * MS_PER_SECOND;
const SMTP_SOCKET_TIMEOUT_MS = 30 * MS_PER_SECOND;

// Logs never carry the full email (personal data): only the 1st letter and the
// domain, enough to tell cases apart when debugging.
function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  return domain ? `${local.slice(0, 1)}***@${domain}` : '***';
}

// Central email sending service of the backend. Instead of letting
// Supabase Auth send (and format) the authentication emails, the backend
// generates the links itself (see AuthService.forgotPassword, which uses
// admin.generateLink) and sends them with our own HTML, through an
// SMTP of our choice (Gmail, Resend, etc., configured via env vars).
// This gives full control over the design, without depending on the Supabase
// template editor (which on some plans only unlocks after
// configuring SMTP there too).
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private transporter: Transporter | null = null;

  // Creates the transporter only on first use (not at module
  // startup), so a project that has not configured SMTP yet still
  // starts normally and only fails (with a clear log) when it actually tries
  // to send an email.
  private getTransporter(): Transporter | null {
    if (this.transporter) return this.transporter;

    const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS } = process.env;
    if (!SMTP_HOST || !SMTP_PORT || !SMTP_USER || !SMTP_PASS) {
      this.logger.error(
        'SMTP_HOST / SMTP_PORT / SMTP_USER / SMTP_PASS missing: unable to send emails.',
      );
      return null;
    }

    this.transporter = nodemailer.createTransport({
      host: SMTP_HOST,
      port: Number(SMTP_PORT),
      // Port 465/2465 = implicit SSL. Any other (587, the most common)
      // uses STARTTLS, negotiated automatically by nodemailer when
      // secure=false.
      secure: IMPLICIT_TLS_PORTS.has(Number(SMTP_PORT)),
      auth: { user: SMTP_USER, pass: SMTP_PASS },
      connectionTimeout: SMTP_CONNECTION_TIMEOUT_MS,
      greetingTimeout: SMTP_GREETING_TIMEOUT_MS,
      socketTimeout: SMTP_SOCKET_TIMEOUT_MS,
    });

    return this.transporter;
  }

  /**
   * Sends the "reset password" email with the already generated link (see
   * admin.generateLink in AuthService.forgotPassword). Never throws: a
   * send error here must not break the HTTP request or reveal anything to the
   * client, it is only recorded in the server logs.
   */
  async sendPasswordResetEmail(to: string, actionLink: string): Promise<void> {
    const transporter = this.getTransporter();
    if (!transporter) return;

    const fromEmail = process.env.SMTP_FROM_EMAIL ?? process.env.SMTP_USER;
    const fromName = getMailFromName();
    const frontendUrl = getFrontendUrl();

    try {
      await transporter.sendMail({
        from: `"${fromName}" <${fromEmail}>`,
        to,
        subject: 'Reset your Productivity Maxing password',
        html: renderPasswordResetEmail(actionLink, frontendUrl),
      });
      this.logger.log(`Password reset email sent to ${maskEmail(to)}`);
    } catch (err) {
      this.logger.error(
        `Error sending password reset email to ${maskEmail(to)}`,
        err,
      );
    }
  }

  /**
   * "Confirm your email" email with the already signed link (see
   * EmailVerificationService). Same rule as reset: never throws. Returns
   * whether SMTP accepted the send, only so the service can record it.
   */
  async sendEmailVerificationEmail(
    to: string,
    verifyLink: string,
  ): Promise<boolean> {
    const transporter = this.getTransporter();
    if (!transporter) return false;

    const fromEmail = process.env.SMTP_FROM_EMAIL ?? process.env.SMTP_USER;
    const fromName = getMailFromName();

    try {
      await transporter.sendMail({
        from: `"${fromName}" <${fromEmail}>`,
        to,
        subject: 'Confirm your Productivity Maxing email',
        html: renderActionEmail({
          title: 'Confirm your email',
          intro:
            'Thanks for signing up! Click the button below to confirm this email address and finish creating your account. This link is valid for 24 hours.',
          buttonLabel: 'Confirm email',
          link: verifyLink,
          footer:
            "If you didn't create a Productivity Maxing account, you can safely ignore this email.",
          frontendUrl: getFrontendUrl(),
        }),
      });
      this.logger.log(`Verification email sent to ${maskEmail(to)}`);
      return true;
    } catch (err) {
      this.logger.error(
        `Error sending verification email to ${maskEmail(to)}`,
        err,
      );
      return false;
    }
  }

  /**
   * Link to choose a password for an account that does not have one yet (created
   * via Google/GitHub/Discord), see PasswordLinkService. Never throws.
   */
  async sendPasswordLinkEmail(to: string, actionLink: string): Promise<void> {
    const transporter = this.getTransporter();
    if (!transporter) return;

    const fromEmail = process.env.SMTP_FROM_EMAIL ?? process.env.SMTP_USER;
    const fromName = getMailFromName();

    try {
      await transporter.sendMail({
        from: `"${fromName}" <${fromEmail}>`,
        to,
        subject: 'Add a password to your Productivity Maxing account',
        html: renderActionEmail({
          title: 'Add a password to your account',
          intro:
            'This email already has a Productivity Maxing account, created with Google, GitHub or Discord. Click the button below to choose a password, so you can also sign in with your email. This link is valid for 30 minutes.',
          buttonLabel: 'Choose a password',
          link: actionLink,
          footer:
            "If you didn't ask for this, you can safely ignore this email. Your account stays as it is.",
          frontendUrl: getFrontendUrl(),
        }),
      });
      this.logger.log(`Add password email sent to ${maskEmail(to)}`);
    } catch (err) {
      this.logger.error(
        `Error sending add password email to ${maskEmail(to)}`,
        err,
      );
    }
  }

  /**
   * Deadline reminder (one email per user per cron run, with
   * all the tasks). Returns whether SMTP accepted: RemindersService only marks
   * the reminders as sent when this is true (otherwise it tries again).
   */
  async sendDeadlineReminderEmail(
    to: string,
    items: { title: string; dueLabel: string; areaName: string | null }[],
    tasksLink: string,
    lang = 'en',
  ): Promise<boolean> {
    const transporter = this.getTransporter();
    if (!transporter) return false;
    const text = deadlineEmailText(lang);

    const fromEmail = process.env.SMTP_FROM_EMAIL ?? process.env.SMTP_USER;
    const fromName = getMailFromName();
    const lines = items
      .map(
        (item) =>
          `&bull; <strong>${escapeHtml(item.title)}</strong>${
            item.areaName ? ` (${escapeHtml(item.areaName)})` : ''
          }: ${escapeHtml(item.dueLabel)}`,
      )
      .join('<br />');

    try {
      await transporter.sendMail({
        from: `"${fromName}" <${fromEmail}>`,
        to,
        subject:
          items.length === 1
            ? fillMailTemplate(text.subjectOne, { title: items[0].title })
            : fillMailTemplate(text.subjectMany, { count: items.length }),
        html: renderActionEmail({
          title: items.length === 1 ? text.titleOne : text.titleMany,
          intro: lines,
          buttonLabel: text.button,
          link: tasksLink,
          footer: text.footer,
          frontendUrl: getFrontendUrl(),
        }),
      });
      this.logger.log(`Deadline reminder sent (${items.length} tasks)`);
      return true;
    } catch (err) {
      this.logger.error('Error sending deadline reminder', err);
      return false;
    }
  }

  /**
   * Digest of the previous month (see MonthlyDigestService). Never throws: returns
   * whether SMTP accepted, so the service only marks the month as sent in that case.
   */
  async sendMonthlyDigestEmail(
    to: string,
    digest: MonthlyDigestEmailData,
    reviewLink: string,
    lang = 'en',
  ): Promise<boolean> {
    const transporter = this.getTransporter();
    if (!transporter) return false;

    const fromEmail = process.env.SMTP_FROM_EMAIL ?? process.env.SMTP_USER;
    const fromName = getMailFromName();
    const { subject, html } = renderMonthlyDigestEmail(
      digest,
      reviewLink,
      lang,
      getFrontendUrl(),
    );

    try {
      await transporter.sendMail({
        from: `"${fromName}" <${fromEmail}>`,
        to,
        subject,
        html,
      });
      this.logger.log(`Monthly digest sent to ${maskEmail(to)}`);
      return true;
    } catch (err) {
      this.logger.error(
        `Error sending monthly digest to ${maskEmail(to)}`,
        err,
      );
      return false;
    }
  }

  /**
   * Alert for a sign-in on a new device (see NewDeviceAlertService).
   * The IP arrives already masked and is never shown in full. Never throws: returns
   * whether SMTP accepted, only so the caller can record it.
   */
  async sendNewDeviceLoginEmail(
    to: string,
    device: {
      browser: string;
      os: string;
      ipMasked: string | null;
      at: Date;
    },
    devicesLink: string,
    lang = 'en',
  ): Promise<boolean> {
    const transporter = this.getTransporter();
    if (!transporter) return false;
    const text = newDeviceEmailText(lang);

    const fromEmail = process.env.SMTP_FROM_EMAIL ?? process.env.SMTP_USER;
    const fromName = getMailFromName();
    const when = new Intl.DateTimeFormat(
      MAIL_DATE_LOCALE[resolveMailLanguage(lang)],
      { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' },
    ).format(device.at);
    const rows = [
      [
        text.deviceLabel,
        fillMailTemplate(text.deviceLine, {
          browser: device.browser,
          os: device.os,
        }),
      ],
      [text.networkLabel, device.ipMasked ?? text.unknown],
      [text.timeLabel, `${when} UTC`],
    ]
      .map(
        ([label, value]) =>
          `<strong>${escapeHtml(label)}:</strong> ${escapeHtml(value)}`,
      )
      .join('<br />');

    try {
      await transporter.sendMail({
        from: `"${fromName}" <${fromEmail}>`,
        to,
        subject: text.subject,
        html: renderActionEmail({
          title: text.title,
          intro: `${escapeHtml(text.intro)}<br /><br />${rows}`,
          buttonLabel: text.button,
          link: devicesLink,
          footer: text.footer,
          frontendUrl: getFrontendUrl(),
        }),
      });
      this.logger.log(`New device alert sent to ${maskEmail(to)}`);
      return true;
    } catch (err) {
      this.logger.error(
        `Error sending new device alert to ${maskEmail(to)}`,
        err,
      );
      return false;
    }
  }
}

// Monthly digest data. `month` is the "YYYY-MM" key of the summarized month.
export interface MonthlyDigestEmailData {
  month: string;
  completedCount: number;
  studyMinutes: number;
  averageGrade: number | null;
  overdueCount: number;
  // Name written by the user (private area): always escaped when building the HTML.
  topAreaName: string | null;
}

const MONTH_FIRST_DAY_SUFFIX = '-01T00:00:00.000Z';

/**
 * Subject and HTML of the monthly digest (pure, for testing). All text that goes
 * into the HTML passes through escapeHtml, including the area name.
 */
export function renderMonthlyDigestEmail(
  digest: MonthlyDigestEmailData,
  reviewLink: string,
  lang: string,
  frontendUrl: string,
): { subject: string; html: string } {
  const language = resolveMailLanguage(lang);
  const locale = MAIL_DATE_LOCALE[language];
  const text = monthlyDigestEmailText(language);
  const month = new Intl.DateTimeFormat(locale, {
    timeZone: 'UTC',
    month: 'long',
    year: 'numeric',
  }).format(new Date(`${digest.month}${MONTH_FIRST_DAY_SUFFIX}`));
  const numbers = new Intl.NumberFormat(locale);
  const hours = Math.floor(digest.studyMinutes / MINUTES_PER_HOUR);
  const minutes = digest.studyMinutes % MINUTES_PER_HOUR;

  const rows: [string, string][] = [
    [text.completedLabel, numbers.format(digest.completedCount)],
    [
      text.studyLabel,
      fillMailTemplate(text.studyValue, {
        hours: numbers.format(hours),
        minutes: numbers.format(minutes),
      }),
    ],
  ];
  if (digest.averageGrade !== null) {
    rows.push([text.gradeLabel, numbers.format(digest.averageGrade)]);
  }
  rows.push([text.overdueLabel, numbers.format(digest.overdueCount)]);
  if (digest.topAreaName) {
    rows.push([text.topAreaLabel, digest.topAreaName]);
  }
  const lines = rows
    .map(
      ([label, value]) =>
        `<strong>${escapeHtml(label)}:</strong> ${escapeHtml(value)}`,
    )
    .join('<br />');

  return {
    subject: fillMailTemplate(text.subject, { month }),
    html: renderActionEmail({
      title: escapeHtml(fillMailTemplate(text.title, { month })),
      intro: `${escapeHtml(fillMailTemplate(text.intro, { month }))}<br /><br />${lines}`,
      buttonLabel: escapeHtml(text.button),
      link: escapeHtml(reviewLink),
      footer: escapeHtml(text.footer),
      frontendUrl,
    }),
  };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Generic template (button + fallback link) for action emails. The password
// reset one has its own template above, it was not touched.
function renderActionEmail(options: {
  title: string;
  intro: string;
  buttonLabel: string;
  link: string;
  footer: string;
  frontendUrl: string;
}): string {
  const { title, intro, buttonLabel, link, footer, frontendUrl } = options;
  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${title}</title>
  </head>
  <body style="margin:0; padding:0; background-color:#0a0a0a; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#0a0a0a; padding: 40px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="480" cellpadding="0" cellspacing="0" style="max-width:480px; width:100%; background-color:#171717; border:1px solid #262626; border-radius:12px; overflow:hidden;">
            <tr>
              <td style="padding: 32px 32px 0 32px; text-align:center;">
                <img src="${frontendUrl}/logo.png" alt="Productivity Maxing Logo" width="44" height="44" style="display:inline-block; border-radius:10px; margin-bottom:20px;" />
                <h1 style="margin:0; font-size:20px; line-height:28px; color:#fafafa; font-weight:700;">Productivity Maxing</h1>
              </td>
            </tr>
            <tr>
              <td style="padding: 24px 32px 8px 32px;">
                <h2 style="margin:0 0 12px 0; font-size:18px; line-height:26px; color:#fafafa; font-weight:600;">${title}</h2>
                <p style="margin:0 0 24px 0; font-size:14px; line-height:22px; color:#a3a3a3;">${intro}</p>
              </td>
            </tr>
            <tr>
              <td style="padding: 0 32px 24px 32px;" align="center">
                <table role="presentation" cellpadding="0" cellspacing="0">
                  <tr>
                    <td style="border-radius:8px; background-color:#7c3aed;">
                      <a href="${link}" style="display:inline-block; padding:12px 28px; font-size:14px; font-weight:600; color:#ffffff; text-decoration:none; border-radius:8px;">${buttonLabel}</a>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding: 0 32px 24px 32px;">
                <p style="margin:0; font-size:12px; line-height:18px; color:#737373;">Button not working? Copy and paste this link into your browser:</p>
                <p style="margin:6px 0 0 0; font-size:12px; line-height:18px; word-break:break-all;"><a href="${link}" style="color:#a78bfa; text-decoration:underline;">${link}</a></p>
              </td>
            </tr>
            <tr>
              <td style="padding: 0 32px;"><hr style="border:none; border-top:1px solid #262626; margin:0;" /></td>
            </tr>
            <tr>
              <td style="padding: 20px 32px 32px 32px;">
                <p style="margin:0; font-size:12px; line-height:18px; color:#737373;">${footer}</p>
              </td>
            </tr>
          </table>
          <table role="presentation" width="480" cellpadding="0" cellspacing="0" style="max-width:480px; width:100%;">
            <tr>
              <td style="padding: 20px 8px 0 8px; text-align:center;">
                <p style="margin:0; font-size:11px; line-height:16px; color:#525252;">Productivity Maxing &middot; This is an automated message, please don't reply.</p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}
// Same template/style already used in the Supabase Dashboard (tables + inline
// CSS, to render consistently in Gmail/Outlook/Apple
// Mail), only now it lives in the code and receives the link directly, without
// depending on any {{ .ConfirmationURL }} variable on the Supabase side.
function renderPasswordResetEmail(
  actionLink: string,
  frontendUrl: string,
): string {
  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Reset your password</title>
  </head>
  <body style="margin:0; padding:0; background-color:#0a0a0a; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#0a0a0a; padding: 40px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="480" cellpadding="0" cellspacing="0" style="max-width:480px; width:100%; background-color:#171717; border:1px solid #262626; border-radius:12px; overflow:hidden;">
            <tr>
              <td style="padding: 32px 32px 0 32px; text-align:center;">
                <img src="${frontendUrl}/logo.png" alt="Productivity Maxing Logo" width="44" height="44" style="display:inline-block; border-radius:10px; margin-bottom:20px;" />                <h1 style="margin:0; font-size:20px; line-height:28px; color:#fafafa; font-weight:700;">
                  Productivity Maxing
                </h1>
              </td>
            </tr>
            <tr>
              <td style="padding: 24px 32px 8px 32px;">
                <h2 style="margin:0 0 12px 0; font-size:18px; line-height:26px; color:#fafafa; font-weight:600;">
                  Reset your password
                </h2>
                <p style="margin:0 0 24px 0; font-size:14px; line-height:22px; color:#a3a3a3;">
                  We received a request to reset the password for your account. Click the button
                  below to choose a new one. This link is valid for a short time only.
                </p>
              </td>
            </tr>
            <tr>
              <td style="padding: 0 32px 24px 32px;" align="center">
                <table role="presentation" cellpadding="0" cellspacing="0">
                  <tr>
                    <td style="border-radius:8px; background-color:#7c3aed;">
                      <a href="${actionLink}"
                         style="display:inline-block; padding:12px 28px; font-size:14px; font-weight:600; color:#ffffff; text-decoration:none; border-radius:8px;">
                        Reset Password
                      </a>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding: 0 32px 24px 32px;">
                <p style="margin:0; font-size:12px; line-height:18px; color:#737373;">
                  Button not working? Copy and paste this link into your browser:
                </p>
                <p style="margin:6px 0 0 0; font-size:12px; line-height:18px; word-break:break-all;">
                  <a href="${actionLink}" style="color:#a78bfa; text-decoration:underline;">${actionLink}</a>
                </p>
              </td>
            </tr>
            <tr>
              <td style="padding: 0 32px;">
                <hr style="border:none; border-top:1px solid #262626; margin:0;" />
              </td>
            </tr>
            <tr>
              <td style="padding: 20px 32px 32px 32px;">
                <p style="margin:0; font-size:12px; line-height:18px; color:#737373;">
                  If you didn't request a password reset, you can safely ignore this email, your
                  password will not be changed.
                </p>
              </td>
            </tr>
          </table>
          <table role="presentation" width="480" cellpadding="0" cellspacing="0" style="max-width:480px; width:100%;">
            <tr>
              <td style="padding: 20px 8px 0 8px; text-align:center;">
                <p style="margin:0; font-size:11px; line-height:16px; color:#525252;">
                  Productivity Maxing &middot; This is an automated message, please don't reply.
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}
