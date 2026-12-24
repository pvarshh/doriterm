"""Exercise the Mac writer lookup in isolation, without accessing any user sessions."""
import io
import json
import os
import runpy
import sys
import tempfile
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import patch
from types import SimpleNamespace


def read(descriptors, before=""):
    out = io.StringIO()
    with patch.object(sys, 'platform', 'darwin'), patch.object(sys, 'argv', [
        'history.py', 'index', '/project', '1000000', '', '11', '', '', '', before,
    ]), patch('subprocess.check_output', return_value='11 1 zsh\n12 11 bun\n13 12 python\n14 13 codex'), \
            patch('subprocess.run', return_value=SimpleNamespace(stdout=descriptors)), redirect_stdout(out):
        try:
            runpy.run_path(str(Path(__file__).parents[1] / 'src/workspace/chat/history.py'))
        except SystemExit as end:
            assert end.code in (0, None)
    return json.loads(out.getvalue())


with tempfile.TemporaryDirectory() as tmp, patch.dict(os.environ, HOME=tmp):
    folder = Path(tmp) / 'cli/sessions/1970/01/01'
    folder.mkdir(parents=True)
    def writer(ident, text=None, **fields):
        path = folder / ('rollout-' + ident + '.jsonl')
        meta = dict(id=ident, timestamp='1970-01-01T00:18:09Z', cwd='/project', source='cli')
        meta.update(fields)
        path.write_text(json.dumps(dict(type='session_meta', payload=meta)) + '\n' +
                        json.dumps(dict(type='response_item', payload=dict(type='message', role='user',
                            content=[dict(type='input_text', text=ident if text is None else text)]))) + '\n')
        return 'f60\nau\nn' + str(path) + '\n'

    delayed = writer('delayed')
    assert read(delayed)['messages'][0]['text'] == 'delayed'
    assert read(delayed.replace('au', 'ar')) is None
    assert read(delayed + writer('ambiguous')) is None
    assert read(writer('child', parent_thread_id='parent')) is None
    assert read(writer('unrelated', cwd='/other')) is None
    assert read(writer('stale', timestamp='1970-01-01T00:01:00Z')) is None

    wrapper = '<send_user_message_question_reply>{}</send_user_message_question_reply>'
    reply = wrapper.format(json.dumps([
        dict(question='First question?', answer='First answer', questionItemId='opaque'),
        dict(question='Second question?', answer='Second answer'),
    ]))
    assert read(writer('answers', reply))['messages'][0]['text'] == '> First question?\n\nFirst answer\n\n> Second question?\n\nSecond answer'
    for literal in (wrapper.format('not json'), wrapper.format('[{"answer":3}]'), 'Example: ' + reply):
        assert read(writer('literal', literal))['messages'][0]['text'] == literal

    source = writer('paged')
    log = folder / 'rollout-paged.jsonl'
    with log.open('a') as output:
        for i in range(137):
            print(json.dumps(dict(type='response_item', payload=dict(type='message', role='assistant',
                content=[dict(type='output_text', text=str(i))]))), file=output)
    page = read(source)
    all_text = [m['text'] for m in page['messages']]
    while 'before' in page:
        page = read(source, page['before'])
        all_text[:0] = [m['text'] for m in page['messages']]
    assert all_text == ['paged'] + [str(i) for i in range(137)]
    assert read(source, '0:4') is None
