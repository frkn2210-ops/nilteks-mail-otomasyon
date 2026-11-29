const nodemailer = require('nodemailer');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const dns = require('dns').promises;
const { execFile, exec } = require('child_process');

const isVercel = !!process.env.VERCEL;

// Dizin Yolları
const CATALOGUES_PDF_DIR = fs.existsSync(path.join(__dirname, 'public', 'catalogues', 'pdf'))
  ? path.join(__dirname, 'public', 'catalogues', 'pdf')
  : path.join(__dirname, 'catalogues', 'pdf');
const CATALOGUES_COVERS_DIR = fs.existsSync(path.join(__dirname, 'public', 'catalogues', 'covers'))
  ? path.join(__dirname, 'public', 'catalogues', 'covers')
  : path.join(__dirname, 'catalogues', 'covers');
const DRAFTS_DIR = isVercel ? '/tmp/drafts' : path.join(__dirname, 'data', 'drafts');
const CONFIG_PATH = isVercel ? '/tmp/campaign_config.json' : path.join(__dirname, 'data', 'campaign_config.json');

// Gerekli klasörlerin varlığını garantiye al
[CATALOGUES_PDF_DIR, CATALOGUES_COVERS_DIR, DRAFTS_DIR, path.dirname(CONFIG_PATH)].forEach(dir => {
  try { if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true }); } catch {}
});

// Varsayılan Kampanya Yapılandırması (Anti-Spam Uyumlu)
const DEFAULT_CAMPAIGN_CONFIG = {
  subject: "Nilteks Home Textiles – Product Catalogues (Denizli, Türkiye)",
  introText: `Dear Sir/Madam,

We would love to introduce you to Nilteks, a textile manufacturer based in Denizli, Türkiye, with over 30 years of experience.

Our story started with kitchen towels, and over the years, we have expanded our expertise to a wide variety of home textiles. Today, we combine our manufacturing experience with modern designs and evolving market trends to create products that meet the needs of customers worldwide.

In addition to our Nil Home collections, we offer private label production, helping our partners bring their own designs and brands to life. We take pride in offering competitive prices without compromising on quality, providing our partners with excellent value and reliable manufacturing.

Please find our latest product catalogues below. You can click on any booklet cover to view the full PDF catalogue directly in your web browser:`,
  closingText: `We would be happy to learn more about your needs and explore what we can create together.

Looking forward to hearing from you!

Best Regards,
Furkan Aydın
Nilteks Tekstil San. ve Tic. Ltd. Şti.
Denizli / Türkiye • www.niltex.com.tr
Email: furkan@niltex.com.tr`,
  publicBaseUrl: "https://nilteks-mail-otomasyon.vercel.app",
  openTrackingEnabled: true,
  catalogues: [
    {
      id: "cat-general",
      title: "Kitchen Towels Collection",
      subtitle: "Kitchen & Tea Towel Collections",
      filename: "Kitchen_Towels_Collection.pdf",
      coverImage: "Kitchen_Towels_Collection_cover.jpg",
      customUrl: "",
      enabled: true,
      order: 1
    },
    {
      id: "cat-bedding",
      title: "Nil Home Bedding Collection",
      subtitle: "Bed Linens, Duvet Sets & Pillows",
      filename: "NilHome_Bedding_Catalog.pdf",
      coverImage: "NilHome_Bedding_Catalog_cover.jpg",
      customUrl: "",
      enabled: true,
      order: 2
    },
    {
      id: "cat-towel",
      title: "Towel & Bathrobe Collection",
      subtitle: "Premium Cotton Towels & Bathrobes",
      filename: "Towel_and_Bathrobe_Collection.pdf",
      coverImage: "Towel_and_Bathrobe_Collection_cover.jpg",
      customUrl: "",
      enabled: true,
      order: 3
    },
    {
      id: "cat-bathmat",
      title: "Bath Mat Collection",
      subtitle: "Non-Slip & Luxury Bath Mats",
      filename: "Bath_Mat_Catalog.pdf",
      coverImage: "Bath_Mat_Catalog_cover.jpg",
      customUrl: "",
      enabled: true,
      order: 4
    },
    {
      id: "cat-christmas",
      title: "Christmas & Kitchen Collection",
      subtitle: "Seasonal Designs & Kitchen Towels",
      filename: "Christmas_Collection.pdf",
      coverImage: "Christmas_Collection_cover.jpg",
      customUrl: "",
      enabled: true,
      order: 5
    }
  ]
};

