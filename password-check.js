// Rejects short, very common and repeated-character passwords before an account is created or a password is changed.
// This runs in the browser, so it is a first line of defence only; it does not replace server-side rules.
(function () {
  const COMMON = new Set([
    'password', 'password1', 'password123', 'password!', 'passw0rd', 'p@ssword', 'letmein', 'letmein1',
    '12345678', '123456789', '1234567890', '12341234', '11111111', '00000000', '87654321',
    'qwerty123', 'qwertyuiop', 'qwerty12', 'asdfghjk', 'iloveyou', 'admin123', 'welcome1',
    'football', 'monkey123', 'dragon123', 'sunshine1', 'princess1', 'abc12345', 'tagline123', 'campus123'
  ]);

  function check(pw) {
    const p = String(pw || '');
    if (p.length < 8) return 'Use at least 8 characters.';
    if (COMMON.has(p.toLowerCase())) return 'That password is too common. Choose a less guessable one.';
    if (/^(.)\1+$/.test(p)) return 'Use a mix of letters and numbers, not one character repeated.';
    return '';
  }

  window.TaglinePassword = { check };
})();
