# Starts a browser for the end-to-end scripts: Chromium where the cloud machines keep it, else Chrome on Linux,
# else the installed Microsoft Edge (Windows, macOS).
import os

PATHS = ['/opt/pw-browsers/chromium-1243/chrome-linux64/chrome', '/opt/pw-browsers/chromium', '/usr/bin/google-chrome']


def launch(p):
    for path in PATHS:
        if os.path.isfile(path):
            return p.chromium.launch(executable_path=path, args=['--no-sandbox'])
    return p.chromium.launch(channel='msedge')
