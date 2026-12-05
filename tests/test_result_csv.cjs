const assert = require('node:assert/strict');
const {test} = require('node:test');
const {parse, suggestSlots, assignSlot, apply, readFile} = require('../web/result-csv.js');

const header = ['試合日', 'チーム', '勝敗', '画面内行', '表示名', 'K', 'D', 'A', 'ゴールド', '対チャンピオン与ダメージ合計'];
const rows = [1, 2].flatMap(team => Array.from({length: 5}, (_, i) =>
 ['2026-12-04', team, team === 1 ? '勝利' : '敗北', i + 1, `選手${team}-${i + 1}`, i, 0, 5, '10,000', 4000 + i]));
const escaped = value => `"${String(value).replaceAll('"', '""')}"`;
function csv(data = rows, columns = header) {
 return '\uFEFF' + [columns, ...data].map(row => row.map(escaped).join(',')).join('\r\n');
}
const newPlayer = (name, champion = '') => ({name, champion, kills: null, deaths: null, assists: null, damage: null});
const newTeam = players => ({name: '配信チーム', logo: 'saved logo', bans: ['Ahri'], kills: 12, gold: 50000, players});
const unsetRoster = () => Array.from({length: 5}, (_, index) => newPlayer(`Player ${index + 1}`));
const slotsInOrder = [0, 1, 2, 3, 4];

test('imports one match from quoted UTF-8 rows in any physical order', async () => {
 const reordered = [...rows].reverse().map(row => [...row]);
 reordered[9][4] = '選手, "テスト"';
 const data = await readFile(new Blob([csv(reordered)]));
 assert.equal(data.teams[1][0].name, '選手, "テスト"');
 assert.equal(data.teams[2][4].name, '選手2-5');
 assert.equal(data.summaries[1].kills, 10);
 assert.equal(data.summaries[2].gold, 50000);
 assert.equal(data.winner, 1);
 assert.deepEqual(data.metadata, ['2026-12-04']);
});

test('rejects bad delimiters, numbers, duplicates, or mixed match rows', () => {
 assert.throws(() => parse('"unfinished'), /引用符/);
 assert.throws(() => parse(csv(rows.slice(1))), /10人/);
 const invalidCases = [
  [3, 2, /画面内行/],
  [2, '敗北', /勝敗が一致/],
  [5, '1e4', /整数/],
  [8, '10,00', /整数/],
  [0, '2026-12-05', /異なる行/],
 ];
 for (const [column, value, error] of invalidCases) {
  const invalid = rows.map(row => [...row]);
  invalid[0][column] = value;
  assert.throws(() => parse(csv(invalid)), error);
 }
});

test('uses the lineup roles before falling back to CSV screen order', () => {
 const {teams} = parse(csv());
 const roster = [
  newPlayer('選手1-2', 'Ahri'), newPlayer('選手1-1', 'Garen'),
  newPlayer('Player 3', 'Jinx'), newPlayer('Player 4'), newPlayer('別の表示名'),
 ];
 assert.deepEqual(suggestSlots(teams[1], roster), [1, 0, 2, 3, 4]);
 assert.deepEqual(suggestSlots(teams[1], unsetRoster()), slotsInOrder);
});

test('uses explicit CSV roles ahead of the existing lineup', () => {
 const labels = ['BOT', 'トップ', 'Jungle', 'MID', 'Utility'];
 const sample = rows.map((row, index) => [...row, labels[index % 5]]);
 const {teams} = parse(csv([...sample].reverse(), [...header, 'ロール']));
 const lineup = rows.slice(0, 5).map(row => newPlayer(row[4]));
 assert.deepEqual(suggestSlots(teams[1], lineup), [3, 0, 1, 2, 4]);
 sample[0][header.length] = 'サポート';
 assert.throws(() => parse(csv(sample, [...header, 'ロール'])), /ロールが重複/);
});

