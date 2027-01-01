/* ================================================================== */
/* ⚙️ 網站核心設定區 (SITE CONFIGURATION)                               */
/* 共用設定請修改 tools/config/site_config.json；版號由 logs/ 同步。 */
/* ================================================================== */
// BEGIN GENERATED SITE CONFIG
const CONFIG = {
    VERSION: "U1.8.2",
    DEFAULT_THEME: "dark",
    THEMES: [
        "dark",
        "light"
    ],
    THEME_META: {
        "dark": {
            "bg": "#020617",
            "scheme": "dark"
        },
        "light": {
            "bg": "#F1F5F9",
            "scheme": "light"
        }
    },
    MARQUEE_SPEED: 120,
    FAVICON_LIGHT: "./assets/OG_dark.png",
    FAVICON_DARK: "./assets/OG_light.png",
    DATA_SOURCE: "./all_projects.json",
    DEBUG_FETCH_DELAY: 0,
    TAG_EXPIRE_DAYS: 14,
    EXPIRABLE_TAGS: [
        "NEW",
        "UPDATED",
        "LATEST",
        "FEATURE"
    ],
    STATUS_FLAG_KEYS: [
        "is_new",
        "is_updated",
        "is_wip",
        "is_archived"
    ],
    SOCIAL_LINKS: [
        {
            "name": "GitHub",
            "url": "https://github.com/AZUSTOCK",
            "icon": "socialGithub"
        },
        {
            "name": "YouTube",
            "url": "https://youtube.com/@azustock",
            "icon": "socialYoutube"
        },
        {
            "name": "piapro",
            "url": "https://piapro.jp/azustock",
            "icon": "socialPiapro"
        },
        {
            "name": "Chiact",
            "url": "https://chiact.net/profile/azustock",
            "icon": "socialChiact"
        },
        {
            "name": "pixiv",
            "url": "https://www.pixiv.net/users/131123043",
            "icon": "socialPixiv"
        },
        {
            "name": "Twitter",
            "url": "https://x.com/azustock_phy",
            "icon": "socialX"
        },
        {
            "name": "niconico",
            "icon": "socialNiconico",
            "url": "https://www.nicovideo.jp/user/145759334"
        },
        {
            "name": "Discord",
            "url": "",
            "icon": "socialDiscord"
        },
        {
            "name": "分享本站",
            "icon": "socialShare",
            "copyUrl": "https://azustock.com/"
        }
    ],
    RESOURCES: {
        "kotoba": "content/kotoba.md",
        "quotes": "content/quotes.md",
        "credits": "content/credits.md",
        "copyright": "LICENSE.md",
        "mermaid_styles": "config/mermaid_styles.txt"
    },
    LEGACY_HASH_KEYS: {
        "kotoba": "kotoba.md",
        "quotes": "quotes.md",
        "credits": "credits.md",
        "copyright": "COPYRIGHT.md",
        "mermaid_styles": "mermaid_styles.txt",
        "changelogs": "changelogs.json"
    }
};
// END GENERATED SITE CONFIG

// 本地測試開關（由 generate_projects.py 或 site_config_editor 本地測試控制台控制；正式環境與一般建置一律歸零／關閉）
window.DEBUG_FORCE_FETCH_FAIL = false;
window.DEBUG_FORCE_PWA = false;
window.DEBUG_FORCE_PWA_PROMPT = '';
window.DEBUG_FETCH_TIMEOUT = 0;
window.DEBUG_BG_COOLDOWN_MS = null;
window.DEBUG_FORCE_OVERRIDE = false;
window.DEBUG_FORCE_TOUCH = false;
window.DEBUG_FORCE_REVERT = false;

// ==========================================
// ✨ 內容警告模板設定區 (Sensitive Templates)
// ==========================================
// BEGIN GENERATED SENSITIVE TEMPLATES
window.SENSITIVE_TEMPLATES = {
    "DEFAULT": {
        "title": "內容警告 (Content Warning)",
        "desc": "此條目包括但不限於：負面、一時興起、莫名其妙、取景框。<br>點擊前往即表示您已了解。",
        "btn_text": "我已了解並前往",
        "color": "var(--error-color)"
    },
    "MAIN": {
        "title": "內容提示 (Content Notice)",
        "desc": "建議先閱讀前篇，以獲得較完整的體驗。<br>點擊前往即表示您已了解。",
        "btn_text": "我已了解並前往",
        "color": "var(--group-c5)"
    },
    "INSIDE": {
        "title": "風險提示 (Risk Warning)",
        "desc": "此條目含有警示內容，具高度風險，閱讀後所產生之後果概自行承受。<br>點擊前往即表示您已接受風險。",
        "btn_text": "我已接受並前往",
        "color": "var(--group-c4)"
    }
};
// END GENERATED SENSITIVE TEMPLATES

