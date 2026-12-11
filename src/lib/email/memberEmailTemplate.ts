const LOGO_URL =
  'https://res.cloudinary.com/dzjsztwqp/image/upload/v1751485185/SFCOC_Colored_lxaty4.png';

const BASE_URL =
  process.env.NEXT_PUBLIC_BASE_URL || 'https://app.siouxfallschurchofchrist.org';

interface MemberEmailOptions {
  unsubscribeUrl?: string;
  preheader?: string;
}

/** Same wrapper as admin broadcast emails: logo, body, and member email controls. */
function wrapMemberEmailContent(content: string, options: MemberEmailOptions = {}): string {
  const unsubscribeCopy = options.unsubscribeUrl
    ? `
        <br />
        Don’t want optional church emails?
        <a href="${options.unsubscribeUrl}" style="color: #B9471F; text-decoration: underline;">Unsubscribe from church emails</a>.
        Essential account and security messages may still be sent.
      `
    : '';
  return `
    ${options.preheader ? `<span style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0">${options.preheader.replace(/[<>&]/g, '')}${'&#847;&nbsp;'.repeat(56)}</span>` : ''}
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
      <div style="text-align: center; margin-bottom: 20px;">
        <img src="${LOGO_URL}" alt="SFCOC Logo" style="width: 120px; height: auto;" />
      </div>
      <div style="color: #333; line-height: 1.6;">
        ${content}
      </div>
      <hr style="border: none; border-top: 1px solid #eee; margin: 20px 0;" />
      <p style="color: #999; font-size: 12px;">
        You received this email from Sioux Falls Church of Christ.
        <a href="${BASE_URL}/settings" style="color: #B9471F; text-decoration: underline;">Manage your email preferences</a>.
        ${unsubscribeCopy}
      </p>
    </div>
  `;
}

/** Wrap plain-text content safely for member emails. */
export function wrapMemberEmailHtml(content: string, options: MemberEmailOptions = {}): string {
  const escaped = content
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\n/g, '<br />');
  return wrapMemberEmailContent(escaped, options);
}

/**
 * Wrap pre-sanitized HTML content for member emails.
 * Callers must escape all dynamic values before building the markup.
 */
export function wrapMemberEmailFormattedHtml(
  content: string,
  options: MemberEmailOptions = {}
): string {
  return wrapMemberEmailContent(content, options);
}
