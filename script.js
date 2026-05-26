// ======================================================
// 1. VARIAVEIS GLOBAIS
// ======================================================
let vehicles = []; 
let activeRowId = null;
let chartPie = null;
let trafficLights = []; 

// Variáveis do Mapa
let mapScale = 1;
let mapPos = { x: 0, y: 0 };
let isDraggingMap = false;
let startPosMap = { x: 0, y: 0 };

// ======================================================
// 2. INICIALIZAÇÃO E LISTENERS
// ======================================================
window.onload = function() {
    const saved = localStorage.getItem('traffic_master_v3_backup');
    if (saved) {
        try {
            const data = JSON.parse(saved);
            if((data.vehicles && data.vehicles.length > 0) || (data.trafficLights && data.trafficLights.length > 0)) {
                if(confirm("🔄 Dados encontrados. Restaurar?")) safeRestore(data);
                else initFresh();
            } else initFresh();
        } catch(e) { console.error(e); initFresh(); }
    } else initFresh();

    document.addEventListener('keydown', handleGlobalKeydown);
    
    const vKey = document.getElementById('input-key');
    if(vKey) vKey.addEventListener('keydown', (e) => { if(e.key === 'Enter') addVehicle(); });

    ['input-flow', 'input-flow-from', 'input-flow-to'].forEach(id => {
        const el = document.getElementById(id);
        if(el) el.addEventListener('keydown', (e) => { if(e.key === 'Enter') addFlow(); });
    });

    window.addEventListener('beforeunload', (e) => {
        if (vehicles.length > 0 || trafficLights.length > 0) { e.preventDefault(); e.returnValue = ''; }
    });

    // Inicializa Mapa se houver backup de imagem
    initMapState();
};

function initFresh() {
    const d = document.getElementById('report-date');
    if(d) d.valueAsDate = new Date();
    document.getElementById('table-body').innerHTML = '';
}

// ======================================================
// 3. FUNÇÕES ÚTEIS
// ======================================================
function sanitizeString(str) {
    if(!str) return "";
    return str.toString().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().replace(/\s+/g, "_").replace(/[^a-zA-Z0-9_\-]/g, ""); 
}

function timeToSeconds(str) {
    if(!str) return 0;
    const [h, m] = str.split(':').map(Number);
    return (h * 3600) + (m * 60);
}

// ======================================================
// 4. LÓGICA DE CONTAGEM E FLUXO
// ======================================================
function addVehicle() {
    const n = document.getElementById('input-vehicle').value.trim();
    const k = document.getElementById('input-key').value.trim().toLowerCase();
    if(!n || !k) return alert("Preencha nome e tecla.");
    if(vehicles.some(v => v.key === k)) return alert("Tecla em uso.");
    vehicles.push({name:n, key:k});
    document.getElementById('input-vehicle').value = '';
    document.getElementById('input-key').value = '';
    document.getElementById('input-vehicle').focus();
    updateVehicleList();
    autoSave();
}

function updateVehicleList() {
    const html = vehicles.map(v => `<span class="tag"><b>${v.name}</b> [${v.key.toUpperCase()}]</span>`).join('');
    document.getElementById('vehicle-list').innerHTML = html;
    document.getElementById('active-vehicle-list').innerHTML = html;
}

function finishSetup() {
    if(vehicles.length === 0) return alert("Adicione veículos antes de começar.");
    document.getElementById('setup-panel').classList.add('hidden');
    document.getElementById('count-panel').classList.remove('hidden');
    const tr = document.getElementById('table-header');
    tr.innerHTML = '<th>Rota / Horário</th>';
    vehicles.forEach(v => tr.innerHTML += `<th>${v.name}</th>`);
    tr.innerHTML += '<th>Total</th>';
    setTimeout(() => document.getElementById('input-flow').focus(), 100);
}

