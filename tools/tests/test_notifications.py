"""Regression checks for frontend notification unread logic."""
import shutil
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


class NotificationsFrontendTests(unittest.TestCase):
    @unittest.skipUnless(shutil.which('node'), 'Node.js required for frontend notification test')
    def test_frontend_notifications_logic(self):
        subprocess.run(['node', str(ROOT / 'tools/tests/test_notifications.cjs')],
                       cwd=ROOT, check=True, timeout=20)
