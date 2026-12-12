"""Loopback overlay host with optional Discord result sharing."""
import argparse
import copy
import hashlib
import json
import os
import re
import sys
import socket
from pathlib import Path
import shutil
import threading
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit
from layout import DEFAULT_LAYOUT, validate_layout
import result_share

ROOT = Path(__file__).resolve().parent
OBJECTS = ('dragon', 'baron', 'herald', 'grubs')
IMAGE_DATA_PREFIXES = ('data:image/png;base64,', 'data:image/jpeg;base64,', 'data:image/webp;base64,')
SPONSOR_DATA_LIMIT = 1_333_400
TOURNAMENT_LOGO_DATA_LIMIT = 1_333_359
DEMO_ART_FILES = {'draft.png', 'game.png', 'result.png', 'cover.png'}
DEMO_ART_DIR = ROOT / 'assets' / 'overlay-art'
DRAFT_FIGMA_ASSETS = {
    'announcement.png', 'ban-panel.png', 'header.png',
    'ban-badge.svg', 'ban-blue-first.svg', 'ban-blue.svg',
    'ban-red-first.svg', 'ban-red.svg', 'ban-unselected-red.svg',
    'roster-blue-mask.svg', 'roster-red-mask.svg',
}
RESULT_FIGMA_ASSETS = {'ResultsHeaderBackground.png', 'WinnerBadgeLeft.png', 'GameTimeBadge.png',
                       'PlayerStatsLeft01.png', 'HeadingDividerLeft.svg'}
GAME_FIGMA_ASSETS = {
    'hud-left.svg', 'hud-right.svg', 'objective-outer.svg', 'objective-inner.svg',
    'nameplate.svg', 'nameplate-left-last.svg', 'nameplate-right-last.svg',
}
SLIDE_ORIGIN = 'https://accup-slides.kirihana.com'
WAIT_ASSETS = {'divider.svg': 'image/svg+xml', 'chevrons.svg': 'image/svg+xml',
               'symbol.svg': 'image/svg+xml', 'wordmark.svg': 'image/svg+xml',
               'background.png': 'image/png', 'oswald-bold.ttf': 'font/ttf',
               'JetBrainsMono-ExtraBold.ttf': 'font/ttf'}
BGM_DIR = ROOT / 'data' / 'bgm'
BGM_TYPES = {'.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4'}
BGM_FILE = re.compile(r'[a-f0-9]{64}\.(?:mp3|wav|ogg|m4a)')
BGM_LIMIT = 150 * 1024 * 1024
DRAFT_SFX = {'draft-ban.mp3': 'BAN選択時の効果音', 'draft-pick.mp3': 'PICK選択時の効果音'}
TEAM_PRESETS_DIR = ROOT / 'assets' / 'team-presets'
TEAM_PRESET_LOGO = re.compile(r'/team-presets/([A-Za-z0-9]{1,5}\.png)')
TEAM_PRESET_TAG = re.compile(r'[A-Za-z0-9]{1,5}')
TEAM_ROSTER_SIZE = 8
SCENES = ('game', 'draft', 'result', 'slide', 'movie', 'waiting', 'vs', 'off')


class LocalServer(ThreadingHTTPServer):
    # Windows SO_REUSEADDR can let two hosts share a port and serve stale code.
    allow_reuse_address = False

    def server_bind(self):
        if os.name == 'nt':
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


def initial_state():
    teams = {}
    for key, name in [('a', 'TEAM A'), ('b', 'TEAM B')]:
        teams[key] = dict(name=name, logo='', kills=None, gold=None,
                          players=[dict(name=f'Player {i+1}', champion='', kills=None,
                                        deaths=None, assists=None, damage=None) for i in range(5)],
                          bans=[''] * 5)
    return dict(schema=1, matchId=str(uuid.uuid4()), scene='game', teams=teams,
                sides={'blue': 'a', 'red': 'b'}, winner=None, events=[], gameTime='', tournamentName='Komaba CUP',
                cover={'visible': False, 'title': 'まもなく再開します', 'subtitle': 'PLEASE STAND BY'},
                effect=None, sponsors=[], tournamentLogo='', dayName='', matchName='',
                damageLabel='総ダメージ（集計対象未設定）',
                layout=copy.deepcopy(DEFAULT_LAYOUT))


def valid_team_preset(tag):
    return (isinstance(tag, str) and TEAM_PRESET_TAG.fullmatch(tag)
            and (TEAM_PRESETS_DIR / f'{tag}.png').is_file())


