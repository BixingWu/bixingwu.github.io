/* 贺卡的内容：默认是两句括号旁白。从以前的分享链接打开时，显示链接里的称呼、祝福和署名。 */
(() => {
  const $ = id => document.getElementById(id), letter = $('letter'), ink = letter.querySelector('.ink');
  const title = '圣诞快乐';
  const sample = '（说了很多祝你圣诞快乐的话）\n（你听了之后开心了很多）';
  let timer;

  /* 链接 #x= 后面是 base64url 编码的 JSON：[称呼, 署名, 祝福]，更早的是 [称呼, 署名, 封面文字, 长信]。空的祝福就是默认那两句。 */
  function unpack(code) {
    if (!code || code.length > 1800 || !/^[a-zA-Z0-9_-]+$/.test(code)) return null;
    try {
      const bin = atob(code.replaceAll('-', '+').replaceAll('_', '/'));
      const bytes = Uint8Array.from(bin, ch => ch.charCodeAt(0));
      const card = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
      if (!Array.isArray(card)) return null;
      const legacy = card.length === 4, limits = legacy ? [16, 16, 18, 240] : [12, 12, 36];
      if (card.length !== limits.length) return null;
      if (legacy && (card[3] === 1 || card[3] === 2)) card[3] = sample;
      if (!legacy && card[2] === '') card[2] = sample;
      if (card.some((v, i) => typeof v !== 'string' || v.length > limits[i] ||
        (i < card.length - 1 && /[\r\n]/.test(v)))) return null;
      if (!card[card.length - 1].trim()) return null;
      return legacy ? [card[0], card[1], card[3], card[2]] : card;
    } catch { return null; }
  }

  function render([name, sender, text, wish]) {
    // 标签页标题。链接里有名字就带上；更早的链接自己写了标题的，照用。
    document.title = wish ? (name ? name + '，' : '') + wish : 'Merry Christmas' + (name ? ', ' + name : '');
    $('salutation').textContent = name || title;
    $('message').textContent = text;
    // 默认祝福是两句旁白，小兔会照着演；以前写的祝福就安安静静地念。
    $('message').toggleAttribute('data-play', text === sample);
    $('signature').textContent = sender ? '— ' + sender : '';
    $('signature').hidden = !sender;
  }

  function notify(text) {
    const toast = $('toast');
    toast.textContent = text;
    toast.hidden = false;
    clearTimeout(timer);
    timer = setTimeout(() => { toast.hidden = true; }, 2600);
  }

  function show() {
    if (letter.open) return;
    $('toast').hidden = true;
    Night.quiet(true);
    letter.showModal();
    ink.scrollTop = 0;
  }
  function hide() {
    if (letter.open) letter.close();
    Night.quiet(false);
  }
  $('deliver').onclick = show;
  letter.querySelector('.close').onclick = hide;
  letter.addEventListener('cancel', e => { e.preventDefault(); hide(); });

  function readURL() {
    hide();
    const linked = location.hash.startsWith('#x='), card = linked ? unpack(location.hash.slice(3)) : null;
    if (linked && !card) notify('链接似乎不完整，已打开默认贺卡');
    render(card || ['', '', sample]);
  }
  window.addEventListener('hashchange', readURL);
  readURL();
})();
