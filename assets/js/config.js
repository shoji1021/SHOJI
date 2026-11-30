/*
 * サイト設定
 * ここを書き換えるだけで、フォームの送信先などを変更できます。
 */
window.SHOJI_CONFIG = {
  // お仕事依頼フォームの送信先。
  // Google Apps Script を「ウェブアプリ」としてデプロイしたときの URL（https://script.google.com/macros/s/…/exec）を貼り付けます。
  // 空のあいだは、依頼フォームは「準備中」と表示されて送信できません。手順は README.md を参照。
  contactEndpoint: 'https://script.google.com/macros/s/AKfycbwrjjUPS9x8paU2--fZZId2VvK1psH_Cp_xFRRmK6kPi7IFIPIdBW-R4cNU5Fgt-g6zbg/exec',

  // 「今日の一言」を返す Google Apps Script の URL
  wordEndpoint: 'https://script.google.com/macros/s/AKfycbwLgkz0OQvW5yMJ2loqVfHsxwBLAAD6_pH_HGROmXOLY_WcCo2Tt7rCmDu-0tNj7P0YOA/exec',

  // STATS / WORKS / HOME で使う GitHub のユーザー名
  githubUser: 'shoji1021',

  // 公開 URL（末尾のスラッシュなし）
  siteUrl: 'https://shoji.pages.dev',

  // フォームが使えないときに案内する連絡先
  fallbackContact: { label: 'X (@i_amshoji_1021)', href: 'https://x.com/i_amshoji_1021' },

  links: {
    github: 'https://github.com/shoji1021',
    x: 'https://x.com/i_amshoji_1021',
    instagram: 'https://www.instagram.com/it_gakusei',
    follow: 'https://profile-d09e3.web.app'
  }
};