function addFlow() {
    const elName = document.getElementById('input-flow');
    const elFrom = document.getElementById('input-flow-from');
    const elTo = document.getElementById('input-flow-to');
    let name = elName.value.trim();
    const from = elFrom.value.trim();
    const to = elTo.value.trim();
    if(!name && from && to) name = `${from} -> ${to}`;
    if(!name && !from && !to) return alert("Preencha o nome ou a rota.");
    const now = new Date().toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'});
    createRow(name, now, "", new Array(vehicles.length).fill(0), false, from, to);
    elName.value = ''; elFrom.value = ''; elTo.value = ''; elName.focus();
    autoSave();
}

function createRow(name, start, end, counts, isLocked, from, to) {
    const tbody = document.getElementById('table-body');
    const rid = 'row-' + Math.random().toString(36).substr(2, 9);
    const tr = document.createElement('tr');
    tr.id = rid;
    tr.setAttribute('data-from', from);
    tr.setAttribute('data-to', to);
    tr.onclick = (e) => { if(e.target.tagName !== 'INPUT') setActiveRow(rid); };

    let sumoInfo = `
        <div class="flow-sumo-info">
            <input type="text" class="sumo-mini-input" value="${from}" placeholder="Origem" onchange="updateFlowRoute('${rid}', 'from', this.value)" onclick="event.stopPropagation()">
            <span>&rarr;</span>
            <input type="text" class="sumo-mini-input" value="${to}" placeholder="Destino" onchange="updateFlowRoute('${rid}', 'to', this.value)" onclick="event.stopPropagation()">
        </div>`;

    let cells = `
        <td>
            <div class="flow-cell-wrapper">
                <div class="flow-header">
                    <button class="btn-icon" onclick="deleteRow('${rid}', event)">🗑️</button>
                    <button class="btn-icon lock-btn" onclick="toggleLock('${rid}', event)">${(end||isLocked)?'🔒':'🔓'}</button>
                    <span class="flow-name" contenteditable="true" onblur="updateFlowRoute('${rid}', 'name', this.innerText)">${name}</span>
                </div>
                ${sumoInfo}
                <div class="flow-times">
                    Início: <input type="time" class="time-input start-time" value="${start}" onchange="autoSave()">
                    Fim: <input type="time" class="time-input end-time" value="${end}" onchange="autoSave()">
                </div>
            </div>
        </td>`;

    vehicles.forEach((v, i) => {
        cells += `<td>
            <div class="counter-box" id="${rid}-${v.key}" data-raw="${counts[i]||0}" onclick="increment('${rid}', '${v.key}', event)">
                <span class="key-hint">${v.key.toUpperCase()}</span>
                <span class="count-val">0</span>
            </div>
        </td>`;
    });

    cells += `<td class="total-cell">0</td>`;
    tr.innerHTML = cells;
    tbody.prepend(tr);
    if(end || isLocked) tr.classList.add('locked-row');
    if(!isLocked) setActiveRow(rid);
    updateRowTotals(rid);
}

function updateFlowRoute(rid, field, value) {
    const tr = document.getElementById(rid);
    if (!tr) return;
    if (field === 'from') tr.setAttribute('data-from', value.trim());
    else if (field === 'to') tr.setAttribute('data-to', value.trim());
    autoSave();
}

function increment(rid, key, e) {
    if(e) e.stopPropagation();
    const tr = document.getElementById(rid);
    if(tr.classList.contains('locked-row')) return;
    const box = document.getElementById(`${rid}-${key}`);
    let val = parseInt(box.getAttribute('data-raw'));
    if(document.getElementById('subtract-mode').checked) { if(val > 0) val--; } else { val++; }
    box.setAttribute('data-raw', val);
    box.style.transform = "scale(0.9)";
    setTimeout(() => box.style.transform = "scale(1)", 100);
    updateRowTotals(rid);
    setActiveRow(rid);
    autoSave();
}

function updateRowTotals(rid) {
    const tr = document.getElementById(rid);
    const factor = parseFloat(document.getElementById('input-factor').value) || 1;
    let sum = 0;
    tr.querySelectorAll('.counter-box').forEach(box => {
        const raw = parseInt(box.getAttribute('data-raw'));
        const final = Math.round(raw * factor);
        box.querySelector('.count-val').innerText = final;
        sum += final;
    });
    tr.querySelector('.total-cell').innerText = sum;
}

