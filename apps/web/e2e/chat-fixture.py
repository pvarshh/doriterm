"""Synthetic Codex history in the e2e core's private HOME. Never run on a real account."""
import datetime
import json
import os
import sqlite3
import sys
import tempfile
import time
import uuid
from pathlib import Path

home = Path.home().resolve()
assert home.name == 'home' and str(home).startswith(('/private/tmp/', '/tmp/', str(Path(tempfile.gettempdir()).resolve())+'/'))
root = home / '.codex'
(root/'sessions').mkdir(parents=True,exist_ok=True)
db = sqlite3.connect(root/'state_5.sqlite')
db.execute('create table if not exists threads(id text,rollout_path text,name text,cwd text,created_at integer,archived integer,source text)')
ident = str(uuid.uuid4())
path = root / 'sessions' / ('rollout-'+ident+'.jsonl')
name = 'Mobile layout '+ident[:4]
db.execute('insert into threads values(?,?,?,?,?,0,"cli")',(ident,str(path),name,os.getcwd(),int(time.time())))
db.commit()
db.close()
def say(role,text):
    with path.open('a') as out:
        entry=dict(type='response_item',timestamp=datetime.datetime.now(datetime.timezone.utc).isoformat(),
            payload=dict(type='message',role=role,content=[dict(type='input_text' if role=='user' else 'output_text',text=text)]))
        print(json.dumps(entry),file=out)
say('developer','fixture-private-context')
say('user','Can you make the layout work on phones and show me the change?')
say('assistant',"""I changed the grid to use **one column on phones**. Wider screens keep both panels.

```diff
--- a/layout.css
+++ b/layout.css
 .workspace {
-  grid-template-columns: 1fr 1fr;
+  grid-template-columns: 1fr;
 }
```

The breakpoint is now shared by both views.

```ts
const compact = width < 640;
```""")
print('\033]2;'+name+' | workspace\007\033]7501;state=idle:app=codex\033\\Chat fixture ready',flush=True)
for line in sys.stdin:
    if line.strip():
        say('user',line.strip())
        if line.startswith('[Team '):
            payload = json.loads(line.split('] ',1)[1])
            if ' Planning ' in line:
                say('assistant','["Check flow","Check layout"]')
            elif ' Working ' in line:
                say('assistant','Report on '+payload['instruction'].split('Assignment: ')[1])
            elif ' Review ' in line:
                say('assistant','Verified '+payload['instruction'].split('Report: ')[1])
            elif ' Reply ' in line:
                say('assistant','Resolved '+payload['instruction'].split('Feedback: ')[1])
            elif ' Summarizing ' in line and all('Resolved Verified Report on Check '+item in payload['instruction'] for item in ('flow','layout')):
                say('assistant','Both reviews complete')
        else:
            say('assistant','Here is the **app icon**.\n\n![App icon](public/icon-192.png)' if line.strip()=='Show the app icon' else '**Received** on the same terminal.')
        print('\033]7501;state=working:app=codex\033\\',flush=True)
        time.sleep(.4)
        print("\033]7501;state="+("done" if line.startswith("[Team ") else "idle")+":app=codex\033\\",flush=True)
