/**
 * Liban Gmail sender (Google Apps Script).
 *
 * Liban calls this web app over HTTPS when HR approves a leave. The script sends the email
 * from the Gmail account that owns it. The free Render plan blocks SMTP, which is why
 * Liban does not talk to Gmail directly.
 *
 * Setup (about 3 minutes, see README section "Gmail notices"):
 *  1. Open https://script.google.com while signed in to the office Gmail account, choose New project.
 *  2. Replace the code with this file. Change SECRET below to a long random text.
 *  3. Deploy > New deployment > type Web app. Execute as: Me. Who has access: Anyone. Deploy.
 *  4. Allow the Gmail permission when Google asks.
 *  5. Copy the Web app URL. In Render, set GMAIL_SCRIPT_URL to that URL and
 *     GMAIL_SCRIPT_SECRET to the same SECRET.
 */
const SECRET = 'change-this-to-a-long-random-text';

function doPost(e) {
  try {
    const data = JSON.parse(e.postData.contents);
    if (data.secret !== SECRET) return answer({ ok: false, error: 'Wrong secret.' });
    if (!data.to || !data.subject) return answer({ ok: false, error: 'Recipient and subject are required.' });
    GmailApp.sendEmail(data.to, data.subject, data.text || '', {
      htmlBody: data.html || undefined,
      name: 'Liban HR',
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