function updateAllTables() { document.querySelectorAll('#table-body tr').forEach(tr => updateRowTotals(tr.id)); }

// ======================================================
// 5. EXPORTAÇÃO
// ======================================================
function exportSumoCSV() {
    const rows = document.querySelectorAll('#table-body tr');
    if(rows.length === 0) return alert("Nada para exportar.");
    let csv = ["fluxo_id", "origem", "destino", "inicio", "fim"];
    vehicles.forEach(v => csv.push(sanitizeString(v.name))); 
    let csvContent = csv.join(",") + "\n";
    rows.forEach(tr => {
        let rowData = [sanitizeString(tr.querySelector('.flow-name').innerText), sanitizeString(tr.getAttribute('data-from')), sanitizeString(tr.getAttribute('data-to')), tr.querySelector('.start-time').value, tr.querySelector('.end-time').value];
        tr.querySelectorAll('.counter-box').forEach(box => rowData.push(box.querySelector('.count-val').innerText));
        csvContent += rowData.join(",") + "\n";
    });
    downloadFile(csvContent, "dados_sumo_v3.csv");
}

function exportGeneralCSV() {
    let csv = ["Fluxo;Origem;Destino;Inicio;Fim;" + vehicles.map(v=>v.name).join(";") + ";Total"];
    document.querySelectorAll('#table-body tr').forEach(tr => {
        let counts = [];
        tr.querySelectorAll('.counter-box').forEach(b => counts.push(b.querySelector('.count-val').innerText));
        csv.push(`${tr.querySelector('.flow-name').innerText};${tr.getAttribute('data-from')||""};${tr.getAttribute('data-to')||""};${tr.querySelector('.start-time').value};${tr.querySelector('.end-time').value};${counts.join(";")};${tr.querySelector('.total-cell').innerText}`);
    });
    downloadFile("\uFEFF"+csv.join("\n"), "relatorio_geral.csv");
}

function downloadFile(content, filename) {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8;' });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
}

// ======================================================
// 6. CONTROLES DA INTERFACE
// ======================================================
function deleteRow(rid, e) {
    e.stopPropagation();
    if(confirm("Apagar linha?")) { document.getElementById(rid).remove(); autoSave(); }
}

function toggleLock(rid, e) {
    e.stopPropagation();
    const tr = document.getElementById(rid);
    tr.classList.toggle('locked-row');
    const isLocked = tr.classList.contains('locked-row');
    tr.querySelector('.lock-btn').innerText = isLocked ? '🔒' : '🔓';
    const endInput = tr.querySelector('.end-time');
    if(isLocked && !endInput.value) endInput.value = new Date().toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'});
    autoSave();
}

function setActiveRow(rid) {
    if(activeRowId) document.getElementById(activeRowId)?.classList.remove('active-row');
    activeRowId = rid;
    document.getElementById(rid)?.classList.add('active-row');
}

function handleGlobalKeydown(e) {
    if(e.target.tagName === 'INPUT' || e.target.contentEditable === "true") return;
    if(e.key === ' ') { e.preventDefault(); const cb = document.getElementById('subtract-mode'); cb.checked = !cb.checked; toggleModeStyle(); return; }
    if(e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); moveSelection(e.key === 'ArrowDown' ? 1 : -1); return; }
    const v = vehicles.find(veh => veh.key === e.key.toLowerCase());
    if(v && activeRowId) increment(activeRowId, v.key);
}

function moveSelection(dir) {
    const rows = Array.from(document.querySelectorAll('#table-body tr'));
    if(!rows.length) return;
    let currentIdx = activeRowId ? rows.findIndex(r => r.id === activeRowId) : -1;
    let nextIdx = (currentIdx + dir + rows.length) % rows.length;
    setActiveRow(rows[nextIdx].id);
}

function toggleModeStyle() { document.body.classList.toggle('subtract-mode', document.getElementById('subtract-mode').checked); }

function switchTab(id) {
    document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
    document.getElementById(id).classList.add('active');
    if(id === 'tab-dashboard') updateDashboard();
}