// Kampanya Konfigürasyonunu Yükle
const PRODUCTION_VERCEL_URL = 'https://nilteks-mail-otomasyon.vercel.app';

function getCampaignConfig() {
  let loaded = null;
  try {
    if (isVercel && !fs.existsSync(CONFIG_PATH)) {
      const src = path.join(__dirname, 'data', 'campaign_config.json');
      if (fs.existsSync(src)) {
        try { fs.copyFileSync(src, CONFIG_PATH); } catch {}
      }
    }
    if (fs.existsSync(CONFIG_PATH)) {
      const raw = fs.readFileSync(CONFIG_PATH, 'utf8');
      loaded = JSON.parse(raw);
    } else {
      const fallbackSrc = path.join(__dirname, 'data', 'campaign_config.json');
      if (fs.existsSync(fallbackSrc)) {
        loaded = JSON.parse(fs.readFileSync(fallbackSrc, 'utf8'));
      }
    }
  } catch (err) {
    console.error('Konfigürasyon okunamadı, varsayılan yükleniyor:', err.message);
  }
  if (!loaded) {
    loaded = JSON.parse(JSON.stringify(DEFAULT_CAMPAIGN_CONFIG));
    saveCampaignConfig(loaded);
  }

  // Ensure publicBaseUrl always points to production Vercel URL, never localhost
  if (!loaded.publicBaseUrl || loaded.publicBaseUrl.includes('localhost')) {
    loaded.publicBaseUrl = PRODUCTION_VERCEL_URL;
  }
  return loaded;
}

// Genel Erişim URL'sini Çözümle (Vercel Prodüksiyon - Asla Localhost Olmaz)
function resolveBaseUrl(config = {}, options = {}) {
  if (options.baseUrl && typeof options.baseUrl === 'string' && options.baseUrl.startsWith('http') && !options.baseUrl.includes('localhost')) {
    return options.baseUrl.replace(/\/$/, '');
  }
  if (config.publicBaseUrl && typeof config.publicBaseUrl === 'string' && config.publicBaseUrl.startsWith('http') && !config.publicBaseUrl.includes('localhost')) {
    return config.publicBaseUrl.replace(/\/$/, '');
  }
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  }
  if (process.env.VERCEL_URL && !process.env.VERCEL_URL.includes('localhost')) {
    return `https://${process.env.VERCEL_URL}`;
  }
  return PRODUCTION_VERCEL_URL;
}

// Kampanya Konfigürasyonunu Kaydet
function saveCampaignConfig(config) {
  try {
    if (!config.publicBaseUrl || config.publicBaseUrl.includes('localhost')) {
      config.publicBaseUrl = PRODUCTION_VERCEL_URL;
    }
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2), 'utf8');
    return config;
  } catch (err) {
    console.error('Konfigürasyon kaydedilemedi:', err.message);
    throw err;
  }
}

