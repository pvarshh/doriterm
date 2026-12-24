"""Read only visible messages for the selected Codex terminal on its own machine."""
import base64
import json
import tempfile
import os
import re
import subprocess
from datetime import datetime
import sqlite3
import sys
from pathlib import Path

title, cwd, started, known, pid = sys.argv[1:6]
marker = sys.argv[6] if len(sys.argv) > 6 else ""
title = re.sub(r'^[⠀-⣿]+\s*', '', title).rsplit(' | ', 1)[0].strip()
started = int(started) / 1000
home = Path.home().resolve()
roots = [home / '.codex']

matches = set()
for root in roots:
    db = root / 'state_5.sqlite'
    if not db.is_file() or not title:
        continue
    # A checkpointed WAL database can lack the sidecar files SQLite needs to
    # open a read-only connection. Read its stable main file in that case.
    sidecars = [Path(str(db) + suffix) for suffix in ('-wal', '-shm', '-journal')]
    for mode in ('mode=ro', 'mode=ro&immutable=1'):
        immutable = 'immutable' in mode
        if immutable and any(file.exists() for file in sidecars):
            break
        try:
            before = db.stat()
            con = sqlite3.connect(db.as_uri() + '?' + mode, uri=True, timeout=0.15)
            try:
                # Only expand truncated machine-generated titles with a complete delivery UUID.
                # Ambiguous matches still fail closed below.
                delivery = re.fullmatch(r'\[Team ([0-9a-f-]{36}) [A-Za-z]*\.\.\.', title)
                prefix = '[Team ' + delivery[1] + ' ' if delivery else None
                rows = con.execute("""select id,rollout_path from threads
                  where (name=? or instr(name,?)=1) and cwd=?
                  and created_at between ? and ? and archived=0 and source in ('cli','vscode')""",
                  (title, prefix, cwd, started - 2, started + 45))
                if marker and re.fullmatch(r'\[Team [0-9a-f-]{36} (Working|Review) [01]\]', marker):
                    rows = con.execute("""select id,rollout_path from threads where cwd=? and archived=0
                      and created_at>=? and source in ('cli','vscode') and instr(first_user_message,?)=1""",
                      (cwd, started - 2, marker + ' '))
                rows = list(rows)
            finally:
                con.close()
            if immutable:
                after = db.stat()
                if (before.st_ino, before.st_mtime_ns) != (after.st_ino, after.st_mtime_ns):
                    break
                if any(file.exists() for file in sidecars):
                    break
            for ident, path in rows:
                f = Path(path).resolve()
                if (root.resolve() / 'sessions' in f.parents and f.name.endswith(ident + '.jsonl') and f.is_file()):
                    matches.add(f)
            break
        except (sqlite3.Error, OSError):
            continue

