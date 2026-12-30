/* Contact address: assembled only when the visitor asks, so it is not in the page source (spam harvesters). */
document.addEventListener('click', function (e) {
  var b = e.target.closest ? e.target.closest('.contact-reveal') : null;
  if (!b) return;
  var addr = ['toom', 'ang1'].join('') + String.fromCharCode(64) + ['nav', 'er'].join('') + '.' + 'com';
  var a = document.createElement('a');
  a.href = 'mail' + 'to:' + addr;
  a.textContent = addr;
  a.style.color = 'inherit';
  b.replaceWith(a);
  a.focus();
});