def validate(state):
    if not isinstance(state, dict) or state.get('schema') != 1:
        raise ValueError('対応していない保存形式です')
    if state.get('scene') not in SCENES:
        raise ValueError('表示シーンが不正です')
    if sorted(state.get('sides', {}).values()) != ['a', 'b'] or set(state['sides']) != {'blue', 'red'}:
        raise ValueError('サイド設定が不正です')
    def string(value, limit=100):
        if not isinstance(value, str) or len(value) > limit:
            raise ValueError('文字列が長すぎるか形式が不正です')
    cameras = state.get('cameras', [''] * 10)
    if not isinstance(cameras, list) or len(cameras) != 10:
        raise ValueError('カメラURLは10枠です')
    for url in cameras:
        string(url, 2048)
        if url:
            parts = urlsplit(url)
            view = parse_qs(parts.query, keep_blank_values=True).get('view', [])
            if (parts.scheme != 'https' or parts.netloc.lower() != 'vdo.ninja'
                    or parts.path not in ('', '/') or len(view) != 1
                    or not re.fullmatch(r'[A-Za-z0-9_-]+', view[0])):
                raise ValueError('カメラには VDO.Ninja の視聴URLを指定してください')
    def number(value):
        if value is not None and (type(value) is not int or value < 0 or value > 100000000):
            raise ValueError('数値は0以上の整数で入力してください')
    string(state.get('tournamentName', 'Komaba CUP'))
    string(state.get('dayName', ''))
    string(state.get('matchName', ''))
    tournament_logo = state.get('tournamentLogo', '')
    string(tournament_logo, TOURNAMENT_LOGO_DATA_LIMIT)
    if tournament_logo and not tournament_logo.startswith(IMAGE_DATA_PREFIXES):
        raise ValueError('大会ロゴはPNG・JPEG・WebPのみ対応しています')
    game_time = state.get('gameTime', '')
    string(game_time)
    if game_time and not re.fullmatch(r'[0-9]{1,3}:[0-5][0-9]', game_time):
        raise ValueError('試合時間は分:秒で入力してください（例 40:12）')
    string(state['matchId'])
    string(state['damageLabel'])
    sponsors = state.get('sponsors', [])
    if not isinstance(sponsors, list) or len(sponsors) > 20:
        raise ValueError('スポンサー画像は20枚までです')
    for image in sponsors:
        string(image, SPONSOR_DATA_LIMIT)
        if not image.startswith(IMAGE_DATA_PREFIXES):
            raise ValueError('スポンサー画像はPNG・JPEG・WebPのみ対応しています')
    if sum(map(len, sponsors)) > SPONSOR_DATA_LIMIT:
        raise ValueError('スポンサー画像の合計サイズが上限を超えています')
    if 'draftFlow' in state:
        flow = state['draftFlow']
        if (not isinstance(flow, dict) or type(flow.get('enabled')) is not bool
                or type(flow.get('step')) is not int or not 0 <= flow['step'] <= 20
                or flow.get('firstSide', 'blue') not in ('blue', 'red')):
            raise ValueError('BAN / PICK進行設定が不正です')
        last = flow.get('last')
        if last is not None and (type(last) is not int or not 0 <= last < flow['step']):
            raise ValueError('BAN / PICKの確定手順が不正です')
        if 'pickOrder' in flow:
            order = flow['pickOrder']
            if (not isinstance(order, dict)
                    or any(team not in ('a', 'b') or not isinstance(slots, list)
                           or any(type(slot) is not int for slot in slots)
                           or sorted(slots) != list(range(5))
                           for team, slots in order.items())):
                raise ValueError('PICKの並べ替え順が不正です')
        if 'roleDraft' in flow:
            assignment = flow['roleDraft']
            if (not flow['enabled'] or flow['step'] != 20 or not isinstance(assignment, dict)
                    or set(assignment) != {'a', 'b'}):
                raise ValueError('PICKの割り当てが不正です')
            for team in assignment.values():
                if not isinstance(team, dict):
                    raise ValueError('PICKの割り当てが不正です')
                picks, assigned = team.get('picks'), team.get('assigned')
                if (not isinstance(picks, list) or len(picks) != 5
                        or not isinstance(assigned, list) or len(assigned) != 5):
                    raise ValueError('PICKの割り当てが不正です')
                for pick in picks:
                    string(pick)
                used = [slot for slot in assigned if slot is not None]
                if (any(type(slot) is not int or slot not in range(5) or not picks[slot] for slot in used)
                        or len(set(used)) != len(used)):
                    raise ValueError('PICKの割り当てが不正です')
        if 'completedAt' in flow:
            completed_at = flow['completedAt']
            if flow['step'] != 20 or type(completed_at) is not int or not 0 <= completed_at <= 10**15:
                raise ValueError('BAN / PICKの完了時刻が不正です')
    if 'layout' in state:
        validate_layout(state['layout'])
    if 'ocrRegions' in state:
        from ocr import validate_regions
        profiles = state['ocrRegions']
        if not isinstance(profiles,dict) or len(profiles)>10:
            raise ValueError('OCR読取枠の保存形式が不正です。')
        for key,regions in profiles.items():
            string(key,60)
            validate_regions(regions)
    rosters = state.get('rosters', {})
    if not isinstance(rosters, dict):
        raise ValueError('選手プロフィールが不正です')
    for tag, roster in rosters.items():
        if not valid_team_preset(tag) or not isinstance(roster, list) or len(roster) != TEAM_ROSTER_SIZE:
            raise ValueError('選手プロフィールが不正です')
        for entry in roster:
            if isinstance(entry, dict):
                string(entry.get('name'))
                string(entry.get('riotId'))
            else:
                string(entry)
    if set(state['teams']) != {'a', 'b'}:
        raise ValueError('チーム設定が不正です')
    for team in state['teams'].values():
        if 'playerProfile' in team:
            profile = team['playerProfile']
            if not isinstance(profile, dict) or not valid_team_preset(profile.get('tag')):
                raise ValueError('選手プロフィールの割り当てが不正です')
            slots = profile.get('slots')
            if (not isinstance(slots, list) or len(slots) != 5
                    or any(slot is not None and (type(slot) is not int or not 0 <= slot < TEAM_ROSTER_SIZE)
                           for slot in slots)):
                raise ValueError('選手プロフィールの割り当てが不正です')
            assigned = [slot for slot in slots if slot is not None]
            if len(set(assigned)) != len(assigned):
                raise ValueError('同じ選手を複数の枠に割り当てることはできません')
        string(team['name'])
        string(team.get('tag', ''), 100)
        string(team['logo'], 3000000)
        scale = team.get('logoScale', 100)
        if type(scale) is not int or not 25 <= scale <= 200:
            raise ValueError('チームロゴの表示倍率は25〜200%で指定してください')
        preset_logo = TEAM_PRESET_LOGO.fullmatch(team['logo'])
        if (team['logo'] and not team['logo'].startswith(IMAGE_DATA_PREFIXES)
                and not (preset_logo and (TEAM_PRESETS_DIR / preset_logo[1]).is_file())):
            raise ValueError('ロゴはPNG・JPEG・WebPのみ対応しています')
        for key in ('kills', 'gold'):
            number(team[key])
        if len(team['players']) != 5 or len(team['bans']) != 5:
            raise ValueError('選手・BANは各5枠です')
        for ban in team['bans']:
            string(ban)
        for player in team['players']:
            if 'camera' in player and (type(player['camera']) is not int or not 1 <= player['camera'] <= 10):
                raise ValueError('カメラ番号は1〜10で指定してください')
            if 'manualName' in player and type(player['manualName']) is not bool:
                raise ValueError('選手名の入力方法が不正です')
            string(player['name'])
            string(player['champion'])
            for key in ('kills', 'deaths', 'assists', 'damage'):
                number(player[key])
    if state['winner'] not in (None, 'a', 'b'):
        raise ValueError('勝利チームが不正です')
    if type(state['cover']['visible']) is not bool:
        raise ValueError('ふた絵設定が不正です')
    string(state['cover']['title'])
    string(state['cover']['subtitle'])
    if 'intermission' in state:
        validate_intermission(state['intermission'])
    if 'draftSound' in state and type(state['draftSound']) is not bool:
        raise ValueError('BAN / PICKの効果音設定が不正です')
    bgm = state.get('bgm', {})
    if not isinstance(bgm, dict) or bgm.keys() - ({*SCENES, 'cover'} - {'off'}):
        raise ValueError('BGMのシーン設定が不正です')
    for track in bgm.values():
        if not isinstance(track, dict):
            raise ValueError('BGMの設定が不正です')
        string(track.get('name'), 160)
        string(track.get('file'), 68)
        if not BGM_FILE.fullmatch(track['file']):
            raise ValueError('BGMのファイル名が不正です')
    ids = set()
    if len(state['events']) > 1000:
        raise ValueError('取得記録が多すぎます')
    for event in state['events']:
        string(event['id'])
        if event['id'] in ids or event['team'] not in ('a', 'b') or event['kind'] not in OBJECTS:
            raise ValueError('取得記録が不正または重複しています')
        ids.add(event['id'])
    effect = state.get('effect')
    if effect is not None:
        string(effect['id'])
        if effect['team'] not in ('a', 'b') or effect['kind'] not in OBJECTS:
            raise ValueError('演出設定が不正です')
        if type(effect['until']) not in (int, float) or not 0 <= effect['until'] <= 1e15:
            raise ValueError('演出時刻が不正です')
    return state


