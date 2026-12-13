/* T58 email relay. Runs in YOUR Google account and only ever emails YOU.
   1. script.google.com -> New project -> paste this file.
   2. Change TOKEN and TO below.
   3. Deploy -> New deployment -> Web app. Execute as: Me. Who has access: Anyone.
   4. Copy the /exec URL into T58 -> Alerts -> Email, with the same token. Tap "Send test".
   Gmail limits this to about 100 emails a day. Keep the URL and token private. */
const TOKEN = 'change-this-to-a-long-random-phrase';
const TO = 'you@example.com';

function doPost(e) {
  const reply = (o) => ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
  try {
    const m = JSON.parse(e.postData.contents);
    if (m.token !== TOKEN || TOKEN.indexOf('change-this') === 0) return reply({ ok: false, error: 'Wrong or unchanged token' });
    MailApp.sendEmail(TO, String(m.subject).slice(0, 150), String(m.body).slice(0, 2000));
    return reply({ ok: true });
  } catch (err) {
    return reply({ ok: false, error: 'Send failed' });
  }
}