// ==========================================
// ✨ 全域共用 SVG 圖標 (集中管理，消滅重複代碼)
// ==========================================
// BEGIN GENERATED GLOBAL SVGS
const GLOBAL_SVGS = {
    "meatballMenu": "<svg viewBox=\"0 0 24 24\" width=\"20\" height=\"20\" fill=\"currentColor\"><circle class=\"dot-1\" cx=\"5\" cy=\"12\" r=\"2.5\"/><circle class=\"dot-2\" cx=\"12\" cy=\"12\" r=\"2.5\"/><circle class=\"dot-3\" cx=\"19\" cy=\"12\" r=\"2.5\"/></svg>",
    "link": "<svg width=\"12\" height=\"12\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71\"></path><path d=\"M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71\"></path></svg>",
    "linkLg": "<svg width=\"18\" height=\"18\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71\"></path><path d=\"M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71\"></path></svg>",
    "extLinkSm": "<svg width=\"24\" height=\"24\" viewBox=\"-12 -12 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1\" stroke-linecap=\"round\" stroke-linejoin=\"round\" style=\"margin-left: 4px; vertical-align: -4px; opacity: 0.8;\"><path d=\"M9.665 -8.175L1.065 7.265M1.065 7.265L-5.695 3.945M-5.695 3.945L9.665 -8.175M9.665 -8.175L-9.175 -3.175M-9.175 -3.175L-10.735 1.905M-10.735 1.905L-1.135 0.345M-8.655 1.665L-7.975 8.865M-7.975 8.865L-5.695 3.945\"/></svg>",
    "newTab": "<svg width=\"14\" height=\"14\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\"><path d=\"M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6\"></path><polyline points=\"15 3 21 3 21 9\"></polyline><line x1=\"10\" y1=\"14\" x2=\"21\" y2=\"3\"></line></svg>",
    "pin": "<svg width=\"16\" height=\"16\" viewBox=\"0 0 24 24\" fill=\"currentColor\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" style=\"transform: rotate(45deg);\"><path d=\"M12 17v5\"/><path d=\"M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z\"/></svg>",
    "pinSmall": "<svg width=\"13\" height=\"13\" viewBox=\"0 0 24 24\" fill=\"currentColor\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" style=\"transform: rotate(-45deg);\"><path d=\"M12 17v5\"/><path d=\"M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z\"/></svg>",
    "secretPin": "<svg width=\"16\" height=\"16\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><rect x=\"3\" y=\"11\" width=\"18\" height=\"11\" rx=\"2\" ry=\"2\"></rect><path class=\"secret-shackle\" d=\"M7 11V7a5 5 0 0 1 10 0v4\"></path></svg>",
    "secretPinSmall": "<svg width=\"13\" height=\"13\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><rect x=\"3\" y=\"11\" width=\"18\" height=\"11\" rx=\"2\" ry=\"2\"></rect><path class=\"secret-shackle\" d=\"M7 11V7a5 5 0 0 1 10 0v4\"></path></svg>",
    "zoomIcon": "<svg viewBox=\"0 0 24 24\" width=\"16\" height=\"16\" stroke=\"currentColor\" stroke-width=\"2\" fill=\"none\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"11\" cy=\"11\" r=\"8\"></circle><line x1=\"21\" y1=\"21\" x2=\"16.65\" y2=\"16.65\"></line><line x1=\"11\" y1=\"8\" x2=\"11\" y2=\"14\"></line><line x1=\"8\" y1=\"11\" x2=\"14\" y2=\"11\"></line></svg>",
    "docIcon": "<svg width=\"16\" height=\"16\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" style=\"flex-shrink: 0;\"><path d=\"M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z\"></path><polyline points=\"14 2 14 8 20 8\"></polyline><line x1=\"16\" y1=\"13\" x2=\"8\" y2=\"13\"></line><line x1=\"16\" y1=\"17\" x2=\"8\" y2=\"17\"></line><polyline points=\"10 9 9 9 8 9\"></polyline></svg>",
    "docIconLg": "<svg width=\"20\" height=\"20\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z\"></path><polyline points=\"14 2 14 8 20 8\"></polyline><line x1=\"16\" y1=\"13\" x2=\"8\" y2=\"13\"></line><line x1=\"16\" y1=\"17\" x2=\"8\" y2=\"17\"></line><polyline points=\"10 9 9 9 8 9\"></polyline></svg>",
    "videoIcon": "<svg width=\"16\" height=\"16\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\"><polygon points=\"23 7 16 12 23 17 23 7\"></polygon><rect x=\"1\" y=\"5\" width=\"15\" height=\"14\" rx=\"2\" ry=\"2\"></rect></svg>",
    "audioIcon": "<svg width=\"16\" height=\"16\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\"><path d=\"M9 18V5l12-2v13\"></path><circle cx=\"6\" cy=\"18\" r=\"3\"></circle><circle cx=\"18\" cy=\"16\" r=\"3\"></circle></svg>",
    "download": "<svg width=\"20\" height=\"20\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" style=\"flex-shrink: 0;\"><path d=\"M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4\"></path><polyline points=\"7 10 12 15 17 10\"></polyline><line x1=\"12\" y1=\"15\" x2=\"12\" y2=\"3\"></line></svg>",
    "folderClosed": "<svg class=\"icon-book-closed\" width=\"18\" height=\"18\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20\"></path></svg>",
    "folderOpen": "<svg class=\"icon-book-open\" width=\"18\" height=\"18\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z\"></path><path d=\"M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z\"></path></svg>",
    "arrowUpRight": "<svg width=\"24\" height=\"24\" viewBox=\"-12 -12 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M9.665 -8.175L1.065 7.265M1.065 7.265L-5.695 3.945M-5.695 3.945L9.665 -8.175M9.665 -8.175L-9.175 -3.175M-9.175 -3.175L-10.735 1.905M-10.735 1.905L-1.135 0.345M-8.655 1.665L-7.975 8.865M-7.975 8.865L-5.695 3.945\"/></svg>",
    "navPlane": "<svg class=\"nav-plane-svg\" width=\"42\" height=\"24\" viewBox=\"0 0 64 36\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\">\n        <g class=\"plane-body\">\n            <g transform=\"translate(13 24) scale(0.95)\">\n                <path stroke-width=\"1.4\" d=\"M9.665 -8.175L1.065 7.265M1.065 7.265L-5.695 3.945M-5.695 3.945L9.665 -8.175M9.665 -8.175L-9.175 -3.175M-9.175 -3.175L-10.735 1.905M-10.735 1.905L-1.135 0.345M-8.655 1.665L-7.975 8.865M-7.975 8.865L-5.695 3.945\"/>\n            </g>\n        </g>\n        <circle class=\"plane-dot dot-1\" cx=\"26\" cy=\"14\" r=\"1\" fill=\"currentColor\" stroke=\"none\"/>\n        <circle class=\"plane-dot dot-2\" cx=\"32\" cy=\"12\" r=\"1.8\"/>\n        <circle class=\"plane-dot dot-3\" cx=\"41\" cy=\"14\" r=\"2.7\"/>\n        <circle class=\"plane-dot dot-4\" cx=\"51\" cy=\"21\" r=\"4\"/>\n        <line class=\"plane-base\" x1=\"45\" y1=\"30\" x2=\"57\" y2=\"30\"/>\n    </svg>",
    "arrowLeft": "<svg width=\"16\" height=\"16\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><line x1=\"19\" y1=\"12\" x2=\"5\" y2=\"12\"></line><polyline points=\"12 19 5 12 12 5\"></polyline></svg>",
    "historyBack": "<svg width=\"15\" height=\"15\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><polyline points=\"9 14 4 9 9 4\"></polyline><path d=\"M20 20v-7a4 4 0 0 0-4-4H4\"></path></svg>",
    "chevronLeft": "<svg width=\"16\" height=\"16\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><polyline points=\"15 18 9 12 15 6\"></polyline></svg>",
    "chevronRight": "<svg width=\"16\" height=\"16\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><polyline points=\"9 18 15 12 9 6\"></polyline></svg>",
    "mermaidZoomIn": "<svg width=\"16\" height=\"16\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"11\" cy=\"11\" r=\"8\"></circle><line x1=\"21\" y1=\"21\" x2=\"16.65\" y2=\"16.65\"></line><line x1=\"11\" y1=\"8\" x2=\"11\" y2=\"14\"></line><line x1=\"8\" y1=\"11\" x2=\"14\" y2=\"11\"></line></svg>",
    "mermaidZoomOut": "<svg width=\"16\" height=\"16\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"11\" cy=\"11\" r=\"8\"></circle><line x1=\"21\" y1=\"21\" x2=\"16.65\" y2=\"16.65\"></line><line x1=\"8\" y1=\"11\" x2=\"14\" y2=\"11\"></line></svg>",
    "mermaidReset": "<svg width=\"16\" height=\"16\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M4 14h6v6M20 10h-6V4M14 10l7-7M10 14l-7 7\"></path></svg>",
    "mermaidReload": "<svg width=\"16\" height=\"16\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8\"></path><polyline points=\"3 3 3 8 8 8\"></polyline></svg>",
    "mermaidFull": "<svg width=\"16\" height=\"16\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3\"></path></svg>",
    "check": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><polyline points=\"20 6 9 17 4 12\"></polyline></svg>",
    "copy": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><rect x=\"9\" y=\"9\" width=\"13\" height=\"13\" rx=\"2\" ry=\"2\"></rect><path d=\"M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1\"></path></svg>",
    "closeX": "<svg style=\"display: block;\" width=\"18\" height=\"18\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><line x1=\"18\" y1=\"6\" x2=\"6\" y2=\"18\"></line><line x1=\"6\" y1=\"6\" x2=\"18\" y2=\"18\"></line></svg>",
    "jumpDown": "<svg width=\"16\" height=\"16\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\" style=\"animation: jump-arrow-bounce-down 1.5s infinite ease-in-out;\"><line x1=\"12\" y1=\"5\" x2=\"12\" y2=\"19\"></line><polyline points=\"19 12 12 19 5 12\"></polyline></svg>",
    "jumpUp": "<svg width=\"16\" height=\"16\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\" style=\"animation: jump-arrow-bounce-up 1.5s infinite ease-in-out;\"><line x1=\"12\" y1=\"19\" x2=\"12\" y2=\"5\"></line><polyline points=\"5 12 12 5 19 12\"></polyline></svg>",
    "errorLock": "<svg class=\"error-lock-icon\" width=\"64\" height=\"64\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\" style=\"margin-bottom: 1.5rem; opacity: 0.5; overflow: visible; transition: all 0.3s ease;\"><rect x=\"3\" y=\"11\" width=\"18\" height=\"11\" rx=\"2\" ry=\"2\"></rect><path class=\"error-lock-shackle\" d=\"M7 11V7a5 5 0 0 1 10 0v4\" style=\"transition: transform 0.4s cubic-bezier(0.34, 1.56, 0.64, 1); transform-origin: center;\"></path></svg>",
    "errorAlert": "<svg width=\"64\" height=\"64\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\" style=\"margin-bottom: 1.5rem; opacity: 0.5;\"><circle cx=\"12\" cy=\"12\" r=\"10\"></circle><line x1=\"12\" y1=\"8\" x2=\"12\" y2=\"12\"></line><line x1=\"12\" y1=\"16\" x2=\"12.01\" y2=\"16\"></line></svg>",
    "retry": "<svg width=\"20\" height=\"20\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" style=\"vertical-align: -4px; margin-right: 6px;\"><path d=\"M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8\"></path><polyline points=\"3 3 3 8 8 8\"></polyline></svg>",
    "spinner": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\" style=\"animation: lightbox-spin 0.8s linear infinite;\"><path d=\"M21 12a9 9 0 1 1-6.219-8.56\"></path></svg>",
    "warning": "<svg id=\"sensitive-warning-svg\" width=\"64\" height=\"64\" viewBox=\"0 0 24 24\" fill=\"none\" stroke-width=\"1.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\" style=\"margin-bottom: 1.5rem;\"><path d=\"M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z\"></path><line x1=\"12\" y1=\"9\" x2=\"12\" y2=\"13\"></line><line x1=\"12\" y1=\"17\" x2=\"12.01\" y2=\"17\"></line></svg>",
    "detailsArrow": "<svg class=\"details-icon\" width=\"16\" height=\"16\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\" style=\"transition: transform 0.3s cubic-bezier(0.34, 1.56, 0.64, 1); flex-shrink: 0;\"><polyline points=\"9 18 15 12 9 6\"></polyline></svg>",
    "socialGithub": "<svg viewBox=\"2 1.75 20 20\" fill=\"currentColor\" aria-hidden=\"true\"><path d=\"M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.531 1.032 1.531 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2z\"/></svg>",
    "socialYoutube": "<svg viewBox=\"0 0 24 24\" fill=\"currentColor\" aria-hidden=\"true\"><path d=\"M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z\"/></svg>",
    "socialPixiv": "<svg viewBox=\"0 0 24 24\" fill=\"currentColor\" aria-hidden=\"true\"><path d=\"M4.935 0A4.924 4.924 0 0 0 0 4.935v14.13A4.924 4.924 0 0 0 4.935 24h14.13A4.924 4.924 0 0 0 24 19.065V4.935A4.924 4.924 0 0 0 19.065 0H4.935zm7.81 4.547c2.181 0 4.058.676 5.399 1.847a6.118 6.118 0 0 1 2.116 4.66c.005 1.854-.88 3.476-2.257 4.563-1.375 1.092-3.225 1.697-5.258 1.697-1.314 0-2.548-.288-3.605-.792v2.49c0 .317.163.563.566.563h.648v.878H6.139v-.878h.661c.418 0 .566-.246.566-.563V8.248c-.433.362-.833.763-1.158 1.186-.05.066-.135.106-.225.106H4.74V8.532c1.198-1.373 2.704-2.55 4.496-3.277 1.123-.458 2.3-.708 3.509-.708zm-.262 1.845c-1.14 0-2.29.392-3.343 1.073v7.484c.96.517 2.088.818 3.31.818 1.484 0 2.755-.474 3.652-1.268.894-.79 1.416-1.91 1.416-3.219 0-1.364-.522-2.567-1.423-3.443-.9-.876-2.155-1.445-3.612-1.445z\"/></svg>",
    "socialX": "<svg viewBox=\"0 0 24 24\" fill=\"currentColor\" aria-hidden=\"true\"><path d=\"M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z\"/></svg>",
    "socialPiapro": "<svg role=\"img\" viewBox=\"0 0 24 24\" fill=\"currentColor\" aria-hidden=\"true\"><path d=\"M11.988 0c-4.705 0 -8.7 3.492 -9.351 8.168 -0.06 0.207 -0.09 0.444 -0.09 0.68V24l5.21 -3.403V9.44c0 -2.338 1.893 -4.261 4.231 -4.261s4.261 1.894 4.261 4.232c0 2.337 -1.894 4.261 -4.231 4.261 -0.77 0 -1.54 -0.207 -2.22 -0.621v5.563A9.45 9.45 0 0 0 21.191 11.6C22.405 6.51 19.268 1.45 14.207 0.266A9.48 9.48 0 0 0 11.988 0Z\"></path></svg>",
    "socialChiact": "<svg viewBox=\"0 0 24 24\" fill=\"currentColor\" aria-hidden=\"true\"><rect x=\"7.4\" y=\"12.8\" width=\"4.2\" height=\"9.2\" rx=\"2.1\"/><path d=\"M8.7 5.2a1.1 1.1 0 0 1 1.66-.57l4.3 2.95a1.1 1.1 0 0 1-.2 1.93l-5.05 2.02a1.05 1.05 0 0 1-1.42-1.16l.71-5.17Z\"/><path d=\"M16.80 1.40Q17.50 3.90 20.00 4.60Q17.50 5.30 16.80 7.80Q16.10 5.30 13.60 4.60Q16.10 3.90 16.80 1.40Z\"/><path d=\"M19.50 8.50Q19.87 9.83 21.20 10.20Q19.87 10.57 19.50 11.90Q19.13 10.57 17.80 10.20Q19.13 9.83 19.50 8.50Z\"/></svg>",
    "socialDiscord": "<svg viewBox=\"0 0 24 24\" fill=\"currentColor\" aria-hidden=\"true\"><path d=\"M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z\"/></svg>",
    "socialNiconico": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M7.5 2.2L11.5 6.2M16.5 2.2L12.5 6.2\"></path><rect x=\"2.5\" y=\"6.2\" width=\"19\" height=\"13.2\" rx=\"2.2\"></rect><circle cx=\"7.5\" cy=\"13.2\" r=\"1.2\"></circle><circle cx=\"16.5\" cy=\"11.2\" r=\"1.2\"></circle><polygon points=\"12,14.2 10.2,16.4 13.8,16.4\"></polygon><path d=\"M6.2 19.4c.5 2.4 2.5 2.4 3 0M14.8 19.4c.5 2.4 2.5 2.4 3 0\"></path></svg>",
    "checkBold14": "<svg width=\"14\" height=\"14\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"3\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><polyline points=\"20 6 9 17 4 12\"></polyline></svg>",
    "checkBold16": "<svg width=\"16\" height=\"16\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"3\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><polyline points=\"20 6 9 17 4 12\"></polyline></svg>",
    "retrySm": "<svg width=\"14\" height=\"14\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8\"></path><polyline points=\"3 3 3 8 8 8\"></polyline></svg>",
    "mediaBroken": "<svg class=\"media-error-icon\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><polygon points=\"23 7 16 12 23 17 23 7\"></polygon><rect x=\"1\" y=\"5\" width=\"15\" height=\"14\" rx=\"2\" ry=\"2\"></rect><line x1=\"2\" y1=\"2\" x2=\"22\" y2=\"22\"></line></svg>",
    "newTab16": "<svg width=\"16\" height=\"16\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6\"></path><polyline points=\"15 3 21 3 21 9\"></polyline><line x1=\"10\" y1=\"14\" x2=\"21\" y2=\"3\"></line></svg>",
    "crosshair": "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 24 24\" width=\"16\" height=\"16\" fill=\"currentColor\"><circle cx=\"12\" cy=\"12\" r=\"3\" /><circle cx=\"12\" cy=\"12\" r=\"7\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" /><path d=\"M12 2v3M2 12h3M22 12h-3M12 22v-3\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" /></svg>",
    "lockLg": "<svg width=\"32\" height=\"32\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><rect x=\"3\" y=\"11\" width=\"18\" height=\"11\" rx=\"2\" ry=\"2\"></rect><path d=\"M7 11V7a5 5 0 0 1 10 0v4\"></path></svg>",
    "lockSm": "<svg width=\"12\" height=\"12\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\" style=\"vertical-align: -1px; margin-right: 4px;\"><rect x=\"3\" y=\"11\" width=\"18\" height=\"11\" rx=\"2\" ry=\"2\"></rect><path d=\"M7 11V7a5 5 0 0 1 10 0v4\"></path></svg>",
    "sortArrows": "<svg class=\"sort-icon\" width=\"14\" height=\"14\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\" style=\"flex-shrink: 0;\"><path class=\"sort-arr-left\" d=\"M 4 9 L 9 4 L 9 20\"></path><path class=\"sort-arr-right\" d=\"M 20 15 L 15 20 L 15 4\"></path></svg>",
    "closeXLg": "<svg width=\"20\" height=\"20\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><line x1=\"18\" y1=\"6\" x2=\"6\" y2=\"18\"></line><line x1=\"6\" y1=\"6\" x2=\"18\" y2=\"18\"></line></svg>",
    "refreshLg": "<svg width=\"20\" height=\"20\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8\"></path><path d=\"M21 3v5h-5\"></path></svg>",
    "trashLg": "<svg width=\"20\" height=\"20\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><polyline points=\"3 6 5 6 21 6\"></polyline><path d=\"M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2\"></path><line x1=\"10\" y1=\"11\" x2=\"10\" y2=\"17\"></line><line x1=\"14\" y1=\"11\" x2=\"14\" y2=\"17\"></line></svg>",
    "socialShare": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M9 10H7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7a2 2 0 0 0-2-2h-2\"></path><polyline points=\"8.5 6.5 12 3 15.5 6.5\"></polyline><line x1=\"12\" y1=\"3\" x2=\"12\" y2=\"15\"></line></svg>",
    "compassLg": "<svg width=\"20\" height=\"20\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" style=\"flex-shrink: 0;\"><circle cx=\"12\" cy=\"12\" r=\"10\"></circle><polygon points=\"16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76\"></polygon></svg>",
    "databaseLg": "<svg width=\"20\" height=\"20\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" style=\"flex-shrink: 0;\"><ellipse cx=\"12\" cy=\"5\" rx=\"9\" ry=\"3\"></ellipse><path d=\"M21 12c0 1.66-4 3-9 3s-9-1.34-9-3\"></path><path d=\"M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5\"></path></svg>",
    "upload": "<svg width=\"20\" height=\"20\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" style=\"flex-shrink: 0;\"><path d=\"M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4\"></path><polyline points=\"17 8 12 3 7 8\"></polyline><line x1=\"12\" y1=\"3\" x2=\"12\" y2=\"15\"></line></svg>",
    "kotobaSm": "<svg width=\"14\" height=\"14\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" style=\"flex-shrink: 0;\"><path d=\"M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z\"></path><line x1=\"8\" y1=\"9\" x2=\"16\" y2=\"9\"></line><line x1=\"8\" y1=\"13\" x2=\"13\" y2=\"13\"></line></svg>",
    "keySm": "<svg width=\"14\" height=\"14\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" style=\"flex-shrink: 0;\"><circle cx=\"7.5\" cy=\"15.5\" r=\"5.5\"></circle><path d=\"m21 2-9.6 9.6\"></path><path d=\"m15.5 7.5 3 3L22 7l-3-3\"></path></svg>",
    "shareSm": "<svg width=\"14\" height=\"14\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M9 10H7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7a2 2 0 0 0-2-2h-2\"></path><polyline points=\"8.5 6.5 12 3 15.5 6.5\"></polyline><line x1=\"12\" y1=\"3\" x2=\"12\" y2=\"15\"></line></svg>",
    "textScale": "<svg width=\"14\" height=\"14\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.4\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><polyline points=\"4 7 4 4 20 4 20 7\"></polyline><line x1=\"9\" y1=\"20\" x2=\"15\" y2=\"20\"></line><line x1=\"12\" y1=\"4\" x2=\"12\" y2=\"20\"></line></svg>",
    "sysControl": "<svg width=\"14\" height=\"14\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><line x1=\"4\" y1=\"21\" x2=\"4\" y2=\"14\"></line><line x1=\"4\" y1=\"10\" x2=\"4\" y2=\"3\"></line><line x1=\"12\" y1=\"21\" x2=\"12\" y2=\"12\"></line><line x1=\"12\" y1=\"8\" x2=\"12\" y2=\"3\"></line><line x1=\"20\" y1=\"21\" x2=\"20\" y2=\"16\"></line><line x1=\"20\" y1=\"12\" x2=\"20\" y2=\"3\"></line><line x1=\"1\" y1=\"14\" x2=\"7\" y2=\"14\"></line><line x1=\"9\" y1=\"8\" x2=\"15\" y2=\"8\"></line><line x1=\"17\" y1=\"16\" x2=\"23\" y2=\"16\"></line></svg>",
    "endMarker": [
        "<svg viewBox=\"0 0 12 10\" width=\"14\" height=\"12\" fill=\"currentColor\" aria-hidden=\"true\"><polygon points=\"6,1 11.5,10 0.5,10\"/></svg>",
        "<svg viewBox=\"0 0 12 10\" width=\"14\" height=\"12\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.35\" stroke-linejoin=\"round\" aria-hidden=\"true\"><polygon points=\"6,1.8 10.9,9.3 1.1,9.3\"/></svg>"
    ],
    "palette": "<svg viewBox=\"0 0 24 24\" width=\"14\" height=\"14\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"13.5\" cy=\"6.5\" r=\".5\" fill=\"currentColor\"/><circle cx=\"17.5\" cy=\"10.5\" r=\".5\" fill=\"currentColor\"/><circle cx=\"8.5\" cy=\"7.5\" r=\".5\" fill=\"currentColor\"/><circle cx=\"6.5\" cy=\"12.5\" r=\".5\" fill=\"currentColor\"/><path d=\"M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z\"/></svg>",
    "puzzle": "<svg viewBox=\"0 0 24 24\" width=\"14\" height=\"14\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M19.439 7.85c-.049.322.059.648.289.878l1.568 1.568c.47.47.706 1.087.706 1.704s-.235 1.233-.706 1.704l-1.611 1.611a.98.98 0 0 1-.837.276c-.47-.07-.802-.48-.968-.925a2.501 2.501 0 1 0-3.214 3.214c.446.166.855.497.925.968a.979.979 0 0 1-.276.837l-1.61 1.61a2.404 2.404 0 0 1-1.705.707 2.402 2.402 0 0 1-1.704-.706l-1.568-1.568a1.026 1.026 0 0 0-.877-.29c-.493.074-.84.504-1.02.968a2.5 2.5 0 1 1-3.237-3.237c.464-.18.894-.527.967-1.02a1.026 1.026 0 0 0-.289-.877l-1.568-1.568A2.402 2.402 0 0 1 1.998 12c0-.617.236-1.234.706-1.704L4.23 8.77c.24-.24.581-.353.917-.303.515.077.877.528 1.073 1.01a2.5 2.5 0 1 0 3.259-3.259c-.482-.196-.933-.558-1.01-1.073-.05-.336.062-.676.303-.917l1.525-1.525A2.402 2.402 0 0 1 12 1.998c.617 0 1.234.236 1.704.706l1.568 1.568c.23.23.556.338.877.29.493-.074.84-.504 1.02-.968a2.5 2.5 0 1 1 3.237 3.237c-.464.18-.894.527-.967 1.02Z\"/></svg>",
    "sparkle": "<svg viewBox=\"0 0 24 24\" width=\"14\" height=\"14\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z\"/></svg>",
    "tabPickerList": "<svg class=\"tab-picker-icon\" width=\"15\" height=\"15\" viewBox=\"0 0 16 16\" fill=\"none\" aria-hidden=\"true\"><path d=\"M2.5 4h11M2.5 8h11M2.5 12h7\" stroke=\"currentColor\" stroke-width=\"1.6\" stroke-linecap=\"round\"/></svg>",
    "tabPickerCaret": "<svg class=\"tab-picker-caret\" width=\"10\" height=\"10\" viewBox=\"0 0 12 12\" fill=\"none\" aria-hidden=\"true\"><path d=\"M3 4.5L6 7.5L9 4.5\" stroke=\"currentColor\" stroke-width=\"1.6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></svg>",
    "readingMeter": "<svg class=\"reading-meter-svg\" width=\"18\" height=\"18\" viewBox=\"-12 -12 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><line class=\"rs-seg rs-seg-1\" x1=\"2.67\" y1=\"8.635\" x2=\"-6.81\" y2=\"-7.925\"/><line class=\"rs-seg rs-seg-2\" x1=\"-6.81\" y1=\"-7.925\" x2=\"5.95\" y2=\"-8.365\"/><line class=\"rs-seg rs-seg-3\" x1=\"5.95\" y1=\"-8.365\" x2=\"-1.73\" y2=\"0.275\"/><path class=\"rs-seg rs-seg-4\" d=\"M -6.69 0.715 C -7.29 2.755 -6.876 4.582 -6.01 5.875\"/><path class=\"rs-seg rs-seg-5\" d=\"M -6.01 5.875 C -5.144 7.169 -3.17 8.595 -1.49 8.475\"/><circle class=\"rs-seg rs-seg-6\" cx=\"5.23\" cy=\"0.795\" r=\"0.84\"/></svg>",
    "textareaExpand": "<svg viewBox=\"-12 -12 24 24\" width=\"15\" height=\"15\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><line x1=\"7.64\" y1=\"-9.28\" x2=\"-7.56\" y2=\"-9.28\"/><line x1=\"7.64\" y1=\"9.28\" x2=\"-7.56\" y2=\"9.28\"/><line x1=\"0\" y1=\"-2\" x2=\"0\" y2=\"-6\"/><line x1=\"0\" y1=\"-7.315\" x2=\"-3.45\" y2=\"-5.155\"/><line x1=\"0\" y1=\"-7.315\" x2=\"3.45\" y2=\"-5.155\"/><line x1=\"0\" y1=\"2\" x2=\"0\" y2=\"6\"/><line x1=\"0\" y1=\"7.315\" x2=\"-3.45\" y2=\"5.155\"/><line x1=\"0\" y1=\"7.315\" x2=\"3.45\" y2=\"5.155\"/></svg>",
    "textareaCollapse": "<svg viewBox=\"-12 -12 24 24\" width=\"15\" height=\"15\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><line x1=\"7.6\" y1=\"0\" x2=\"-7.6\" y2=\"0\"/><line x1=\"-0.05\" y1=\"-2.685\" x2=\"-0.05\" y2=\"-9.965\"/><line x1=\"-0.09\" y1=\"-2.685\" x2=\"-3.45\" y2=\"-4.845\"/><line x1=\"0.09\" y1=\"-2.685\" x2=\"3.45\" y2=\"-4.845\"/><line x1=\"-0.05\" y1=\"2.685\" x2=\"-0.05\" y2=\"9.965\"/><line x1=\"-0.09\" y1=\"2.685\" x2=\"-3.45\" y2=\"4.845\"/><line x1=\"0.09\" y1=\"2.685\" x2=\"3.45\" y2=\"4.845\"/></svg>",
    "wrench": "<svg width=\"14\" height=\"14\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z\"></path></svg>",
    "checkOFF": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"3\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><polyline points=\"19.08 5 10.28 18.44 5.12 12.4\"/><line stroke=\"currentColor\" stroke-linecap=\"round\" stroke-linejoin=\"round\" fill=\"none\" x1=\"12.540566\" y1=\"8.525305\" x2=\"18.379432\" y2=\"13.554701\"/></svg>"
};
// END GENERATED GLOBAL SVGS

