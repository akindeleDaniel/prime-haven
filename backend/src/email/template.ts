export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);
}

export function renderEmail(content: {
  eyebrow: string;
  title: string;
  paragraphs: string[];
  verificationCode?: string;
  action?: {
    label: string;
    url: string;
  };
  footer: string;
}): {
  html: string;
  text: string;
} {
  const paragraphs = content.paragraphs.map(line => `<p style="margin:0 0 18px;line-height:1.7;color:#403e39;white-space:pre-wrap">${escapeHtml(line)}</p>`);
  const codeHtml = content.verificationCode === undefined ? "" : [
    `<p style="margin:0 0 12px;line-height:1.6;color:#403e39">Enter this verification code to continue:</p>`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px;border-collapse:collapse">`,
    `<tr><td align="center" bgcolor="#f2f1ed" style="background:#f2f1ed;padding:20px 8px;text-align:center">`,
    `<span style="font-family:Arial,Helvetica,sans-serif;font-size:38px;line-height:1.2;font-weight:700;letter-spacing:.18em;color:#161616;white-space:nowrap">${escapeHtml(content.verificationCode)}</span>`,
    `</td></tr></table>`,
  ].join("");
  const bodyHtml = content.verificationCode === undefined
    ? paragraphs.join("")
    : `${paragraphs[0] ?? ""}${codeHtml}${paragraphs.slice(1).join("")}`;
  const actionHtml = content.action ? `<p style="margin:30px 0"><a href="${escapeHtml(content.action.url)}" style="display:inline-block;background:#710014;color:#ffffff;padding:15px 22px;text-decoration:none;font-weight:700">${escapeHtml(content.action.label)}</a></p><p style="font-size:12px;line-height:1.6;color:#625b54;overflow-wrap:anywhere">If the button does not work, copy this link into your browser:<br><a href="${escapeHtml(content.action.url)}" style="color:#710014">${escapeHtml(content.action.url)}</a></p>` : "";
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(content.title)}</title><style>@media(max-width:620px){.email-shell{padding:20px!important}.email-card{padding:30px 22px!important}.email-title{font-size:32px!important}}</style></head><body style="margin:0;background:#f2f1ed;color:#161616;font-family:Arial,Helvetica,sans-serif"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f2f1ed"><tr><td align="center" class="email-shell" style="padding:40px 18px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px"><tr><td style="padding:0 0 20px;font-size:12px;font-weight:700;letter-spacing:.18em">PRIME HAVEN<br><span style="font-size:9px;letter-spacing:.26em">PROPERTIES</span></td></tr><tr><td class="email-card" style="background:#ffffff;border-top:3px solid #710014;padding:42px"><p style="margin:0 0 18px;color:#710014;font-size:11px;font-weight:700;letter-spacing:.15em;text-transform:uppercase">${escapeHtml(content.eyebrow)}</p><h1 class="email-title" style="margin:0 0 26px;font-family:Georgia,serif;font-size:42px;font-weight:400;line-height:1.1">${escapeHtml(content.title)}</h1>${bodyHtml}${actionHtml}</td></tr><tr><td style="padding:20px 0;color:#625b54;font-size:11px;line-height:1.6">${escapeHtml(content.footer)}</td></tr></table></td></tr></table></body></html>`;
  const textParagraphs = content.verificationCode === undefined
    ? content.paragraphs
    : [content.paragraphs[0] ?? "", "Enter this verification code to continue:", content.verificationCode, ...content.paragraphs.slice(1)];
  const text = [content.title, ...textParagraphs, ...(content.action ? [`${content.action.label}: ${content.action.url}`] : []), content.footer].join("\n\n");
  return { html, text };
}
