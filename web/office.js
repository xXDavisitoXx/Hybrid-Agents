import { t } from './i18n.js';
export function roomBounds(x, y, endX, endY) {
    const clamp = (n, max) => Math.max(0, Math.min(n, max - 1));
    x = clamp(x, W);
    endX = clamp(endX, W);
    y = clamp(y, H);
    endY = clamp(endY, H);
    return { x: Math.min(x, endX), y: Math.min(y, endY), width: Math.abs(x - endX) + 1, height: Math.abs(y - endY) + 1 };
}
// The world is drawn in integer pixels. Only the actors change between frames.
export const OFFICE_WIDTH = 45, OFFICE_HEIGHT = 20;
const T = 24, W = OFFICE_WIDTH, H = OFFICE_HEIGHT, ink = '#252238', shadow = '#33203a40';
const swatches = ['#bb97ff', '#49d6bd', '#ff948b', '#79b6ff', '#f2bf57', '#fc89bc', '#97ce75', '#65d5ed', '#cb83f3', '#ff9860', '#90aaff', '#71ddac'];
const hair = ['#733c52', '#343045', '#a44d35', '#533344', '#362935', '#df9246', '#765037', '#49486b', '#5b3257', '#985254', '#494057', '#c47a43'];
const skin = ['#ffcf9f', '#c98059', '#f6bb94', '#94503d', '#f3bb84', '#ffe0bb'];
const choose = (arr, n) => arr[n % arr.length];
function box(c, x, y, w, h, color) { c.fillStyle = color; c.fillRect(x, y, w, h); }
function panel(c, x, y, w, h, color, border = ink) {
    box(c, x, y, w, h, border);
    box(c, x + 1, y + 1, w - 2, h - 2, color);
}
function text(c, s, x, y, color = '#faf7ef', size = 9) {
    c.font = 'bold ' + size + 'px monospace';
    c.textAlign = 'center';
    c.fillStyle = color;
    c.fillText(s, x, y);
}
function actor(c, id, step, back, action) {
    const n = id % 12, coat = swatches[n], face = choose(skin, n), cut = hair[n];
    const r = (...a) => box(c, ...a);
    r(-10, -3, 20, 5, shadow);
    r(-7, -5, 14, 6, ink);
    r(-6, -5, 5, step ? 4 : 5, '#485174');
    r(1, -5, 5, step ? 5 : 4, '#485174');
    r(step ? -6 : 1, -1, 5, 1, '#e1d4ce');
    c.save();
    if (step)
        c.translate(0, -1);
    panel(c, -8, -14, 16, 10, coat);
    r(-6, -6, 12, 1, shadow);
    r(-1, -12, 2, 7, shadow);
    for (const x of [-10, 6]) {
        const y = action && (x > 0 || step) ? -15 : -11;
        panel(c, x, y, 5, 7, coat);
        r(x + 1, y + 4, 3, 3, face);
    }
    if (n % 3 === 0) {
        panel(c, -10, -24, 20, 14, cut);
    }
    panel(c, -9, -26, 18, 14, cut);
    panel(c, -7, -28, 14, 5, cut);
    r(-8, -24, 16, 4, cut);
    r(-6, -26, 8, 2, '#ffffff25');
    if (n % 4 === 2) {
        panel(c, 2, -31, 6, 5, cut);
        r(3, -27, 4, 1, coat);
    }
    if (n % 4 === 1) {
        r(-10, -25, 19, 3, coat);
        r(-9, -25, 12, 1, '#ffffff77');
    }
    if (!back) {
        r(-7, -21, 14, 8, face);
        r(-5, -13, 10, 1, face);
        r(-7, -21, 14, 1, '#a850453d');
        r(-7, -22, 4, 3, cut);
        r(3, -22, 4, 2, cut);
        if (!(n % 2))
            r(-5, -22, 5, 2, cut);
        for (const x of [-5, 3]) {
            if (n % 3 === 1)
                panel(c, x - 1, -19, 5, 4, '#927a84');
            r(x, -18, 2, 3, ink);
            r(x, -18, 1, 1, 'white');
        }
        r(-1, -14, 2, 1, '#a25553');
        r(-2, -11, 4, 2, '#fff2dc');
    }
    else {
        r(-6, -16, 12, 2, '#0002');
        r(-3, -13, 6, 2, face);
    }
    if (action === 'ceo') {
        r(-7, -32, 14, 5, '#ffc450');
        for (const x of [-7, -1, 5])
            r(x, -35, 2, 4, '#ffeaa0');
        r(-6, -28, 12, 1, '#b97431');
        r(-1, -31, 2, 2, '#fffadd');
    }
    c.restore();
}
export function portrait(id, ceo = false) {
    const el = document.createElement('canvas');
    el.width = 36;
    el.height = 36;
    const c = el.getContext('2d');
    box(c, 0, 0, 36, 36, swatches[id] + '30');
    c.translate(18, 37);
    actor(c, id, false, false, ceo ? 'ceo' : false);
    return el;
}
function furniture(c, kind, x, y) {
    c.save();
    c.translate(x, y);
    const r = (...a) => box(c, ...a), p = (...a) => panel(c, ...a);
    r(2, 17, 22, 6, shadow);
    switch (kind) {
        case 'plant':
            p(5, 8, 14, 13, '#c8734e');
            p(4, 7, 16, 5, '#efaa75');
            r(7, 12, 3, 7, '#eb976b');
            for (const [a, b, col] of [[5, -8, '#28536a'], [11, -16, '#337e67'], [1, -5, '#317962'], [14, -7, '#3f9468'], [6, 0, '#2c694f']]) {
                r(a + 3, b - 3, 4, 16, col);
                r(a, b, 10, 9, col);
                r(a + 2, b, 5, 3, '#83c968');
            }
            break;
        case 'books':
            p(0, -13, 24, 34, '#925747');
            r(1, -12, 22, 3, '#ebad73');
            for (let j = 0; j < 2; j++) {
                r(2, -8 + j * 13, 20, 11, '#4e3947');
                for (let i = 0; i < 5; i++) {
                    r(3 + i * 4, -6 + j * 13 + i % 2, 3, 9 - i % 2, choose(['#df7862', '#6fbfb1', '#f6ca7b', '#8b8bca', '#d2998f'], i + j));
                    r(3 + i * 4, -1 + j * 13, 3, 1, '#fff5');
                }
                r(1, 3 + j * 13, 22, 2, '#d99560');
            }
            break;
        case 'lamp':
            p(5, 16, 14, 5, '#a7654e');
            p(10, -6, 4, 23, '#f8b364');
            p(3, -11, 18, 12, '#ffc465');
            r(5, -9, 14, 7, '#ffe19a');
            r(8, 1, 8, 2, '#fff4bf');
            break;
        case 'executiveChair': p(2, -7, 20, 28, '#502f38', '#d29a52'); p(5, -4, 14, 20, '#814237'); r(0, 12, 4, 8, '#9b5838'); r(20, 12, 4, 8, '#9b5838'); break;
        case 'microphone': p(8, 10, 8, 7, '#414057'); r(11, 1, 2, 10, '#414057'); p(9, -2, 6, 6, '#5fe9b6'); break;
        case 'conferenceScreen': p(0, -12, 96, 39, '#353953'); p(3, -9, 90, 32, '#192840'); for (let i = 0; i < 7; i++) r(8 + i * 12, 18 - i % 3 * 5, 7, 5 + i % 3 * 5, i % 2 ? '#64e2cf' : '#818bfa'); break;
        case 'readingLamp': p(8, 16, 8, 5, '#bc7f40'); p(10, -3, 4, 20, '#bc7f40'); p(3, -10, 18, 14, '#ffd680'); r(5, -8, 14, 9, '#fff0bb'); break;
        case 'speaker': p(4, -11, 16, 33, '#454660'); p(7, -7, 10, 10, '#202133'); p(7, 7, 10, 10, '#202133'); r(10, -4, 4, 4, '#7483a1'); r(10, 10, 4, 4, '#7483a1'); break;
        case 'chair':
            p(5, 9, 15, 12, '#43445f');
            p(3, 3, 18, 13, '#657297');
            r(5, 4, 14, 2, '#959fbb');
            r(6, 13, 12, 2, '#4b5072');
            break;
        case 'box':
            p(2, 0, 21, 21, '#c88855');
            r(3, 1, 19, 7, '#e5af77');
            r(10, 1, 5, 13, '#fde1a0');
            break;
        case 'wall':
            p(0, -8, 24, 30, '#68607b');
            r(1, -7, 22, 7, '#9b93ab');
            r(1, 16, 22, 4, '#403952');
            break;
        case 'desk':
            desk(c, 0, 0, 24);
            break;
        case 'workstation':
        case 'officeDesk':
            desk(c, 0, 0, 48);
            break;
        case 'meetingTable':
            desk(c, 0, 0, 48, 'meeting');
            break;
        case 'coffee':
            p(0, 0, 24, 21, '#8e5d52');
            r(1, 1, 22, 8, '#ffdea8');
            p(4, -11, 16, 18, '#c2c3c4');
            r(6, -6, 12, 11, ink);
            r(9, 0, 6, 4, '#fff2dd');
            r(7, -9, 4, 2, '#f76462');
            break;
        case 'sofa': p(0, -5, 24, 27, '#347a83'); r(3, -3, 18, 4, '#75abb0'); p(2, 7, 20, 13, '#52969a'); r(1, 8, 4, 12, '#285c68'); r(19, 8, 4, 12, '#285c68'); break;
        case 'cabinet': p(1, -12, 22, 34, '#805244'); r(3, -10, 18, 3, '#c98e65'); r(3, 3, 18, 2, '#c98e65'); r(10, -6, 2, 6, '#e3bf87'); r(10, 9, 2, 6, '#e3bf87'); break;
        case 'sideTable': p(2, 4, 20, 8, '#bb805b'); r(4, 12, 3, 10, '#68453d'); r(17, 12, 3, 10, '#68453d'); r(9, 1, 6, 4, '#f2d5a5'); break;
        case 'fridge': p(3, -14, 18, 36, '#b7c8cf'); r(4, 1, 16, 2, '#637889'); r(16, -9, 2, 7, '#687988'); r(16, 6, 2, 8, '#687988'); break;
        case 'microwave': p(2, 0, 20, 20, '#b5b6bf'); p(4, 3, 13, 11, '#42566b'); r(18, 5, 2, 2, '#eab16d'); r(18, 10, 2, 2, '#eab16d'); break;
        case 'counter': p(0, -2, 24, 24, '#86584b'); r(1, -1, 22, 7, '#e1ad7d'); r(4, 11, 2, 6, '#dab083'); r(16, 11, 2, 6, '#dab083'); break;
        case 'tv': p(1, -10, 22, 22, '#36364e'); p(3, -8, 18, 16, '#54749e'); r(5, -6, 14, 4, '#9cc0dc'); r(8, 12, 8, 4, '#4e4c5f'); break;
        case 'camera': p(6, 0, 13, 12, '#46475f'); r(8, 3, 9, 5, '#8bc5d5'); r(11, 12, 3, 8, '#52546d'); break;
        case 'tablet': p(4, 1, 16, 19, '#4d526b'); p(6, 3, 12, 13, '#6faec3'); r(11, 17, 2, 2, '#d7e5df'); break;
        case 'console': p(3, 5, 18, 14, '#52516b'); r(6, 8, 12, 3, '#9dc5dd'); r(7, 14, 3, 2, '#f1ba67'); r(15, 14, 3, 2, '#70d6b4'); break;
        case 'dartboard': p(2, -8, 20, 29, '#654957'); p(5, -4, 14, 15, '#e5c494'); p(7, -2, 10, 11, '#aa4a54'); p(10, 1, 4, 5, '#4a8f80'); break;
        case 'cup': p(5, 3, 14, 17, '#e8e3d8'); r(19, 5, 4, 8, '#e8e3d8'); r(7, 4, 10, 3, '#a16c53'); break;
        case 'arcade': p(2, -13, 20, 35, '#45405c'); p(4, -9, 16, 16, '#293b56'); r(5, -8, 14, 3, '#e4909b'); r(8, 10, 3, 3, '#f4cb70'); r(15, 10, 3, 3, '#67d5bf'); break;
        case 'billiards': p(0, 0, 24, 21, '#83503e'); p(2, 2, 20, 15, '#2b8a65'); r(7, 7, 3, 3, '#f6d46e'); r(14, 10, 3, 3, '#f4eeee'); break;
        case 'glass': p(1, -8, 22, 30, '#647890'); p(3, -6, 18, 24, '#91bdcd'); r(5, -4, 3, 19, '#c8e8ec'); break;
        case 'window': p(1, -8, 22, 30, '#647890'); p(3, -6, 18, 24, '#8dbbd4'); r(3, 5, 18, 2, '#4f6b85'); r(11, -6, 2, 24, '#4f6b85'); break;
        case 'door': p(0, -8, 24, 30, '#867d8b'); p(4, -5, 16, 24, '#90bbcb'); r(5, -4, 3, 21, '#d7e8e8'); break;
        case 'rug': p(1, 1, 22, 21, '#654c72', '#ad8aa5'); p(4, 4, 16, 15, '#806285', '#d2a4ac'); break;
    }
    c.restore();
}
export function objectPreview(kind) {
    const canvas = document.createElement('canvas'); canvas.width = 72; canvas.height = 48;
    const c = canvas.getContext('2d');
    if (['wood', 'tile', 'carpet', 'boardCarpet', 'executiveCarpet'].includes(kind)) {
        const color = kind === 'wood' ? '#d9976f' : kind === 'tile' ? '#c2b9b7' : kind === 'boardCarpet' ? '#425775' : kind === 'executiveCarpet' ? '#713850' : '#9294ab';
        panel(c, 22, 12, 28, 24, color);
        if (kind === 'wood') box(c, 22, 23, 28, 2, '#ad7459');
        else for (const [x, y] of [[26, 16], [39, 27]]) box(c, x, y, 5, 2, '#ffffff55');
    } else if (kind === 'empty' || kind === 'restore') {
        text(c, kind === 'empty' ? '⌫' : '↶', 36, 32, '#f6f7fb', 27);
    } else if (kind === 'sign') {
        panel(c, 8, 15, 56, 20, '#282638', '#787995'); text(c, 'ABC', 36, 29, '#fbf2df');
    } else if (kind === 'boardTable' || kind === 'executiveDesk') desk(c, 5, 25, kind === 'boardTable' ? 144 : 120, kind === 'boardTable' ? 'meeting' : 'desk');
    else furniture(c, kind, kind === 'workstation' || kind === 'officeDesk' || kind === 'meetingTable' || kind === 'conferenceScreen' ? 12 : 24, 25);
    return canvas;
}
function desk(c, x, y, w, style = 'desk') {
    c.save();
    c.translate(x, y);
    const r = (...a) => box(c, ...a), p = (...a) => panel(c, ...a);
    r(2, 17, w, 8, shadow);
    p(0, -2, w, 24, '#8c5142');
    p(0, -3, w, 19, '#dda06c');
    r(1, -2, w - 2, 2, '#ffd7a1');
    r(2, 14, w - 4, 1, '#f1b881');
    r(5, 17, w - 10, 5, '#463044');
    if (style === 'meeting') {
        for (let i = 0; i < Math.floor(w / 24); i++) {
            r(9 + i * 24, 3, 11, 8, '#fff5cc');
            r(11 + i * 24, 5, 6, 1, '#b2a1a1');
        }
    }
    else {
        const mid = w >> 1;
        r(mid - 7, 6, 14, 2, '#705156');
        p(mid - 2, -3, 4, 10, '#525572');
        p(mid - 11, -11, 22, 16, '#474668');
        r(mid - 9, -9, 18, 11, '#23304c');
        for (let i = 0; i < 4; i++)
            r(mid - 7 + i % 2 * 3, -7 + i * 2, [8, 10, 5, 11][i], 1, choose(['#6de7d0', '#b6a1ff', '#5ca7e4'], i));
        r(mid - 7, 10, 14, 4, '#494159');
        r(mid - 6, 11, 12, 1, '#aba8b5');
        if (w > 26) {
            r(6, 4, 10, 7, '#ffefcc');
            r(9, 6, 6, 1, '#b1a4ac');
            p(w - 13, 3, 7, 8, '#f4dbc3');
            r(w - 12, 4, 5, 2, '#623d45');
        }
    }
    c.restore();
}
function windowArt(c, x, y) {
    panel(c, x, y, 64, 33, '#433e63');
    box(c, x + 2, y + 2, 60, 27, '#88bde9');
    box(c, x + 2, y + 13, 60, 14, '#ffc7ad');
    box(c, x + 10, y + 6, 10, 9, '#ffecbb');
    for (let i = 0; i < 10; i++) {
        const h = 4 + (i * 7 + Math.floor(x / 4)) % 12;
        box(c, x + 2 + i * 6, y + 29 - h, 6, h, i % 2 ? '#62729f' : '#8087b1');
        box(c, x + 4 + i * 6, y + 31 - h, 2, 2, '#ffd58a');
    }
    for (const n of [20, 41])
        box(c, x + n, y + 1, 3, 28, '#4e4861');
    box(c, x + 1, y + 29, 62, 3, '#f4c38b');
}
export const isExecutive = (x, y) => x >= 10 && x <= 22 && y <= 8;
export const defaultSigns = [
    { x: 20, y: 11, title: 'SALA DE EQUIPO' }, { x: 5, y: 7, title: 'REUNIONES' },
    { x: 16, y: 7, title: 'DIRECCIÓN' }, { x: 27, y: 7, title: 'VICEPRESIDENCIA' },
    { x: 2, y: 11, title: 'SALA DE JUEGOS' }, { x: 35, y: 7, title: 'CAFETERÍA' },
    { x: 41, y: 7, title: 'DESARROLLO' }, { x: 34, y: 11, title: 'RECEPCIÓN' },
    { x: 41, y: 11, title: 'EDICIÓN' },
];
export const stations = [14, 18].flatMap(y => [12, 16, 20, 24, 28].map(x => [x, y]));
export const executiveStations = [[27, 5], [41, 5], [35, 15], [41, 15]];
const index = (x, y) => x + y * W;
export const destinations = [index(5, 15), index(5, 6), index(29, 15), index(16, 7), index(4, 17), index(35, 6), ...executiveStations.map(([x, y]) => index(x, y))];
const point = (k) => [k % W, Math.floor(k / W)];
export function scene(items) {
    const canvas = document.createElement('canvas');
    canvas.width = W * T + 24;
    canvas.height = H * T + 56;
    const c = canvas.getContext('2d');
    c.translate(12, 40);
    const r = (...a) => box(c, ...a), p = (...a) => panel(c, ...a);
    const blocked = new Set(), props = new Map(), paint = new Map(items.map(i => [index(i.x, i.y), i.kind])), labels = new Map(items.filter(i => i.kind === 'sign').map(i => [index(i.x, i.y), i.text || '']));
    const add = (x, y, k) => props.set(index(x, y), k);
    // Raised shell and staggered floorboards.
    p(-8, -34, W * T + 16, H * T + 45, '#514560');
    r(-6, -32, W * T + 12, 49, '#b4a1ac');
    r(-5, -30, W * T + 10, 5, '#ebccd1');
    r(-5, 9, W * T + 10, 10, '#705768');
    for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
            const k = index(x, y), mode = paint.get(k);
            const floor = ['wood', 'tile', 'carpet', 'boardCarpet', 'executiveCarpet', 'rug'].includes(mode ?? '') ? mode : (x >= 32 && x <= 36 && y <= 8 ? 'tile' : x >= 38 && (y <= 8 || y >= 12) ? 'carpet' : isExecutive(x, y) || x >= 23 && y <= 8 || x < 10 && y >= 12 || x >= 32 && y >= 12 ? 'wood' : 'carpet');
            const X = x * T, Y = y * T;
            if (floor === 'wood') {
                for (let i = 0; i < 3; i++) {
                    r(X, Y + i * 8, 24, 8, '#ad7459');
                    r(X, Y + i * 8, 24, 7, choose(['#d9976f', '#d69269', '#de9e70'], x + y + i));
                    r(X + (y + i) % 2 * 12, Y + i * 8, 1, 7, '#ba8268');
                }
            }
            else if (floor === 'rug') {
                p(X, Y, 24, 24, '#654c72', '#ad8aa5');
                p(X + 3, Y + 3, 18, 18, '#806285', '#d2a4ac');
            }
            else {
                const pale = floor === 'tile', board = floor === 'boardCarpet', executive = floor === 'executiveCarpet';
                r(X, Y, 24, 24, pale ? '#998e96' : board ? '#2d405d' : executive ? '#512c43' : '#737996');
                r(X, Y, 23, 23, pale ? '#c2b9b7' : board ? '#425775' : executive ? '#713850' : (x + y) % 2 ? '#9294ab' : '#9699af');
                r(X + 2, Y + 2, 5, 1, '#ffffff15');
                r(X + 13, Y + 17, 4, 1, '#00000009');
            }
            if (!y || !x || x === W - 1 || y === H - 1)
                blocked.add(k);
        }
    r(0, 0, W * T, 10, shadow);
    for (const x of [25, 118, 258, 351, 444, 580, 675, 808, 952])
        windowArt(c, x, -29);
    function wall(x, y, w, h) {
        p(x * T, y * T - 8, w * T, h * T + 8, '#635875');
        r(x * T + 1, y * T - 7, w * T - 2, h * T - 2, '#ac9caf');
        r(x * T + 1, y * T - 7, w * T - 2, 3, '#e6cad0');
        r(x * T, y * T + h * T, w * T, 4, shadow);
        for (let i = x; i < x + w; i++)
            for (let j = y; j < y + h; j++)
                blocked.add(index(i, j));
    }
    // Architectural fixtures and routes share one grid.
    function block(x, y, w = 1, h = 1) {
        for (let i = x; i < x + w; i++)
            for (let j = y; j < y + h; j++)
                blocked.add(index(i, j));
    }
    function glass(x, y, w, h) {
        const X = x * T, Y = y * T;
        block(x, y, w, h);
        p(X, Y - 6, w * T, h * T + 6, '#52607c');
        r(X + 2, Y - 4, w * T - 4, h * T - 3, '#87b1c6');
        r(X + 2, Y - 4, w * T - 4, 3, '#d2edf1');
        for (let i = 0; i < w; i++)
            for (let j = 0; j < h; j++) {
                r(X + i * T + 4, Y + j * T, 3, 14, '#b4d7df');
                if (w > 1)
                    r(X + i * T, Y - 4, 2, 20, '#566078');
                else
                    r(X, Y + j * T + 15, 24, 2, '#566078');
            }
        r(X, Y + h * T, w * T, 4, shadow);
    }
    function openDoor(x, y, tiles, brass = false) {
        const left = x * T, top = y * T, width = tiles * T;
        const frame = brass ? '#daab64' : '#627b91';
        const highlight = brass ? '#ffe1a0' : '#bde6eb';
        r(left, top, width, T, '#747689');
        r(left, top + T - 5, width, 5, '#4e4b65');
        r(left + 5, top + T - 5, width - 10, 2, highlight);
        for (const jamb of [left, left + width - 5]) {
            p(jamb, top - 6, 5, T + 6, frame);
            r(jamb + 1, top - 5, 3, 3, highlight);
            r(jamb + 1, top + T - 8, 3, 2, highlight);
        }
        // Park the glass leaves against the jambs to show an open passage.
        for (const leaf of [left + 5, left + width - 11]) {
            p(leaf, top - 3, 6, 16, '#7daabc', frame);
            r(leaf + 1, top - 2, 2, 11, highlight);
        }
    }
    function plaque(x, y, title, gold = false) {
        const width = title.length * 6 + 14;
        p(x - width / 2, y - 8, width, 16, '#282638', gold ? '#f5cb76' : '#787995');
        text(c, title, x, y + 3, gold ? '#ffda88' : '#fbf2df');
    }
    function defaultPlaque(tx, ty, x, y, title, gold = false) {
        if (!['sign', 'empty'].includes(paint.get(index(tx, ty)) || '')) plaque(x, y, t(title), gold);
    }
    function rug(x, y, w, h, col, line) {
        p(x, y, w, h, col, '#514759');
        p(x + 4, y + 4, w - 8, h - 8, col, line);
        for (let i = 10; i < w - 6; i += 9)
            for (const j of [7, h - 9])
                r(x + i, y + j, 3, 2, line);
    }
    function sofa(x, y, w, col) {
        block(x, y, w, 1);
        const X = x * T, Y = y * T - 7, L = w * T;
        p(X, Y, L, 30, col);
        r(X + 3, Y + 2, L - 6, 4, '#ffffff48');
        r(X + 4, Y + 12, L - 8, 2, shadow);
        for (let i = 0; i < w; i++)
            r(X + 6 + i * (T - 3), Y + 15, T - 4, 10, '#ffffff21');
        for (const a of [X, X + L - 7])
            p(a, Y + 9, 7, 21, col);
        p(X + 9, Y + 7, 11, 11, '#ebac6c');
        p(X + L - 20, Y + 7, 11, 11, '#de927e');
    }
    function screen(x, y, w, h) {
        p(x, y, w, h, '#353953');
        p(x + 3, y + 3, w - 6, h - 6, '#192840');
        r(x + 6, y + 6, w - 12, 2, '#728fb8');
        for (let i = 0; i < 7; i++) {
            const n = (i * 5) % 11 + 4;
            r(x + 7 + i * 5, y + h - 6 - n, 3, n, i % 2 ? '#64e2cf' : '#818bfa');
        }
        for (let i = 0; i < 4; i++)
            r(x + 44, y + 10 + i * 4, w - 54 - i % 2 * 6, 2, i === 0 ? '#fac780' : '#80a3c6');
    }
    // Brass inlays along the unobstructed central gallery.
    for (const y of [222, 258]) {
        r(0, y, W * T, 2, '#626483');
        r(0, y + 2, W * T, 1, '#c9c5cc');
        for (let x = 10; x < W * T; x += 48)
            r(x, y, 5, 2, '#f1c992');
    }
    for (const x of [10, 22])
        wall(x, 0, 1, 9);
    for (const [x, w] of [[0, 4], [6, 4], [11, 4], [18, 4], [23, 3], [29, 3]])
        glass(x, 8, w, 1);
    openDoor(4, 8, 2);
    openDoor(15, 8, 3, true);
    openDoor(26, 8, 3, true);
    wall(10, 11, 1, 9);
    for (const [x, w] of [[0, 4], [6, 4], [11, 1], [14, 14], [30, 2]])
        glass(x, 11, w, 1);
    openDoor(4, 11, 2);
    openDoor(12, 11, 2);
    openDoor(28, 11, 2);
    defaultPlaque(20, 11, 492, 274, 'SALA DE EQUIPO');
    // Boardroom: ten chairs, camera, wall display, microphones and tablets.
    rug(18, 45, 204, 120, '#425775', '#7ca4bb');
    screen(65, 7, 110, 37);
    block(2, 1, 6);
    p(110, 1, 20, 7, '#36374d');
    r(118, 3, 4, 3, '#60ded7');
    block(1, 1);
    block(7, 1, 2);
    for (const x of [37, 190]) {
        p(x, 11, 13, 31, '#454660');
        for (const y of [15, 29])
            p(x + 3, y, 7, 8, '#202133');
    }
    for (const x of [2, 4, 5, 7])
        for (const y of [2, 5])
            add(x, y, 'chair');
    for (const x of [1, 8])
        add(x, 4, 'chair');
    block(2, 3, 6, 2);
    p(48, 76, 144, 42, '#71453f');
    p(48, 73, 144, 40, '#b27557');
    r(51, 76, 138, 33, '#da9a68');
    r(65, 91, 110, 4, '#875849');
    for (const x of [58, 102, 127, 171]) {
        for (const y of [78, 98]) {
            p(x, y, 13, 9, '#354460');
            r(x + 2, y + 2, 9, 4, '#83cef0');
        }
        p(x + 3, 89, 6, 7, '#414057');
        r(x + 4, 90, 3, 2, '#5fe9b6');
    }
    defaultPlaque(5, 7, 120, 178, 'REUNIONES');
    // Executive suite, with a walnut desk, brass trim and matching visitor sofas.
    rug(282, 32, 228, 143, '#713850', '#ffca78');
    rug(329, 44, 134, 119, '#412f51', '#d5965a');
    for (const x of [11, 21]) {
        add(x, 1, 'lamp');
        add(x, 6, 'plant');
    }
    for (const x of [12, 18])
        sofa(x, 5, 3, '#26665f');
    for (const x of [12, 19]) {
        add(x, 1, 'books');
        add(x + 1, 1, 'books');
    }
    for (const x of [269, 334, 451, 515]) {
        r(x, -28, 8, 56, '#803549');
        r(x + 2, -27, 2, 54, '#bf5b57');
        r(x, 8, 8, 4, '#efbd6e');
    }
    p(358, 0, 76, 24, '#312a40', '#efbe73');
    text(c, '◆  CEO  ◆', 396, 17, '#ffda83', 12);
    // Leather executive chair, gilt frame and reading lights.
    p(377, 32, 38, 34, '#502f38', '#d29a52');
    p(381, 34, 30, 26, '#814237');
    for (const x of [374, 410]) {
        p(x, 49, 8, 19, '#9b5838');
        r(x + 1, 50, 6, 3, '#f8ce77');
    }
    for (const x of [307, 479]) {
        p(x, 66, 8, 25, '#bc7f40');
        p(x - 5, 58, 18, 14, '#ffd680');
        r(x - 3, 60, 14, 9, '#fff0bb');
    }
    block(12, 2, 1, 2);
    block(20, 2, 1, 2);
    block(14, 3, 5);
    p(336, 69, 120, 28, '#6b3f36', '#352137');
    p(336, 67, 120, 23, '#9b5942', '#efb96b');
    r(339, 70, 114, 17, '#7c4638');
    p(366, 72, 60, 14, '#235356', '#dfae64');
    for (const x of [343, 425]) {
        p(x, 51, 25, 18, '#252640', '#dfa85e');
        r(x + 2, 54, 21, 11, '#417796');
        for (let i = 0; i < 4; i++)
            r(x + 5 + i * 4, 63 - i * 2, 2, i * 2 + 1, '#73f1ce');
        r(x + 11, 69, 3, 5, ink);
        r(x + 5, 74, 15, 2, ink);
    }
    r(385, 78, 22, 5, '#c7af91');
    r(340, 92, 112, 2, '#e1a95e');
    defaultPlaque(16, 7, 396, 181, 'DIRECCIÓN', true);
    // The two small studios become one vice-presidential office.
    rug(556, 34, 204, 140, '#56475f', '#e6b977');
    rug(591, 46, 132, 110, '#514058', '#b98265');
    add(24, 1, 'books');
    add(30, 2, 'lamp');
    add(30, 6, 'plant');
    add(26, 3, 'workstation');
    sofa(24, 6, 2, '#326e70');
    p(634, 122, 28, 25, '#553b4b', '#d4a662');
    r(638, 126, 20, 13, '#98634c');
    defaultPlaque(27, 7, 648, 181, 'VICEPRESIDENCIA', true);
    // Five evenly spaced desks per row fill the enlarged team room.
    for (const y of [304, 400]) {
        rug(265, y, 480, 55, '#575d7c', '#9daac7');
    }
    for (const [x, y] of stations)
        add(x, y - 1, 'workstation');
    // Game lounge: TV and console, two arcade cabinets, darts and billiards.
    rug(12, 302, 215, 164, '#54456e', '#b982b3');
    block(1, 13, 4, 1);
    p(25, 301, 91, 36, '#25243a');
    r(29, 305, 83, 27, '#6052a1');
    for (let i = 0; i < 8; i++) {
        r(32 + i * 10, 325 - i % 3 * 3, 9, 6 + i % 3 * 3, '#63be99');
        r(35 + i * 10, 309 + i % 3 * 3, 2, 2, '#ffe689');
    }
    r(56, 316, 6, 7, '#ef6462');
    r(56, 322, 6, 3, '#4e69d9');
    p(28, 337, 85, 11, '#925747');
    p(57, 334, 27, 9, '#383555');
    r(61, 337, 12, 2, '#9fe4df');
    for (const x of [38, 88]) {
        p(x, 337, 12, 6, '#d6d5e5');
        r(x + 2, 339, 3, 2, ink);
        r(x + 8, 339, 2, 2, '#c34b55');
    }
    sofa(1, 15, 4, '#357884');
    sofa(1, 18, 4, '#357884');
    for (const x of [128, 158]) {
        p(x, 300, 26, 47, '#383659');
        r(x + 2, 302, 22, 5, x === 128 ? '#fa768f' : '#ffc95c');
        p(x + 3, 309, 20, 16, '#18273c');
        text(c, '★', x + 13, 321, '#ffce67', 12);
        r(x + 1, 326, 24, 6, '#7392c2');
        r(x + 6, 323, 3, 6, '#ff727b');
        r(x + 16, 327, 5, 2, '#fadb5c');
    }
    block(5, 13, 3);
    for (const [radius, col] of [[15, ink], [12, '#f0c897'], [9, '#b94855'], [6, '#287668'], [3, '#fff1c8'], [1, '#c23b49']]) {
        for (let j = -radius; j <= radius; j++) {
            const h = Math.floor(Math.sqrt(radius * radius - j * j));
            r(208 - h, 321 + j, h * 2 + 1, 1, col);
        }
    }
    block(8, 13);
    block(6, 16, 4, 2);
    c.save();
    c.translate(20, 0);
    p(124, 384, 94, 48, '#995039');
    p(130, 389, 82, 37, '#268460');
    r(132, 391, 78, 2, '#165943');
    for (const x of [128, 169, 208])
        for (const y of [387, 422])
            r(x, y, 6, 6, ink);
    for (const [i, col] of ['#ffda63', '#f3675f', '#5378ee', '#fff5dc', '#f99132', ink].entries()) {
        r(182 + i % 2 * 6, 399 + i * 3, 5, 5, col);
        r(183 + i % 2 * 6, 400 + i * 3, 1, 1, '#fff');
    }
    r(146, 405, 5, 5, '#fffbdd');
    r(130, 437, 80, 2, '#ffd7a3');
    c.restore();
    defaultPlaque(2, 11, 51, 274, 'SALA DE JUEGOS');
    // The old vice-presidential suite is now the café; the other offices stay free.
    wall(31, 0, 1, 9);
    wall(31, 11, 1, 9);
    wall(37, 0, 1, 9);
    wall(37, 11, 1, 9);
    for (const x of [32, 38]) {
        glass(x, 8, 2, 1);
        openDoor(x + 2, 8, 2);
        glass(x + 4, 8, x === 38 ? 3 : 1, 1);
        glass(x, 11, 2, 1);
        openDoor(x + 2, 11, 2);
        glass(x + 4, 11, x === 38 ? 3 : 1, 1);
    }
    block(33, 2, 3);
    p(790, 46, 74, 26, '#875a50');
    r(793, 49, 68, 12, '#ffdea8');
    add(33, 2, 'coffee');
    block(33, 4, 3, 2);
    p(790, 103, 76, 45, '#754a41');
    p(794, 107, 68, 34, '#e5af7a', '#f7d8a4');
    for (const x of [804, 828, 850]) {
        p(x, 116, 9, 8, '#fff1d2');
        r(x + 2, 118, 5, 3, '#b67e59');
    }
    for (const x of [32, 36])
        for (const y of [4, 5])
            add(x, y, 'chair');
    defaultPlaque(35, 7, 840, 180, 'CAFETERÍA');
    rug(916, 37, 158, 135, '#58627d', '#9db5d0');
    defaultPlaque(41, 7, 984, 180, 'DESARROLLO');
    add(39, 1, 'books');
    add(43, 2, 'lamp');
    add(39, 6, 'plant');
    add(40, 3, 'workstation');
    p(970, 127, 28, 21, '#54445b', '#889ab8');
    r(974, 131, 20, 10, '#6f83a3');
    for (const x of [35, 41]) {
        const center = x === 35 ? 828 : 984;
        rug((x - 3) * T + 4, 302, x === 41 ? 158 : 110, 164, '#55516f', '#a8a0c5');
        defaultPlaque(x === 35 ? 34 : 41, 11, center, 274, x===35?'RECEPCIÓN':'EDICIÓN');
        add(x === 35 ? 33 : 40, 14, x === 35 ? 'officeDesk' : 'workstation');
        add(x - 2, 17, 'books');
        add(x === 35 ? 36 : 43, 17, 'plant');
        p(center - 14, 388, 28, 21, '#52445c', '#8d99bc');
        r(center - 10, 392, 20, 10, '#687aa0');
    }
    for (const [top, height] of [[-30, 246], [258, 222]]) {
        r(W * T - 6, top, 6, height, '#514560');
        r(W * T - 6, top + 2, 2, height - 4, '#ac9caf');
    }
    for (const [k, v] of paint) {
        if (['tile', 'wood', 'carpet', 'boardCarpet', 'executiveCarpet', 'rug', 'empty'].includes(v))
            props.delete(k);
        else
            props.set(k, v);
    }
    for (const [k, v] of props) {
        const [x, y] = point(k);
        if (v === 'sign') { plaque(x * T + 12, y * T + 12, labels.get(k) || ''); continue; }
        if (v === 'door' && x > 0 && x < W - 1 && y > 0 && y < H - 1) blocked.delete(k); else blocked.add(k);
        if (v === 'boardTable' || v === 'executiveDesk' || v === 'conferenceScreen') {
            const width = v === 'boardTable' ? 6 : v === 'executiveDesk' ? 5 : 4;
            for (let dx = 0; dx < width; dx++) blocked.add(k + dx);
            if (v === 'conferenceScreen') furniture(c, v, x * T, y * T);
            else desk(c, x * T, y * T, width * T, v === 'boardTable' ? 'meeting' : 'desk');
        } else if (v === 'officeDesk') {
            desk(c, x * T + 12, y * T, 48);
            blocked.add(k + 1);
            blocked.add(k + 2);
        }
        else if (v === 'workstation' || v === 'meetingTable') {
            const width = paint.has(k + 1) ? 24 : 48;
            desk(c, x * T, y * T, width, v === 'meetingTable' ? 'meeting' : 'desk');
            if (width === 48)
                blocked.add(k + 1);
        }
        else
            furniture(c, v, x * T, y * T);
    }
    return { canvas, blocked };
}
// Breadth-first search keeps each walk on accessible tiles.
export function path(from, to, blocked) {
    if (from === to || blocked.has(to))
        return [];
    const prev = new Map([[from, -1]]), queue = [from];
    for (let i = 0; i < queue.length; i++) {
        const k = queue[i];
        for (const n of [k + 1, k - 1, k + W, k - W]) {
            if (Math.abs(n % W - k % W) > 1)
                continue;
            if (n < 0 || n >= W * H || prev.has(n) || blocked.has(n))
                continue;
            prev.set(n, k);
            queue.push(n);
            if (n === to) {
                const result = [];
                for (let j = n; j !== from; j = prev.get(j))
                    result.push(j);
                return result.reverse();
            }
        }
    }
    return [];
}
export class OfficeView {
    canvas;
    select;
    paint;
    markRoom;
    c;
    zoom = 1;
    pan = [0, 0];
    people = [];
    edit = false;
    layout = '';
    map;
    timer;
    hold;
    rooms = [];
    roomTool = false;
    showRoomNames = false;
    roomPreview;
    drag = null;
    constructor(canvas, select, paint, markRoom) {
        this.canvas = canvas;
        this.select = select;
        this.paint = paint;
        this.markRoom = markRoom;
        this.canvas = canvas;
        this.c = canvas.getContext('2d');
        this.select = select;
        this.paint = paint;
        this.zoom = 1;
        this.pan = [0, 0];
        this.people = [];
        this.setLayout([]);
        new ResizeObserver(() => this.resize()).observe(canvas);
        this.resize();
        const local = (e) => [e.clientX - canvas.getBoundingClientRect().left, e.clientY - canvas.getBoundingClientRect().top];
        const tile = (e) => {
            const [x, y] = local(e), [ox, oy, s] = this.transform();
            return [Math.floor((x - ox) / s / T), Math.floor((y - oy) / s / T)];
        };
        const hit = (e) => {
            const [x, y] = local(e), [ox, oy, s] = this.transform();
            const a = (x - ox) / s, b = (y - oy) / s;
            return this.people.find(p => Math.abs(p.x - a) < 15 && b < p.y + 4 && b > p.y - 39);
        };
        canvas.addEventListener('contextmenu', e => { e.preventDefault(); const p = hit(e); if (p && !this.edit)
            this.select(p.id, e); });
        canvas.addEventListener('wheel', e => { e.preventDefault(); this.scale(e.deltaY < 0 ? 1.12 : 1 / 1.12); }, { passive: false });
        canvas.onpointerdown = e => {
            if (e.button !== 0)
                return;
            const start = this.edit && this.roomTool ? tile(e) : undefined;
            if (start && (start[0] < 0 || start[0] >= W || start[1] < 0 || start[1] >= H))
                return;
            canvas.setPointerCapture(e.pointerId);
            this.drag = { x: e.clientX, y: e.clientY, pan: this.pan, p: hit(e), tile: start };
            if (start) {
                this.roomPreview = roomBounds(...start, ...start);
                this.draw();
            }
            if (e.pointerType === 'touch' && this.drag.p && !this.edit)
                this.hold = window.setTimeout(() => { if (this.drag?.p)
                    this.select(this.drag.p.id, e); this.drag = null; }, 600);
        };
        canvas.onpointermove = e => {
            if (!this.drag) {
                canvas.style.cursor = this.edit ? 'crosshair' : hit(e) ? 'pointer' : 'grab';
                return;
            }
            if (this.drag.tile) {
                this.roomPreview = roomBounds(...this.drag.tile, ...tile(e));
                this.draw();
                return;
            }
            const dx = e.clientX - this.drag.x, dy = e.clientY - this.drag.y;
            if (Math.hypot(dx, dy) > 4) {
                clearTimeout(this.hold);
                this.drag.moved = true;
                this.pan = [this.drag.pan[0] + dx, this.drag.pan[1] + dy];
                this.draw();
            }
        };
        canvas.onpointercancel = () => { clearTimeout(this.hold); this.drag = null; this.roomPreview = undefined; this.draw(); };
        canvas.onpointerup = e => {
            clearTimeout(this.hold);
            if (this.drag?.tile) {
                const bounds = roomBounds(...this.drag.tile, ...tile(e));
                this.drag = null;
                this.roomPreview = undefined;
                this.draw();
                this.markRoom?.(bounds);
                return;
            }
            if (this.drag && !this.drag.moved) {
                if (this.edit) {
                    const [x, y] = local(e), [ox, oy, s] = this.transform();
                    this.paint(Math.floor((x - ox) / s / T), Math.floor((y - oy) / s / T));
                }
                else if (this.drag.p)
                    this.select(this.drag.p.id, e);
            }
            this.drag = null;
        };
        this.timer = window.setInterval(() => { if (!document.hidden && canvas.clientWidth)
            this.tick(); }, 80);
    }
    resize() {
        const dpr = Math.min(devicePixelRatio, 2);
        this.canvas.width = Math.round(this.canvas.clientWidth * dpr);
        this.canvas.height = Math.round(this.canvas.clientHeight * dpr);
        this.c.setTransform(dpr, 0, 0, dpr, 0, 0);
        this.draw();
    }
    scale(f) { this.zoom = f ? Math.max(.7, Math.min(3, this.zoom * f)) : 1; if (!f)
        this.pan = [0, 0]; this.draw(); }
    transform() {
        const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
        const s = Math.min((w - 24) / (W * T + 24), (h - 24) / (H * T + 56)) * this.zoom;
        return [(w - W * T * s) / 2 + this.pan[0], (h - H * T * s) / 2 + 12 * s + this.pan[1], s];
    }
    setLayout(items) {
        this.layout = JSON.stringify(items);
        this.map = scene(items);
        for (const p of this.people)
            p.path = [];
    }
    sync(o, user) {
        if (!this.edit && JSON.stringify(o.items) !== this.layout)
            this.setLayout(o.items);
        if (!this.edit)
            this.rooms = o.rooms ?? [];
        const old = this.people;
        const places = new Set();
        let vicePresidentAssigned = false, vacantOffice = 1;
        this.people = [{ id: 'ceo', avatar: 10, name: user, auto: false }, ...o.agents].map((a, i) => {
            const executive = i > 0 && 'role' in a && /vicepresiden|\bvp\b/i.test(a.role) && !vicePresidentAssigned;
            if (executive)
                vicePresidentAssigned = true;
            const [x, y] = i === 0 ? [16, 5] : executive ? executiveStations[0] : stations[i - 1] || executiveStations[vacantOffice++] || [i - stations.length + 7, 10];
            let home = index(x, y);
            const room = 'room' in a ? this.rooms.find(r => r.id === a.room) : undefined;
            const tiles = room ? Array.from({ length: room.width * room.height }, (_, j) => index(room.x + j % room.width, room.y + Math.floor(j / room.width))) : [];
            if (room)
                home = tiles.find(k => !places.has(k) && !this.map.blocked.has(k)) ?? tiles.find(k => !this.map.blocked.has(k)) ?? tiles[0];
            else if (i > 0)
                while (this.map.blocked.has(home) || places.has(home))
                    home = (home + 1) % (W * H);
            places.add(home);
            const [hx, hy] = point(home);
            const p = old.find(p => p.id === a.id && p.home === home && JSON.stringify(p.room) === JSON.stringify(room) && !this.map.blocked.has(p.k)) || { id: a.id, x: hx * T + 12, y: hy * T + 21, k: home, path: [], rest: 15 + i * 11, busy: false, back: false, say: "" };
            const task = o.tasks.find(t => t.agent === a.id && t.status === 'running');
            if (task && !p.busy) {
                p.path = this.walk(p, home, room);
                p.rest = 0;
            }
            if (!task && p.busy) {
                p.say = 'Listo';
                p.rest = 36;
                p.back = false;
            }
            if (task && p.k === home)
                p.back = true;
            return Object.assign(p, { home, room, busy: !!task, name: a.name, avatar: a.avatar, auto: a.auto });
        });
        this.draw();
    }
    walk(p, goal, room = p.room) {
        if (!room)
            return path(p.k, goal, this.map.blocked);
        const blocked = new Set(this.map.blocked);
        for (let k = 0; k < W * H; k++) {
            const [x, y] = point(k);
            if (x < room.x || x >= room.x + room.width || y < room.y || y >= room.y + room.height)
                blocked.add(k);
        }
        return path(p.k, goal, blocked);
    }
    tick() {
        if (this.edit || matchMedia('(prefers-reduced-motion: reduce)').matches)
            return;
        let active = false;
        for (const p of this.people.slice(1)) {
            if (p.path.length) {
                const [x, y] = point(p.path[0]), dx = x * T + 12 - p.x, dy = y * T + 21 - p.y;
                p.x += Math.sign(dx) * Math.min(4, Math.abs(dx));
                p.y += Math.sign(dy) * Math.min(4, Math.abs(dy));
                p.back = dy < 0;
                p.step = !p.step;
                active = true;
                if (Math.abs(dx) <= 4 && Math.abs(dy) <= 4) {
                    p.k = p.path.shift();
                    if (!p.path.length) {
                        p.back = p.busy;
                        p.step = false;
                    }
                }
            }
            else if (p.busy) {
                active = true;
                p.step = !p.step;
            }
            else if (--p.rest <= 0) {
                const other = this.people[1 + Math.floor(Math.random() * (this.people.length - 1))];
                const visiting = other !== p && Math.random() < .45;
                const goal = p.k !== p.home ? p.home : visiting ? other.k + 1 : choose(destinations, Math.floor(Math.random() * destinations.length));
                const room = p.room;
                const destination = room && p.k === p.home ? index(room.x + Math.floor(Math.random() * room.width), room.y + Math.floor(Math.random() * room.height)) : goal;
                p.path = this.walk(p, destination);
                p.rest = 60 + Math.random() * 110;
                p.say = '';
                active = true;
            }
            else if (!p.say && p.k !== p.home && this.people.some(q => q !== p && Math.abs(q.k - p.k) === 1)) {
                p.say = '¡Hola!';
                active = true;
            }
        }
        if (active)
            this.draw();
    }
    draw() {
        const c = this.c, [ox, oy, s] = this.transform();
        if (s <= 0)
            return;
        c.clearRect(0, 0, this.canvas.width, this.canvas.height);
        c.save();
        c.translate(ox, oy);
        c.scale(s, s);
        c.imageSmoothingEnabled = false;
        c.drawImage(this.map.canvas, -12, -40);
        if (this.edit) {
            for (let x = 0; x < W; x++)
                for (let y = 0; y < H; y++)
                    box(c, x * T, y * T, 23, 23, '#fff2');
        }
        for (const room of [...this.rooms, ...(this.roomPreview ? [this.roomPreview] : [])]) {
            const x = room.x * T, y = room.y * T, w = room.width * T, h = room.height * T;
            box(c, x, y, w, h, '#79ecc51c');
            c.strokeStyle = '#79ecc5';
            c.lineWidth = 2;
            c.strokeRect(x + 1, y + 1, w - 2, h - 2);
            if ((this.edit || this.showRoomNames) && 'name' in room && typeof room.name === 'string') {
                c.save();
                c.beginPath();
                c.rect(x, y, w, h);
                c.clip();
                box(c, x + 2, y + 2, w - 4, 17, '#171924e6');
                text(c, room.name, x + w / 2, y + 14, '#79ecc5', 11);
                c.restore();
            }
        }
        for (const p of [...this.people].sort((a, b) => a.y - b.y)) {
            c.save();
            c.translate(p.x, p.y);
            const ceo = p.id === 'ceo';
            actor(c, p.avatar, p.step, p.back, ceo ? 'ceo' : p.busy || !!p.say);
            const label = ceo ? t('TÚ · CEO') : p.busy ? '•••' : p.say ? t(p.say) : p.name.slice(0, 12);
            const w = Math.max(26, label.length * 6 + 12), bg = p.busy ? '#7ce4bc' : ceo ? '#ffd27d' : p.say ? '#fff5dc' : '#272639ed';
            if (p.k === p.home && !p.path.length)
                c.translate(0, 56);
            panel(c, -w / 2, -51, w, 15, bg);
            box(c, -2, -36, 4, 2, bg);
            text(c, label, 0, -40, p.busy || ceo || p.say ? ink : 'white', 10);
            c.restore();
        }
        c.restore();
    }
}