def validate_intermission(settings):
    def require(condition):
        if not condition:
            raise ValueError('スライドまたは待機画面の設定が不正です')

    require(isinstance(settings, dict))
    movie_url = settings.get('movieUrl', '')
    require(isinstance(movie_url, str) and len(movie_url) <= 2048)
    if movie_url:
        parts = urlsplit(movie_url)
        require(parts.scheme == 'https' and parts.netloc.lower() == urlsplit(SLIDE_ORIGIN).netloc)
    for key in ('slideProfile', 'waitingProfile'):
        profile = settings.get(key)
        require(isinstance(profile, str) and re.fullmatch(r'[a-zA-Z0-9_-]{0,100}', profile))
    for key in ('hashtag', 'message'):
        require(isinstance(settings.get(key), str) and len(settings[key]) <= 100)
    for key, limit in (('interval', 3600), ('duration', 5999), ('endsAt', 10**15)):
        require(type(settings.get(key)) is int and 0 <= settings[key] <= limit)
    rows = settings.get('matches')
    require(isinstance(rows, list) and len(rows) == 4)
    for row in rows:
        require(isinstance(row, dict) and type(row.get('enabled')) is bool)
        require(row.get('status') in ('upcoming', 'in-progress', 'finished'))
        for key in ('left', 'right', 'time', 'score', 'details'):
            require(isinstance(row.get(key), str) and len(row[key]) <= 100)