function reconfigureKeys() {
    let newVehicles = JSON.parse(JSON.stringify(vehicles));
    for(let i=0; i<newVehicles.length; i++) {
        let k = prompt(`Nova tecla para ${newVehicles[i].name}:`, newVehicles[i].key);
        if(k) newVehicles[i].key = k.toLowerCase().trim(); else return;
    }
    vehicles = newVehicles;
    autoSave(); location.reload();
}

function clearAllData() { if(confirm("⚠️ APAGAR TUDO?")) { localStorage.clear(); location.reload(); } }

function autoSave() {
    const state = { vehicles, date: document.getElementById('report-date').value, location: document.getElementById('input-location').value, factor: document.getElementById('input-factor').value, trafficLights, flows: [] };
    document.querySelectorAll('#table-body tr').forEach(tr => {
        let counts = []; tr.querySelectorAll('.counter-box').forEach(b => counts.push(b.getAttribute('data-raw')));
        state.flows.push({ name: tr.querySelector('.flow-name').innerText, from: tr.getAttribute('data-from'), to: tr.getAttribute('data-to'), start: tr.querySelector('.start-time').value, end: tr.querySelector('.end-time').value, counts, locked: tr.classList.contains('locked-row') });
    });
    localStorage.setItem('traffic_master_v3_backup', JSON.stringify(state));
    const s = document.getElementById('save-status');
    if(s) { s.style.display = 'inline'; setTimeout(() => s.style.display = 'none', 1000); }
}

function safeRestore(data) {
    vehicles = data.vehicles; trafficLights = data.trafficLights || [];
    finishSetup(); renderTLS();
    document.getElementById('report-date').value = data.date;
    document.getElementById('input-location').value = data.location;
    document.getElementById('input-factor').value = data.factor || 1;
    [...data.flows].reverse().forEach(f => createRow(f.name, f.start, f.end, f.counts, f.locked, f.from, f.to));
    updateAllTables();
}

// ======================================================
// 7. DASHBOARD E XML
// ======================================================
function updateDashboard() {
    if(typeof Chart === 'undefined') return;
    const data = vehicles.map(() => 0);
    document.querySelectorAll('#table-body tr').forEach(tr => {
        tr.querySelectorAll('.counter-box').forEach((box, i) => data[i] += parseInt(box.querySelector('.count-val').innerText));
    });
    const ctx = document.getElementById('chart-pie').getContext('2d');
    if(chartPie) chartPie.destroy();
    chartPie = new Chart(ctx, { type: 'doughnut', data: { labels: vehicles.map(v => v.name), datasets: [{ data, backgroundColor: ['#007bff','#28a745','#dc3545','#ffc107','#17a2b8'] }] }, options: { responsive: true, maintainAspectRatio: false } });
}

function exportSumoXML() {
    let xml = '<?xml version="1.0" encoding="UTF-8"?>\n<routes>\n';
    vehicles.forEach(v => xml += `    <vType id="${sanitizeString(v.name)}" vClass="passenger"/>\n`);
    document.querySelectorAll('#table-body tr').forEach(tr => {
        const from = sanitizeString(tr.getAttribute('data-from')), to = sanitizeString(tr.getAttribute('data-to'));
        if (!from || !to) return;
        tr.querySelectorAll('.counter-box').forEach((box, i) => {
            const count = parseInt(box.querySelector('.count-val').innerText);
            if (count > 0) xml += `    <flow id="${sanitizeString(tr.querySelector('.flow-name').innerText)}_${i}" type="${sanitizeString(vehicles[i].name)}" begin="${timeToSeconds(tr.querySelector('.start-time').value)}" end="${timeToSeconds(tr.querySelector('.end-time').value)}" number="${count}" from="${from}" to="${to}"/>\n`;
        });
    });
    xml += '</routes>';
    downloadFile(xml, "rotas.rou.xml");
}

