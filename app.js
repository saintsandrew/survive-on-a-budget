
(function(){
  // --- Data ---------------------------------------------
  const DEFAULT_ITEMS = [
    { id:'water', name:'Water', cost:5, stock:6, points:5 },
    { id:'food', name:'Food', cost:4, stock:6, points:5 },
    { id:'shelter', name:'Shelter', cost:4, stock:5, points:4 },
    { id:'firstaid', name:'First Aid Kit', cost:3, stock:2, points:3 },
    { id:'blanket', name:'Blanket', cost:2, stock:2, points:3 },
    { id:'phone', name:'Phone', cost:2, stock:3, points:2 },
    { id:'entertain', name:'Entertainment Cards', cost:1, stock:1, points:2 },
    { id:'fishing', name:'Fishing Tool', cost:2, stock:1, points:2 },
  ];

  const state = {
    items: JSON.parse(localStorage.getItem('sob_items')||'null') || DEFAULT_ITEMS,
    groups: [],
    budget: 15,
    draftOrder: [],
    turnIndex: 0,
    turnDirection: 1, // 1 or -1 for snake
    history: [], // for undo
    scenarios: { B:false, C:false, D:false },
  };

  // --- Helpers ------------------------------------------
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));
  const fmt = (n) => Intl.NumberFormat().format(n);

  function saveItemsToLocal(){ localStorage.setItem('sob_items', JSON.stringify(state.items)); }
  function saveState(){ const blob = new Blob([JSON.stringify(state)], {type:'application/json'}); downloadBlob(blob, 'survive_on_budget_state.json'); }
  function loadStateFromFile(file){ const r = new FileReader(); r.onload = () => { Object.assign(state, JSON.parse(r.result)); renderAll(); }; r.readAsText(file); }
  function saveConfig(){ const cfg = { items: state.items, budget: $('#budget').value, numGroups: $('#numGroups').value, draft: $('#draftOrder').value }; const blob = new Blob([JSON.stringify(cfg)], {type:'application/json'}); downloadBlob(blob, 'survive_on_budget_setup.json'); }
  function loadConfig(file){ const r = new FileReader(); r.onload = () => { const cfg = JSON.parse(r.result); state.items = cfg.items || state.items; $('#budget').value = cfg.budget || state.budget; $('#numGroups').value = cfg.numGroups || state.groups.length || 6; $('#draftOrder').value = cfg.draft || 'random'; renderItemsEditor(); }; r.readAsText(file); }
  function downloadBlob(blob, filename){ const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href=url; a.download=filename; a.click(); URL.revokeObjectURL(url); }

  function computeBasePoints(group){
    let pts = 0;
    for(const [id,qty] of Object.entries(group.inventory)){
      const item = state.items.find(i=>i.id===id);
      if(item) pts += (item.points||0) * qty;
    }
    return pts;
  }
  function computeBonusPoints(group){
    let bonus = 0;
    if(state.scenarios.B && (group.inventory['firstaid']||0) > 0) bonus += 3;
    if(state.scenarios.C && (group.inventory['blanket']||0) > 0) bonus += 3;
    if(state.scenarios.D && ((group.inventory['phone']||0) > 0 || (group.inventory['entertain']||0) > 0)) bonus += 2;
    return bonus;
  }

  function totalScore(group){ return computeBasePoints(group) + computeBonusPoints(group); }

  // --- Setup UI ----------------------------------------
  function renderItemsEditor(){
    const tbody = $('#itemsTable tbody');
    tbody.innerHTML = '';
    state.items.forEach((it, idx)=>{
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td><input data-idx="${idx}" data-k="name" value="${it.name}"/></td>
        <td><input type="number" min="0" data-idx="${idx}" data-k="cost" value="${it.cost}"/></td>
        <td><input type="number" min="0" data-idx="${idx}" data-k="stock" value="${it.stock}"/></td>
        <td><input type="number" min="0" data-idx="${idx}" data-k="points" value="${it.points}"/></td>`;
      tbody.appendChild(tr);
    });
  }

  function initGame(){
    // Read setup
    state.budget = parseInt($('#budget').value,10) || 15;
    const n = Math.min(12, Math.max(2, parseInt($('#numGroups').value,10) || 6));

    // Build groups
    state.groups = Array.from({length:n}, (_,i)=>({
      id: `G${i+1}`,
      name: `Group ${i+1}`,
      tokens: state.budget,
      inventory: {},
    }));

    // Draft order
    const orderType = $('#draftOrder').value;
    const idxs = Array.from({length:n}, (_,i)=>i);
    if(orderType==='random') shuffle(idxs);
    state.draftOrder = idxs;
    state.turnIndex = 0; state.turnDirection = 1;

    state.history = [];
    state.scenarios = {B:false, C:false, D:false};

    // Lock items editor values back to state
    const tbodyInputs = $$('#itemsTable tbody input');
    tbodyInputs.forEach(inp=>{
      const idx = parseInt(inp.dataset.idx,10), key = inp.dataset.k;
      let v = inp.value; if(['cost','stock','points'].includes(key)) v = parseInt(v,10)||0;
      state.items[idx][key] = v;
      // Generate id if missing
      if(!state.items[idx].id) state.items[idx].id = slugify(state.items[idx].name)+"_"+idx;
    });
    saveItemsToLocal();

    // Show next sections
    $('#setup').classList.add('hidden');
    $('#draft').classList.remove('hidden');
    $('#trading').classList.remove('hidden');
    $('#scoreboard').classList.remove('hidden');

    renderDraft();
    renderCatalogue();
    renderScoreboard();
    populateTradeSelectors();
  }

  function slugify(s){ return s.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/(^-|-$)/g,''); }
  function shuffle(arr){ for(let i=arr.length-1;i>0;i--){ const j=Math.floor(Math.random()*(i+1)); [arr[i],arr[j]]=[arr[j],arr[i]]; } }

  // --- Draft -------------------------------------------
  function renderDraft(){
    const idx = state.draftOrder[state.turnIndex];
    $('#currentGroupName').textContent = state.groups[idx].name + ` (tokens: ${state.groups[idx].tokens})`;
    $('#draftMode').value = 'snake';
    const seq = state.draftOrder.map(i=> state.groups[i].name).join(' → ');
    $('#draftOrderDisplay').textContent = `Order: ${seq}  (mode: ${$('#draftMode').value})`;
  }

  function nextTurn(){
    const mode = $('#draftMode').value;
    const n = state.draftOrder.length;
    if(mode==='snake'){
      state.turnIndex += state.turnDirection;
      if(state.turnIndex >= n){ state.turnIndex = n-1; state.turnDirection = -1; }
      else if(state.turnIndex < 0){ state.turnIndex = 0; state.turnDirection = 1; }
    } else {
      state.turnIndex = (state.turnIndex + 1) % n;
    }
    renderDraft();
  }

  function pickItem(itemId){
    const idx = state.draftOrder[state.turnIndex];
    const g = state.groups[idx];
    const item = state.items.find(i=>i.id===itemId);
    if(!item) return;
    if(item.stock <= 0){ alert('Out of stock'); return; }
    if($('#costEnforcement').value==='strict' && g.tokens < item.cost){ alert('Not enough tokens'); return; }

    // Record for undo
    state.history.push({ type:'pick', groupIdx: idx, itemId, cost:item.cost });

    // Apply
    item.stock -= 1;
    g.tokens -= item.cost;
    g.inventory[itemId] = (g.inventory[itemId]||0) + 1;

    renderCatalogue();
    renderScoreboard();
    renderDraft();
  }

  function undo(){
    const last = state.history.pop();
    if(!last) return;
    if(last.type==='pick'){
      const g = state.groups[last.groupIdx];
      const item = state.items.find(i=>i.id===last.itemId);
      if(item){ item.stock += 1; }
      g.tokens += last.cost;
      g.inventory[last.itemId] = (g.inventory[last.itemId]||1) - 1;
      if(g.inventory[last.itemId] <= 0) delete g.inventory[last.itemId];
      renderCatalogue();
      renderScoreboard();
      renderDraft();
    } else if(last.type==='trade'){
      // reverse trade
      applyTrade(last.toIdx, last.fromIdx, last.itemB, last.qtyB, last.itemA, last.qtyA, false);
    }
  }

  function renderCatalogue(){
    const host = $('#catalogue');
    host.innerHTML = '';
    state.items.forEach(it=>{
      const card = document.createElement('div');
      card.className = 'item-card';
      const disabled = it.stock<=0 ? 'disabled' : '';
      card.innerHTML = `
        <h4>${it.name}</h4>
        <div class="badges">
          <span class="badge">Cost: ${it.cost}</span>
          <span class="badge">Stock: ${it.stock}</span>
          <span class="badge">Base pts: ${it.points}</span>
        </div>
        <div class="actions" style="margin-top:8px">
          <button ${disabled} data-pick="${it.id}">Pick</button>
        </div>`;
      host.appendChild(card);
    });

    // Wire pick buttons
    $$('button[data-pick]').forEach(btn=> btn.addEventListener('click', e=>{
      pickItem(e.target.getAttribute('data-pick'));
    }));
  }

  // --- Trading & scenarios ------------------------------
  function populateTradeSelectors(){
    const from = $('#tradeFrom'), to = $('#tradeTo');
    from.innerHTML = ''; to.innerHTML = '';
    state.groups.forEach((g, i)=>{
      const opt1 = new Option(g.name, i);
      const opt2 = new Option(g.name, i);
      from.add(opt1); to.add(opt2);
    });
    refreshTradeItems();
  }

  function refreshTradeItems(){
    const fromIdx = parseInt($('#tradeFrom').value||0,10) || 0;
    const toIdx = parseInt($('#tradeTo').value||0,10) || 0;
    const fromSel = $('#tradeFromItem');
    const toSel = $('#tradeToItem');
    fromSel.innerHTML=''; toSel.innerHTML='';

    const gFrom = state.groups[fromIdx];
    const gTo = state.groups[toIdx];

    // From group items
    Object.entries(gFrom.inventory).forEach(([id,qty])=>{
      const it = state.items.find(i=>i.id===id);
      if(qty>0 && it) fromSel.add(new Option(`${it.name} (x${qty})`, id));
    });

    // To group items
    Object.entries(gTo.inventory).forEach(([id,qty])=>{
      const it = state.items.find(i=>i.id===id);
      if(qty>0 && it) toSel.add(new Option(`${it.name} (x${qty})`, id));
    });
  }

  function applyTrade(fromIdx, toIdx, itemA, qtyA, itemB, qtyB, recordHistory=true){
    const gA = state.groups[fromIdx];
    const gB = state.groups[toIdx];
    qtyA = parseInt(qtyA,10)||0; qtyB = parseInt(qtyB,10)||0;

    if(qtyA>0){ if((gA.inventory[itemA]||0) < qtyA) { alert('From-group lacks quantity'); return; } }
    if(qtyB>0){ if((gB.inventory[itemB]||0) < qtyB) { alert('To-group lacks quantity'); return; } }

    if(qtyA===0 && qtyB===0){ alert('Nothing to trade'); return; }

    if(recordHistory){ state.history.push({ type:'trade', fromIdx, toIdx, itemA, qtyA, itemB, qtyB }); }

    if(qtyA>0){ gA.inventory[itemA]-=qtyA; gB.inventory[itemA]=(gB.inventory[itemA]||0)+qtyA; if(gA.inventory[itemA]<=0) delete gA.inventory[itemA]; }
    if(qtyB>0){ gB.inventory[itemB]-=qtyB; gA.inventory[itemB]=(gA.inventory[itemB]||0)+qtyB; if(gB.inventory[itemB]<=0) delete gB.inventory[itemB]; }

    renderScoreboard();
    refreshTradeItems();
  }

  function executeTrade(){
    const fromIdx = parseInt($('#tradeFrom').value,10);
    const toIdx = parseInt($('#tradeTo').value,10);
    if(fromIdx===toIdx){ alert('Choose two different groups'); return; }
    const itemA = $('#tradeFromItem').value; const qtyA = parseInt($('#tradeFromQty').value,10)||0;
    const itemB = $('#tradeToItem').value; const qtyB = parseInt($('#tradeToQty').value,10)||0;
    applyTrade(fromIdx, toIdx, itemA, qtyA, itemB, qtyB, true);
  }

  function applyScenario(code){ state.scenarios[code] = true; renderScoreboard(); }

  // --- Scoreboard --------------------------------------
  function renderScoreboard(){
    // Sort by total desc
    const rows = state.groups.map((g,i)=> ({ idx:i, total: totalScore(g) }))
      .sort((a,b)=> b.total - a.total);

    const tbody = $('#scoreTable tbody');
    tbody.innerHTML = '';

    rows.forEach((row, rank)=>{
      const g = state.groups[row.idx];
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td>${rank+1}</td>
        <td class="editable" data-group-idx="${row.idx}">${g.name}</td>
        <td>${fmt(g.tokens)}</td>
        <td class="items">${renderItemsCell(g)}</td>
        <td>${fmt(computeBasePoints(g))}</td>
        <td>${fmt(computeBonusPoints(g))}</td>
        <td><strong>${fmt(totalScore(g))}</strong></td>`;
      tbody.appendChild(tr);
    });

    // Make names editable
    $$('#scoreTable td.editable').forEach(td=>{
      td.addEventListener('click', ()=>{
        const idx = parseInt(td.dataset.groupIdx,10);
        const current = state.groups[idx].name;
        const nv = prompt('Rename group:', current);
        if(nv){ state.groups[idx].name = nv; renderScoreboard(); renderDraft(); populateTradeSelectors(); }
      });
    });
  }

  function renderItemsCell(g){
    const parts = [];
    Object.entries(g.inventory).forEach(([id,qty])=>{
      const it = state.items.find(x=>x.id===id);
      if(it) parts.push(`${it.name} × ${qty}`);
    });
    return parts.join(', ') || '—';
  }

  function exportCSV(){
    const hdr = ['Rank','Group','TokensLeft','BasePoints','BonusPoints','Total','Inventory'];
    const rows = state.groups.map((g,i)=> ({ idx:i, total: totalScore(g) }))
      .sort((a,b)=> b.total - a.total)
      .map((row, rank)=>{
        const g = state.groups[row.idx];
        return [rank+1, g.name, g.tokens, computeBasePoints(g), computeBonusPoints(g), totalScore(g), JSON.stringify(g.inventory)];
      });
    const csv = [hdr].concat(rows).map(r=> r.join(',')).join('\n');
    const blob = new Blob([csv], {type:'text/csv'});
    downloadBlob(blob, 'survive_on_budget_results.csv');
  }

  // --- Projector view ----------------------------------
  function openProjector(){
    const w = window.open('', '_blank');
    const css = `body{margin:0;font-family:system-ui;-apple-system,Segoe UI,Roboto,Arial,sans-serif;background:#000;color:#fff} table{width:100%;border-collapse:collapse} th,td{padding:12px;border-bottom:1px solid #333;text-align:left} th:nth-child(1),td:nth-child(1){width:46px} th:nth-child(3),td:nth-child(3), th:nth-child(4),td:nth-child(4), th:nth-child(5),td:nth-child(5){text-align:right} header{padding:16px;background:#111;position:sticky;top:0} h1{font-size:1.2rem;margin:0} small{color:#aaa}`;
    const make = ()=>{
      const rows = state.groups.map((g,i)=> ({ idx:i, total: totalScore(g) }))
        .sort((a,b)=> b.total - a.total)
        .map((row, rank)=>{
          const g = state.groups[row.idx];
          return `<tr><td>${rank+1}</td><td>${g.name}</td><td>${computeBasePoints(g)}</td><td>${computeBonusPoints(g)}</td><td><strong>${totalScore(g)}</strong></td></tr>`;
        }).join('');
      w.document.body.innerHTML = `<header><h1>Live Leaderboard</h1><small>Auto-updates every second</small></header><table><thead><tr><th>#</th><th>Group</th><th>Base</th><th>Bonus</th><th>Total</th></tr></thead><tbody>${rows}</tbody></table>`;
    };
    w.document.write(`<html><head><style>${css}</style></head><body></body></html>`);
    w.document.close();
    make();
    const iv = setInterval(()=>{ if(w.closed){ clearInterval(iv);} else { make(); } }, 1000);
  }

  // --- Wiring ------------------------------------------
  function renderAll(){ renderItemsEditor(); renderDraft(); renderCatalogue(); renderScoreboard(); populateTradeSelectors(); }

  document.addEventListener('DOMContentLoaded', ()=>{
    renderItemsEditor();

    $('#addItemBtn').addEventListener('click', ()=>{ state.items.push({ id: 'item_'+Date.now(), name:'New Item', cost:1, stock:1, points:1 }); renderItemsEditor(); });
    $('#initBtn').addEventListener('click', initGame);
    $('#resetAllBtn').addEventListener('click', ()=>{ if(confirm('Reset all progress?')){ localStorage.removeItem('sob_items'); location.reload(); } });
    $('#saveConfigBtn').addEventListener('click', saveConfig);
    $('#loadConfigBtn').addEventListener('click', ()=>{ const inp=document.createElement('input'); inp.type='file'; inp.accept='.json'; inp.onchange=(e)=> loadConfig(e.target.files[0]); inp.click(); });

    $('#nextTurnBtn').addEventListener('click', nextTurn);
    $('#undoBtn').addEventListener('click', undo);

    $('#tradeFrom').addEventListener('change', refreshTradeItems);
    $('#tradeTo').addEventListener('change', refreshTradeItems);
    $('#executeTradeBtn').addEventListener('click', executeTrade);

    $$('.scenario').forEach(btn=> btn.addEventListener('click', ()=> applyScenario(btn.dataset.scenario)) );

    $('#toggleProjectorBtn').addEventListener('click', openProjector);
    $('#exportCsvBtn').addEventListener('click', exportCSV);
    $('#saveStateBtn').addEventListener('click', saveState);
    $('#loadStateBtn').addEventListener('click', ()=>{ const inp=document.createElement('input'); inp.type='file'; inp.accept='.json'; inp.onchange=(e)=> loadStateFromFile(e.target.files[0]); inp.click(); });
  });
})();
