import json
from email import policy
from email.parser import BytesParser
from pathlib import Path
import tempfile
import threading
import unittest
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.parse import parse_qs, urlsplit
from urllib.request import Request, urlopen

from server import LocalServer, Store, handler_for, initial_state
from result_share import post_discord


WEBHOOK = 'https://discord.com/api/webhooks/123456789012345678/test-token-for-discord-sharing'
CAPTURE = b'fixture PNG bytes'


class ResultShareTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.store = Store(Path(temporary.name) / 'live.json')
        self.state = initial_state()
        self.state.update(scene='result', winner='a', gameTime='40:12')
        self.store.publish(self.state, 0)
        self.snapshot = {'revision': 1, 'matchId': self.state['matchId']}
        self.demo = Store(Path(temporary.name) / 'demo.json')
        self.demo_state = initial_state()
        self.demo_state.update(demo=True, winner='b', gameTime='35:48')
        self.demo.publish(self.demo_state, 0)
        server = LocalServer(('127.0.0.1', 0), handler_for(self.store, self.demo))
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.base = f'http://127.0.0.1:{server.server_port}'
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)

    def request(self, route, data=None, *, demo=False):
        body = json.dumps(data).encode() if data is not None else None
        base = self.base + ('/demo' if demo else '')
        request = Request(base + '/result-share/' + route, body, {'Content-Type': 'application/json'})
        return urlopen(request, timeout=5)

    def test_png_and_discord_use_the_published_result_and_keep_webhook_private(self):
        with self.assertRaises(HTTPError) as invalid:
            self.request('settings', {'url': WEBHOOK.replace('discord.com', 'discord.com.example.com')})
        self.assertEqual(invalid.exception.code, 400)
        with self.request('settings', {'url': WEBHOOK}) as response:
            self.assertEqual(json.load(response), {'configured': True})
        with self.request('settings') as response:
            self.assertEqual(json.load(response), {'configured': True})

        def capture(url):
            token = parse_qs(urlsplit(url).query)['resultCapture'][0]
            with self.request('snapshot/' + token) as response:
                self.assertEqual(json.load(response), self.state)
            self.capture_token = token
            return CAPTURE

        name = f'lol-result-{self.state["matchId"]}.png'
        with patch('result_share.capture_png', side_effect=capture), patch('result_share.post_discord') as send:
            with self.request('png', self.snapshot) as response:
                self.assertEqual(response.headers['Content-Type'], 'image/png')
                self.assertEqual(response.headers['Content-Disposition'], f'attachment; filename="{name}"')
                self.assertEqual(response.read(), CAPTURE)
            send.assert_not_called()
            with self.request('discord', self.snapshot) as response:
                self.assertEqual(json.load(response), {'sent': True})
            send.assert_called_once_with(WEBHOOK, name, CAPTURE)
        with self.assertRaises(HTTPError) as expired:
            self.request('snapshot/' + self.capture_token)
        self.assertEqual(expired.exception.code, 404)

    def test_revision_changed_during_capture_cannot_be_posted(self):
        with self.request('settings', {'url': WEBHOOK}):
            pass

        def capture(_):
            self.store.publish(dict(self.state, gameTime='41:00'), 1)
            return CAPTURE

        with patch('result_share.capture_png', side_effect=capture) as render, patch('result_share.post_discord') as send:
            for _ in range(2):
                with self.assertRaises(HTTPError) as stale:
                    self.request('discord', self.snapshot)
                self.assertEqual(stale.exception.code, 409)
            render.assert_called_once()
            send.assert_not_called()

    def test_demo_post_uses_its_own_webhook_and_marks_the_result_as_fictional(self):
        test_webhook = WEBHOOK.replace('for-discord-sharing', 'for-demo-sharing')
        with self.request('settings', {'url': WEBHOOK}):
            pass
        with self.request('settings', demo=True) as response:
            self.assertEqual(json.load(response), {'configured': False})
        with self.request('settings', {'url': test_webhook}, demo=True) as response:
            self.assertEqual(json.load(response), {'configured': True})

        def capture(url):
            token = parse_qs(urlsplit(url).query)['resultCapture'][0]
            with self.request('snapshot/' + token) as response:
                expected = dict(self.demo_state, scene='result', effect=None)
                self.assertEqual(json.load(response), expected)
            return CAPTURE

        target = {'revision': 1, 'matchId': self.demo_state['matchId']}
        name = f'lol-result-{target["matchId"]}.png'
        with patch('result_share.capture_png', side_effect=capture), patch('result_share.post_discord') as send:
            with self.assertRaises(HTTPError) as wrong_match:
                self.request('discord', self.snapshot, demo=True)
            self.assertEqual(wrong_match.exception.code, 409)
            with self.request('discord', target, demo=True) as response:
                self.assertEqual(json.load(response), {'sent': True})
            send.assert_called_once_with(test_webhook, name, CAPTURE)

        with self.request('settings', {'url': ''}, demo=True) as response:
            self.assertEqual(json.load(response), {'configured': False})
        with self.request('settings') as response:
            self.assertEqual(json.load(response), {'configured': True})
        self.assertEqual(self.store.read()['state'], self.state)
        self.assertEqual(self.demo.read()['state'], self.demo_state)

    @patch('result_share.http.client.HTTPSConnection')
    def test_discord_multipart_preserves_the_png(self, connection):
        client = connection.return_value
        client.getresponse.return_value.status = 200
        post_discord(WEBHOOK, 'result.png', CAPTURE)
        connection.assert_called_once_with('discord.com', timeout=12)
        method, path, body, headers = client.request.call_args.args
        self.assertEqual((method, path), ('POST', WEBHOOK.replace('https://discord.com/api/', '/api/v10/') + '?wait=true'))
        self.assertTrue(headers['User-Agent'].startswith('DiscordBot ('))
        message = BytesParser(policy=policy.default).parsebytes(
            f'Content-Type: {headers["Content-Type"]}\r\n\r\n'.encode() + body)
        payload, attachment = list(message.iter_parts())
        self.assertEqual(json.loads(payload.get_payload(decode=True))['attachments'], [{'id': 0, 'filename': 'result.png'}])
        self.assertEqual(attachment.get_param('name', header='content-disposition'), 'files[0]')
        self.assertEqual(attachment.get_content_type(), 'image/png')
        self.assertEqual(attachment.get_payload(decode=True), CAPTURE)