def store_bgm(stream, length, extension):
    if extension not in BGM_TYPES or not 0 < length <= BGM_LIMIT:
        raise ValueError('MP3・WAV・OGG・M4Aの150 MiB以下のファイルを選択してください')
    BGM_DIR.mkdir(parents=True, exist_ok=True)
    temporary = BGM_DIR / (uuid.uuid4().hex + '.tmp')
    digest = hashlib.sha256()
    try:
        with temporary.open('xb') as output:
            while length:
                chunk = stream.read(min(length, 1024 * 1024))
                if not chunk:
                    raise ValueError('音声ファイルの受信が途中で終了しました')
                output.write(chunk)
                digest.update(chunk)
                length -= len(chunk)
        name = digest.hexdigest() + extension
        temporary.replace(BGM_DIR / name)
        return name
    finally:
        temporary.unlink(missing_ok=True)


class Store:
    def __init__(self, path, factory=initial_state):
        self.path = Path(path)
        self.lock = threading.Lock()
        self.revision = 0
        if self.path.exists():
            self.live = validate(json.loads(self.path.read_text(encoding='utf-8')))
            self.live['effect'] = None
        else:
            self.live = factory()

    def read(self):
        with self.lock:
            return dict(revision=self.revision, state=copy.deepcopy(self.live))

    def publish(self, state, revision):
        validate(state)
        with self.lock:
            if revision != self.revision:
                raise RuntimeError('別の操作画面から更新されました。本番を読み込み直してください。')
            self.path.parent.mkdir(parents=True, exist_ok=True)
            temporary = self.path.with_suffix('.tmp')
            temporary.write_text(json.dumps(state, ensure_ascii=False, indent=2), encoding='utf-8')
            os.replace(temporary, self.path)
            self.live = copy.deepcopy(state)
            self.revision += 1
            return dict(revision=self.revision, state=copy.deepcopy(self.live))


