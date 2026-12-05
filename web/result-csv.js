const ResultCsv = (() => {
 const teamNumbers = [1, 2];
 const roles = ['TOP', 'JG', 'MID', 'BOT', 'SUP'];
 const roleNames = [
  ['top', 'トップ'], ['jg', 'jgl', 'jungle', 'ジャングル'],
  ['mid', 'middle', 'ミッド'], ['bot', 'bottom', 'adc', 'ボット'],
  ['sup', 'support', 'utility', 'サポート'],
 ];
 const statKeys = ['kills', 'deaths', 'assists', 'damage'];
 const requiredColumns = ['チーム', '勝敗', '画面内行', '表示名', 'K', 'D', 'A', 'ゴールド'];
 const damageColumns = ['対チャンピオン与ダメージ合計', '対チャンピオン与ダメージ'];
 const matchColumns = ['ゲームID', '試合番号', '試合日', 'モード', '試合時間（秒）'];
 const maxStat = 100000000;

 function readRows(text) {
  let source = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if (!source.endsWith('\n')) source += '\n';
  const field = /(?:"((?:[^"]|"")*)"|([^",\n]*))([,\n])/y;
  const rows = [];
  let row = [];
  let position = 0;
  while (position < source.length) {
   field.lastIndex = position;
   const match = field.exec(source);
   if (!match) throw Error('CSVの引用符や区切りを確認してください。');
   position = field.lastIndex;
   row.push(match[1]?.replaceAll('""', '"') ?? match[2]);
   if (match[3] === '\n') {
    if (row.length !== 1 || row[0].trim()) rows.push(row);
    row = [];
   }
  }
  return rows;
 }

 function number(value, label) {
  if (!value) return null;
  const parsed = Number(value.replaceAll(',', ''));
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(value) || parsed > maxStat) {
   throw Error(`${label}は0以上の整数で指定してください。`);
  }
  return parsed;
 }

 function total(players, key) {
  if (players.some(player => player[key] === null)) return null;
  const value = players.reduce((sum, player) => sum + player[key], 0);
  if (value > maxStat) throw Error('チーム合計が入力範囲を超えています。');
  return value;
 }

 function parse(text) {
  const [header, ...rows] = readRows(text);
  if (!header) throw Error('CSVが空です。');
  const columns = header.map(name => name.trim());
  if (columns.includes('') || new Set(columns).size !== columns.length) {
   throw Error('CSVの列名に空欄や重複があります。');
  }
  const missing = requiredColumns.filter(name => !columns.includes(name));
  if (missing.length) throw Error(`CSVに必要な列がありません（${missing.join('、')}）。`);
  if (rows.length !== 10 || rows.some(row => row.length !== columns.length)) {
   throw Error('ヘッダーと、同じ列数の選手10人分の行を指定してください。');
  }
  const damageHeaders = damageColumns.filter(name => columns.includes(name));
  if (damageHeaders.length > 1) throw Error('対チャンピオン与ダメージの列を1列にしてください。');
  const metadata = matchColumns.filter(name => columns.includes(name)).map(name => {
   const values = new Set(rows.map(row => row[columns.indexOf(name)].trim()).filter(Boolean));
   if (values.size > 1) throw Error(`${name}が異なる行があります。1試合分のCSVを選んでください。`);
   return [...values][0];
  }).filter(Boolean);

  const teams = {1: [], 2: []};
  for (const [index, row] of rows.entries()) {
   const get = name => (row[columns.indexOf(name)] ?? '').trim();
   const team = get('チーム');
   const slot = get('画面内行');
   const name = get('表示名');
   const result = get('勝敗');
   const role = (get('ロール') || get('ポジション') || get('role') || get('position')).normalize('NFKC').toLowerCase();
   const line = `選手行${index + 1}`;
   if (!/^[12]$/.test(team) || !/^[1-5]$/.test(slot) || !name || name.length > 100) {
    throw Error(`${line}のチーム、画面内行、表示名を確認してください。`);
   }
   if (result !== '勝利' && result !== '敗北') throw Error(`${line}の勝敗を確認してください。`);
   const roleSlot = roleNames.findIndex(names => names.includes(role));
   if (role && roleSlot === -1) throw Error(`${line}のロールを確認してください。`);
   teams[team].push({
    slot: Number(slot) - 1, roleSlot, name, result, champion: get('チャンピオン'),
    kills: number(get('K'), `${line}のK`),
    deaths: number(get('D'), `${line}のD`),
    assists: number(get('A'), `${line}のA`),
    gold: number(get('ゴールド'), `${line}のゴールド`),
    damage: number(get(damageHeaders[0]), `${line}の対チャンピオン与ダメージ`),
   });
  }
  const summaries = {};
  for (const team of teamNumbers) {
   const players = teams[team];
   if (players.length !== 5 || new Set(players.map(player => player.slot)).size !== 5) {
    throw Error(`チーム${team}に画面内行1〜5を1行ずつ指定してください。`);
   }
   players.sort((a, b) => a.slot - b.slot);
   const assignedRoles = players.map(player => player.roleSlot).filter(slot => slot >= 0);
   if (new Set(assignedRoles).size !== assignedRoles.length) throw Error(`チーム${team}のロールが重複しています。`);
   const result = players[0].result;
   if (players.some(player => player.result !== result)) {
    throw Error(`チーム${team}内で勝敗が一致していません。`);
   }
   summaries[team] = {result, kills: total(players, 'kills'), gold: total(players, 'gold')};
  }
  if (summaries[1].result === summaries[2].result) throw Error('勝利チームを1つにしてください。');
  return {teams, summaries, metadata, winner: summaries[1].result === '勝利' ? 1 : 2};
 }

 function emptySlot(player, index) {
  return !player.champion && (!player.name.trim() || player.name === `Player ${index + 1}`);
 }

 function suggestSlots(players, lineup = [], registered = [], findChampion = () => undefined) {
  const normalize = value => (value || '').trim().normalize('NFKC').toLowerCase();
  const champion = value => normalize(findChampion(value)?.id || value);
  const slots = players.map(player => player.roleSlot);
  function assign(matches) {
   const candidates = players.map((player, index) => slots[index] >= 0 ? [] :
    roles.flatMap((_, slot) => !slots.includes(slot) && matches(player, slot) ? [slot] : []));
   candidates.forEach(([slot, other], index) => {
    if (slot !== undefined && other === undefined &&
        candidates.filter(options => options.includes(slot)).length === 1) slots[index] = slot;
   });
  }
  const matchesName = (player, name) => normalize(player.name) === normalize(name);
  assign((player, slot) => matchesName(player, lineup[slot]?.name));
  assign((player, slot) => player.champion && champion(player.champion) === champion(lineup[slot]?.champion));
  assign((player, slot) => matchesName(player, registered[slot]?.name) ||
   matchesName(player, registered[slot]?.riotId?.split('#')[0]));
  assign((player, slot) => player.slot === slot);
  const available = roles.flatMap((_, index) => slots.includes(index) ? [] : [index]);
  return slots.map(slot => slot < 0 ? available.shift() : slot);
 }

 function bothTeams(teamOne) {
  return {1: teamOne, 2: teamOne === 'a' ? 'b' : 'a'};
 }

 function completeSlots(slots) {
  return slots?.length === 5 && new Set(slots).size === 5 &&
   slots.every(slot => Number.isInteger(slot) && slot >= 0 && slot < 5);
 }

 function assignSlot(slots, destination, source) {
  const occupant = slots.indexOf(destination);
  const previous = source === null ? null : slots[source];
  if (occupant !== -1) slots[occupant] = previous;
  if (source !== null) slots[source] = destination;
 }

 function apply(state, data, teamOne, slots, findChampion = () => undefined) {
  if (!['a', 'b'].includes(teamOne) || !teamNumbers.every(team => completeSlots(slots[team]))) {
   throw Error('各選手を異なる選手枠に割り当ててください。');
  }
  const next = structuredClone(state);
  const ids = bothTeams(teamOne);
  let importedDamage = false;
  let keptDamage = false;
  for (const team of teamNumbers) {
   const destination = next.teams[ids[team]];
   for (const stat of ['kills', 'gold']) {
    const value = data.summaries[team][stat];
    if (value !== null) destination[stat] = value;
   }
   data.teams[team].forEach((player, index) => {
    const slot = slots[team][index];
    const target = destination.players[slot];
    if (destination.playerProfile && target.name !== player.name) {
     destination.playerProfile.slots[slot] = null;
    }
    target.name = player.name;
    if (player.champion) target.champion = findChampion(player.champion)?.id || player.champion;
    keptDamage ||= player.damage === null && target.damage !== null;
    for (const stat of statKeys) {
     if (player[stat] !== null) target[stat] = player[stat];
    }
    importedDamage ||= player.damage !== null;
   });
  }
  if (importedDamage && keptDamage && !damageColumns.includes(state.damageLabel)) {
   throw Error('集計対象が未確認のダメージが残っています。既存のダメージ欄を空にするか、全選手分の対チャンピオン与ダメージを含むCSVを選んでください。');
  }
  next.winner = ids[data.winner];
  if (importedDamage) next.damageLabel = damageColumns[0];
  return next;
 }

 async function readFile(file) {
  if (file.size > 100000) throw Error('100 KB以下の試合結果CSVを選んでください。');
  let content;
  try {
   content = new TextDecoder('utf-8', {fatal: true}).decode(await file.arrayBuffer());
  } catch {
   throw Error('UTF-8形式のCSVを選んでください。');
  }
  return parse(content);
 }

 function review(data, state, filename, riotIds = {}, registered = {}) {
  return new Promise(resolve => {
   const dialog = document.createElement('dialog');
   dialog.className = 'confirm-dialog result-csv-dialog';
   dialog.setAttribute('aria-labelledby', 'result-csv-title');
   const teamLabel = id => `${id === state.sides.blue ? 'Blue' : 'Red'} · ${state.teams[id].name}`;
   const show = value => value === null ? '—' : value.toLocaleString('ja-JP');
   dialog.innerHTML = `
    <h2 id="result-csv-title">試合結果CSVの確認</h2>
    <p class="hint">${esc([filename, ...data.metadata].join(' · '))}</p>
    <label>CSVのチーム1の割り当て
     <select data-csv-team>${[state.sides.blue, state.sides.red].map(id =>
      `<option value="${id}">${esc(teamLabel(id))}</option>`).join('')}</select>
    </label>
    <p class="hint">TOP → JG → MID → BOT → SUP の順に並べます。CSVにロールがない場合は、現在の選手・チャンピオンと登録チームの選手から照合します。割り当てを変えるにはロールを押してください。</p>
    <div class="draft-rosters"><div class="draft-phases" data-csv-rosters></div></div>
    <section class="csv-picker" data-csv-picker hidden>
     <div class="panel-heading"><h3 data-csv-picker-title></h3></div>
     <div class="draft-champion-grid" data-csv-players></div>
    </section>
    <p class="hint" role="status" data-csv-status></p>
    <div class="button-row"><button type="button" data-csv-cancel>キャンセル</button>
     <button type="button" class="primary" data-csv-apply>結果を下書きへ</button></div>`;
   const teamPicker = dialog.querySelector('[data-csv-team]');
   const rosters = dialog.querySelector('[data-csv-rosters]');
   const picker = dialog.querySelector('[data-csv-picker]');
   const choices = picker.querySelector('[data-csv-players]');
   const button = dialog.querySelector('[data-csv-apply]');
   const status = dialog.querySelector('[data-csv-status]');
   let ids, slots, active;
   const championName = value => Champions.find(value)?.name || value;
   const portrait = value => {
    const champion = Champions.find(value);
    return champion ? `<img src="${esc(champion.image)}" alt="">` : '';
   };
   const knownMismatch = (first, second) => {
    const fromCsv = Champions.find(first), fromDraft = Champions.find(second);
    return Boolean(fromCsv && fromDraft && fromCsv.id !== fromDraft.id);
   };
   const rosterButton = ({team, slot}) => rosters.querySelector(`[data-csv-slot="${team}"][data-slot="${slot}"]`);

   function updateStatus() {
    button.disabled = !teamNumbers.every(team => completeSlots(slots[team]));
    let count = 0;
    let mismatch = false;
    for (const element of rosters.querySelectorAll('[data-csv-slot]')) {
     const team = Number(element.dataset.csvSlot), slot = Number(element.dataset.slot);
     const player = data.teams[team][slots[team].indexOf(slot)];
     const assigned = element.querySelector('[data-csv-assigned]');
     element.setAttribute('aria-pressed', String(active?.team === team && active.slot === slot));
     assigned.textContent = player ? `CSV: ${player.name}` : '未割り当て';
     if (player) {
      count++;
      const target = state.teams[ids[team]].players[slot];
      if (knownMismatch(player.champion, target.champion)) {
       assigned.textContent += ` · CSVは${championName(player.champion)}`;
       mismatch = true;
      }
     }
    }
    status.textContent = `${count} / 10人を割り当て済み${mismatch ? ' · 異なるチャンピオンはCSVの内容で上書きします。' : ''}`;
   }

   function renderRosters() {
    ids = bothTeams(teamPicker.value);
    active = null;
    picker.hidden = true;
    slots = {};
    rosters.innerHTML = teamNumbers.map(team => {
     const id = ids[team];
     const side = id === state.sides.blue ? 'blue' : 'red';
     const roster = state.teams[id].players;
     slots[team] = suggestSlots(data.teams[team], roster, registered[id], Champions.find);
     const summary = data.summaries[team];
     return `<section class="csv-team">
      <h3>チーム${team} → ${esc(teamLabel(id))}</h3>
      <p class="hint">${summary.result} · ${show(summary.gold)} G</p>
      <ol>${roster.map((player, slot) => `<li>
       <button type="button" data-csv-slot="${team}" data-slot="${slot}" data-side="${side}"
        aria-label="${esc(`${teamLabel(id)} ${roles[slot]} ${player.name}`)}">
        <span class="draft-timeline-label">${roles[slot]}
         <strong>${esc(emptySlot(player, slot) ? '未設定' : player.name)}</strong>
         ${riotIds[id]?.[slot] ? `<small>${esc(riotIds[id][slot])}</small>` : ''}</span>
        <span class="draft-timeline-choice">${portrait(player.champion)}${esc(championName(player.champion) || 'チャンピオン未設定')}</span>
        <small class="csv-assigned" data-csv-assigned></small>
       </button></li>`).join('')}</ol></section>`;
    }).join('');
    updateStatus();
   }

   function openPicker(team, slot) {
    active = {team, slot};
    const id = ids[team], target = state.teams[id].players[slot];
    const selected = slots[team].indexOf(slot);
    picker.querySelector('[data-csv-picker-title]').textContent =
     `${teamLabel(id)} · ${roles[slot]} · ${championName(target.champion) || target.name || '未設定'}`;
    choices.innerHTML = data.teams[team].map((player, source) => {
     const previous = slots[team][source];
     const move = previous === null || source === selected ? '' :
      ` · ${roles[previous]}から${selected === -1 ? '移動' : '入れ替え'}`;
     return `<button type="button" data-csv-source="${source}" aria-pressed="${source === selected}">
      ${portrait(player.champion)}<strong>${esc(player.name)}${esc(move)}</strong>
      ${player.champion ? `<small>${esc(championName(player.champion))}</small>` : ''}
      <small>K/D/A ${statKeys.slice(0, 3).map(key => show(player[key])).join(' / ')}</small>
      <small>対チャンピオン ${show(player.damage)}</small>
     </button>`;
    }).join('');
    picker.hidden = false;
    updateStatus();
    (choices.querySelector('[aria-pressed="true"]') || choices.querySelector('button')).focus();
   }

   function choose(source) {
    const selected = active;
    assignSlot(slots[selected.team], selected.slot, source);
    active = null;
    picker.hidden = true;
    updateStatus();
    rosterButton(selected).focus();
   }

   function finish(selection) {
    dialog.close();
    dialog.remove();
    resolve(selection);
   }
   teamPicker.addEventListener('change', renderRosters);
   rosters.addEventListener('click', event => {
    const target = event.target.closest('[data-csv-slot]');
    if (target) openPicker(Number(target.dataset.csvSlot), Number(target.dataset.slot));
   });
   choices.addEventListener('click', event => {
    const choice = event.target.closest('[data-csv-source]');
    if (choice) choose(Number(choice.dataset.csvSource));
   });
   button.addEventListener('click', () => finish({teamOne: teamPicker.value, slots}));
   dialog.querySelector('[data-csv-cancel]').addEventListener('click', () => finish(null));
   dialog.addEventListener('cancel', event => {
    event.preventDefault();
    finish(null);
   });
   renderRosters();
   document.body.append(dialog);
   dialog.showModal();
  });
 }

 return {parse, suggestSlots, assignSlot, apply, readFile, review};
})();
if (typeof module !== 'undefined') module.exports = ResultCsv;