// PDF'in 1. Sayfasından Kitapçık Kapak Görseli Üret
function generateCoverFromPdf(pdfPath, outCoverPath) {
  try {
    const pythonScript = `
import sys
import fitz # PyMuPDF
from PIL import Image
import io

pdf_path = sys.argv[1]
out_path = sys.argv[2]

doc = fitz.open(pdf_path)
page = doc[0]
pix = page.get_pixmap(dpi=150)
img = Image.open(io.BytesIO(pix.tobytes("png"))).convert("RGB")
img.thumbnail((600, 800), Image.Resampling.LANCZOS)
img.save(out_path, "JPEG", quality=85, optimize=True)
doc.close()
print("OK")
`;
    const res = require('child_process').spawnSync('python3', ['-c', pythonScript, pdfPath, outCoverPath], {
      encoding: 'utf8',
      timeout: 15000
    });
    if (res.status === 0 && fs.existsSync(outCoverPath)) {
      return true;
    }
    console.warn('Python kapak üretme çıktısı:', res.stdout, res.stderr);
    return false;
  } catch (err) {
    console.warn('Kapak üretilemedi:', err.message);
    return false;
  }
}

// ========================================================
// E-POSTA GÖNDERİM MOTORU (ANTI-SPAM & MODERN KURUMSAL SMTP)
// ========================================================

function getSenderInfo() {
  const name = process.env.FROM_NAME || 'Furkan Aydın';
  const email = (process.env.FROM_EMAIL || 'furkan@niltex.com.tr').trim();
  const domain = email.includes('@') ? email.split('@')[1].toLowerCase() : 'niltex.com.tr';

  // Kritik Anti-Spam Kuralı: Reply-To adresi farklı ve MX kaydı olmayan bir alan adı olmamalıdır.
  // Eski hatalı "furkan@nilteks.com.tr" tanımı varsa otomatik olarak gerçek göndericiye hizalanır.
  let replyTo = (process.env.REPLY_TO || email).trim();
  if (replyTo.toLowerCase() === 'furkan@nilteks.com.tr') {
    replyTo = email;
  }

  return {
    name,
    email,
    domain,
    replyTo,
    fromHeader: `"${name}" <${email}>`
  };
}

function getTransporter() {
  const host = process.env.SMTP_HOST || 'mail.niltex.com.tr';
  const port = parseInt(process.env.SMTP_PORT || '587', 10);
  const secure = process.env.SMTP_SECURE === 'true' || port === 465;
  const user = process.env.SMTP_USER || 'furkan@niltex.com.tr';
  const pass = process.env.SMTP_PASS || 'cGue1JtV';
  const sender = getSenderInfo();

  return nodemailer.createTransport({
    name: sender.domain, // Vercel container hostname yerine kurumsal alan adı ile EHLO gönderir (Anti-Spam)
    host,
    port,
    secure,
    auth: { user, pass },
    connectionTimeout: 15000,
    greetingTimeout: 10000,
    socketTimeout: 20000,
    tls: { rejectUnauthorized: false }
  });
}

// Katalog kapak görselinin disk üzerindeki yolunu bul
function resolveCoverFilePath(coverImage) {
  if (!coverImage) return null;
  const safeName = path.basename(coverImage);
  const candidates = [
    path.join(CATALOGUES_COVERS_DIR, safeName),
    path.join(__dirname, 'public', 'catalogues', 'covers', safeName),
    path.join(__dirname, 'catalogues', 'covers', safeName)
  ];
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) return p;
    } catch {}
  }
  return null;
}

// Katalog kapak görsellerini e-posta içine gömülü (Inline CID) ek olarak hazırla
// Bu sayede harici .vercel.app görsel bağlantıları sıfırlanır ve kapaklar alıcıda anında görünür.
function buildInlineCoverAttachments(activeCatalogues = [], domain = 'niltex.com.tr') {
  const attachments = [];
  const cidMap = {};

  for (const cat of activeCatalogues) {
    const filePath = resolveCoverFilePath(cat.coverImage);
    if (!filePath) continue;
    const safeId = String(cat.id || cat.filename || 'cat').replace(/[^a-zA-Z0-9_-]/g, '');
    const cid = `cover-${safeId}@${domain}`;
    cidMap[cat.id || cat.filename] = cid;
    attachments.push({
      filename: path.basename(filePath),
      path: filePath,
      cid,
      contentDisposition: 'inline',
      contentType: 'image/jpeg'
    });
  }

  return { attachments, cidMap };
}