def handler_for(store, demo_store=None):
    share_lock = threading.Lock()
    captures = {}

    def share_scope(demo):
        source = demo_store if demo else store
        if source is None:
            raise result_share.ShareError('試験データがありません。', 404)
        return source, source.path.with_name('demo-discord-webhook.txt' if demo else 'discord-webhook.txt')

    def read_webhook(path):
        try:
            return path.read_text(encoding='utf-8').strip()
        except FileNotFoundError:
            return ''

    def result_snapshot(source, data, demo):
        snapshot = source.read()
        state = snapshot['state']
        if type(data.get('revision')) is not int or data['revision'] != snapshot['revision'] or data.get('matchId') != state['matchId']:
            raise result_share.ShareError('試合データが更新されました。共有する試合を確認してください。', 409)
        if demo:
            state.update(scene='result', effect=None, demo=True)
            state['cover']['visible'] = False
        elif state['scene'] != 'result' or state['cover']['visible']:
            raise result_share.ShareError('共有する試合結果を本番へ反映してください。', 409)
        return state

    class Handler(BaseHTTPRequestHandler):
        def reply(self, status, body, mime='application/json; charset=utf-8', *, vdo_viewer=False, attachment=None):
            if not isinstance(body, bytes):
                body = json.dumps(body, ensure_ascii=False).encode('utf-8')
            self.send_response(status)
            self.send_header('Content-Type', mime)
            self.send_header('Content-Length', str(len(body)))
            self.send_header('Cache-Control', 'no-store')
            self.send_header('X-Content-Type-Options', 'nosniff')
            if attachment:
                self.send_header('Content-Disposition', f'attachment; filename="{attachment}"')
            frame_sources = f"'self' {SLIDE_ORIGIN}"
            if vdo_viewer:
                frame_sources += ' https://vdo.ninja'
            self.send_header('Content-Security-Policy', f"default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-src {frame_sources}; frame-ancestors 'self'")
            self.end_headers()
            self.wfile.write(body)

        def local_request(self):
            expected = f'127.0.0.1:{self.server.server_port}'
            return self.headers.get('Host') == expected and self.headers.get('Origin', f'http://{expected}') == f'http://{expected}'

        def do_GET(self):
            if not self.local_request():
                return self.reply(403, {'error': '127.0.0.1から開いてください'})
            route = urlsplit(self.path).path
            preset_logo = TEAM_PRESET_LOGO.fullmatch(route)
            if preset_logo:
                asset = TEAM_PRESETS_DIR / preset_logo[1]
                if asset.is_file():
                    return self.reply(200, asset.read_bytes(), 'image/png')
                return self.reply(404, {'error': 'Not found'})
            if route.startswith('/bgm/'):
                return self.send_bgm(route.removeprefix('/bgm/'))
            if route.startswith('/sfx/'):
                name = route.removeprefix('/sfx/')
                if name in DRAFT_SFX:
                    return self.reply(200, (ROOT / 'web' / 'sfx' / name).read_bytes(), 'audio/mpeg')
                return self.reply(404, {'error': 'Not found'})
            if route.startswith('/wait-assets/'):
                name = route.removeprefix('/wait-assets/')
                if name in WAIT_ASSETS:
                    return self.reply(200, (ROOT / 'assets' / 'wait-schedule' / name).read_bytes(), WAIT_ASSETS[name])
                return self.reply(404, {'error': 'Not found'})
            if route == '/state':
                return self.reply(200, store.read())
            if route.startswith('/role-icons/'):
                name = route.removeprefix('/role-icons/')
                if name in ('top.png', 'jungle.png', 'mid.png', 'bot.png', 'support.png'):
                    return self.reply(200, (ROOT / 'assets' / 'roles' / name).read_bytes(), 'image/png')
                return self.reply(404, {'error': 'Not found'})
            if route in ('/result-share/settings', '/demo/result-share/settings'):
                try:
                    _, path = share_scope(route.startswith('/demo/'))
                    return self.reply(200, {'configured': bool(read_webhook(path))})
                except result_share.ShareError as exc:
                    return self.reply(exc.status, {'error': str(exc)})
                except (OSError, UnicodeError):
                    return self.reply(500, {'error': 'Discord Webhookの設定を読み込めませんでした。'})
            if route.startswith('/result-share/snapshot/'):
                state = captures.get(route.removeprefix('/result-share/snapshot/'))
                return self.reply(200, state) if state is not None else self.reply(404, {'error': 'Not found'})
            if route.startswith('/game-figma/'):
                name = route.removeprefix('/game-figma/')
                if name in GAME_FIGMA_ASSETS:
                    return self.reply(200, (ROOT / 'assets' / 'game-figma' / name).read_bytes(), 'image/svg+xml')
                return self.reply(404, {'error': 'Not found'})
            if route.startswith('/result-figma/'):
                name = route.removeprefix('/result-figma/')
                if name not in RESULT_FIGMA_ASSETS:
                    return self.reply(404, {'error': 'Not found'})
                mime = 'image/svg+xml' if name.endswith('.svg') else 'image/png'
                return self.reply(200, (ROOT / 'assets' / 'result-figma' / name).read_bytes(), mime)
            if route.startswith('/draft-figma/'):
                name = route.removeprefix('/draft-figma/')
                if name not in DRAFT_FIGMA_ASSETS:
                    return self.reply(404, {'error': 'Not found'})
                mime = 'image/svg+xml' if name.endswith('.svg') else 'image/png'
                return self.reply(200, (ROOT / 'assets' / 'draft-figma' / name).read_bytes(), mime)
            if route.startswith('/champions/'):
                catalog_path = ROOT/'assets'/'champions'/'catalog.json'
                if not catalog_path.exists():
                    return self.reply(404, {'error': 'チャンピオン素材が未取得です'})
                if route == '/champions/catalog.json':
                    return self.reply(200, catalog_path.read_bytes())
                catalog = json.loads(catalog_path.read_text(encoding='utf-8'))
                if route.startswith('/champions/splash/'):
                    directory = catalog_path.parent / 'splash'
                    crop = route.startswith('/champions/splash/cropped-650x150/')
                    if crop:
                        directory /= 'cropped-650x150'
                    suffix = '.png' if crop else '.jpg'
                    prefix = '/champions/splash/cropped-650x150/' if crop else '/champions/splash/'
                    if route in {prefix + c['id'] + '_0' + suffix for c in catalog['champions']}:
                        path = directory / route.rsplit('/', 1)[-1]
                        if path.is_file():
                            return self.reply(200, path.read_bytes(), 'image/png' if crop else 'image/jpeg')
                    return self.reply(404, {'error': 'Not found'})
                if route not in {c['image'] for c in catalog['champions']}:
                    return self.reply(404, {'error': 'Not found'})
                return self.reply(200, (catalog_path.parent/route.rsplit('/',1)[-1]).read_bytes(), 'image/png')
            if route == '/profiles':
                return self.reply(200, (ROOT/'config'/'ocr-profiles.json').read_bytes())
            if route == '/references/catalog':
                catalog=json.loads((ROOT/'references'/'profiles.json').read_text(encoding='utf-8'))
                return self.reply(200,[{k:v for k,v in p.items() if k!='regions'} for p in catalog])
            if route == '/demo/state' and demo_store is not None:
                return self.reply(200,demo_store.read())
            if route == '/demo/sample':
                from demo import demo_state
                return self.reply(200,demo_state())
            if route.startswith('/demo/art/'):
                name = route.removeprefix('/demo/art/')
                if name in DEMO_ART_FILES:
                    try:
                        image = (DEMO_ART_DIR / name).read_bytes()
                    except OSError:
                        pass
                    else:
                        if image.startswith(b'\x89PNG\r\n\x1a\n'):
                            return self.reply(200, image, 'image/png')
                return self.reply(404, {'error': '素材を読み込めません'})
            if route.startswith('/references/'):
                allowed = {p['image'] for p in json.loads((ROOT/'references'/'profiles.json').read_text(encoding='utf-8'))}
                if route not in allowed:
                    return self.reply(404, {'error':'Not found'})
                path = ROOT/'references'/route.rsplit('/',1)[-1]
                return self.reply(200,path.read_bytes(),'image/png' if path.suffix=='.png' else 'image/jpeg')
            files = {'/': ('index.html', 'text/html; charset=utf-8'),
                     '/obs': ('obs.html', 'text/html; charset=utf-8'),
                     '/obs.js': ('obs.js', 'text/javascript; charset=utf-8'),
                     '/watch': ('watch.html', 'text/html; charset=utf-8'),
                     '/watch.js': ('watch.js', 'text/javascript; charset=utf-8'),
                     '/watch.css': ('watch.css', 'text/css; charset=utf-8'),
                     '/champions.js': ('champions.js', 'text/javascript; charset=utf-8'),
                     '/team-display.js': ('team-display.js', 'text/javascript; charset=utf-8'),
                     '/cameras.js': ('cameras.js', 'text/javascript; charset=utf-8'),
                     '/marquee.js': ('marquee.js', 'text/javascript; charset=utf-8'),
                     '/draft-overlay.css': ('draft-overlay.css', 'text/css; charset=utf-8'),
                     '/result-overlay.css': ('result-overlay.css', 'text/css; charset=utf-8'),
                     '/game-overlay.css': ('game-overlay.css', 'text/css; charset=utf-8'),
                     '/vs-overlay.css': ('vs-overlay.css', 'text/css; charset=utf-8'),
                     '/vs-mark.svg': ('vs-mark.svg', 'image/svg+xml'),
                     '/vs-mark-stroke.svg': ('vs-mark-stroke.svg', 'image/svg+xml'),
                     '/draft-control.js': ('draft-control.js', 'text/javascript; charset=utf-8'),
                     '/drag-swap.js': ('drag-swap.js', 'text/javascript; charset=utf-8'),
                     '/result-csv.js': ('result-csv.js', 'text/javascript; charset=utf-8'),
                     '/demo': ('demo.html', 'text/html; charset=utf-8'),
                     '/demo.js': ('demo.js', 'text/javascript; charset=utf-8'),
                     '/demo.css': ('demo.css', 'text/css; charset=utf-8'),
                     '/overlay': ('overlay.html', 'text/html; charset=utf-8'),
                     '/app.js': ('app.js', 'text/javascript; charset=utf-8'),
                     '/overlay.js': ('overlay.js', 'text/javascript; charset=utf-8'),
                     '/bgm.js': ('bgm.js', 'text/javascript; charset=utf-8'),
                     '/intermission.js': ('intermission.js', 'text/javascript; charset=utf-8'),
                     '/intermission.css': ('intermission.css', 'text/css; charset=utf-8'),
                     '/vision.js': ('vision.js', 'text/javascript; charset=utf-8'),
                     '/control.css': ('control.css', 'text/css; charset=utf-8'),
                     '/overlay-art.css': ('overlay-art.css', 'text/css; charset=utf-8'),
                     '/layouts.css': ('layouts.css', 'text/css; charset=utf-8'),
                     '/fonts.css': ('fonts.css', 'text/css; charset=utf-8'),
                     '/fonts/NotoSansJP.woff2': ('fonts/NotoSansJP.woff2', 'font/woff2'),
                     '/fonts/Anton-Regular.woff2': ('fonts/Anton-Regular.woff2', 'font/woff2'),
                     '/style.css': ('style.css', 'text/css; charset=utf-8')}
            if route not in files:
                return self.reply(404, {'error': 'Not found'})
            name, mime = files[route]
            self.reply(200, (ROOT / 'web' / name).read_bytes(), mime, vdo_viewer=name in ('index.html', 'overlay.html'))

        def send_bgm(self, name):
            if not BGM_FILE.fullmatch(name):
                return self.reply(404, {'error': 'Not found'})
            path = BGM_DIR / name
            if not path.is_file():
                return self.reply(404, {'error': 'Not found'})
            with path.open('rb') as audio:
                size = os.fstat(audio.fileno()).st_size
                start, end = 0, size - 1
                request_range = self.headers.get('Range')
                if request_range:
                    region = re.fullmatch(r'bytes=([0-9]{0,16})-([0-9]{0,16})', request_range)
                    if region and region[1]:
                        start = int(region[1])
                        if region[2]:
                            end = min(end, int(region[2]))
                    elif region and region[2]:
                        start = max(0, size - int(region[2]))
                    if not region or not (region[1] or region[2]) or start > end:
                        self.send_response(416)
                        self.send_header('Content-Range', f'bytes */{size}')
                        self.send_header('Content-Length', '0')
                        self.end_headers()
                        return
                self.send_response(206 if request_range else 200)
                self.send_header('Content-Type', BGM_TYPES[path.suffix])
                self.send_header('X-Content-Type-Options', 'nosniff')
                self.send_header('Accept-Ranges', 'bytes')
                self.send_header('Content-Length', str(end - start + 1))
                if request_range:
                    self.send_header('Content-Range', f'bytes {start}-{end}/{size}')
                self.end_headers()
                if not request_range:
                    shutil.copyfileobj(audio, self.wfile, 128 * 1024)
                else:
                    audio.seek(start)
                    remaining = end - start + 1
                    while remaining:
                        chunk = audio.read(min(remaining, 128 * 1024))
                        self.wfile.write(chunk)
                        remaining -= len(chunk)

        def do_POST(self):
            if not self.local_request():
                return self.reply(403, {'error': 'ローカル操作のみ許可されています'})
            if self.path in ('/result-share/settings', '/result-share/png', '/result-share/discord'):
                return self.share_result(self.path.rsplit('/', 1)[-1])
            if self.path in ('/demo/result-share/settings', '/demo/result-share/discord'):
                return self.share_result(self.path.rsplit('/', 1)[-1], demo=True)
            if self.path.startswith('/bgm/upload/'):
                try:
                    if self.headers.get('Content-Type') != 'application/octet-stream':
                        raise ValueError('音声ファイルの形式が不正です')
                    extension = self.path.removeprefix('/bgm/upload/')
                    name = store_bgm(self.rfile, int(self.headers.get('Content-Length', 0)), extension)
                    return self.reply(200, {'file': name})
                except ValueError as exc:
                    return self.reply(400, {'error': str(exc)})
                except OSError:
                    return self.reply(500, {'error': 'BGMを保存できませんでした'})
            if self.path not in ('/publish', '/demo/publish', '/ocr', '/ocr/self-test') or self.headers.get('Content-Type') != 'application/json':
                return self.reply(400, {'error': '不正な操作です'})
            try:
                length = int(self.headers.get('Content-Length', 0))
                if not 0 < length <= (19000000 if self.path=='/ocr' else 7000000):
                    raise ValueError('データサイズが上限を超えています')
                data = json.loads(self.rfile.read(length))
                if self.path == '/ocr/self-test':
                    from ocr_diagnostics import self_test
                    return self.reply(200, self_test())
                if self.path == '/ocr':
                    from ocr import recognize
                    return self.reply(200, recognize(data['image'], data['regions']))
                if self.path == '/demo/publish':
                    if demo_store is None:
                        raise ValueError('試験用ストアがありません。')
                    data['state']['demo']=True
                    return self.reply(200,demo_store.publish(data['state'],data['revision']))
                if data['state'].get('demo'):
                    raise ValueError('試験データは本番へ反映できません。試験操作画面を使用してください。')
                self.reply(200, store.publish(data['state'], data['revision']))
            except RuntimeError as exc:
                self.reply(409, {'error': str(exc)})
            except (ValueError, KeyError, TypeError, OverflowError) as exc:
                self.reply(400, {'error': f'入力データを確認してください: {exc}'})
            except OSError:
                self.reply(500, {'error': '保存できませんでした。保存先の空き容量・権限を確認してください。'})
            except ImportError:
                self.reply(503, {'error': 'OCR依存ライブラリがありません。setup.batを実行してください。'})

        def share_result(self, action, *, demo=False):
            try:
                length = int(self.headers.get('Content-Length', 0))
                if self.headers.get('Content-Type') != 'application/json' or not 0 < length <= 4096:
                    raise ValueError
                data = json.loads(self.rfile.read(length))
                if not isinstance(data, dict):
                    raise ValueError
            except (ValueError, UnicodeError):
                return self.reply(400, {'error': '共有リクエストの形式が不正です。'})

            if not share_lock.acquire(blocking=False):
                return self.reply(409, {'error': '結果の共有を処理中です。完了後に再度お試しください。'})
            try:
                source, webhook_file = share_scope(demo)
                if action == 'settings':
                    url = data.get('url')
                    if isinstance(url, str) and not url.strip():
                        webhook_file.unlink(missing_ok=True)
                        return self.reply(200, {'configured': False})
                    result_share.webhook_path(url)
                    webhook_file.parent.mkdir(parents=True, exist_ok=True)
                    temporary = webhook_file.with_suffix('.tmp')
                    try:
                        temporary.write_text(url.strip(), encoding='utf-8')
                        temporary.replace(webhook_file)
                    finally:
                        temporary.unlink(missing_ok=True)
                    return self.reply(200, {'configured': True})

                state = result_snapshot(source, data, demo)
                send = action == 'discord'
                webhook = read_webhook(webhook_file) if send else ''
                if send and not webhook:
                    raise ValueError('Discord Webhook URLを登録してください。')
                token = uuid.uuid4().hex
                captures[token] = state
                try:
                    png = result_share.capture_png(f'http://127.0.0.1:{self.server.server_port}/overlay?resultCapture={token}')
                finally:
                    captures.pop(token)
                result_snapshot(source, data, demo)
                name = result_share.filename(state['matchId'])
                if send:
                    result_share.post_discord(webhook, name, png)
                    return self.reply(200, {'sent': True})
                return self.reply(200, png, 'image/png', attachment=name)
            except result_share.ShareError as exc:
                return self.reply(exc.status, {'error': str(exc)})
            except UnicodeError:
                return self.reply(500, {'error': 'Discord Webhookの設定を読み込めませんでした。'})
            except ValueError as exc:
                return self.reply(400, {'error': str(exc)})
            except OSError:
                return self.reply(500, {'error': 'Discord Webhookの設定を処理できませんでした。'})
            finally:
                share_lock.release()

        def log_message(self, *_):
            pass
    return Handler


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
    sys.stderr.reconfigure(encoding='utf-8', errors='replace')
    parser = argparse.ArgumentParser()
    parser.add_argument('--port', type=int, default=8765)
    args = parser.parse_args()
    try:
        store = Store(ROOT / 'data' / 'live.json')
        from demo import demo_state
        demo_store = Store(ROOT / 'data' / 'demo.json', demo_state)
        server = LocalServer(('127.0.0.1', args.port), handler_for(store,demo_store))
        print(f'操作画面: http://127.0.0.1:{args.port}/\nOBS: http://127.0.0.1:{args.port}/overlay', flush=True)
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    except (ValueError, OSError, KeyError, TypeError) as exc:
        raise SystemExit(f'起動できません: {exc}\n保存データは上書きしていません。data/live.jsonを確認してください。')
