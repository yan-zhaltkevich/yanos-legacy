// YanOS app icons in the Windows 11 "Fluent colour" spirit: free-standing objects with soft gradients and a light
// top edge, no tile behind them. 48x48 grid. Original drawings for YanOS — no emoji, the same on every platform.
// Each icon is its own entry, so adding one later is one line. "@" in an id is replaced per instance (unique gradients).
(function () {
  // gradients in the 48×48 grid itself (userSpaceOnUse): straight strokes have an empty bounding box and would vanish
  const lg = (id, a, b, x1 = 0, y1 = 0, x2 = 0, y2 = 1) =>
    `<linearGradient id="@${id}" gradientUnits="userSpaceOnUse" x1="${x1 * 48}" y1="${y1 * 48}" x2="${x2 * 48}" y2="${y2 * 48}"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`;
  const G = {
    todo: lg("a", "#e9f1fb", "#c3d6ee") + lg("b", "#4c9df0", "#2a6fd1") + lg("c", "#5fdc84", "#1f9d4c"),
    notes: lg("a", "#ffe28a", "#f6b73c") + lg("b", "#fff8e2", "#ffeab0") + lg("c", "#9aa5b1", "#5f6b78"),
    calendar: lg("a", "#ffffff", "#e3e9f1") + lg("b", "#ff7b72", "#e2443d"),
    links: lg("a", "#b4a6ff", "#6a52f2") + lg("b", "#8fd0ff", "#3b8ee6"),
    chat: lg("a", "#6fc1ff", "#2f7fe0") + lg("b", "#6ff0d5", "#18b39b"),
    drive: lg("a", "#f6c04f", "#e39b1f") + lg("b", "#ffe08a", "#f7bd3f"),
    music: lg("a", "#ff8fd8", "#b84ce0", 0, 0, 1, 1),
    jobs: lg("a", "#8fd0ff", "#2f7cf6", 0, 0, 1, 1) + lg("b", "#ffb86b", "#ff6a13"),
    studio: lg("a", "#ffb86b", "#ff6a13", 0, 0, 1, 1) + lg("b", "#8fd0ff", "#2f7cf6", 0, 0, 1, 1),
    ai: lg("a", "#7ff0d8", "#2b8cf0", 0, 0, 1, 1) + lg("b", "#c9a6ff", "#7a5cff"),
    calories: lg("a", "#9ae86a", "#3fae3f") + lg("b", "#6fcf4f", "#2c8a2c"),
    site: lg("a", "#7cc4ff", "#2f6fe0", 0, 0, 1, 1) + lg("b", "#bfe6ff", "#7fc0ff"),
    store: lg("a", "#69b6ff", "#2f6fe0") + lg("b", "#ffd36b", "#f39c1f"),
    home: lg("a", "#ff9466", "#e8553a") + lg("b", "#79c0ff", "#3478e0"),
    menu: "",
    settings: lg("a", "#b9c3cf", "#6b7785", 0, 0, 1, 1),
    support: lg("a", "#ffb36b", "#f0702f", 0, 0, 1, 1),
    browser: lg("a", "#ffffff", "#e3e9f1") + lg("b", "#6fb4ff", "#2f74e0"),
    admin: lg("a", "#8fb2ff", "#4462e0") + lg("b", "#d8e3ff", "#a9bdf7"),
    about: lg("a", "#79c0ff", "#2f6fe0", 0, 0, 1, 1),
    lock: lg("a", "#c3ccd6", "#7d8996"),
    finance: lg("a", "#5fd38d", "#1f9d55") + lg("b", "#3fbf74", "#167a40") + lg("c", "#ffe08a", "#f2b13b"),
    sport: lg("a", "#79b8ff", "#2f6fe0") + lg("b", "#b4bec9", "#6b7785"),
    assistant: lg("a", "#9d8cff", "#5b6ee8", 0, 0, 1, 1) + lg("b", "#ffffff", "#e6e9ff"),
    mail: lg("a", "#7cc4ff", "#2f6fe0") + lg("b", "#ffffff", "#d9e6f7"),
    books: lg("a", "#ffb36b", "#f0702f") + lg("b", "#fffaf0", "#f1e2c4"),
    help: lg("a", "#6fe0c0", "#16a37f", 0, 0, 1, 1),
    video: lg("a", "#ff8a7a", "#e5484d") + lg("b", "#ffd36b", "#f39c1f"),
    business: lg("a", "#7cb6ff", "#2f63d6") + lg("b", "#dbe8ff", "#a9c4f2") + lg("c", "#ffd36b", "#f39c1f"),
    biz_time: lg("a", "#ffffff", "#dfe6ef") + lg("b", "#5fd38d", "#1f9d55") + lg("c", "#9aa5b1", "#5f6b78"),
    gamecenter: lg("a", "#8f7bff", "#5b3fd6") + lg("b", "#ffd36b", "#f39c1f"),
    spider: lg("a", "#ffffff", "#e3e9f1") + lg("b", "#3d4a63", "#1d2433") + lg("c", "#ff7b72", "#d63a33"),
    realms: lg("a", "#9be27a", "#3f9a4c") + lg("b", "#e7dfcf", "#b9b2a5") + lg("c", "#ff6b6b", "#e5484d"),
    shadow: lg("a", "#ff8a5c", "#c2523c") + lg("b", "#2b1d3a", "#0b0b10"),
    "p.myob": lg("a", "#9fdcff", "#4fa8e8") + lg("b", "#3d8fd6", "#1f5fa8") + lg("c", "#2a5f9e", "#163b6b") + lg("d", "#ffe27a", "#f2b632") + lg("e", "#f0b532", "#c98a12"),
    "p.myob-admin": lg("a", "#ffffff", "#e3e9f1") + lg("b", "#4c9df0", "#2a6fd1") + lg("c", "#ffb547", "#e8821c") + lg("d", "#3a4658", "#222a36"),
    blockpost: lg("a", "#e9d3a0", "#b58a4e") + lg("b", "#5b7fb5", "#2f4a78") + lg("c", "#d9534f", "#a8322e"),
    jani: lg("a", "#ffe9a8", "#ffb36b") + lg("b", "#7fdc8a", "#2f9b52") + lg("c", "#f6cba3", "#e3a77c"),
    match3: lg("a", "#ff8a9a", "#d6233f", 0, 0, 1, 1) + lg("b", "#8fd0ff", "#2f74e0", 0, 0, 1, 1) + lg("c", "#7ff0a8", "#18a35a", 0, 0, 1, 1),
    work: lg("a", "#c9925a", "#8a5a2b") + lg("b", "#ffd78a", "#f2b13b"),
    gallery: lg("a", "#7cc4ff", "#3b7fe6") + lg("b", "#8fe39a", "#2fae5a") + lg("c", "#ffe08a", "#f5b33b"),
    storage: lg("a", "#8fb2ff", "#4462e0") + lg("b", "#ffd36b", "#f39c1f"),
  };
  const S = {
    todo: '<rect x="8" y="7" width="32" height="37" rx="5" fill="url(#@a)"/><rect x="16" y="3.5" width="16" height="8" rx="3" fill="url(#@b)"/>'
      + '<path d="M15 21h18M15 28h12" stroke="#8aa3c2" stroke-width="3" stroke-linecap="round"/>'
      + '<circle cx="34" cy="35" r="9" fill="url(#@c)"/><path d="M30 35.2l2.8 2.8 5-5.6" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>',
    notes: '<rect x="9" y="8" width="30" height="36" rx="5" fill="url(#@a)"/><rect x="12" y="13" width="24" height="28" rx="3" fill="url(#@b)"/>'
      + '<path d="M16 21h16M16 27h16M16 33h10" stroke="#e6b44a" stroke-width="2.4" stroke-linecap="round"/>'
      + '<g fill="url(#@c)"><rect x="15" y="4" width="3.4" height="9" rx="1.7"/><rect x="22.3" y="4" width="3.4" height="9" rx="1.7"/><rect x="29.6" y="4" width="3.4" height="9" rx="1.7"/></g>',
    calendar: '<rect x="6" y="8" width="36" height="35" rx="7" fill="url(#@a)"/><path d="M6 15a7 7 0 0 1 7-7h22a7 7 0 0 1 7 7v4H6z" fill="url(#@b)"/>'
      + '<g fill="#9aa8b8"><circle cx="15" cy="27" r="2.3"/><circle cx="24" cy="27" r="2.3"/><circle cx="33" cy="27" r="2.3"/><circle cx="15" cy="35" r="2.3"/><circle cx="24" cy="35" r="2.3"/></g>'
      + '<circle cx="33" cy="35" r="2.6" fill="#e2443d"/>',
    links: '<path d="M21 27a8 8 0 0 0 11.3 0l6-6A8 8 0 0 0 27 9.7l-2.4 2.4" fill="none" stroke="url(#@a)" stroke-width="5.5" stroke-linecap="round"/>'
      + '<path d="M27 21a8 8 0 0 0-11.3 0l-6 6A8 8 0 0 0 21 38.3l2.4-2.4" fill="none" stroke="url(#@b)" stroke-width="5.5" stroke-linecap="round"/>',
    chat: '<path d="M10 7h22a6 6 0 0 1 6 6v11a6 6 0 0 1-6 6H19l-8 6v-6h-1a6 6 0 0 1-6-6V13a6 6 0 0 1 6-6z" fill="url(#@a)"/>'
      + '<path d="M40 19h-1v7a8 8 0 0 1-8 8H21v1a5 5 0 0 0 5 5h7l6 5v-5h1a5 5 0 0 0 5-5V24a5 5 0 0 0-5-5z" fill="url(#@b)"/>'
      + '<path d="M12 16h18M12 22h12" stroke="#fff" stroke-opacity=".85" stroke-width="2.6" stroke-linecap="round"/>',
    drive: '<path d="M4 12a5 5 0 0 1 5-5h9.5l4.5 4.5h16a5 5 0 0 1 5 5V36a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z" fill="url(#@a)"/>'
      + '<path d="M4 19a4 4 0 0 1 4-4h32a4 4 0 0 1 4 4v17a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z" fill="url(#@b)"/>'
      + '<path d="M8 18.5h32" stroke="#fff" stroke-opacity=".55" stroke-width="1.5" stroke-linecap="round"/>',
    music: '<path d="M17 12.6 39.5 6.5v6.2L17 18.8z" fill="url(#@a)"/><rect x="14.6" y="12" width="4.8" height="25" rx="2.2" fill="url(#@a)"/>'
      + '<rect x="35" y="7" width="4.8" height="24" rx="2.2" fill="url(#@a)"/>'
      + '<ellipse cx="12" cy="36.6" rx="7" ry="5.4" transform="rotate(-18 12 36.6)" fill="url(#@a)"/><ellipse cx="32.4" cy="31.6" rx="7" ry="5.4" transform="rotate(-18 32.4 31.6)" fill="url(#@a)"/>'
      + '<path d="M18 14.2 38.5 8.6" stroke="#fff" stroke-opacity=".35" stroke-width="1.4" stroke-linecap="round"/>',
    ai: '<path d="M21 6l3.6 10.4L35 20l-10.4 3.6L21 34l-3.6-10.4L7 20l10.4-3.6z" fill="url(#@a)"/>'
      + '<path d="M36 28l1.9 5.1L43 35l-5.1 1.9L36 42l-1.9-5.1L29 35l5.1-1.9z" fill="url(#@b)"/><circle cx="38" cy="10" r="3" fill="url(#@b)"/>',
    calories: '<path d="M24 15c-3-3-12-3.5-14 5.5-2 9 4 21 10 21 2 0 3-1 4-1s2 1 4 1c6 0 12-12 10-21-2-9-11-8.5-14-5.5z" fill="url(#@a)"/>'
      + '<path d="M24 15c0-4 2-8 6-10" fill="none" stroke="#8a5a2b" stroke-width="2.4" stroke-linecap="round"/>'
      + '<path d="M26 10c3-4 8-4 10-2-2 4-7 5-10 2z" fill="url(#@b)"/><path d="M15 22c1-3 3-4 5-4" stroke="#fff" stroke-opacity=".6" stroke-width="2.4" stroke-linecap="round" fill="none"/>',
    site: '<circle cx="24" cy="24" r="18" fill="url(#@a)"/><path d="M6 24h36M24 6c5 5 7.5 11 7.5 18S29 37 24 42c-5-5-7.5-11-7.5-18S19 11 24 6z" fill="none" stroke="url(#@b)" stroke-width="2.4"/>'
      + '<path d="M10 14h28M10 34h28" stroke="url(#@b)" stroke-width="1.8" stroke-opacity=".8"/>',
    store: '<path d="M9 16h30l-2.4 24a4 4 0 0 1-4 3.6H15.4a4 4 0 0 1-4-3.6z" fill="url(#@a)"/>'
      + '<path d="M17 20v-6a7 7 0 0 1 14 0v6" fill="none" stroke="url(#@b)" stroke-width="3.4" stroke-linecap="round"/>'
      + '<path d="M18 30h12" stroke="#fff" stroke-opacity=".8" stroke-width="2.6" stroke-linecap="round"/>',
    home: '<path d="M24 5 4 22h6v18a3 3 0 0 0 3 3h22a3 3 0 0 0 3-3V22h6z" fill="url(#@b)"/><path d="M24 5 3 23l3.2 3.4L24 11l17.8 15.4L45 23z" fill="url(#@a)"/>'
      + '<rect x="19.5" y="29" width="9" height="14" rx="2" fill="#fff" fill-opacity=".9"/>',
    menu: '<rect x="6" y="6" width="16" height="16" rx="5" fill="#4c9df0"/><rect x="26" y="6" width="16" height="16" rx="5" fill="#5fd07a"/>'
      + '<rect x="6" y="26" width="16" height="16" rx="5" fill="#ffb84d"/><rect x="26" y="26" width="16" height="16" rx="5" fill="#b77cf0"/>',
    settings: '<path d="M27.5 4l1.3 5a15 15 0 0 1 4 2.3l5-1.4 3.5 6-3.7 3.6a15 15 0 0 1 0 4.7l3.7 3.6-3.5 6-5-1.4a15 15 0 0 1-4 2.3l-1.3 5h-7l-1.3-5a15 15 0 0 1-4-2.3l-5 1.4-3.5-6 3.7-3.6a15 15 0 0 1 0-4.7l-3.7-3.6 3.5-6 5 1.4a15 15 0 0 1 4-2.3l1.3-5z" fill="url(#@a)"/>'
      + '<circle cx="24" cy="24" r="6.5" fill="#fff" fill-opacity=".92"/>',
    support: '<circle cx="24" cy="24" r="19" fill="url(#@a)"/><path d="M18.5 19a5.6 5.6 0 1 1 7.7 5.2c-1.4.6-2.2 1.7-2.2 3.1v1" fill="none" stroke="#fff" stroke-width="3.6" stroke-linecap="round"/>'
      + '<circle cx="24" cy="35" r="2.4" fill="#fff"/>',
    browser: '<rect x="4" y="8" width="40" height="33" rx="6" fill="url(#@a)"/><path d="M4 14a6 6 0 0 1 6-6h28a6 6 0 0 1 6 6v3H4z" fill="url(#@b)"/>'
      + '<circle cx="10" cy="12.5" r="1.6" fill="#fff"/><circle cx="15" cy="12.5" r="1.6" fill="#fff" fill-opacity=".8"/>'
      + '<rect x="10" y="23" width="28" height="4" rx="2" fill="#c7d2e0"/><rect x="10" y="31" width="18" height="4" rx="2" fill="#c7d2e0"/>',
    admin: '<path d="M24 4 7 10v12c0 10 7 18.5 17 22 10-3.5 17-12 17-22V10z" fill="url(#@a)"/>'
      + '<path d="M24 9.5 12 14v8.4c0 7 4.8 13 12 16z" fill="url(#@b)" fill-opacity=".45"/>'
      + '<path d="M17 24l5 5 9-10" fill="none" stroke="#fff" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/>',
    about: '<circle cx="24" cy="24" r="19" fill="url(#@a)"/><circle cx="24" cy="15.5" r="2.8" fill="#fff"/><path d="M24 22v13" stroke="#fff" stroke-width="4" stroke-linecap="round"/>',
    finance: '<rect x="5" y="12" width="38" height="29" rx="7" fill="url(#@a)"/><path d="M8 12.5 31 6.2a4 4 0 0 1 4.9 2.8l1 3.5" fill="url(#@b)"/>'
      + '<rect x="27" y="21" width="16" height="11" rx="4" fill="url(#@b)"/><circle cx="34" cy="26.5" r="3" fill="url(#@c)"/>',
    sport: '<rect x="20" y="21.5" width="8" height="5" rx="2" fill="url(#@b)"/><rect x="5" y="15" width="8" height="18" rx="3" fill="url(#@a)"/>'
      + '<rect x="12" y="11" width="8" height="26" rx="3.5" fill="url(#@a)"/><rect x="28" y="11" width="8" height="26" rx="3.5" fill="url(#@a)"/>'
      + '<rect x="35" y="15" width="8" height="18" rx="3" fill="url(#@a)"/>',
    assistant: '<path d="M11 6h26a7 7 0 0 1 7 7v15a7 7 0 0 1-7 7H22l-9 7v-7h-2a7 7 0 0 1-7-7V13a7 7 0 0 1 7-7z" fill="url(#@a)"/>'
      + '<path d="M24 11.5l2.3 6.2 6.2 2.3-6.2 2.3L24 28.5l-2.3-6.2-6.2-2.3 6.2-2.3z" fill="url(#@b)"/><circle cx="33" cy="27" r="2" fill="#fff" fill-opacity=".85"/>',
    mail: '<rect x="4" y="9" width="40" height="30" rx="6" fill="url(#@a)"/><path d="M7 13 24 26.5 41 13" fill="none" stroke="url(#@b)" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>'
      + '<path d="M7 35.5 18.5 23.5M41 35.5 29.5 23.5" stroke="#fff" stroke-opacity=".35" stroke-width="2" stroke-linecap="round"/>',
    books: '<path d="M24 12c-4-3.5-11-4.5-18-3.5v28c7-1 14 0 18 3.5 4-3.5 11-4.5 18-3.5v-28c-7-1-14 0-18 3.5z" fill="url(#@a)"/>'
      + '<path d="M24 13.5c-3.6-2.8-9.6-3.6-15.5-2.9v23.6c6-.6 11.8.3 15.5 3zM24 13.5c3.6-2.8 9.6-3.6 15.5-2.9v23.6c-6-.6-11.8.3-15.5 3z" fill="url(#@b)"/>'
      + '<path d="M24 13.5v23.7" stroke="#d9a35b" stroke-width="1.6"/><path d="M12 18.5h8M12 23.5h8M12 28.5h5M28 18.5h8M28 23.5h8M28 28.5h5" stroke="#d2b98e" stroke-width="1.8" stroke-linecap="round"/>',
    storage: '<rect x="6" y="9" width="36" height="30" rx="7" fill="url(#@a)"/><rect x="6" y="9" width="36" height="9" rx="4.5" fill="#fff" fill-opacity=".22"/>'
      + '<rect x="11" y="27" width="18" height="4" rx="2" fill="#fff" fill-opacity=".85"/><circle cx="35" cy="29" r="2.4" fill="#fff"/>'
      + '<circle cx="38" cy="10" r="8" fill="url(#@b)"/><path d="M38 6.2v7.6M34.2 10h7.6" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/>',
    business: '<rect x="8" y="10" width="22" height="33" rx="3" fill="url(#@a)"/><rect x="28" y="20" width="13" height="23" rx="3" fill="url(#@b)"/>'
      + '<g fill="#fff" fill-opacity=".85"><rect x="12" y="15" width="5" height="4" rx="1"/><rect x="21" y="15" width="5" height="4" rx="1"/><rect x="12" y="23" width="5" height="4" rx="1"/>'
      + '<rect x="21" y="23" width="5" height="4" rx="1"/><rect x="12" y="31" width="5" height="4" rx="1"/><rect x="21" y="31" width="5" height="4" rx="1"/></g>'
      + '<rect x="16" y="37" width="6" height="6" rx="1" fill="url(#@c)"/><g fill="#5a7bb8"><rect x="31" y="25" width="7" height="3" rx="1"/><rect x="31" y="31" width="7" height="3" rx="1"/></g>',
    biz_time: '<circle cx="24" cy="26" r="17" fill="url(#@a)" stroke="url(#@c)" stroke-width="2"/><rect x="20" y="4" width="8" height="5" rx="2" fill="url(#@c)"/>'
      + '<path d="M24 26 L24 15" stroke="url(#@b)" stroke-width="3.2" stroke-linecap="round"/><path d="M24 26 L31 30" stroke="#5f6b78" stroke-width="2.6" stroke-linecap="round"/>'
      + '<circle cx="24" cy="26" r="2.4" fill="#5f6b78"/><path d="M24 26 L24 9 A17 17 0 0 1 40.2 21 Z" fill="url(#@b)" opacity=".18"/>',
    gamecenter: '<path d="M10 16h28a8 8 0 0 1 8 8v6a8 8 0 0 1-14 5l-3-3H19l-3 3a8 8 0 0 1-14-5v-6a8 8 0 0 1 8-8z" fill="url(#@a)"/>'
      + '<path d="M13 22v8M9 26h8" stroke="#fff" stroke-width="3" stroke-linecap="round"/><circle cx="33" cy="24" r="2.6" fill="url(#@b)"/><circle cx="38" cy="29" r="2.6" fill="url(#@b)"/>'
      + '<path d="M12 19h24" stroke="#fff" stroke-opacity=".3" stroke-width="1.5" stroke-linecap="round"/>',
    spider: '<rect x="17" y="6" width="24" height="33" rx="4" transform="rotate(12 29 22)" fill="url(#@b)"/><rect x="8" y="9" width="24" height="33" rx="4" fill="url(#@a)" stroke="#c9d2de"/>'
      + '<path d="M20 17l5 7-5 7-5-7z" fill="url(#@c)"/><text x="11.5" y="17" font-size="7" font-weight="700" fill="#d63a33">K</text>',
    realms: '<path d="M24 22l20 11-20 11L4 33z" fill="url(#@a)"/><rect x="14" y="14" width="20" height="16" fill="url(#@b)"/><rect x="12" y="9" width="6" height="8" fill="url(#@b)"/><rect x="30" y="9" width="6" height="8" fill="url(#@b)"/><rect x="21" y="21" width="6" height="9" fill="#5b4636"/><path d="M24 4v8" stroke="#5b4636" stroke-width="1.6"/><path d="M24 4h8l-2 2.5 2 2.5h-8z" fill="url(#@c)"/>',
    shadow: '<rect x="4" y="4" width="40" height="40" rx="10" fill="url(#@a)"/><path d="M4 34h40v10H4z" fill="#120d19"/><rect x="19" y="10" width="10" height="10" fill="url(#@b)"/><rect x="18" y="20" width="12" height="12" fill="url(#@b)"/><path d="M18 32l-4 10h4l3-8zM30 32l4 10h-4l-3-8zM30 22l10-6 1 2-10 6z" fill="url(#@b)"/><path d="M40 15l-4-10 2-1 4 10z" fill="#e8eef5"/><rect x="23" y="14" width="4" height="2" fill="#fff"/><rect x="18" y="12" width="12" height="2" fill="#ff4d5e"/>',
    "p.myob": '<path d="M20 6l9 4.5-9 4.5-9-4.5z" fill="url(#@a)"/><path d="M11 10.5l9 4.5v26l-9-4.5z" fill="url(#@b)"/><path d="M20 15l9-4.5v26L20 41z" fill="url(#@c)"/><path d="M13 14l4 2v2.5l-4-2z" fill="#d8f0ff" opacity=".85"/><path d="M13 19l4 2v2.5l-4-2z" fill="#d8f0ff" opacity=".85"/><path d="M13 24l4 2v2.5l-4-2z" fill="#d8f0ff" opacity=".85"/><path d="M13 29l4 2v2.5l-4-2z" fill="#d8f0ff" opacity=".85"/><path d="M23 16.5l4-2v2.5l-4 2z" fill="#bfe3ff" opacity=".7"/><path d="M23 21.5l4-2v2.5l-4 2z" fill="#bfe3ff" opacity=".7"/><path d="M23 26.5l4-2v2.5l-4 2z" fill="#bfe3ff" opacity=".7"/><path d="M23 31.5l4-2v2.5l-4 2z" fill="#bfe3ff" opacity=".7"/><path d="M35 26l7 3.5-7 3.5-7-3.5z" fill="url(#@d)"/><path d="M28 29.5l7 3.5v9l-7-3.5z" fill="url(#@e)"/><path d="M35 33l7-3.5v9L35 42z" fill="#b07810"/><path d="M28 33l7 3.5 7-3.5M28 36l7 3.5 7-3.5" fill="none" stroke="#fff3c4" stroke-width=".7" opacity=".6"/><path d="M35 27.8l4 1.7-4 1.7-4-1.7z" fill="#fff6cf"/><path d="M30 22l7-7" stroke="#2fd17a" stroke-width="2.6" stroke-linecap="round"/><path d="M33 14.2h4.8V19" fill="none" stroke="#2fd17a" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>',
    "p.myob-admin": '<rect x="5" y="8" width="34" height="28" rx="6" fill="url(#@a)"/><path d="M11 8h22a6 6 0 0 1 6 6H5a6 6 0 0 1 6-6z" fill="url(#@d)"/><circle cx="9.5" cy="11" r="1.2" fill="#ff6b6b"/><circle cx="13.5" cy="11" r="1.2" fill="#ffd166"/><rect x="11" y="24" width="4.5" height="8" rx="1.2" fill="url(#@b)"/><rect x="18.5" y="20" width="4.5" height="12" rx="1.2" fill="url(#@b)"/><rect x="26" y="16" width="4.5" height="16" rx="1.2" fill="url(#@b)"/><circle cx="36" cy="34" r="7.2" fill="none" stroke="url(#@c)" stroke-width="4.6" stroke-dasharray="3.1 2.55"/><circle cx="36" cy="34" r="5" fill="url(#@c)"/><circle cx="36" cy="34" r="2.1" fill="#fff"/>',
    blockpost: '<path d="M6 30l18-10 18 10-18 10z" fill="url(#@a)"/><path d="M6 30v4l18 10v-4zM42 30v4L24 44v-4z" fill="#9c7440"/><path d="M14 18h8v12h-8z" fill="url(#@b)"/><path d="M26 14h8v16h-8z" fill="url(#@a)" stroke="#9c7440"/><circle cx="35" cy="11" r="6" fill="none" stroke="url(#@c)" stroke-width="2.5"/><path d="M35 3v5M35 14v5M27 11h5M38 11h5" stroke="url(#@c)" stroke-width="2.5"/>',
    jani: '<path d="M24 6l14 8v16l-14 8-14-8V14z" fill="url(#@b)"/><path d="M24 6l14 8-14 8-14-8z" fill="#9be7a4"/><path d="M18 16h12v10H18z" fill="url(#@c)"/><path d="M17 13h14v4H17z" fill="#7a4a24"/><circle cx="21.5" cy="20.5" r="1.3" fill="#2b2b3a"/><circle cx="26.5" cy="20.5" r="1.3" fill="#2b2b3a"/><circle cx="37" cy="9" r="3.2" fill="url(#@a)"/><circle cx="37" cy="9" r="1.4" fill="#fff"/>',
    match3: '<path d="M14 5l9 6v10l-9 6-9-6V11z" fill="url(#@a)"/><path d="M34 6l9 9-9 9-9-9z" fill="url(#@b)"/><path d="M24 26l8 5v9l-8 5-8-5v-9z" fill="url(#@c)"/>'
      + '<path d="M14 5v22M5 11l18 10M25 15h18" stroke="#fff" stroke-opacity=".35" stroke-width="1.2"/>',
    work: '<path d="M17 12V9a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v3" fill="none" stroke="#7a4f27" stroke-width="3.2"/>'
      + '<rect x="5" y="12" width="38" height="28" rx="6" fill="url(#@a)"/><path d="M5 22h38" stroke="#6b4422" stroke-opacity=".45" stroke-width="2"/>'
      + '<rect x="20" y="19" width="8" height="7" rx="2" fill="url(#@b)"/><path d="M9 16h30" stroke="#fff" stroke-opacity=".3" stroke-width="1.5" stroke-linecap="round"/>',
    gallery: '<rect x="11" y="5" width="32" height="27" rx="5" fill="#cfd8e3"/><rect x="5" y="11" width="32" height="30" rx="6" fill="url(#@a)"/>'
      + '<path d="M5 34l9-10 7 7 5-5 11 11v.5A6 6 0 0 1 31 41H11a6 6 0 0 1-6-6z" fill="url(#@b)"/><circle cx="27" cy="20" r="3.6" fill="url(#@c)"/>'
      + '<path d="M9 15.5h24" stroke="#fff" stroke-opacity=".4" stroke-width="1.5" stroke-linecap="round"/>',
    video: '<rect x="5" y="10" width="38" height="28" rx="7" fill="url(#@a)"/><path d="M5 17h38" stroke="#fff" stroke-opacity=".35" stroke-width="2"/>'
      + '<path d="M11 10l5 7M21 10l5 7M31 10l5 7" stroke="#fff" stroke-opacity=".55" stroke-width="2.4"/><path d="M20 22.5v10l9-5z" fill="url(#@b)"/>',
    help: '<rect x="8" y="5" width="32" height="38" rx="7" fill="url(#@a)"/><path d="M19 19a5 5 0 1 1 6.9 4.6c-1.2.5-1.9 1.5-1.9 2.8v1" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round"/>'
      + '<circle cx="24" cy="33.5" r="2.3" fill="#fff"/>',
    jobs: '<rect x="6" y="14" width="36" height="26" rx="6" fill="url(#@a)"/><path d="M18 14v-3a3 3 0 0 1 3-3h6a3 3 0 0 1 3 3v3" fill="none" stroke="#5f6b78" stroke-width="3"/>'
      + '<circle cx="31" cy="29" r="6.5" fill="none" stroke="#fff" stroke-width="3"/><path d="M36 34l5 5" stroke="url(#@b)" stroke-width="4" stroke-linecap="round"/>',
    studio: '<path d="M24 6C13 6 5 14 5 23.5 5 33 12 40 20 40c3 0 4-2 4-4 0-1.2-.6-2-.6-3 0-1.8 1.4-3 3.2-3H31c7 0 12-4.6 12-11C43 11 34.6 6 24 6z" fill="url(#@a)"/>'
      + '<circle cx="15" cy="20" r="3.2" fill="#fff"/><circle cx="22" cy="13.5" r="3.2" fill="#fff"/><circle cx="31" cy="14.5" r="3.2" fill="#fff"/>'
      + '<path d="M44 26 30 40l-4 1 1-4 14-14z" fill="url(#@b)"/>',
    lock: '<rect x="9" y="20" width="30" height="23" rx="6" fill="url(#@a)"/><path d="M16 21v-6a8 8 0 0 1 16 0v6" fill="none" stroke="#9aa5b1" stroke-width="4"/>'
      + '<circle cx="24" cy="31" r="3" fill="#fff"/>',
  };
  let n = 0;
  const raw = (id) => { const k = `i${++n}`; return `<svg viewBox="0 0 48 48" aria-hidden="true"><defs>${G[id].replaceAll("@", k)}</defs>${S[id].replaceAll("@", k)}</svg>`; };

  /** HTML for an app icon. Projects without their own drawing show their emoji, also without a tile. */
  function appIcon(app, cls = "avatar") {
    if (app.icon_url) return `<div class="${cls} ficon pic"><img src="${String(app.icon_url).replace(/"/g, "")}" alt=""></div>`;
    if (!S[app.id]) return `<div class="${cls} ficon emoji">${String(/^[\w.\-/]+$/.test(app.icon || "") ? "🧩" : app.icon || "🧩").replace(/[<>&"']/g, "")}</div>`;
    return `<div class="${cls} ficon">${raw(app.id)}</div>`;
  }
  window.YanIcons = { appIcon, svg: (id) => (S[id] ? raw(id) : ""), has: (id) => !!S[id] };
})();