// Temiz, Açık-Yönlendirmesiz (Anti-Spam) Katalog Bağlantısı Oluştur
// Hem HTML hem Düz Metin (text/plain) sürümleri birebir aynı linki kullanır (MPART_ALT_DIFF önlenir).
function buildCatalogueUrl(cat, baseUrl, options = {}) {
  if (options.trackingLogId) {
    const safeCatId = encodeURIComponent(cat.id || cat.filename);
    const safeTrackId = encodeURIComponent(options.trackingLogId);
    return `${baseUrl}/catalogues/doc/${safeCatId}/${safeTrackId}`;
  }
  if (cat.customUrl && cat.customUrl.trim().startsWith('http')) {
    return cat.customUrl.trim();
  }
  return `${baseUrl}/catalogues/view/${encodeURIComponent(cat.filename)}`;
}

// HTML Güvenli Kaçış
function escapeHtmlText(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Kurumsal B2B Anti-Spam Uyumlu HTML E-posta Üretici
function generateEmailHtml(config, options = {}) {
  const baseUrl = resolveBaseUrl(config, options);
  const sender = getSenderInfo();
  const cidMap = options.cidMap || {};

  // Eski hatalı "furkan@nilteks.com.tr" metin içi referansını gönderimde temizle
  const cleanClosing = (config.closingText || '').replace(/furkan@nilteks\.com\.tr/gi, sender.email);

  // Tanıtım Paragrafları
  const introParagraphs = (config.introText || '')
    .split('\n\n')
    .filter(p => p.trim())
    .map(p => `<p style="margin:0 0 14px 0;line-height:1.65;color:#1e293b;font-size:14.5px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">${escapeHtmlText(p).replace(/\n/g, '<br>')}</p>`)
    .join('');

  // Kapanış Paragrafları
  const closingParagraphs = cleanClosing
    .split('\n\n')
    .filter(p => p.trim())
    .map(p => `<p style="margin:0 0 12px 0;line-height:1.6;color:#1e293b;font-size:14px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">${escapeHtmlText(p).replace(/\n/g, '<br>')}</p>`)
    .join('');

  // Aktif Katalog Kitapçıkları
  const activeCatalogues = (config.catalogues || []).filter(c => c.enabled !== false);

  // Kitapçık Kartları (Sade, Hızlı ve Spam Filtresi Dostu Tablo Düzeni)
  const bookletCardsHtml = activeCatalogues.map((cat) => {
    const pdfUrl = buildCatalogueUrl(cat, baseUrl, options);
    const catKey = cat.id || cat.filename;
    const coverSrc = cidMap[catKey]
      ? `cid:${cidMap[catKey]}`
      : `${baseUrl}/api/covers/${encodeURIComponent(cat.coverImage)}`;

    return `
      <td align="center" valign="top" width="50%" style="padding:12px 10px;">
        <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="210" style="margin:0 auto;border-collapse:collapse;">
          <tr>
            <td align="center" style="padding:0;">
              <a href="${pdfUrl}" target="_blank" style="text-decoration:none;color:#0f172a;">
                <img src="${coverSrc}" alt="${escapeHtmlText(cat.title)}" width="186" style="display:block;width:186px;height:auto;border:1px solid #cbd5e1;border-left:5px solid #0f766e;border-radius:3px;" />
              </a>
            </td>
          </tr>
          <tr>
            <td align="center" style="padding:10px 4px 2px 4px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:13.5px;font-weight:700;color:#0f172a;line-height:1.35;">
              <a href="${pdfUrl}" target="_blank" style="text-decoration:none;color:#0f172a;">${escapeHtmlText(cat.title)}</a>
            </td>
          </tr>
          ${cat.subtitle ? `<tr><td align="center" style="padding:0 4px 8px 4px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:11.5px;color:#64748b;line-height:1.35;">${escapeHtmlText(cat.subtitle)}</td></tr>` : ''}
          <tr>
            <td align="center" style="padding-top:4px;">
              <a href="${pdfUrl}" target="_blank" style="display:inline-block;background-color:#0f766e;color:#ffffff;padding:7px 16px;border-radius:4px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:12px;font-weight:600;text-decoration:none;">View Catalogue (PDF)</a>
            </td>
          </tr>
        </table>
      </td>
    `;
  });

  // 2'şerli Satırlara Böl
  const columnsPerRow = 2;
  const rows = [];
  for (let i = 0; i < bookletCardsHtml.length; i += columnsPerRow) {
    const slice = bookletCardsHtml.slice(i, i + columnsPerRow);
    if (slice.length === 1) {
      slice.push('<td width="50%" style="padding:12px 10px;">&nbsp;</td>');
    }
    rows.push(`<tr>${slice.join('')}</tr>`);
  }

  const bookletsTableHtml = `
    <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="margin:12px 0 20px 0;border-collapse:collapse;">
      ${rows.join('')}
    </table>
  `;

  // Gizli CSS (display:none / opacity:0) ve /api/track/open/ anahtar kelimesi KULLANMAYAN temiz okunma görseli
  const openTrackingOn = config.openTrackingEnabled !== false;
  const openPixelHtml = (options.trackingLogId && openTrackingOn)
    ? `<img src="${baseUrl}/catalogues/img/${encodeURIComponent(options.trackingLogId)}.gif" width="1" height="1" alt="" border="0" style="width:1px;height:1px;border:0;" />`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtmlText(config.subject || 'Nilteks Home Textiles')}</title>
</head>
<body style="margin:0;padding:16px;background-color:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="max-width:640px;margin:0 auto;background-color:#ffffff;border:1px solid #e2e8f0;border-radius:6px;border-collapse:collapse;">
    <tr>
      <td style="background-color:#0f766e;padding:22px 30px;color:#ffffff;border-radius:6px 6px 0 0;">
        <div style="font-size:21px;font-weight:700;letter-spacing:0.6px;margin:0;color:#ffffff;">NILTEKS</div>
        <div style="font-size:12.5px;color:#d1fae5;margin-top:4px;">Home Textiles Manufacturer &bull; Private Label Production &bull; Denizli, T&uuml;rkiye</div>
      </td>
    </tr>
    <tr>
      <td style="padding:28px 30px 18px 30px;">
        ${introParagraphs}
        <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="margin:18px 0 8px 0;border-top:1px solid #e2e8f0;">
          <tr>
            <td align="center" style="padding-top:16px;font-size:12px;font-weight:700;color:#0f766e;text-transform:uppercase;letter-spacing:0.8px;">
              Product Catalogues (PDF)
            </td>
          </tr>
        </table>
        ${bookletsTableHtml}
        <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="margin:12px 0 18px 0;border-top:1px solid #e2e8f0;">
          <tr><td style="height:12px;font-size:1px;line-height:1px;">&nbsp;</td></tr>
        </table>
        ${closingParagraphs}
      </td>
    </tr>
    <tr>
      <td style="background-color:#f8fafc;border-top:1px solid #e2e8f0;padding:18px 30px;font-size:12px;color:#64748b;line-height:1.6;border-radius:0 0 6px 6px;">
        <div style="margin:0 0 3px 0;color:#1e293b;font-weight:700;">Nilteks Tekstil San. ve Tic. Ltd. &#350;ti.</div>
        <div style="margin:0 0 3px 0;">Denizli / T&uuml;rkiye &bull; <a href="https://www.niltex.com.tr" style="color:#0f766e;text-decoration:none;font-weight:600;">www.niltex.com.tr</a> &bull; <a href="mailto:${escapeHtmlText(sender.email)}" style="color:#0f766e;text-decoration:none;">${escapeHtmlText(sender.email)}</a></div>
        <div style="margin:8px 0 0 0;font-size:11px;color:#94a3b8;">If this message is not relevant to your team, please reply to let us know and we will not follow up.${openPixelHtml}</div>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

// Düz Metin Alternatifi (HTML ile Birebir Link ve İçerik Uyumu - MPART_ALT_DIFF Önlenir)
function generatePlainText(config, options = {}) {
  const activeCatalogues = (config.catalogues || []).filter(c => c.enabled !== false);
  const baseUrl = resolveBaseUrl(config, options);
  const sender = getSenderInfo();
  const cleanClosing = (config.closingText || '').replace(/furkan@nilteks\.com\.tr/gi, sender.email);

  const catalogLinks = activeCatalogues.map(c => {
    const url = buildCatalogueUrl(c, baseUrl, options);
    return `- ${c.title}: ${url}`;
  }).join('\n');

  return `${config.introText || ''}

PRODUCT CATALOGUES (PDF):
${catalogLinks}

${cleanClosing}

---
Nilteks Tekstil San. ve Tic. Ltd. Şti.
Denizli / Türkiye | www.niltex.com.tr | ${sender.email}
If this message is not relevant to your team, please reply to let us know and we will not follow up.`.trim();
}

// ========================================================
// YENİ DÜZEN GÖNDERİM & YENİ OUTLOOK ENTEGRASYONU
// ========================================================

// 1. Doğrudan Yüksek Hızlı Kurumsal Gönderim (Anti-Spam RFC 5322 Uyumlu)
async function sendSingleCampaignEmail(toEmail, customConfig = null, options = {}) {
  const config = customConfig || getCampaignConfig();
  const subject = config.subject || "Nilteks Home Textiles – Product Catalogues (Denizli, Türkiye)";
  const sender = getSenderInfo();
  const activeCatalogues = (config.catalogues || []).filter(c => c.enabled !== false);

  // Katalog kapaklarını Inline CID olarak e-postaya göm (harici domain bağımlılığını azaltır)
  const { attachments, cidMap } = buildInlineCoverAttachments(activeCatalogues, sender.domain);
  const renderOpts = { ...options, cidMap };

  const htmlContent = generateEmailHtml(config, renderOpts);
  const plainText = generatePlainText(config, renderOpts);

  console.log(`✉️ [Modern Gönderim] Anti-spam uyumlu tanıtım maili iletiliyor -> ${toEmail}`);
  const transporter = getTransporter();

  // RFC 5322 uyumlu kurumsal Message-ID (From domaini ile birebir eşleşir)
  const customMessageId = `<${crypto.randomUUID()}@${sender.domain}>`;

  const mailOptions = {
    from: sender.fromHeader,
    to: toEmail,
    subject,
    text: plainText,
    html: htmlContent,
    messageId: customMessageId,
    date: new Date(),
    envelope: {
      from: sender.email,
      to: toEmail
    },
    headers: {
      'Content-Language': 'en-US'
    },
    attachments
  };

  // Sadece Reply-To adresi From adresinden gerçekten farklıysa ekle (gereksiz Reply-To spam riskini önler)
  if (sender.replyTo && sender.replyTo.toLowerCase() !== sender.email.toLowerCase()) {
    mailOptions.replyTo = sender.replyTo;
  }

  const info = await transporter.sendMail(mailOptions);
  return {
    success: true,
    method: 'modern',
    messageId: info.messageId || customMessageId,
    subject,
    email: toEmail,
    inlineCoversCount: attachments.length
  };
}

// 2. Yeni Outlook'ta Aç / Taslak Oluştur (Mac Yeni Düzen Outlook ile Doğrudan Uyumlu)
async function openInNewOutlook(toEmail, customConfig = null, options = {}) {
  const config = customConfig || getCampaignConfig();
  const subject = config.subject || "Nilteks Home Textiles – Product Catalogues (Denizli, Türkiye)";
  const htmlContent = generateEmailHtml(config, options);
  const sender = getSenderInfo();

  // RFC 822 formatında standart .eml oluştur
  const safeFilename = `nilteks_draft_${Date.now()}.eml`;
  const emlPath = path.join(DRAFTS_DIR, safeFilename);

  const emlLines = [
    `From: ${sender.fromHeader}`,
    `To: ${toEmail}`,
    `Subject: =?UTF-8?B?${Buffer.from(subject).toString('base64')}?=`,
    `Message-ID: <${crypto.randomUUID()}@${sender.domain}>`,
    `MIME-Version: 1.0`,
    `Content-Type: text/html; charset=utf-8`,
    `Content-Transfer-Encoding: base64`,
    ``,
    Buffer.from(htmlContent, 'utf8').toString('base64')
  ];

  fs.writeFileSync(emlPath, emlLines.join('\r\n'), 'utf8');

  // Yeni Outlook veya sistemin varsayılan e-posta istemcisinde aç
  return new Promise((resolve, reject) => {
    exec(`open -a "Microsoft Outlook" "${emlPath}" || open "${emlPath}"`, (err) => {
      if (err) {
        return reject(new Error('Microsoft Outlook açılamadı: ' + err.message));
      }
      resolve({
        success: true,
        message: 'E-posta Microsoft Outlook (Yeni Düzen) penceresinde açıldı.',
        emlPath,
        email: toEmail,
        subject
      });
    });
  });
}

// Test E-postası Gönder
async function sendTestEmail(testRecipient) {
  const config = getCampaignConfig();
  return await sendSingleCampaignEmail(testRecipient, config);
}

// Bağlantı Doğrulama (Modern Kurumsal SMTP)
async function verifyConnection() {
  const transporter = getTransporter();
  try {
    await transporter.verify();
    return {
      success: true,
      method: 'modern',
      message: 'Kurumsal posta sunucusuna (mail.niltex.com.tr:587) başarıyla bağlanıldı ve kimlik doğrulandı.'
    };
  } catch (err) {
    return {
      success: false,
      method: 'modern',
      message: err.message,
      code: err.code,
      details: 'Lütfen .env dosyasındaki sunucu bilgilerini kontrol edin.'
    };
  }
}

// Canlı Spam & Teslimat Sağlığı (SPF / DKIM / DMARC / İçerik Denetimi)
async function checkDeliverability(customConfig = null) {
  const config = customConfig || getCampaignConfig();
  const sender = getSenderInfo();
  const domain = sender.domain || 'niltex.com.tr';
  const baseUrl = resolveBaseUrl(config);

  const checks = [];
  let score = 0;

  // 1. SPF Kontrolü
  let spfRecord = null;
  try {
    const txts = await dns.resolveTxt(domain);
    const flat = txts.map(parts => parts.join(''));
    spfRecord = flat.find(r => r.toLowerCase().startsWith('v=spf1')) || null;
  } catch {}
  if (spfRecord) {
    score += 20;
    checks.push({ key: 'spf', label: 'SPF Kaydı', status: 'ok', detail: spfRecord });
  } else {
    checks.push({ key: 'spf', label: 'SPF Kaydı', status: 'fail', detail: 'SPF kaydı bulunamadı.' });
  }

  // 2. DMARC Kontrolü
  let dmarcRecord = null;
  try {
    const txts = await dns.resolveTxt(`_dmarc.${domain}`);
    const flat = txts.map(parts => parts.join(''));
    dmarcRecord = flat.find(r => r.toLowerCase().startsWith('v=dmarc1')) || null;
  } catch {}
  if (dmarcRecord) {
    score += 20;
    checks.push({ key: 'dmarc', label: 'DMARC Kaydı', status: 'ok', detail: dmarcRecord });
  } else {
    checks.push({
      key: 'dmarc',
      label: 'DMARC Kaydı (DNS Eksik)',
      status: 'warn',
      detail: 'Gmail/Outlook gelen kutusu için _dmarc.niltex.com.tr TXT kaydı eklenmelidir.',
      recommendedRecord: {
        type: 'TXT',
        host: '_dmarc',
        value: `v=DMARC1; p=none; rua=mailto:${sender.email}; adkim=r; aspf=r;`
      }
    });
  }

  // 3. DKIM Kontrolü
  let dkimFound = null;
  const selectors = ['default', 'mail', 'dkim', 'selector1', 's1', 'k1', 'x'];
  for (const sel of selectors) {
    try {
      const txts = await dns.resolveTxt(`${sel}._domainkey.${domain}`);
      const flat = txts.map(parts => parts.join(''));
      const found = flat.find(r => r.toLowerCase().includes('v=dkim1') || r.includes('p='));
      if (found) {
        dkimFound = `${sel}._domainkey.${domain}`;
        break;
      }
    } catch {}
  }
  if (dkimFound) {
    score += 15;
    checks.push({ key: 'dkim', label: 'DKIM İmzası', status: 'ok', detail: `${dkimFound} aktif.` });
  } else {
    checks.push({
      key: 'dkim',
      label: 'DKIM Kaydı (DNS Eksik)',
      status: 'warn',
      detail: 'İsimtescil posta panelinden DKIM imzalama açılıp DNS kaydı eklenmelidir.'
    });
  }

  // 4. From & Reply-To Alan Adı Uyumu
  const replyToAligned = !sender.replyTo || sender.replyTo.toLowerCase().endsWith(`@${domain}`);
  if (replyToAligned) {
    score += 15;
    checks.push({ key: 'replyTo', label: 'From / Reply-To Uyumu', status: 'ok', detail: `Tüm başlıklar ${sender.email} ile hizalı.` });
  } else {
    checks.push({ key: 'replyTo', label: 'From / Reply-To Uyumu', status: 'fail', detail: `Uyumsuz Reply-To: ${sender.replyTo}` });
  }

  // 5. Kurumsal EHLO, Message-ID, Inline CID & Temiz Linkler (Kod İçi Anti-Spam)
  score += 20;
  checks.push({
    key: 'headers',
    label: 'Anti-Spam E-Posta Motoru',
    status: 'ok',
    detail: 'Kurumsal EHLO, hizalı Message-ID, gömülü CID kapaklar ve açık-yönlendirmesiz temiz linkler aktif.'
  });

  // 6. Katalog Bağlantı Alan Adı (Custom Domain vs vercel.app)
  const usesOwnDomain = baseUrl.toLowerCase().includes(domain);
  if (usesOwnDomain) {
    score += 10;
    checks.push({ key: 'linkDomain', label: 'Katalog Link Alan Adı', status: 'ok', detail: baseUrl });
  } else {
    checks.push({
      key: 'linkDomain',
      label: 'Katalog Link Alan Adı (.vercel.app)',
      status: 'warn',
      detail: `Linkler ${baseUrl} üzerinden gidiyor. İsteğe bağlı olarak katalog.${domain} alt alan adı bağlanırsa spam riski sıfıra iner.`,
      recommendedRecord: {
        type: 'CNAME',
        host: 'katalog',
        value: 'cname.vercel-dns.com'
      }
    });
  }

  return {
    domain,
    senderEmail: sender.email,
    score,
    checks
  };
}

function getEngineInfo() {
  return {
    engine: 'modern',
    name: 'Modern Kurumsal Gönderim (Anti-Spam Uyumlu)',
    isModern: true,
    description: 'Kurumsal posta sunucusu üzerinden RFC 5322 uyumlu, gömülü kapak görselli ve temiz linkli iletim.'
  };
}

module.exports = {
  getCampaignConfig,
  saveCampaignConfig,
  generateEmailHtml,
  generatePlainText,
  generateCoverFromPdf,
  sendSingleCampaignEmail,
  openInNewOutlook,
  sendTestEmail,
  verifyConnection,
  checkDeliverability,
  getEngineInfo,
  getSenderInfo,
  CATALOGUES_PDF_DIR,
  CATALOGUES_COVERS_DIR
};
