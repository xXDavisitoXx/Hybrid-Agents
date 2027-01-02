import { language, languages, setLanguage, t } from './i18n.js';
import { OfficeView, portrait, objectPreview, defaultSigns, OFFICE_WIDTH, OFFICE_HEIGHT } from './office.js';
function el(tag, text = '', cls = '') {
    const e = document.createElement(tag);
    e.className = cls;
    e.textContent = text;
    return e;
}
const by = (id) => document.getElementById(id);
const side = by('side'), board = by('board'), dialog = by('dialog');
const projects = by('projects');
const providerMenu = by('providerMenu'), providerToggle = by('providerToggle'), providerPanel = by('providerPanel');
function localizeShell() {
    document.documentElement.lang = language();
    document.title = 'Hybrid Agents · ' + t('Oficina');
    by('identity').textContent = session?.user ? session.user.name + ' · CEO' : t('Servidor local');
    for (const node of document.querySelectorAll('[data-text],[data-title],[data-aria-label]')) {
        if (node.dataset.text)
            node.textContent = t(node.dataset.text);
        if (node.dataset.title)
            node.title = t(node.dataset.title);
        if (node.dataset.ariaLabel)
            node.setAttribute('aria-label', t(node.dataset.ariaLabel));
    }
}
let session, office, project = 0, controller, notice;
let connections = [], sideTab = 'agents';
const health = new Map();
function notify(msg) {
    const box = by('toast');
    clearTimeout(notice);
    box.hidden = false;
    box.textContent = msg;
    notice = setTimeout(() => box.hidden = true, 4500);
}
function report(e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (dialog.open) {
        dialog.querySelector('.error')?.remove();
        dialog.append(el('div', msg, 'error'));
    }
    else
        notify(msg);
}
window.addEventListener('unhandledrejection', e => report(e.reason));
function button(label, action, cls = '') {
    const b = el('button', label, cls);
    b.type = 'button';
    b.onclick = action;
    return b;
}
function languagePicker(onChange) {
    const select = el('select');
    for (const [code, name] of Object.entries(languages)) {
        const option = new Option(name, code);
        option.lang = code;
        select.add(option);
    }
    select.value = language();
    select.onchange = () => {
        setLanguage(select.value);
        localizeShell();
        renderPalette();
        onChange();
        document.querySelector('[data-language-picker]')?.focus();
    };
    select.dataset.languagePicker = '';
    return label(t('Idioma'), select);
}
function row(...children) { const node = el('div', '', 'row'); node.append(...children); return node; }
function modal(title) {
    dialog.replaceChildren();
    const bar = row(el('h2', title), button('×', () => dialog.close()));
    bar.className = 'bar';
    dialog.append(bar);
    if (!dialog.open)
        dialog.showModal();
}
function field(name, value = '', type = 'text') {
    const node = el('input');
    node.type = type;
    node.value = value;
    node.required = true;
    node.name = name;
    node.placeholder = name;
    return node;
}
function label(text, node) { const l = el('label', text); l.append(node); return l; }
function folderPicker(caption, input, setupCode, fallback = '') {
    const group = el('label', caption), controls = el('div', '', 'folder-field');
    input.id = 'workspace-location';
    group.htmlFor = input.id;
    const picker = el('dialog', '', 'folder-picker'), address = field(t('Ruta absoluta'));
    const current = el('small'), folders = el('div', '', 'folder-list');
    current.setAttribute('role', 'status');
    picker.setAttribute('aria-label', t('Elegir carpeta'));
    let selected = '', sequence = 0;
    const browse = button(t('Examinar…'), () => {
        picker.showModal();
        void open(input.value.trim() || fallback);
    });
    const cancel = button(t('Cancelar'), () => picker.close());
    const choose = button(t('Usar esta carpeta'), () => {
        input.value = selected;
        picker.close();
        input.focus();
    }, 'primary');
    const go = button(t('Ir'), () => void open(address.value.trim()));
    address.setAttribute('aria-label', t('Ruta absoluta'));
    address.onkeydown = e => {
        if (e.key === 'Enter') {
            e.preventDefault();
            go.click();
        }
    };
    picker.onclose = () => { ++sequence; };
    const location = el('div', '', 'folder-field');
    location.append(address, go);
    picker.append(el('h2', t('Elegir carpeta')), location, current, folders, row(cancel, choose));
    const container = el('div');
    controls.append(input, browse);
    container.append(group, controls, picker);
    async function open(path) {
        const ticket = ++sequence;
        address.value = path;
        current.textContent = t('Cargando carpetas…');
        folders.replaceChildren();
        choose.disabled = true;
        const code = setupCode?.value.trim();
        try {
            const listing = code
                ? await api('workspaces', { path, code })
                : await api('workspaces' + (path ? '?path=' + encodeURIComponent(path) : ''));
            if (ticket !== sequence || !picker.open)
                return;
            address.value = selected = listing.path;
            current.textContent = setupCode && !code ? t('Introduce el código de alta para examinar fuera del directorio predeterminado.') : '';
            choose.disabled = false;
            if (listing.parent !== listing.path) {
                folders.append(button(t('Carpeta superior') + ' · ' + listing.parent, () => void open(listing.parent)));
            }
            for (const folder of listing.folders)
                folders.append(button('📁 ' + folder.name, () => void open(folder.path)));
            if (!listing.folders.length)
                folders.append(el('small', t('No hay subcarpetas.')));
        }
        catch (e) {
            if (ticket !== sequence || !picker.open)
                return;
            current.textContent = e instanceof Error ? e.message : String(e);
            if (path)
                folders.append(button(t('Ir al directorio predeterminado'), () => void open('')));
        }
    }
    return container;
}
function form(target, submit, action, ...nodes) {
    const f = el('form'), b = el('button', submit, 'primary');
    f.append(...nodes, b);
    target.append(f);
    f.onsubmit = async (e) => { e.preventDefault(); b.disabled = true; try {
        await action();
    }
    catch (e) {
        report(e);
    }
    finally {
        b.disabled = false;
    } };
}
async function api(url, body, signal) {
    const res = await fetch('/api/' + url, { signal, method: body ? 'POST' : 'GET', headers: { 'X-Hybrid': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (res.status === 204)
        return null;
    const data = await res.json().catch(() => null);
    if (!res.ok) {
        if (res.status === 401 && session?.user)
            location.reload();
        throw Error(typeof data?.error === 'string' ? t(data.error) : t('No se pudo completar la operación ({status})', { status: res.status }));
    }
    return data;
}
const base = { id: '', name: '', avatar: 0, role: 'Asistente', provider: 'llama', connection: '', model: 'Qwen3.5-9B-Q5_K_M', limit: 1024, auto: false, workspace: null };
const view = new OfficeView(by('scene'), id => menu(id), paint, markRoom);
function credentials(target, create = false, draft) {
    const name = field(t('Usuario')), password = field(t('Contraseña'), '', 'password'), code = field(t('Código de la consola'));
    const workspace = field(t('Ruta absoluta'), draft?.workspace ?? (session.setup ? session.office_root : ''));
    const officeName = field(t('Nombre de la oficina'), draft?.officeName ?? '');
    officeName.maxLength = 60;
    password.minLength = 12;
    password.autocomplete = create || session.setup ? 'new-password' : 'current-password';
    name.autocomplete = 'username';
    if (draft) {
        name.value = draft.name;
        password.value = draft.password;
        code.value = draft.code;
    }
    const officePrompt = el('div', '', 'office-prompt');
    officePrompt.append(label(t('Nombre de la oficina'), officeName), el('small', t('Se creará una carpeta con este nombre dentro del directorio de workspaces.')));
    form(target, create ? t('Crear usuario') : session.setup ? t('Crear oficina') : t('Entrar a la oficina'), async () => {
        await api('session', { name: name.value, password: password.value, workspace: workspace.value.trim(), office_name: officeName.value.trim(), code: code.value.trim(), create });
        if (create) {
            dialog.close();
            notify(t('Usuario creado'));
        }
        else
            location.reload();
    }, ...(session.setup ? [label(t('Código de alta inicial'), code)] : []), label(t('Usuario'), name), label(t('Contraseña · mínimo 12 caracteres'), password), ...(session.setup ? [folderPicker(t('Directorio de workspaces para las oficinas'), workspace, code)] : []), ...(create || session.setup ? [officePrompt] : []));
    return () => ({ name: name.value, password: password.value, code: code.value, workspace: workspace.value, officeName: officeName.value });
}
function renderLogin() {
    side.className = 'login';
    side.replaceChildren(el('div', t('Hybrid Agents   /   Acceso'), 'kicker'), el('h1', t('Bienvenido de nuevo')), el('p', t('Inicia sesión para dirigir a tu equipo.')));
    credentials(side);
}
function renderSetup(draft) {
    side.className = 'login';
    side.replaceChildren(el('h1', t('Crea tu oficina')), el('p', t('Introduce el código de la terminal y elige las credenciales de administración.')));
    const readDraft = credentials(side, false, draft);
    side.querySelector('form').prepend(languagePicker(() => {
        renderSetup(readDraft());
        view.setLayout([]);
        view.draw();
    }));
}
async function init() {
    session = await api('session');
    if (!session.user) {
        if (session.setup)
            renderSetup();
        else
            renderLogin();
        view.sync({ name: '', workspace: '', paused: false, revision: 0, items: [], tasks: [], agents: ['Vera', 'Leo', 'Mía', 'Noah', 'Ada', 'Kai'].map((name, i) => ({ ...base, name, id: String(i), avatar: i })) }, 'CEO');
        return;
    }
    localizeShell();
    by('logout').hidden = false;
    for (const key of ['officeControls', 'nav'])
        by(key).hidden = false;
    for (const [id, name] of session.projects)
        projects.add(new Option(name, String(id)));
    connections = await api('connections');
    await openProject(Number(projects.value));
    by('settings').hidden = false;
    providerMenu.hidden = false;
    setInterval(() => { if (!providerPanel.hidden)
        for (const c of connections)
            void refreshHealth(c); }, 30000);
}
function closeProviders() {
    providerPanel.hidden = true;
    providerToggle.setAttribute('aria-expanded', 'false');
}
function updateProviderStatus(c) {
    const dot = document.getElementById('provider-status-' + c.id);
    if (!dot)
        return;
    const state = health.get(c.id) || 'checking';
    dot.className = 'status-dot ' + state;
    dot.setAttribute('aria-label', state === 'ok' ? t('Conectado') : state === 'empty' ? t('Conectado sin modelos') : state === 'error' ? t('Sin conexión') : t('Comprobando'));
}
function openConnectionForm(c) {
    closeProviders();
    providerToggle.focus();
    connectionForm(c);
}
function renderProviders() {
    const check = () => { for (const c of connections)
        void refreshHealth(c); };
    const head = row(el('h2', t('Proveedores · ') + connections.length), button(t('＋ Conexión'), () => openConnectionForm()));
    head.className = 'bar';
    providerPanel.replaceChildren(head);
    if (!connections.length) {
        providerPanel.append(el('p', t('Crea una conexión local o una API para asignarla a tus agentes.')));
        return;
    }
    for (const c of connections) {
        const b = button('', () => openConnectionForm(c), 'provider-card');
        const dot = el('span');
        dot.id = 'provider-status-' + c.id;
        dot.setAttribute('role', 'img');
        const info = el('span', c.name);
        info.append(el('small', c.kind === 'api' ? 'API' : c.kind === 'llama' ? 'llama.cpp' : 'Ollama'), el('small', c.url));
        b.append(dot, info);
        providerPanel.append(b);
        updateProviderStatus(c);
    }
    providerPanel.append(el('small', t('Verde: disponible · Amarillo: comprobando o sin modelos · Rojo: sin conexión')));
    providerPanel.append(button(t('Comprobar conexiones'), check));
}
providerToggle.onclick = () => {
    if (!providerPanel.hidden) {
        closeProviders();
        return;
    }
    renderProviders();
    providerPanel.hidden = false;
    providerToggle.setAttribute('aria-expanded', 'true');
    for (const c of connections)
        void refreshHealth(c);
};
document.addEventListener('click', e => {
    if (e.target instanceof Node && !providerMenu.contains(e.target))
        closeProviders();
});
providerMenu.addEventListener('focusout', e => {
    if (e.relatedTarget instanceof Node && !providerMenu.contains(e.relatedTarget))
        closeProviders();
});
providerMenu.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !providerPanel.hidden) {
        closeProviders();
        providerToggle.focus();
    }
});
async function refreshHealth(c) {
    health.set(c.id, 'checking');
    updateProviderStatus(c);
    try {
        const models = await api('models/' + c.id);
        health.set(c.id, models.length ? 'ok' : 'empty');
    }
    catch {
        health.set(c.id, 'error');
    }
    updateProviderStatus(c);
}
function connectionForm(c = { id: '', name: '', kind: 'ollama', url: 'http://127.0.0.1:11434/api' }) {
    modal(c.id ? t('Editar proveedor') : t('Nuevo proveedor'));
    const name = field(t('Nombre'), c.name), kind = el('select'), url = field(t('URL base'), c.url), key = field(t('Clave API'), '', 'password');
    const presets = [['ollama', 'Ollama local', 'ollama', 'http://127.0.0.1:11434/api'], ['llama', 'llama.cpp local', 'llama', 'http://127.0.0.1:8080/v1'], ['openai', 'OpenAI', 'api', 'https://api.openai.com/v1'], ['claude', 'Claude · API directa', 'api', 'https://api.anthropic.com/v1'], ['gemini', 'Google Gemini · API directa', 'api', 'https://generativelanguage.googleapis.com/v1beta/openai'], ['deepseek', 'DeepSeek · API directa', 'api', 'https://api.deepseek.com'], ['glm', 'GLM · Z.AI', 'api', 'https://api.z.ai/api/paas/v4'], ['alibaba', 'Alibaba Qwen · Model Studio', 'api', 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1'], ['openrouter', 'OpenRouter', 'api', 'https://openrouter.ai/api/v1'], ['nebius', 'Nebius Token Factory', 'api', 'https://api.tokenfactory.nebius.com/v1'], ['together', 'Together AI', 'api', 'https://api.together.ai/v1'], ['groq', 'Groq', 'api', 'https://api.groq.com/openai/v1'], ['fireworks', 'Fireworks AI', 'api', 'https://api.fireworks.ai/inference/v1'], ['mistral', 'Mistral AI', 'api', 'https://api.mistral.ai/v1'], ['meta', 'Meta Llama · vía OpenRouter', 'api', 'https://openrouter.ai/api/v1'], ['custom', 'Otra API compatible', 'api', 'https://example.com/v1']];
    for (const [value, title] of presets)
        kind.add(new Option(t(title), value));
    kind.value = presets.find(([, title, type, address]) => title === c.name && type === c.kind && address === c.url)?.[0] || presets.find(([, , type, address]) => type === c.kind && address === c.url)?.[0] || (c.kind === 'api' ? 'custom' : c.kind);
    kind.onchange = () => { const selected = presets.find(([value]) => value === kind.value); url.value = selected[3]; if (!c.id || !name.value.trim())
        name.value = selected[1]; };
    key.autocomplete = 'new-password';
    key.required = false;
    key.placeholder = c.id ? t('Dejar en blanco para conservar') : kind.value === 'ollama' || kind.value === 'llama' ? t('Opcional para LLM local') : t('Introduce tu clave API');
    kind.addEventListener('change', () => { key.placeholder = kind.value === 'ollama' || kind.value === 'llama' ? t('Opcional para LLM local') : t('Introduce tu clave API'); });
    form(dialog, t('Guardar conexión'), async () => {
        const selected = presets.find(([value]) => value === kind.value);
        await api('connections', { id: c.id, name: name.value.trim(), kind: selected[2], url: url.value.trim(), api_key: key.value });
        connections = await api('connections');
        dialog.close();
        const saved = connections.find(x => x.id === c.id) || connections.at(-1);
        if (saved)
            void refreshHealth(saved);
    }, label(t('Nombre'), name), label(t('Tipo'), kind), label(t('URL base'), url), label(t('Clave API'), key));
    if (c.id)
        dialog.append(button(t('Eliminar conexión'), async () => {
            if (!confirm(t('¿Eliminar esta conexión?')))
                return;
            try {
                await api('connections/' + c.id, {});
                connections = await api('connections');
                health.delete(c.id);
                dialog.close();
            }
            catch (e) {
                report(e);
            }
        }, 'danger'));
}
async function openProject(id) {
    const result = await api('projects/' + id);
    controller?.abort();
    controller = new AbortController();
    project = id;
    projects.value = String(id);
    office = result;
    view.people = [];
    render();
    void listen(id, controller.signal);
}
async function listen(id, signal) {
    while (!signal.aborted) {
        try {
            const next = await api('projects/' + id + '?since=' + office.revision, undefined, signal);
            if (next && !signal.aborted && next.revision > office.revision) {
                office = next;
                render();
            }
        }
        catch {
            if (signal.aborted)
                return;
            notify(t('Conexión perdida. Reconectando…'));
            await new Promise(r => setTimeout(r, 4000));
        }
    }
}
async function change(edit, revision = office.revision) {
    const id = project;
    const next = await api('projects/' + id, { ...edit, revision });
    if (id === project && next.revision >= office.revision) {
        office = next;
        render();
    }
    dialog.close();
}
function render() {
    view.sync(office, session.user.name);
    by('pause').textContent = office.paused ? t('Reanudar cola') : t('Pausar cola');
    renderSide();
    if (!board.hidden)
        tasks();
}
function renderSide() {
    view.showRoomNames = sideTab === 'rooms';
    view.draw();
    const tabs = el('div', '', 'side-tabs');
    for (const [id, title] of [['agents', 'Agentes'], ['rooms', 'Salas']]) {
        const b = button(t(title), () => { sideTab = id; renderSide(); side.querySelector('.side-tabs .active')?.focus(); }, id === sideTab ? 'active' : '');
        b.setAttribute('aria-pressed', String(id === sideTab));
        tabs.append(b);
    }
    side.replaceChildren(tabs);
    if (sideTab === 'rooms') {
        const rooms = view.edit ? drafts.at(-1).rooms : office.rooms ?? [];
        const head = row(el('h2', t('Salas')), button(t('＋ Sala'), () => drawRoom()));
        head.className = 'bar';
        side.append(head);
        if (!rooms.length)
            side.append(el('p', t('Delimita una sala en el editor para agrupar agentes.')));
        for (const room of rooms) {
            const members = office.agents.filter(a => a.room === room.id);
            const card = el('article');
            card.append(el('h3', room.name), el('small', room.width + ' × ' + room.height), el('p', members.map(a => a.name).join(', ') || t('Sin agentes')), button(t('Editar sala'), () => editRoom(room)));
            if (members.length >= 2 && !view.edit)
                card.append(button(t('Tarea de grupo'), () => assignRoom(room, members), 'primary'));
            side.append(card);
        }
        return;
    }
    const running = office.tasks.filter(t => t.status === 'running');
    const head = row(el('h2', t('Equipo · ') + office.agents.length), button(t('＋ Agente'), () => profile()));
    head.className = 'bar';
    side.append(head);
    for (const a of office.agents) {
        const b = button('', () => menu(a.id), 'person'), info = el('span', a.name);
        info.append(el('small', a.role.slice(0, 30)));
        const busy = running.some(t => t.agent === a.id);
        b.append(portrait(a.avatar), info, el('em', busy ? t('En curso') : a.auto ? 'Auto' : t('Estático'), busy || a.auto ? 'on' : ''));
        side.append(b);
    }
    const total = office.tasks.reduce((n, t) => n + (t.tokens ?? 0), 0);
    side.append(button(t('＋ Nueva tarea'), () => assign(), 'primary'), el('div', '', 'bar'), el('small', t('{total} tokens registrados · {running} en curso', { total: total.toLocaleString(language()), running: running.length })), el('small', 'Clic derecho o pulsación larga sobre un personaje para ver opciones.'));
}
function menu(id) {
    if (view.edit)
        return;
    if (id === 'ceo') {
        modal(t('Despacho del CEO'));
        dialog.append(el('p', t('{user} · Dirección de {office}', { user: session.user.name, office: office.name })), button('Asignar tarea', () => assign()), button('Abrir tablero', () => { dialog.close(); tab(true); }));
        return;
    }
    const a = office.agents.find(a => a.id === id);
    if (!a)
        return;
    modal(a.name);
    dialog.append(portrait(a.avatar), el('p', a.role + ' · ' + a.model), button(t('Asignar tarea'), () => assign(id), 'primary'), button(t('Editar personaje y modelo'), () => profile(a)), button(a.auto ? t('Cambiar a estático') : t('Activar modo autónomo'), () => {
        if (!a.auto && !confirm(t('Se iniciarán las tareas pendientes de este agente cuando estén listas. ¿Continuar?')))
            return;
        return change({ op: 'save', agent: { ...a, auto: !a.auto } });
    }), button(t('Ver tareas'), () => { dialog.close(); tab(true); }), button(t('Retirar agente'), () => { if (confirm(t('¿Retirar este personaje?')))
        return change({ op: 'remove', id }); }, 'danger'));
}
function profile(a = base) {
    modal(a.id ? t('Editar agente') : t('Nuevo agente'));
    const name = field(t('Nombre'), a.name), role = field(t('Rol'), a.id ? a.role : t('Asistente')), model = field(t('Modelo'), a.model), limit = field(t('Límite'), String(a.limit), 'number');
    const workspace = field(t('Ruta absoluta'), a.workspace || '');
    workspace.required = false;
    workspace.placeholder = t('Usar el workspace de la oficina');
    limit.min = '64';
    limit.max = '4096';
    const room = el('select');
    room.add(new Option(t('Sin sala'), ''));
    for (const entry of office.rooms ?? [])
        room.add(new Option(entry.name, entry.id));
    room.value = a.room ?? '';
    const provider = el('select'), models = el('select'), avatars = el('div', '', 'avatar');
    let avatar = a.avatar;
    for (let i = 0; i < 12; i++) {
        const b = button('', () => { avatars.querySelector('.active')?.classList.remove('active'); avatar = i; b.classList.add('active'); }, i === avatar ? 'active' : '');
        b.title = t('Avatar ') + (i + 1);
        b.append(portrait(i));
        avatars.append(b);
    }
    provider.add(new Option('llama.cpp · 8080', 'llama'));
    provider.add(new Option('Ollama · 11434', 'ollama'));
    if (session.api)
        provider.add(new Option('API · ' + session.api, 'api'));
    for (const c of connections)
        provider.add(new Option(c.name + ' · ' + (c.kind === 'api' ? 'API' : c.kind), c.id));
    provider.value = a.connection || a.provider;
    if (!provider.value)
        provider.value = 'llama';
    async function discover() {
        const p = provider.value;
        models.replaceChildren(new Option(t('Buscando modelos…'), ''));
        try {
            const list = await api('models/' + p);
            if (p !== provider.value)
                return;
            models.replaceChildren(new Option(t('Modelos disponibles · ') + list.length, ''));
            for (const m of list)
                models.add(new Option(m.name + (m.loaded ? t(' · cargado') : '') + (m.context ? ' · ' + m.context : ''), m.name));
            if (!model.value && list.length)
                model.value = list[0].name;
        }
        catch {
            if (p === provider.value)
                models.replaceChildren(new Option(t('Sin conexión · introduce el modelo'), ''));
        }
    }
    provider.onchange = () => { model.value = ''; void discover(); };
    models.onchange = () => { if (models.value)
        model.value = models.value; };
    void discover();
    form(dialog, t('Guardar agente'), () => change({ op: 'save', agent: { ...a, name: name.value, role: role.value, provider: (connections.find(c => c.id === provider.value)?.kind || provider.value), connection: connections.some(c => c.id === provider.value) ? provider.value : '', model: model.value, avatar, limit: Number(limit.value), workspace: workspace.value.trim() || null, room: room.value || null } }), avatars, label(t('Nombre'), name), label(t('Rol e instrucciones'), role), label(t('Sala'), room), label(t('Proveedor'), provider), models, label(t('Modelo'), model), label(t('Máximo de tokens de salida por tarea'), limit), folderPicker(t('Workspace propio · vacío para usar el de la oficina ({workspace})', { workspace: office.workspace || t('sin asignar') }), workspace, undefined, office.workspace), button('Usar workspace de la oficina', () => workspace.value = ''));
}
function assign(agent = '', parent = '') {
    if (!office.agents.length)
        return profile();
    modal(t('Nueva tarea'));
    const share = el('input');
    share.type = 'checkbox';
    const sharing = label(t('Compartir la entrega y usar el contexto de la sala'), share);
    const who = el('select'), prompt = el('textarea'), before = el('select'), manual = el('select'), dest = el('small');
    for (const a of office.agents)
        who.add(new Option(a.name + ' · ' + a.role, a.id));
    if (agent)
        who.value = agent;
    before.add(new Option(t('Sin dependencia'), ''));
    for (const t of office.tasks)
        if (['pending', 'running', 'done'].includes(t.status))
            before.add(new Option(t.name + ' · ' + t.prompt.slice(0, 42), t.id));
    before.value = parent;
    prompt.required = true;
    prompt.placeholder = t('Describe el resultado que necesitas…');
    manual.add(new Option(t('Autorizar inicio al estar lista'), 'yes'));
    manual.add(new Option(t('Según el modo del agente'), 'no'));
    function destination() {
        const a = office.agents[who.selectedIndex];
        sharing.hidden = !a.room;
        share.checked = false;
        const c = connections.find(c => c.id === a.connection);
        dest.textContent = t('{provider} · {model} · {limit} tokens de salida · Workspace: {workspace}', {
            provider: c?.name || (a.provider === 'api' ? t('Envío externo a {provider}', { provider: session.api }) : a.provider === 'llama' ? 'llama.cpp' : 'Ollama'),
            model: a.model, limit: a.limit, workspace: (a.room && office.workspace ? office.workspace.replace(/\/$/, '') + '/' + office.rooms?.find(r => r.id === a.room)?.name : null) || a.workspace || office.workspace || t('sin asignar')
        }) + (a.provider === 'api' ? t(' · Los archivos leídos se enviarán a esta API') : '');
    }
    who.onchange = destination;
    destination();
    form(dialog, t('Asignar tarea'), async () => {
        await change({ op: 'assign', agent: who.value, prompt: prompt.value, parent: before.value || null, manual: manual.value === 'yes', room: share.checked ? office.agents[who.selectedIndex].room : null });
        notify(t('Tarea asignada. Consulta el tablero de tareas.'));
    }, label(t('Responsable'), who), dest, label(t('Instrucciones'), prompt), label(t('Incluir entrega anterior al finalizar'), before), label(t('Ejecución'), manual), sharing);
}
function assignRoom(room, members) {
    modal(t('Tarea de grupo') + ' · ' + room.name);
    const prompt = el('textarea');
    prompt.required = true;
    const participants = members.map((agent, i) => {
        const input = el('input');
        input.type = 'checkbox';
        input.checked = true;
        return { agent, input, label: label((i + 1) + '. ' + agent.name, input) };
    });
    form(dialog, t('Asignar tarea'), () => change({ op: 'assign_room', room: room.id,
        participants: participants.filter(p => p.input.checked).map(p => p.agent.id), prompt: prompt.value }), el('p', t('Cada participante recibe la entrega anterior y aporta su parte en el orden indicado. Las entregas se comparten en la sala.')), ...participants.map(p => p.label), label(t('Instrucciones'), prompt));
}
const statusText = { running: 'En curso', pending: 'Pendiente', done: 'Completada', failed: 'Error', cancelled: 'Cancelada', interrupted: 'Interrumpida' };
function tasks() {
    board.replaceChildren(el('h2', t('Tareas · ') + office.name));
    if (!office.tasks.length)
        board.append(el('p', t('Aquí aparecerán las tareas que asignes y los resultados de tu equipo.')));
    for (const task of [...office.tasks].reverse()) {
        const box = el('article'), buttons = row(), id = task.id;
        const parent = office.tasks.find(p => p.id === task.parent);
        box.append(el('small', task.name + ' · ' + task.model + ' · ' + t(statusText[task.status]) + (task.tokens != null ? ' · ' + task.tokens + ' tokens' : '')), el('h3', task.prompt));
        const room = office.rooms?.find(r => r.id === task.room);
        if (room)
            box.append(el('small', t('Sala') + ' · ' + room.name));
        if (parent)
            box.append(el('small', t('Depende de {task}', { task: parent.name }) + ' · ' + t(statusText[parent.status])));
        box.append(el('pre', task.status === 'failed' || task.status === 'interrupted' ? t(task.result) : task.result), buttons);
        if (task.status === 'pending' && !task.manual)
            buttons.append(button(t('Iniciar'), () => change({ op: 'start', id })));
        if (task.status === 'running' || task.status === 'pending')
            buttons.append(button(t('Cancelar'), () => change({ op: 'cancel', id })));
        else
            buttons.append(button(t('Eliminar'), () => { if (confirm(t('¿Eliminar esta tarea y su resultado?')))
                return change({ op: 'forget', id }); }));
        if (['done', 'running', 'pending'].includes(task.status))
            buttons.append(button(t('Delegar siguiente paso'), () => assign('', task.id), 'primary'));
        board.append(box);
    }
}
function tab(show) {
    if (view.edit)
        return;
    by('world').hidden = show;
    board.hidden = !show;
    for (const id of ['zoomControls', 'tools', 'pause'])
        by(id).hidden = show;
    by('office').classList.toggle('active', !show);
    by('tasks').classList.toggle('active', show);
    render();
}
by('tasks').onclick = () => tab(true);
by('office').onclick = () => tab(false);
function settings() {
    modal(t('Ajustes'));
    dialog.append(el('p', session.user.name + ' · ' + (session.user.admin ? t('Administración') : t('Usuario de la cuenta')), 'settings-account'));
    dialog.append(el('h3', t('Configuración'), 'settings-heading'), button(t('Idioma') + '  ›', languageSettings, 'settings-item'));
    if (session.user.admin) {
        dialog.append(button(t('Escucha') + '  ›', listenSettings, 'settings-item'));
    }
    dialog.append(button(t('Importar/Exportar') + '  ›', transferSettings, 'settings-item'));
    if (session.user.admin)
        dialog.append(el('h3', t('Administración'), 'settings-heading'), button(t('Crear usuario') + '  ›', () => { modal(t('Crear usuario')); dialog.append(button('← ' + t('Ajustes'), settings, 'settings-back')); credentials(dialog, true); }, 'settings-item'));
    dialog.append(el('h3', t('Cuenta'), 'settings-heading'), button(t('Cerrar sesión'), async () => { await api('logout', {}); location.reload(); }, 'settings-item danger'));
}
function languageSettings() {
    modal(t('Idioma'));
    dialog.append(button('← ' + t('Ajustes'), settings, 'settings-back'), languagePicker(() => {
        view.setLayout(view.edit ? drafts.at(-1).items : office.items);
        render();
        languageSettings();
    }));
}
function listenSettings() {
    modal(t('Escucha'));
    dialog.append(button('← ' + t('Ajustes'), settings, 'settings-back'), el('p', t('Configura dónde escucha el servidor HTTPS. El cambio se aplicará al reiniciar.')));
    const input = field(t('IP y puerto'), session.listen);
    form(dialog, t('Guardar dirección'), async () => {
        if (!input.value.startsWith('127.') && !confirm(t('La aplicación quedará accesible desde la red. ¿Continuar?')))
            return;
        await api('network', { listen: input.value });
        session.listen = input.value;
        dialog.close();
        notify(t('Se aplicará al reiniciar'));
    }, label(t('Dirección IPv4 y puerto'), input));
}
function transferSettings() {
    modal(t('Importar/Exportar'));
    dialog.append(button('← ' + t('Ajustes'), settings, 'settings-back'), el('p', t('Guarda o recupera las oficinas y los perfiles de sus agentes. Las tareas y sus resultados no se incluyen.')));
    dialog.append(button(t('Exportar configuración'), async () => {
        const data = await api('config');
        const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
        const link = el('a');
        link.href = url;
        link.download = 'hybrid-agents-configuracion.json';
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, 'settings-item'));
    const file = el('input');
    file.type = 'file';
    file.accept = '.json,application/json';
    file.hidden = true;
    file.onchange = async () => {
        const selected = file.files?.[0];
        if (!selected)
            return;
        try {
            if (selected.size > 1_048_576)
                throw Error(t('El archivo supera el límite de 1 MB'));
            const data = await selected.text().then(text => {
                try {
                    return JSON.parse(text);
                }
                catch {
                    return null;
                }
            });
            if (!data || typeof data !== 'object' || !('offices' in data) || !Array.isArray(data.offices))
                throw Error(t('Archivo de configuración inválido'));
            const count = data.offices.length;
            if (!confirm(t('Se crearán {count} oficinas nuevas. ¿Importar?', { count })))
                return;
            const created = await api('config', data);
            for (const [id, name] of created)
                projects.add(new Option(name, String(id)));
            await openProject(created[0][0]);
            dialog.close();
            notify(t('Oficinas importadas: {count}', { count: created.length }));
        }
        catch (e) {
            report(e);
        }
        finally {
            file.value = '';
        }
    };
    dialog.append(button(t('Importar configuración'), () => file.click(), 'settings-item'), file);
}
by('settings').onclick = settings;
by('logout').onclick = async () => {
    try {
        await api('logout', {});
        location.reload();
    }
    catch (e) {
        report(e);
    }
};
projects.onchange = () => openProject(Number(projects.value));
by('addProject').onclick = () => {
    modal(t('Crear oficina'));
    const name = field(t('Nombre de la oficina'));
    name.maxLength = 60;
    dialog.append(el('p', t('Directorio de workspaces para las oficinas')), el('p', session.office_root, 'office-root'));
    form(dialog, t('Crear'), async () => {
        const officeName = name.value.trim();
        const id = await api('projects', { name: officeName });
        projects.add(new Option(officeName, String(id)));
        dialog.close();
        await openProject(id);
    }, label(t('Nombre de la oficina'), name));
};
by('workspace').onclick = () => {
    modal(t('Workspace de {office}', { office: office.name }));
    const workspace = field(t('Ruta absoluta de la carpeta'), office.workspace);
    dialog.append(el('p', t('Los agentes sin workspace propio usan esta carpeta. Pueden leer y escribir archivos de texto directamente. La ruta debe existir en el servidor.')));
    form(dialog, t('Guardar workspace'), async () => { await change({ op: 'workspace', workspace: workspace.value }); previewLayout(); }, folderPicker(t('Carpeta de la oficina'), workspace));
};
by('pause').onclick = () => change({ op: 'pause', paused: !office.paused });
by('plus').onclick = () => view.scale(1.2);
by('minus').onclick = () => view.scale(1 / 1.2);
by('reset').onclick = () => view.scale(0);
let drafts = [], initial = '', roomToDraw;
const currentLayout = () => ({ items: office.items, rooms: office.rooms ?? [] });
const catalog = [
    { name: 'Muebles', items: [['desk', 'Escritorio'], ['workstation', 'Puesto de trabajo'], ['officeDesk', 'Mesa de despacho'], ['executiveDesk', 'Escritorio amplio'], ['boardTable', 'Mesa de conferencias'], ['meetingTable', 'Mesa de reuniones'], ['chair', 'Silla'], ['executiveChair', 'Sillón de cuero'], ['sofa', 'Sofá'], ['books', 'Estantería'], ['cabinet', 'Armario'], ['sideTable', 'Mesa auxiliar'], ['box', 'Caja']] },
    { name: 'Electrodomésticos', items: [['coffee', 'Cafetera'], ['fridge', 'Frigorífico'], ['microwave', 'Microondas'], ['counter', 'Encimera'], ['cup', 'Taza']] },
    { name: 'Ocio y tecnología', items: [['tv', 'Pantalla'], ['conferenceScreen', 'Pantalla panorámica'], ['speaker', 'Altavoz'], ['camera', 'Cámara'], ['tablet', 'Tableta'], ['microphone', 'Micrófono'], ['console', 'Consola'], ['arcade', 'Máquina recreativa'], ['billiards', 'Billar'], ['dartboard', 'Diana']] },
    { name: 'Decoración', items: [['plant', 'Planta'], ['lamp', 'Lámpara'], ['readingLamp', 'Lámpara de lectura'], ['sign', 'Cartel']] },
    { name: 'Suelo', items: [['wood', 'Madera'], ['tile', 'Baldosa'], ['carpet', 'Moqueta'], ['boardCarpet', 'Moqueta azul'], ['executiveCarpet', 'Moqueta granate'], ['rug', 'Alfombra']] },
    { name: 'Paredes', items: [['wall', 'Muro'], ['glass', 'Cristal'], ['window', 'Ventana'], ['door', 'Puerta']] },
    { name: 'Edición', items: [['empty', 'Borrar objeto'], ['restore', 'Restaurar original']] },
];
let category = 0, selectedTool = 'desk';
function renderPalette() {
    view.roomTool = selectedTool === 'room';
    by('drawRoom').classList.toggle('active', view.roomTool);
    by('drawRoom').setAttribute('aria-pressed', String(view.roomTool));
    const categories = by('categories'), palette = by('palette');
    categories.replaceChildren();
    palette.replaceChildren();
    catalog.forEach((group, i) => {
        const b = button(t(group.name), () => { category = i; selectedTool = group.items[0][0]; renderPalette(); }, i === category ? 'active' : '');
        b.setAttribute('aria-pressed', String(i === category));
        categories.append(b);
    });
    for (const [kind, key] of catalog[category].items) {
        const name = t(key);
        const b = button('', () => {
            selectedTool = kind;
            view.roomTool = false;
            by('drawRoom').classList.remove('active');
            by('drawRoom').setAttribute('aria-pressed', 'false');
            palette.querySelectorAll('button').forEach(option => {
                const active = option.dataset.kind === kind;
                option.classList.toggle('active', active);
                option.setAttribute('aria-pressed', String(active));
            });
            by('selectedTool').textContent = t('Seleccionado: {tool}', { tool: name });
        }, kind === selectedTool ? 'active' : '');
        b.dataset.kind = kind;
        b.append(objectPreview(kind), el('span', name));
        b.title = name;
        b.setAttribute('aria-label', name);
        b.setAttribute('aria-pressed', String(kind === selectedTool));
        palette.append(b);
    }
    by('selectedTool').textContent = view.roomTool ? t('Arrastra sobre el mapa para delimitar la sala.') : t('Seleccionado: {tool}', { tool: palette.querySelector('button.active')?.textContent || '' });
}
localizeShell();
renderPalette();
function editing(on) {
    view.edit = on;
    by('editor').hidden = !on;
    by('officeControls').hidden = on;
    if (on) {
        initial = JSON.stringify(currentLayout());
        drafts = [currentLayout()];
        notify(t('Selecciona un objeto y pulsa en la cuadrícula para editar cualquier sala.'));
    }
    else {
        roomToDraw = undefined;
        view.setLayout(office.items);
        if (selectedTool === 'room')
            selectedTool = catalog[category].items[0][0];
        renderPalette();
    }
    render();
}
function previewLayout() {
    const draft = drafts.at(-1);
    view.setLayout(draft.items);
    view.rooms = draft.rooms;
    view.draw();
}
function updateRooms(rooms) {
    drafts.push({ ...drafts.at(-1), rooms });
    previewLayout();
    renderSide();
}
function drawRoom(room) {
    if (!view.edit) {
        tab(false);
        editing(true);
    }
    sideTab = 'rooms';
    renderSide();
    roomToDraw = room;
    selectedTool = 'room';
    renderPalette();
}
function replaceRoom(room) {
    const rooms = drafts.at(-1).rooms;
    if (rooms.some(r => r.id !== room.id && room.x < r.x + r.width && r.x < room.x + room.width && room.y < r.y + r.height && r.y < room.y + room.height)) {
        throw Error(t('Los límites de las salas deben estar dentro del mapa y no solaparse'));
    }
    updateRooms(rooms.some(r => r.id === room.id) ? rooms.map(r => r.id === room.id ? room : r) : [...rooms, room]);
}
function markRoom(bounds) {
    if (roomToDraw) {
        const room = drafts.at(-1).rooms.find(r => r.id === roomToDraw?.id);
        if (!room) {
            drawRoom();
            return;
        }
        try {
            replaceRoom({ ...room, ...bounds });
            roomToDraw = undefined;
            selectedTool = catalog[category].items[0][0];
            renderPalette();
        }
        catch (e) {
            report(e);
        }
    }
    else
        roomName({ ...bounds, id: Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join(''), name: '' });
}
function roomName(room) {
    modal(t(room.name ? 'Editar sala' : 'Nueva sala'));
    const name = field(t('Nombre'), room.name);
    name.maxLength = 32;
    form(dialog, t('Guardar sala'), async () => {
        if (!name.value.trim())
            throw Error(t('Nombre inválido'));
        replaceRoom({ ...room, name: name.value.trim() });
        dialog.close();
    }, label(t('Nombre'), name));
    if (room.name)
        dialog.append(button(t('Redibujar límites'), () => { dialog.close(); drawRoom(room); }), button(t('Eliminar sala'), () => {
            updateRooms(drafts.at(-1).rooms.filter(r => r.id !== room.id));
            if (roomToDraw?.id === room.id) {
                roomToDraw = undefined;
                selectedTool = catalog[category].items[0][0];
                renderPalette();
            }
            dialog.close();
        }, 'danger'));
}
function editRoom(room) {
    if (!view.edit) {
        tab(false);
        editing(true);
    }
    roomName(room);
}
by('drawRoom').onclick = () => drawRoom();
function paint(x, y) {
    if (x < 0 || x >= OFFICE_WIDTH || y < 0 || y >= OFFICE_HEIGHT)
        return;
    let signText;
    if (selectedTool === 'sign') {
        const previous = drafts.at(-1).items.find(i => i.x === x && i.y === y && i.kind === 'sign');
        const defaultTitle = defaultSigns.find(i => i.x === x && i.y === y)?.title;
        const entered = prompt(t('Texto del cartel'), previous?.text || (defaultTitle ? t(defaultTitle) : ''));
        if (entered === null)
            return;
        signText = entered.trim();
        if (!signText || Array.from(signText).length > 32 || /[\x00-\x1f\x7f]/.test(signText))
            return notify(t('El cartel debe tener entre 1 y 32 caracteres.'));
    }
    const width = selectedTool === 'boardTable' ? 6 : selectedTool === 'executiveDesk' ? 5 : selectedTool === 'conferenceScreen' ? 4 : selectedTool === 'officeDesk' ? 3 : ['workstation', 'meetingTable'].includes(selectedTool) ? 2 : 1;
    if (x + width > OFFICE_WIDTH)
        return notify(t('Este objeto no cabe en esa zona'));
    const items = drafts.at(-1).items.filter(i => i.x !== x || i.y !== y);
    if (items.some(i => i.y === y && x < i.x + (i.kind === 'boardTable' ? 6 : i.kind === 'executiveDesk' ? 5 : i.kind === 'conferenceScreen' ? 4 : i.kind === 'officeDesk' ? 3 : ['workstation', 'meetingTable'].includes(i.kind) ? 2 : 1) && i.x < x + width))
        return notify(t('Ya hay otro objeto en esas casillas'));
    if (selectedTool !== 'restore')
        items.push({ x, y, kind: selectedTool, ...(signText ? { text: signText } : {}) });
    if (items.length > 200)
        return notify(t('Máximo de 200 cambios por escenario'));
    drafts.push({ ...drafts.at(-1), items });
    previewLayout();
}
by('edit').onclick = () => editing(true);
by('discard').onclick = () => editing(false);
by('undo').onclick = () => { if (drafts.length > 1)
    drafts.pop(); previewLayout(); renderSide(); };
by('save').onclick = async () => {
    if (initial !== JSON.stringify(currentLayout()))
        return notify(t('Otra sesión ha cambiado el escenario. Cancela y revisa los cambios.'));
    await change({ op: 'layout', ...drafts.at(-1) });
    editing(false);
};
init().catch(e => { side.replaceChildren(el('h2', t('No se pudo abrir la oficina')), el('p', String(e)), button(t('Reintentar'), () => location.reload())); });