// ==========================================
// ✨ 頁尾觸底標記渲染引擎（支援單一 SVG 字串或陣列依序鋪滿）
// ==========================================
window.getEndMarkerHtml = function(extraClass = '') {
    const cls = extraClass ? `sys-end-marker ${extraClass}` : 'sys-end-marker';
    return `<div class="${cls}" aria-hidden="true"></div>`;
};

window.syncEndMarkers = function(root = document) {
    const raw = GLOBAL_SVGS.endMarker;
    const svgs = Array.isArray(raw)
        ? raw.filter(item => typeof item === 'string' && item.trim())
        : (typeof raw === 'string' && raw.trim() ? [raw] : []);

    const scope = root && typeof root.querySelectorAll === 'function' ? root : document;
    const markers = scope.classList?.contains('sys-end-marker')
        ? [scope]
        : Array.from(scope.querySelectorAll('.sys-end-marker'));
    if (markers.length === 0) return;

    const patternKey = svgs.join('||');
    markers.forEach((el) => {
        if (svgs.length === 0) {
            el.innerHTML = '';
            delete el.dataset.endMarkerCount;
            delete el.dataset.endMarkerKey;
            return;
        }
        const width = el.clientWidth;
        if (width <= 0) return;

        const style = getComputedStyle(el);
        const itemSize = parseFloat(style.getPropertyValue('--end-marker-size')) || 14;
        const gapSize = parseFloat(style.getPropertyValue('--end-marker-gap')) || 5;
        const step = Math.max(4, itemSize + gapSize);
        const count = Math.max(1, Math.floor((width + gapSize) / step));

        if (Number(el.dataset.endMarkerCount) === count && el.dataset.endMarkerKey === patternKey) {
            return;
        }

        let html = '';
        for (let i = 0; i < count; i++) {
            html += `<span class="sys-end-marker-item">${svgs[i % svgs.length]}</span>`;
        }
        el.innerHTML = html;
        el.dataset.endMarkerCount = String(count);
        el.dataset.endMarkerKey = patternKey;
    });
};