// ======================================================
// 8. SEMÁFOROS (TLS)
// ======================================================
function addTLS() { trafficLights.push({ id: "", type: "static", phases: [{duration: 31, state: "GGrr"}, {duration: 4, state: "yyrr"}] }); renderTLS(); autoSave(); }
function renderTLS() {
    const container = document.getElementById('tls-list-container');
    container.innerHTML = trafficLights.map((tls, i) => `
        <div class="tls-card">
            <button onclick="deleteTLS(${i})">🗑️</button>
            <input type="text" value="${tls.id}" onchange="updateTLS(${i}, 'id', this.value)" placeholder="ID TLS">
            ${tls.phases.map((p, pi) => `<div class="phase-row"><input type="number" value="${p.duration}" onchange="updatePhase(${i},${pi},'duration',this.value)"><input type="text" value="${p.state}" onchange="updatePhase(${i},${pi},'state',this.value)"></div>`).join('')}
            <button onclick="addPhase(${i})">+ Fase</button>
        </div>`).join('');
}
function updateTLS(i, f, v) { trafficLights[i][f] = v; autoSave(); }
function updatePhase(ti, pi, f, v) { trafficLights[ti].phases[pi][f] = v; autoSave(); }
function addPhase(ti) { trafficLights[ti].phases.push({duration: 5, state: "rrrr"}); renderTLS(); }
function deleteTLS(i) { trafficLights.splice(i, 1); renderTLS(); autoSave(); }
function exportTLSXML() {
    let xml = '<additional>\n' + trafficLights.map(t => `  <tlLogic id="${t.id}" type="${t.type}" programID="1">\n` + t.phases.map(p => `    <phase duration="${p.duration}" state="${p.state}"/>`).join('\n') + '\n  </tlLogic>').join('\n') + '\n</additional>';
    downloadFile(xml, "semaforos.add.xml");
}

function exportSumoConfig() {
    const mapName = prompt("Nome do .net.xml?", "mapa.net.xml");
    let xml = `<configuration><input><net-file value="${mapName}"/><route-files value="rotas.rou.xml"/></input></configuration>`;
    downloadFile(xml, "simulacao.sumocfg");
}

// ======================================================
// 10. LÓGICA DO MAPA (ZOOM E ARRASTE) - CORRIGIDA
// ======================================================
function toggleMap() {
    const modal = document.getElementById('map-modal');
    if (!modal) return;
    modal.style.display = (modal.style.display === 'flex') ? 'none' : 'flex';
}

function loadMapImage(event) {
    const file = event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function() {
        const img = document.getElementById('map-display');
        img.src = reader.result;
        img.style.display = 'block';
        document.getElementById('map-placeholder').style.display = 'none';
        mapScale = 1; mapPos = { x: 0, y: 0 };
        updateMapTransform();
        localStorage.setItem('traffic_master_map_img', reader.result);
    };
    reader.readAsDataURL(file);
}

function updateMapTransform() {
    const img = document.getElementById('map-display');
    if (img) img.style.transform = `translate(${mapPos.x}px, ${mapPos.y}px) scale(${mapScale})`;
}

function initMapState() {
    const mapBody = document.querySelector('.map-modal-body');
    if (!mapBody) return;

    mapBody.addEventListener('wheel', (e) => {
        e.preventDefault();
        const delta = e.deltaY > 0 ? 0.9 : 1.1;
        mapScale = Math.min(Math.max(0.1, mapScale * delta), 10);
        updateMapTransform();
    }, { passive: false });

    mapBody.addEventListener('mousedown', (e) => {
        isDraggingMap = true;
        startPosMap = { x: e.clientX - mapPos.x, y: e.clientY - mapPos.y };
    });

    window.addEventListener('mousemove', (e) => {
        if (!isDraggingMap) return;
        mapPos.x = e.clientX - startPosMap.x;
        mapPos.y = e.clientY - startPosMap.y;
        updateMapTransform();
    });

    window.addEventListener('mouseup', () => isDraggingMap = false);

    const saved = localStorage.getItem('traffic_master_map_img');
    if (saved) {
        const img = document.getElementById('map-display');
        img.src = saved; img.style.display = 'block';
        document.getElementById('map-placeholder').style.display = 'none';
    }
}