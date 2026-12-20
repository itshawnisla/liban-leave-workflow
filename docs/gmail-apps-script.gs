/**
 * Liban Gmail sender (Google Apps Script).
 *
 * Liban calls this web app over HTTPS when the head or HR approves a leave, and the script sends the
 * email from the Gmail account that owns it. The free Render plan blocks SMTP, which is
 * why Liban does not talk to Gmail directly.
 *
 * Setup (see README section "Gmail notices"):
 *  1. Open https://script.google.com with the sending Gmail account, New project, paste this file.
 *  2. Choose "setup" in the function list and press Run. Allow the Gmail permission.
 *     The Execution log prints GMAIL_SCRIPT_SECRET=...; the script made that secret itself.
 *  3. Deploy > New deployment > Web app. Execute as: Me. Who has access: Anyone. Deploy.
 *  4. Put the web app URL in GMAIL_SCRIPT_URL and the printed secret in GMAIL_SCRIPT_SECRET
 *     (.env on your computer, Environment on Render).
 */

/** The shared secret is made here once and kept in the script properties. */
function getSecret() {
  const props = PropertiesService.getScriptProperties();
  let secret = props.getProperty('SECRET');
  if (!secret) {
    secret = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
    props.setProperty('SECRET', secret);
  }
  return secret;
}

/** Run once from the editor: asks for the Gmail permission and prints the secret. */
function setup() {
  GmailApp.getAliases();
  Logger.log('GMAIL_SCRIPT_SECRET=' + getSecret());
}

function doPost(e) {
  try {
    const data = JSON.parse(e.postData.contents);
    if (data.secret !== getSecret()) return answer({ ok: false, error: 'Wrong secret.' });
    if (!data.to || !data.subject) return answer({ ok: false, error: 'Recipient and subject are required.' });
    GmailApp.sendEmail(data.to, data.subject, data.text || '', {
      htmlBody: data.html || undefined,
      name: 'Liban Corporation', // the sender name people see in Gmail
    });
    return answer({ ok: true });
  } catch (error) {
    return answer({ ok: false, error: String(error && error.message ? error.message : error) });
  }
}

/** Opening the URL in a browser shows that the script is deployed. */
function doGet() {
  return answer({ ok: true, service: 'Liban Gmail sender' });
}

function answer(body) {
  return ContentService.createTextOutput(JSON.stringify(body)).setMimeType(ContentService.MimeType.JSON);
}