window.TEXT_SCALE_SIZES = ['100%', '110%', '125%'];

window.syncTextScaleButtonUI = function() {
    const sizes = window.TEXT_SCALE_SIZES;
    const rawIdx = Number.isInteger(window.currentTextScale) ? window.currentTextScale : 0;
    const idx = Math.min(Math.max(rawIdx, 0), sizes.length - 1);
    const label = sizes[idx] || '100%';

    const modalScaleBtn = document.getElementById('modal-text-scale-btn');
    if (modalScaleBtn) {
        modalScaleBtn.setAttribute('data-tooltip', `字體 ${label}`);
        modalScaleBtn.setAttribute('aria-label', `調整全站字體：${label}`);
    }

    const scaleBtn = document.querySelector('#fullscreen-menu .menu-sys-btn[data-sys-role="text-scale"]')
        || document.querySelector('#fullscreen-menu .menu-sys-btn[onclick*="toggleTextScale"]');
    if (!scaleBtn) return;
    scaleBtn.classList.toggle('is-scaled', idx > 0);
    scaleBtn.setAttribute('aria-label', `調整全站字體：${label}`);
    const valEl = scaleBtn.querySelector('#menu-text-scale-label, .menu-sys-scale-val');
    if (valEl) valEl.textContent = label;
    scaleBtn.querySelectorAll('.menu-sys-scale-dot').forEach((dot, i) => {
        dot.classList.toggle('is-on', i <= idx);
    });
};