# Independent CLI homes can have no usable index. Accept only the root rollout
# held open by the foreground process or its direct launcher chain.
if not matches and pid.isdigit() and int(pid)>1 and sys.platform == 'darwin':
    table = subprocess.check_output(['/bin/ps','-axo','pid=,ppid=,comm='],text=True)
    family = {pid}
    processes = [r.split(None,2) for r in table.splitlines()]
    # Follow the terminal's launcher chain, stopping at Codex itself so its
    # tool subprocesses cannot be mistaken for the owning session.
    children = {}
    commands = {}
    for row in processes:
        if len(row) == 3:
            child, parent, command = row
            children.setdefault(parent, []).append(child)
            commands[child] = Path(command).name
    waiting = [pid]
    while waiting:
        parent = waiting.pop()
        if commands.get(parent) == 'codex':
            continue
        for child in children.get(parent, []):
            if child not in family:
                family.add(child)
                waiting.append(child)
    codex = [r[0] for r in processes if len(r)==3 and r[0] in family and Path(r[2]).name=='codex']
    if len(codex)==1:
        files = subprocess.run(['/usr/sbin/lsof','-nP','-Ffan','-p',codex[0]],capture_output=True,text=True)
        # A resumed chat can predate this terminal and may have no open rollout
        # until the next turn. Resolve only an explicit UUID on the owning CLI.
        argv = subprocess.run(['/bin/ps','-ww','-o','command=','-p',codex[0]],capture_output=True,text=True).stdout.strip()
        resume = re.fullmatch(r'(?:.*/)?codex resume ([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})', argv)
        if resume:
            ident = resume[1]
            for root in [home/'.codex', *(home/'.local/state/dori-continuity').glob('home-*')]:
                sessions = (root/'sessions').resolve()
                if home not in sessions.parents:
                    continue
                for rollout in sessions.glob('*/*/*/rollout-*-' + ident + '.jsonl'):
                    f = rollout.resolve()
                    if sessions not in f.parents:
                        continue
                    try:
                        with f.open('rb') as stream:
                            first = json.loads(stream.readline())
                        meta = first['payload']
                        if (first.get('type') == 'session_meta' and meta.get('id') == ident and
                            meta.get('source') == 'cli' and not meta.get('parent_thread_id') and meta.get('cwd') == cwd):
                            matches.add(f)
                    except (OSError, ValueError, KeyError, TypeError, AttributeError):
                        continue
        writable = False
        for name in files.stdout.splitlines():
            if name.startswith('f'):
                writable = False
            if name in ('au', 'aw'):
                writable = True
            if not writable or not name.startswith('n/') or not name.endswith('.jsonl'):
                continue
            f = Path(name[1:]).resolve()
            if not f.match('*/sessions/*/*/*/rollout-*.jsonl') or home not in f.parents:
                continue
            try:
                with f.open('rb') as stream:
                    first = json.loads(stream.readline())
                meta = first['payload']
                if first.get('type') != 'session_meta' or not meta.get('id') or not f.name.endswith(meta['id'] + '.jsonl'):
                    continue
                stamp = datetime.fromisoformat(meta['timestamp'].replace('Z','+00:00')).timestamp()
            except (OSError, ValueError, KeyError, TypeError, AttributeError):
                continue
            if meta.get('source')!='cli' or meta.get('parent_thread_id') or meta.get('cwd')!=cwd:
                continue
            # The shell may sit idle indefinitely before the user launches Codex.
            # Only the verified writer can match outside the title lookup window.
            if stamp >= started-2:
                matches.add(f)

if len(matches) != 1:
    print('null')
    sys.exit()
path = matches.pop()
stat = path.stat()
version = str(stat.st_ino) + '-' + str(stat.st_size)
before = sys.argv[9] if len(sys.argv) > 9 else ''
end = stat.st_size
if before:
    inode, sep, offset = before.partition(':')
    if inode != str(stat.st_ino) or not sep or not offset.isdigit() or not 0 < int(offset) <= end:
        print('null')
        sys.exit()
    end = int(offset)
if not before and version == known:
    print('{"unchanged":true}')
    sys.exit()
# Return only a preview the reader explicitly opened. Regular history polling
# carries indices, never image bytes. Match the same visible user turn below.
image_time = sys.argv[7] if len(sys.argv) > 7 else ''
image_part = int(sys.argv[8]) if image_time else -1

def preview(url):
    encoded = url.split(',', 1)[1]
    if len(encoded) <= 96000:
        return url
    if sys.platform != 'darwin':
        return None
    with tempfile.TemporaryDirectory() as tmp:
        source, thumb = Path(tmp) / 'input', Path(tmp) / 'preview.jpg'
        source.write_bytes(base64.b64decode(encoded, validate=True))
        for size in (960, 480, 240):
            result = subprocess.run(['/usr/bin/sips', '-Z', str(size), '-s', 'format', 'jpeg',
                '-s', 'formatOptions', '65', str(source), '--out', str(thumb)], capture_output=True)
            if result.returncode == 0 and thumb.stat().st_size <= 72000:
                return 'data:image/jpeg;base64,' + base64.b64encode(thumb.read_bytes()).decode('ascii')
    return None

