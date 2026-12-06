# Starts a browser for the end-to-end scripts: Chromium where the cloud machines keep it, else Chrome on Linux,
# else the installed Microsoft Edge (Windows, macOS).
# Set HEADED=1 to watch the test in a visible window, slowed down a little.
import os

PATHS = ['/opt/pw-browsers/chromium-1243/chrome-linux64/chrome', '/opt/pw-browsers/chromium', '/usr/bin/google-chrome']


def launch(p):
    show = os.environ.get('HEADED') == '1'
    opts = {'headless': not show, 'slow_mo': 300 if show else 0}
    for path in PATHS:
        if os.path.isfile(path):
            return p.chromium.launch(executable_path=path, args=['--no-sandbox'], **opts)
    return p.chromium.launch(channel='msedge', **opts)