window.initMenuFooterControls = function() {
    const menuFooter = document.querySelector('#fullscreen-menu .fullscreen-nav-footer');
    if (!menuFooter) return;

    const scaleBtn = menuFooter.querySelector('.menu-sys-btn[onclick*="toggleTextScale"]');
    if (scaleBtn) {
        scaleBtn.dataset.sysRole = 'text-scale';
        scaleBtn.innerHTML = `${GLOBAL_SVGS.textScale}<span class="menu-sys-scale-stack"><span class="menu-sys-scale-val" id="menu-text-scale-label">100%</span><span class="menu-sys-scale-dots" aria-hidden="true"><span class="menu-sys-scale-dot is-on"></span><span class="menu-sys-scale-dot"></span><span class="menu-sys-scale-dot"></span></span></span>`;
    }

    const sysBtn = menuFooter.querySelector('.menu-sys-btn[onclick*="showSystemReloadModal"]');
    if (sysBtn) {
        sysBtn.dataset.sysRole = 'sys-control';
        sysBtn.innerHTML = `${GLOBAL_SVGS.sysControl}<span class="menu-sys-text-full">系統管理</span><span class="menu-sys-text-short" aria-hidden="true">系統</span><span class="menu-sys-chev" aria-hidden="true">${GLOBAL_SVGS.chevronRight}</span>`;
    }

    const pwaBtn = menuFooter.querySelector('#menu-pwa-install-btn, .menu-sys-btn[data-sys-role="pwa-install"]');
    if (pwaBtn) {
        pwaBtn.dataset.sysRole = 'pwa-install';
        pwaBtn.innerHTML = `${GLOBAL_SVGS.download}<span class="menu-sys-text-full">安裝 App</span><span class="menu-sys-text-short" aria-hidden="true">安裝</span>`;
    }

    window.syncTextScaleButtonUI();
};