test('matches registered names and Riot IDs when the lineup and CSV have no roles', () => {
 const {teams} = parse(csv());
 const registered = [
  {name: '選手1-2'}, {name: '選手1-3'}, {name: '選手1-4'},
  {name: '選手1-1'}, {name: '配信名', riotId: '選手1-5#JP1'},
 ];
 assert.deepEqual(suggestSlots(teams[1], unsetRoster(), registered), [3, 0, 1, 2, 4]);
});

test('reads optional champion names for manual comparison', () => {
 const sample = rows.map((row, i) => [...row, i === 0 ? 'Warwick' : '']);
 const withChampion = parse(csv(sample, [...header, 'チャンピオン']));
 assert.equal(withChampion.teams[1][0].champion, 'Warwick');
 assert.equal(withChampion.teams[2][0].champion, '');
 assert.equal(parse(csv()).teams[1][0].champion, '');
});

test('manual assignment swaps, moves, and clears rows without duplicates', () => {
 const slots = [1, 0, null, 3, 4];
 assignSlot(slots, 0, 0);
 assert.deepEqual(slots, [0, 1, null, 3, 4]);
 assignSlot(slots, 2, 0);
 assert.deepEqual(slots, [2, 1, null, 3, 4]);
 assignSlot(slots, 1, 2);
 assert.deepEqual(slots, [2, null, 1, 3, 4]);
 assignSlot(slots, 2, null);
 assert.deepEqual(slots, [null, null, 1, 3, 4]);
});

test('updates only assigned results and preserves blanks and existing configuration', () => {
 const sample = rows.map(row => [...row]);
 sample[0][5] = '';
 sample[0][8] = '';
 sample[0][9] = '';
 const data = parse(csv(sample.map((row, index) => [...row, index === 0 ? 'ワーウィック' : '']),
  [...header.slice(0, -1), '対チャンピオン与ダメージ', 'チャンピオン']));
 const teams = {a: newTeam(unsetRoster()), b: newTeam(unsetRoster())};
 teams.b.players[1] = {...newPlayer('配信用の表示名', 'Ahri'), damage: 42, kills: 7};
 teams.b.players[2].name = '選手1-3';
 teams.b.playerProfile = {tag: 'OECU', slots: [null, 0, 1, null, null]};
 const state = {teams, sides: {blue: 'b', red: 'a'}, winner: null, matchId: 'match',
  cover: {visible: true}, scene: 'draft', damageLabel: '対チャンピオン与ダメージ', events: [{kind: 'dragon'}]};
 const slots = {1: [1, 0, 2, 3, 4], 2: slotsInOrder};
 const next = apply(state, data, 'b', slots, name => name === 'ワーウィック' ? {id: 'Warwick'} : undefined);
 assert.equal(next.winner, 'b');
 assert.equal(next.teams.b.gold, 50000);
 assert.equal(next.teams.b.kills, 12);
 assert.equal(next.teams.a.kills, 10);
 assert.deepEqual(next.teams.b.players[1], {
  name: '選手1-1', champion: 'Warwick', kills: 7, deaths: 0, assists: 5, damage: 42,
 });
 assert.deepEqual(next.teams.b.playerProfile.slots, [null, null, 1, null, null]);
 assert.deepEqual(state.teams.b.playerProfile.slots, [null, 0, 1, null, null]);
 assert.equal(next.teams.b.players[0].name, '選手1-2');
 assert.equal(next.teams.b.players[0].damage, 4001);
 for (const key of ['sides', 'matchId', 'scene', 'cover', 'events']) assert.deepEqual(next[key], state[key]);
 assert.equal(next.teams.b.logo, state.teams.b.logo);
 assert.deepEqual(next.teams.b.bans, state.teams.b.bans);
 assert.equal(state.winner, null);
 assert.throws(() => apply(state, data, 'b', {1: [0, 0, 2, 3, 4], 2: slotsInOrder}), /選手枠/);
 assert.throws(() => apply({...state, damageLabel: '総ダメージ'}, data, 'b', slots), /集計対象/);
});
