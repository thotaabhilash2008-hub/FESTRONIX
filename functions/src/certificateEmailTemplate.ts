export interface CertificateEmailTemplateOptions {
  participantName: string;
  downloadUrl: string;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[character] || character));
}

export function renderCertificateEmailHtml({ participantName, downloadUrl }: CertificateEmailTemplateOptions): string {
  const name = escapeHtml(participantName);
  const url = escapeHtml(downloadUrl);
  const partners = [
    { label: 'Sanvi Homes', image: 'sanvi_homes_logo.png' },
    { label: 'Vencorpia', image: 'vencorpia_logo.png' },
    { label: 'SAC VMEG', image: 'sac-vmeg%20logo.jpeg' },
  ];
  const partnerCells = partners.map(partner => `
    <td class="partner" width="33.33%" align="center" valign="middle">
      <img src="https://festronix.com/${partner.image}" width="118" height="42" alt="${partner.label}" style="display:block;width:118px;max-width:100%;height:42px;object-fit:contain;background:#ffffff;border-radius:8px;padding:7px;box-sizing:border-box">
      <div style="padding-top:8px;color:#9EABC0;font-size:10px;letter-spacing:1.5px;text-transform:uppercase">${partner.label}</div>
    </td>`).join('');

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="x-apple-disable-message-reformatting"><title>Your FESTRONIX certificate</title>
<style>html,body{margin:0!important;padding:0!important;background:#07101f;color:#f8fafc;font-family:Arial,Helvetica,sans-serif}table{border-collapse:collapse}.wrap{width:600px;max-width:600px}.mobile-pad{padding-left:34px;padding-right:34px}@media screen and (max-width:620px){.wrap{width:100%!important;max-width:100%!important}.mobile-pad{padding-left:20px!important;padding-right:20px!important}.partner{display:inline-block!important;width:32%!important;padding-left:2px!important;padding-right:2px!important}}</style></head>
<body><div style="display:none;max-height:0;overflow:hidden;font-size:1px;color:#07101f">Your FESTRONIX 2026 participation certificate is ready to view and download.</div>
<table role="presentation" width="100%" bgcolor="#07101f"><tr><td align="center" style="padding:28px 12px 42px">
<table role="presentation" class="wrap" width="600" style="width:600px;max-width:600px;border:1px solid #24334d;border-radius:20px;overflow:hidden;background:#0d1729">
<tr><td align="center" style="padding:30px 20px 25px;background:#0b1424;border-bottom:1px solid #24334d"><div style="color:#9fcac4;font-size:12px;font-weight:800;letter-spacing:4px">FESTRONIX <span style="color:#38bdf8">2026</span></div><div style="padding-top:9px;color:#8393aa;font-size:10px;letter-spacing:2px;text-transform:uppercase">The Power of the Moment</div></td></tr>
<tr><td class="mobile-pad" align="center" style="padding:40px 34px 12px"><div style="display:inline-block;padding:7px 12px;border:1px solid #285a70;border-radius:999px;color:#7dd3fc;font-size:10px;font-weight:800;letter-spacing:2px;text-transform:uppercase">Participation Certificate</div><h1 style="margin:20px 0 0;color:#ffffff;font-size:30px;line-height:1.2;font-weight:800">Well done, ${name}.</h1><p style="margin:14px 0 0;color:#c1ccdc;font-size:15px;line-height:1.7">Your FESTRONIX 2026 participation certificate is ready. Thank you for being part of our national level technical fest.</p></td></tr>
<tr><td class="mobile-pad" align="center" style="padding:20px 34px 4px"><table role="presentation" width="100%" style="background:#121f34;border:1px solid #293b59;border-radius:14px"><tr><td align="center" style="padding:22px 18px"><div style="color:#8ba0bb;font-size:10px;font-weight:700;letter-spacing:2px;text-transform:uppercase">Your recognition</div><div style="padding-top:9px;color:#ffffff;font-size:20px;font-weight:700">Certificate of Participation</div><div style="padding-top:7px;color:#9eabc0;font-size:13px">Issued for FESTRONIX 2026</div></td></tr></table></td></tr>
<tr><td align="center" style="padding:24px 20px 8px"><a href="${url}" style="display:inline-block;padding:15px 26px;background:#2563eb;border:1px solid #4380ff;border-radius:10px;color:#ffffff;font-size:14px;font-weight:800;letter-spacing:.3px;text-decoration:none">View and download certificate</a><p style="margin:15px 0 0;color:#8493a8;font-size:12px;line-height:1.7">Your certificate is available at <a href="${url}" style="color:#7dd3fc;text-decoration:underline">festronix.com/certificate</a>.</p></td></tr>
<tr><td class="mobile-pad" style="padding:28px 34px 0"><table role="presentation" width="100%" style="border-top:1px solid #263650"><tr><td align="center" style="padding:24px 0 0"><div style="color:#9eabc0;font-size:10px;font-weight:800;letter-spacing:2px;text-transform:uppercase">Proudly powered by our partners</div><table role="presentation" width="100%" style="margin-top:16px"><tr>${partnerCells}</tr></table></td></tr></table></td></tr>
<tr><td align="center" style="padding:28px 24px 30px"><div style="color:#d7e0ed;font-size:12px;font-weight:700;letter-spacing:2px">THE POWER OF THE MOMENT</div><p style="margin:12px 0 0;color:#8190a4;font-size:11px;line-height:1.7">This is an official FESTRONIX 2026 certificate notification.<br>© 2026 FESTRONIX · Vardhaman College of Engineering</p></td></tr>
</table></td></tr></table></body></html>`;
}