def visible_reply(value):
    tag = 'send_user_message_question_reply'
    raw = value.strip()
    if not raw.startswith('<' + tag + '>') or not raw.endswith('</' + tag + '>'):
        return value
    try:
        answers = json.loads(raw[len(tag) + 2:-len(tag) - 3])
    except ValueError:
        return value
    if not isinstance(answers, list) or not answers:
        return value
    sections = []
    for answer in answers:
        if not isinstance(answer, dict) or not isinstance(answer.get('answer'), str):
            return value
        question = answer.get('question')
        if not isinstance(question, str) or not question.strip():
            return value
        quoted = '\n'.join('> ' + line for line in question.strip().splitlines())
        sections.append(quoted + '\n\n' + answer['answer'])
    return '\n\n'.join(sections)

preview_only = sys.argv[10:11] == ['preview']
messages = []
with path.open('rb') as stream:
    start = max(0, end - 12 * 1024 * 1024)
    # Page boundaries are always complete JSONL records, even with large attachments.
    while start:
        block = min(start, 65536)
        stream.seek(start - block)
        newline = stream.read(block).rfind(b'\n')
        start -= block
        if newline >= 0:
            start += newline + 1
            break
    stream.seek(start)
    while stream.tell() < end:
        offset = stream.tell()
        line = stream.readline(end - offset)
        if not line:
            break
        if b'"response_item"' not in line[:128] or b'"message"' not in line[:256]:
            continue
        try:
            row = json.loads(line)
        except ValueError:
            continue
        p = row.get('payload', {})
        role = p.get('role')
        if row.get('type') != 'response_item' or p.get('type') != 'message' or role not in ('user','assistant'):
            continue
        if p.get('channel') in ('analysis','summary') or p.get('recipient') not in (None,'all'):
            continue
        meta = p.get('internal_chat_message_metadata_passthrough') or {}
        kinds = meta.get('content_item_kinds') or []
        images = []
        parts = []
        for i, part in enumerate(p.get('content', [])):
            if role == 'user' and part.get('type') == 'input_image' and (not kinds or (i < len(kinds) and kinds[i] == 'user.image')):
                url = part.get('image_url')
                if isinstance(url, str) and re.match(r'^data:image/(png|jpeg|webp|gif);base64,', url):
                    images.append({'part': i, 'small': len(url) <= 96000})
                    if image_time and row.get('timestamp') == image_time and image_part == i:
                        print(json.dumps(preview(url)))
                        sys.exit()
            if role == 'user' and part.get('type') == 'input_text':
                if i < len(kinds) and kinds[i] != 'user.text':
                    continue
                value = part.get('text','')
                if re.fullmatch(r"<hc>.*</hc>", value.strip(), re.DOTALL):
                    continue
                if value.lstrip().startswith(('<environment_context>', '# AGENTS.md instructions','<permissions instructions>', '<turn_aborted>')):
                    continue
                parts.append(visible_reply(value))
            if role == 'assistant' and part.get('type') == 'output_text':
                parts.append(part.get('text',''))
        text = '\n'.join(parts).strip()
        if text or images:
            item = {'role':role, 'text':text[:48000], 'time':row.get('timestamp','')}
            if images:
                item['images'] = images
            if preview_only:
                messages.clear()
                item['text'] = item['text'][:2048]
            messages.append((offset,item))
if image_time:
    print('null')
    sys.exit()
recent = []
total = 0
cursor = start
for offset, item in reversed(messages):
    if len(recent) == 60 or total + len(item['text']) > 180000:
        cursor = oldest
        break
    oldest = offset
    total += len(item['text'])
    recent.append(item)
page = {'version': version, 'messages': recent[::-1]}
if cursor:
    page['before'] = str(stat.st_ino) + ':' + str(cursor)
print(json.dumps(page, ensure_ascii=False))
