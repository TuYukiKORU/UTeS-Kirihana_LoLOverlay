const ResultCsv = (() => {
 const teamNumbers = [1, 2];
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
   const line = `選手行${index + 1}`;
   if (!/^[12]$/.test(team) || !/^[1-5]$/.test(slot) || !name || name.length > 100) {
    throw Error(`${line}のチーム、画面内行、表示名を確認してください。`);
   }
   if (result !== '勝利' && result !== '敗北') throw Error(`${line}の勝敗を確認してください。`);
   teams[team].push({
    slot: Number(slot) - 1, name, result,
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

 function suggestSlots(players, roster) {
  const normalize = name => name.trim().normalize('NFC').toLowerCase();
  const names = players.map(player => normalize(player.name));
  const rosterNames = roster.map(player => normalize(player.name));
  const slots = names.map(name => {
   const index = rosterNames.indexOf(name);
   return index >= 0 && index === rosterNames.lastIndexOf(name) &&
    names.indexOf(name) === names.lastIndexOf(name) ? index : null;
  });
  return slots.map((slot, index) => slot ??
   (emptySlot(roster[index], index) && !slots.includes(index) ? index : null));
 }

 function bothTeams(teamOne) {
  return {1: teamOne, 2: teamOne === 'a' ? 'b' : 'a'};
 }

 function completeSlots(slots) {
  return slots?.length === 5 && new Set(slots).size === 5 &&
   slots.every(slot => Number.isInteger(slot) && slot >= 0 && slot < 5);
 }

 function apply(state, data, teamOne, slots) {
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
    if (emptySlot(target, slot)) target.name = player.name;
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

 function review(data, state, filename) {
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
    <p class="hint">CSVの表示名と選手枠を照合してください。未設定の枠にはCSVの表示名が入ります。空欄の成績は既存値を使います。</p>
    <div class="two-col" data-csv-rosters></div>
    <p class="hint" role="status" data-csv-status></p>
    <div class="button-row"><button type="button" data-csv-cancel>キャンセル</button>
     <button type="button" class="primary" data-csv-apply>結果を下書きへ</button></div>`;
   const teamPicker = dialog.querySelector('[data-csv-team]');
   const rosters = dialog.querySelector('[data-csv-rosters]');
   const button = dialog.querySelector('[data-csv-apply]');
   const status = dialog.querySelector('[data-csv-status]');
   const readSlots = () => Object.fromEntries(teamNumbers.map(team => [team,
    Array.from(rosters.querySelectorAll(`select[data-csv-slot="${team}"]`),
     select => select.value === '' ? null : Number(select.value))]));
   function updateStatus() {
    const slots = readSlots();
    button.disabled = !teamNumbers.every(team => completeSlots(slots[team]));
    status.textContent = button.disabled ? '各選手を異なる選手枠に割り当ててください。' : '';
   }
   function renderRosters() {
    const ids = bothTeams(teamPicker.value);
    rosters.innerHTML = teamNumbers.map(team => {
     const players = data.teams[team];
     const roster = state.teams[ids[team]].players;
     const suggested = suggestSlots(players, roster);
     const summary = data.summaries[team];
     return `<section class="csv-team">
      <h3>チーム${team} → ${esc(teamLabel(ids[team]))}</h3>
      <p class="hint">${summary.result} · ${show(summary.gold)} G</p>
      ${players.map((player, index) => `<div class="csv-player">
       <div><strong>${esc(player.name)}</strong>
        <small>K/D/A ${[player.kills, player.deaths, player.assists].map(show).join(' / ')}
         · 対チャンピオン ${show(player.damage)}</small></div>
       <select data-csv-slot="${team}" aria-label="${esc(`${player.name}の選手枠`)}">
        <option value="">選手枠を選択</option>
        ${roster.map((target, slot) => `<option value="${slot}" ${suggested[index] === slot ? 'selected' : ''}>
         ${slot + 1}. ${esc(emptySlot(target, slot) ? '未設定' : target.name || target.champion)}
        </option>`).join('')}
       </select></div>`).join('')}</section>`;
    }).join('');
    updateStatus();
   }
   function finish(selection) {
    dialog.close();
    dialog.remove();
    resolve(selection);
   }
   teamPicker.addEventListener('change', renderRosters);
   rosters.addEventListener('change', updateStatus);
   button.addEventListener('click', () => finish({teamOne: teamPicker.value, slots: readSlots()}));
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

 return {parse, suggestSlots, apply, readFile, review};
})();
if (typeof module !== 'undefined') module.exports = ResultCsv;
