"""Capture the settled broadcast result and send it as a Discord attachment."""
import http.client
import json
import os
from pathlib import Path
import re
import shutil
import struct
import subprocess
import tempfile
import uuid

PNG_SIZE = (1920, 1080)
WEBHOOK_URL = re.compile(
    r'https://(?:(?:canary|ptb)\.)?discord(?:app)?\.com/api/(?:v[0-9]+/)?'
    r'(webhooks/[0-9]{17,20}/[A-Za-z0-9_-]{20,200})/?'
)
READY = re.compile(rb'^<!doctype html>\s*<html\b[^>]*\bdata-result-capture="ready"', re.I)


class ShareError(RuntimeError):
    def __init__(self, message, status=503):
        super().__init__(message)
        self.status = status


def webhook_path(url):
    match = WEBHOOK_URL.fullmatch(url.strip()) if isinstance(url, str) else None
    if not match:
        raise ValueError('DiscordでコピーしたWebhook URLを入力してください。')
    return f'/api/v10/{match[1]}?wait=true'


def filename(match_id):
    slug = re.sub(r'[^A-Za-z0-9_-]', '', match_id)[:64] or 'match'
    return f'lol-result-{slug}.png'


def find_browser():
    install_roots = (os.environ.get(name) for name in ('ProgramFiles', 'ProgramFiles(x86)', 'LOCALAPPDATA'))
    for root in filter(None, install_roots):
        for relative in ('Google/Chrome/Application/chrome.exe', 'Microsoft/Edge/Application/msedge.exe'):
            candidate = Path(root) / relative
            if candidate.is_file():
                return str(candidate)
    for name in ('google-chrome', 'chromium', 'chromium-browser', 'msedge'):
        candidate = shutil.which(name)
        if candidate:
            return candidate
    raise ShareError('PNGの作成には Google Chrome または Microsoft Edge が必要です。')


def capture_png(url):
    browser = find_browser()
    try:
        with tempfile.TemporaryDirectory(prefix='lol-result-', ignore_cleanup_errors=True) as folder:
            path = Path(folder) / 'result.png'
            completed = subprocess.run([
                browser, '--headless', '--disable-gpu', '--disable-background-networking',
                '--disable-extensions', '--no-first-run', '--no-default-browser-check',
                '--hide-scrollbars', '--force-device-scale-factor=1',
                f'--window-size={PNG_SIZE[0]},{PNG_SIZE[1]}', f'--user-data-dir={Path(folder) / "profile"}',
                '--virtual-time-budget=2500', '--dump-dom', f'--screenshot={path}', url,
            ], capture_output=True, timeout=25, check=True,
                creationflags=subprocess.CREATE_NO_WINDOW if os.name == 'nt' else 0)
            if not READY.match(completed.stdout) or not path.is_file():
                raise ShareError('結果画面の素材を読み込めませんでした。画像を確認して再度お試しください。')
            png = path.read_bytes()
            if not png.startswith(b'\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR') or png[16:24] != struct.pack('>II', *PNG_SIZE):
                raise ShareError('1920×1080 の PNG を作成できませんでした。')
            return png
    except (OSError, subprocess.SubprocessError) as exc:
        raise ShareError('Chrome または Edge で結果画面を撮影できませんでした。') from exc


def post_discord(url, name, png):
    path = webhook_path(url)
    boundary = uuid.uuid4().hex
    payload = json.dumps({'allowed_mentions': {'parse': []}, 'attachments': [{'id': 0, 'filename': name}]})
    body = (
        f'--{boundary}\r\nContent-Disposition: form-data; name="payload_json"\r\n'
        f'Content-Type: application/json\r\n\r\n{payload}\r\n'
        f'--{boundary}\r\nContent-Disposition: form-data; name="files[0]"; filename="{name}"\r\n'
        'Content-Type: image/png\r\n\r\n'
    ).encode('ascii') + png + f'\r\n--{boundary}--\r\n'.encode('ascii')
    connection = http.client.HTTPSConnection('discord.com', timeout=12)
    try:
        connection.request('POST', path, body, {
            'Content-Type': f'multipart/form-data; boundary={boundary}',
            'User-Agent': 'DiscordBot (https://github.com/TuYukiKORU/lol-overlay, 1.0)',
        })
        response = connection.getresponse()
        if response.status in (401, 403, 404):
            raise ShareError('DiscordがWebhookを受け付けませんでした。URLと投稿先を確認してください。', 502)
        if response.status == 429:
            raise ShareError('Discordの送信制限に達しました。少し待ってから再度お試しください。', 429)
        if response.status != 200:
            raise ShareError(f'Discordへの送信に失敗しました（HTTP {response.status}）。', 502)
    except (OSError, http.client.HTTPException) as exc:
        raise ShareError('Discordの応答を確認できませんでした。再送信の前に投稿先を確認してください。', 502) from exc
    finally:
        connection.close()