window.initStaticEndMarkers = function() {
    const footer = document.querySelector('footer');
    if (footer && !footer.querySelector('.sys-end-marker')) {
        footer.insertAdjacentHTML('beforeend', window.getEndMarkerHtml('is-footer-marker'));
    }
    const menuFooter = document.querySelector('#fullscreen-menu .fullscreen-nav-footer');
    if (menuFooter && !menuFooter.querySelector('.sys-end-marker')) {
        menuFooter.insertAdjacentHTML('beforeend', window.getEndMarkerHtml('is-menu-marker'));
    }
    window.syncEndMarkers(document);
};

// ==========================================
// ✨ 全域狀態標籤系統 (支援快速擴充與互斥群組)
// ==========================================
// 二維陣列設計：
// 1. 內層陣列代表「互斥群組」，排越前面的優先級越高 (例如 UPDATED 贏過 NEW)
// 2. 外層陣列代表「全域排序」，排越前面的 Tag 會顯示在卡片越左邊
// 將 MAJOR 與 HOTFIX 放在最前面，確保它們不會被其他標籤蓋掉
// BEGIN GENERATED STATUS GROUPS
window.STATUS_LIST = [
    [
        "MAJOR",
        "HOTFIX",
        "FIX",
        "LATEST",
        "FEATURE",
        "NEW",
        "UPDATED",
        "REFACTOR",
        "PATCH",
        "STABLE",
        "ARCHIVED"
    ],
    [
        "WIP"
    ],
    [
        "OC"
    ],
    [
        "FANART"
    ],
    [
        "DEV"
    ]
];
// END GENERATED STATUS GROUPS

